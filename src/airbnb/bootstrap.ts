/**
 * Bootstraps Airbnb's public API key, `StaysSearch` variables template (`treatmentFlags`, `version`),
 * and GraphQL persisted query hashes (`StaysSearch`, `StaysPdpSections`, `StaysPDPSeoStructuredDataQuery`)
 * directly from live page HTML and `asyncRequire.*.js` chunks.
 * Automatically re-fetches when Airbnb rotates hashes (`persisted_query_not_found`).
 */
import { UpstreamError } from "../errors";
import type { HttpProxyPool } from "../http/proxy-pool";
import { createLogger, formatDuration } from "../utils/logger";

const BOOTSTRAP_URL = "https://www.airbnb.com/s/Lisbon--Portugal/homes";
const ASSET_BASE = "https://a0.muscache.com/airbnb/static/packages/web/";
const DEFAULT_API_KEY = "d306zoyjsyarp7ifhu67rjxn52tv0t20";
const DEFAULT_VERSION = "1.8.8";
const DEFAULT_TREATMENT_FLAGS = [
  "upfront_pricing_enabled",
  "feed_map_decouple_m11_treatment",
  "recommended_amenities_2024_treatment_b",
  "filter_redesign_2024_treatment",
  "filter_reordering_2024_roomtype_treatment",
  "p2_category_bar_removal_treatment",
  "selected_filters_2024_treatment",
  "recommended_filters_2024_treatment_b",
  "m13_search_input_phase2_treatment",
  "m13_search_input_services_enabled",
  "m13_2025_experiences_p2_treatment",
  "homes_p25_refresh_2025_treatment",
  "listing_card_2_ai_titles_treatment_a",
];

const log = createLogger("bootstrap");

export interface QueryHashes {
  StaysSearch: string;
  StaysPdpSections: string;
  StaysPDPSeoStructuredDataQuery: string;
}

export interface BootstrapState {
  apiKey: string;
  version: string;
  treatmentFlags: string[];
  hashes: QueryHashes;
  refreshedAt: string;
}

interface RawParam {
  filterName: string;
  filterValues: string[];
}

export class AirbnbBootstrap {
  private state: BootstrapState | null = null;
  private inflight: Promise<BootstrapState> | null = null;

  constructor(private readonly http: HttpProxyPool) {}

  get current(): BootstrapState | null {
    return this.state;
  }

  /** Returns cached bootstrap state, fetching it once if not yet loaded. */
  async ensureReady(): Promise<BootstrapState> {
    if (this.state) return this.state;
    return this.refresh();
  }

  /** Re-fetches API key, template flags, and GraphQL query hashes; coalesces concurrent callers. */
  async refresh(): Promise<BootstrapState> {
    if (this.inflight) return this.inflight;
    this.inflight = this.runRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async runRefresh(): Promise<BootstrapState> {
    const startedAt = performance.now();
    const res = await this.http.fetch(BOOTSTRAP_URL, {
      headers: {
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    if (!res.ok) {
      throw new UpstreamError(`bootstrap page returned HTTP ${res.status}`);
    }
    const html = await res.text();

    const apiKey = extractApiKey(html) ?? DEFAULT_API_KEY;
    const { treatmentFlags, version } = extractSearchTemplate(html);
    const asyncRequireUrl = extractAsyncRequireUrl(html);
    if (!asyncRequireUrl) {
      throw new UpstreamError("bootstrap page did not contain asyncRequire bundle URL");
    }

    const asyncReqRes = await this.http.fetch(asyncRequireUrl);
    if (!asyncReqRes.ok) {
      throw new UpstreamError(`asyncRequire bundle returned HTTP ${asyncReqRes.status}`);
    }
    const asyncReqJs = await asyncReqRes.text();

    const hashes = await this.discoverHashes(asyncReqJs);
    const nextState: BootstrapState = {
      apiKey,
      version: version ?? DEFAULT_VERSION,
      treatmentFlags: treatmentFlags.length ? treatmentFlags : DEFAULT_TREATMENT_FLAGS,
      hashes,
      refreshedAt: new Date().toISOString(),
    };
    this.state = nextState;
    log.info(
      `ready in ${formatDuration(performance.now() - startedAt)} · StaysSearch=${hashes.StaysSearch.slice(0, 8)}… ` +
        `StaysPdpSections=${hashes.StaysPdpSections.slice(0, 8)}…`,
    );
    return nextState;
  }

  private async discoverHashes(asyncReqJs: string): Promise<QueryHashes> {
    const searchChunks = chunksNearMarker(asyncReqJs, "StaysSearchRoute.prepare", 200, 700);
    const pdpChunks = chunksNearMarker(asyncReqJs, "PdpPlatformRoute.prepare", 200, 1200);
    const candidateChunks = [...new Set([...searchChunks.slice(0, 6), ...pdpChunks.slice(0, 4)])];

    const found: Partial<QueryHashes> = {};
    const needed: ReadonlyArray<keyof QueryHashes> = [
      "StaysSearch",
      "StaysPdpSections",
      "StaysPDPSeoStructuredDataQuery",
    ];

    await Promise.all(
      candidateChunks.map(async (chunkPath) => {
        const res = await this.http.fetch(`${ASSET_BASE}${chunkPath}`);
        if (!res.ok) return;
        const js = await res.text();
        for (const match of js.matchAll(/name:["']([^"']+)["'],type:["']query["'],operationId:["']([0-9a-f]{64})["']/g)) {
          const opName = match[1] as keyof QueryHashes;
          const opId = match[2]!;
          if (needed.includes(opName)) {
            found[opName] = opId;
          }
        }
      }),
    );

    if (!found.StaysSearch) {
      throw new UpstreamError("could not discover StaysSearch persisted query hash from Airbnb bundles");
    }

    return {
      StaysSearch: found.StaysSearch,
      StaysPdpSections: found.StaysPdpSections ?? "",
      StaysPDPSeoStructuredDataQuery: found.StaysPDPSeoStructuredDataQuery ?? "",
    };
  }
}

export function extractApiKey(html: string): string | null {
  return /"api_config":\{"key":"([^"]+)"/.exec(html)?.[1] ?? null;
}

export function extractAsyncRequireUrl(html: string): string | null {
  return /https:\/\/a0\.muscache\.com\/[^"'\s]*asyncRequire[^"'\s]*\.js/.exec(html)?.[0] ?? null;
}

export function extractSearchTemplate(html: string): { treatmentFlags: string[]; version: string | null } {
  const deferred = /<script id="data-deferred-state-0"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!deferred) return { treatmentFlags: [], version: null };
  try {
    const parsed = JSON.parse(deferred) as { niobeClientData?: Array<[string, unknown]>; niobeMinimalClientData?: Array<[string, unknown]> };
    const entries = parsed.niobeClientData ?? parsed.niobeMinimalClientData ?? [];
    const entry = entries.find((item) => typeof item[0] === "string" && item[0].startsWith("StaysSearch:"));
    if (!entry) return { treatmentFlags: [], version: null };
    const vars = JSON.parse(entry[0].slice("StaysSearch:".length)) as {
      staysSearchRequest?: { treatmentFlags?: string[]; rawParams?: RawParam[] };
    };
    const treatmentFlags = vars.staysSearchRequest?.treatmentFlags ?? [];
    const versionParam = vars.staysSearchRequest?.rawParams?.find((p) => p.filterName === "version");
    const version = versionParam?.filterValues?.[0] ?? null;
    return { treatmentFlags, version };
  } catch {
    return { treatmentFlags: [], version: null };
  }
}

function chunksNearMarker(source: string, marker: string, before: number, after: number): string[] {
  const idx = source.indexOf(marker);
  if (idx < 0) return [];
  const slice = source.slice(Math.max(0, idx - before), idx + after);
  return [...slice.matchAll(/"((?:common|en)\/[^"]+\.js)"/g)].map((m) => m[1]!);
}
