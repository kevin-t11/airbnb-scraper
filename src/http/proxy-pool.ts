/**
 * Plain-HTTP proxy pool with `{slot}` fixed-IP rotation, fallback proxy, per-IP rate pacing (~2.5 rps),
 * and automatic 401 safety-net cooldown + retry on another IP.
 */
import type { AppConfig } from "../config/app-config";
import { NoProxyAvailableError, RateLimitedError, UpstreamError } from "../errors";
import { createLogger } from "../utils/logger";
import { formatProxyUrl } from "./proxy-settings";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAX_ATTEMPTS = 3;
const log = createLogger("http");

export interface ProxySlotChoice {
  /** Stable key for per-IP rate limiting (`slot:1`, `fallback`, `single`, `direct`). */
  key: string;
  /** Bun `fetch` proxy URL, or `undefined` for direct connection. */
  proxyUrl: string | undefined;
  /** Slot number when using a `{slot}` list. */
  slot?: number;
  fallback?: boolean;
}

export interface HttpPoolHealth {
  status: "ok" | "degraded";
  proxy: boolean;
  requests: number;
  blocked_401: number;
  network_errors: number;
  last_error: string | null;
  last_success_at: string | null;
  proxy_slots?: {
    total: number;
    ready: number;
    cooling: number;
    fallback_configured: boolean;
  };
}

export interface FetchOptions extends RequestInit {
  /** Override request timeout (defaults to `config.requestTimeoutMs`). */
  timeoutMs?: number;
  /** Maximum attempts across distinct IPs on 401 or transport errors. */
  maxAttempts?: number;
}

export class HttpProxyPool {
  private readonly slotCoolUntil = new Map<number, number>();
  /** Next timestamp (ms) when a given IP key is allowed to fire another request. */
  private readonly ipNextAllowedAt = new Map<string, number>();
  private nextSlot = 1;
  private directCoolUntil = 0;

  private readonly counters = { requests: 0, blocked401: 0, networkErrors: 0 };
  private lastError: string | null = null;
  private lastSuccessAt: number | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  /** Picks the next healthy proxy choice, avoiding IPs in `excludeSlots`. */
  pickProxy(excludeSlots?: ReadonlySet<number>): ProxySlotChoice {
    const { proxyUrl, proxySlots, fallbackProxyUrl } = this.config;
    const now = Date.now();

    if (!proxyUrl) {
      return { key: "direct", proxyUrl: undefined };
    }

    if (!proxySlots) {
      return {
        key: "single",
        proxyUrl: formatProxyUrl(proxyUrl),
      };
    }

    const slot = this.findReadySlot(now, excludeSlots);
    if (slot !== undefined) {
      this.nextSlot = (slot % proxySlots) + 1;
      return {
        key: `slot:${slot}`,
        proxyUrl: formatProxyUrl(proxyUrl, { slot }),
        slot,
      };
    }

    if (fallbackProxyUrl) {
      return {
        key: "fallback",
        proxyUrl: formatProxyUrl(fallbackProxyUrl),
        fallback: true,
      };
    }

    throw new NoProxyAvailableError("all proxy slots are cooling down after 401 blocks and no FALLBACK_PROXY_URL is configured");
  }

  /** Puts a slot IP into cooldown after a 401 safety-net block. */
  markBlocked(choice: ProxySlotChoice, reason: string): void {
    this.counters.blocked401++;
    this.lastError = reason;
    const until = Date.now() + this.config.slotCooldownMs;
    if (choice.slot !== undefined) {
      this.slotCoolUntil.set(choice.slot, until);
      log.warn(`slot ${choice.slot} resting ${Math.round(this.config.slotCooldownMs / 60_000)}m after ${reason}`);
    } else if (choice.key === "direct") {
      this.directCoolUntil = until;
      log.warn(`direct IP hit ${reason}`);
    } else {
      log.warn(`${choice.key} hit ${reason}`);
    }
  }

  /** Executes an HTTP request with gzip compression, per-IP pacing, and automatic 401/network retry on another IP. */
  async fetch(url: string, options: FetchOptions = {}): Promise<Response> {
    const { timeoutMs = this.config.requestTimeoutMs, maxAttempts = MAX_ATTEMPTS, headers: rawHeaders, ...init } = options;
    const triedSlots = new Set<number>();
    let lastErr: Error | undefined;

    const attempts = this.config.proxySlots > 0 || this.config.fallbackProxyUrl ? maxAttempts : 1;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      const choice = this.pickProxy(triedSlots);
      if (choice.slot !== undefined) triedSlots.add(choice.slot);

      await this.paceIp(choice.key);

      const headers = new Headers(rawHeaders);
      if (!headers.has("user-agent")) headers.set("user-agent", DEFAULT_USER_AGENT);
      // `gzip, br` negotiates Brotli (~29 KB on GET StaysSearch, ~18 KB on PDP) and falls back to gzip safely.
      if (!headers.has("accept-encoding")) headers.set("accept-encoding", "gzip, br");

      this.counters.requests++;

      let response: Response;
      try {
        const fetchInit: RequestInit & { proxy?: string } = {
          ...init,
          headers,
          signal: init.signal ?? AbortSignal.timeout(timeoutMs),
        };
        if (choice.proxyUrl) fetchInit.proxy = choice.proxyUrl;
        response = await this.fetchImpl(url, fetchInit);
      } catch (error) {
        this.counters.networkErrors++;
        const msg = (error as Error).message || "network error";
        this.lastError = `${choice.key}: ${msg}`;
        lastErr = new UpstreamError(`request failed via ${choice.key}: ${msg}`);
        if (attempt < attempts) continue;
        throw lastErr;
      }

      if (response.status === 401 || response.status === 429) {
        // Drain body so the connection can be reused cleanly.
        const snippet = await response.text().catch(() => "");
        const reason = `HTTP ${response.status}${snippet.includes("safety-net") ? " (safety-net)" : ""}`;
        this.markBlocked(choice, reason);
        lastErr = new RateLimitedError(`Airbnb rejected request with ${reason}`, response.status);
        if (attempt < attempts) continue;
        throw lastErr;
      }

      if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt < attempts) {
        await response.text().catch(() => "");
        this.lastError = `${choice.key}: HTTP ${response.status}`;
        continue;
      }

      this.lastSuccessAt = Date.now();
      return response;
    }

    throw lastErr ?? new UpstreamError("request failed");
  }

  health(): HttpPoolHealth {
    const now = Date.now();
    const { proxySlots, proxyUrl, fallbackProxyUrl } = this.config;
    if (proxySlots > 0) {
      let cooling = 0;
      for (const until of this.slotCoolUntil.values()) {
        if (until > now) cooling++;
      }
      const ready = Math.max(0, proxySlots - cooling);
      const status = ready > 0 || Boolean(fallbackProxyUrl) ? "ok" : "degraded";
      return {
        status,
        proxy: true,
        requests: this.counters.requests,
        blocked_401: this.counters.blocked401,
        network_errors: this.counters.networkErrors,
        last_error: this.lastError,
        last_success_at: this.lastSuccessAt ? new Date(this.lastSuccessAt).toISOString() : null,
        proxy_slots: {
          total: proxySlots,
          ready,
          cooling,
          fallback_configured: Boolean(fallbackProxyUrl),
        },
      };
    }

    const directCooling = !proxyUrl && this.directCoolUntil > now;
    return {
      status: directCooling ? "degraded" : "ok",
      proxy: Boolean(proxyUrl),
      requests: this.counters.requests,
      blocked_401: this.counters.blocked401,
      network_errors: this.counters.networkErrors,
      last_error: this.lastError,
      last_success_at: this.lastSuccessAt ? new Date(this.lastSuccessAt).toISOString() : null,
    };
  }

  private findReadySlot(now: number, excludeSlots?: ReadonlySet<number>): number | undefined {
    const total = this.config.proxySlots;
    for (let i = 0; i < total; i++) {
      const slot = ((this.nextSlot - 1 + i) % total) + 1;
      if (excludeSlots?.has(slot)) continue;
      if ((this.slotCoolUntil.get(slot) ?? 0) <= now) return slot;
    }
    return undefined;
  }

  /** Enforces `maxRpsPerIp` spacing on a single IP without delaying unrelated IPs. */
  private async paceIp(ipKey: string): Promise<void> {
    const minIntervalMs = Math.ceil(1_000 / Math.max(0.1, this.config.maxRpsPerIp));
    const now = Date.now();
    const scheduledAt = Math.max(now, this.ipNextAllowedAt.get(ipKey) ?? 0);
    this.ipNextAllowedAt.set(ipKey, scheduledAt + minIntervalMs);
    const waitMs = scheduledAt - now;
    if (waitMs > 0) await Bun.sleep(waitMs);
  }
}
