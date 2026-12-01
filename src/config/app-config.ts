/**
 * Runtime configuration. Settings come only from `.env` in the working directory;
 * shell and systemd environment variables are ignored.
 */
import { parseLoggingEnabled } from "../utils/logger";
import { normalizeCurrency } from "./currencies";
import { DEFAULT_DOMAIN, resolveDomain, type AirbnbDomain } from "./domains";
import { readDotEnv } from "./dotenv";

const DEFAULT_MAX_RPS_PER_IP = 2.5;
const DEFAULT_SLOT_COOLDOWN_MS = 30 * 60_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const DEFAULT_ITEMS_PER_PAGE = 40;
const OUTPUT_DIR = "output";

export interface AppConfig {
  port: number;
  /** Always localhost: requests can spend proxy bandwidth, so the API is not exposed directly. */
  hostname: string;
  /** When set, `/search`, `/url`, and `/places` require `x-api-key: <apiKey>`. */
  apiKey: string | undefined;
  /** `http://user:pass@host:port` or `host:port:user:pass`; supports `{slot}` and `{session}`. */
  proxyUrl: string | undefined;
  /** Numbered fixed IPs behind `{slot}`. 0 when `proxyUrl` has no `{slot}`. */
  proxySlots: number;
  /** Used when every `{slot}` IP is cooling down after a 401 safety-net block. */
  fallbackProxyUrl: string | undefined;
  /** Maximum requests per second per proxy IP (Airbnb 401s single IPs around 7-8 rps). */
  maxRpsPerIp: number;
  /** How long a proxy IP rests after a 401 safety-net block. */
  slotCooldownMs: number;
  /** HTTP request timeout in milliseconds. */
  requestTimeoutMs: number;
  /** Default Airbnb domain (controls upfront tax display, default currency & locale). */
  defaultDomain: AirbnbDomain;
  /** Default currency override (validated against the 43 supported codes). */
  defaultCurrency: string;
  /** Default locale override. */
  defaultLocale: string;
  /** Listings requested per page (`itemsPerGrid`, up to 40). */
  itemsPerPage: number;
  /** Directory for saved JSON responses when `saveOutput` is enabled. */
  outputDir: string | undefined;
  /** `LOGGING=enabled|disabled`; default enabled. */
  loggingEnabled: boolean;
}

type Env = Record<string, string | undefined>;

const positiveInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const positiveFloat = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const isEnabled = (value: string | undefined): boolean =>
  ["enabled", "true", "on", "1"].includes((value ?? "").trim().toLowerCase());

/** Settings come only from `.env` in the working directory; shell and systemd variables are ignored. */
export function loadAppConfig(env: Env = readDotEnv()): AppConfig {
  const defaultDomain = (env.DEFAULT_DOMAIN ? resolveDomain(env.DEFAULT_DOMAIN) : null) ?? DEFAULT_DOMAIN;
  const defaultCurrency = (env.DEFAULT_CURRENCY ? normalizeCurrency(env.DEFAULT_CURRENCY) : null) ?? defaultDomain.currency;
  const defaultLocale = env.DEFAULT_LOCALE?.trim() || defaultDomain.locale;
  const itemsPerPage = Math.min(40, positiveInt(env.ITEMS_PER_PAGE, DEFAULT_ITEMS_PER_PAGE));

  return {
    port: positiveInt(env.PORT, 8000),
    hostname: "127.0.0.1",
    apiKey: env.API_KEY || undefined,
    proxyUrl: env.PROXY_URL || undefined,
    proxySlots: env.PROXY_URL?.includes("{slot}") ? positiveInt(env.PROXY_SLOTS, 100) : 0,
    fallbackProxyUrl: env.FALLBACK_PROXY_URL || undefined,
    maxRpsPerIp: positiveFloat(env.MAX_RPS_PER_IP, DEFAULT_MAX_RPS_PER_IP),
    slotCooldownMs: positiveInt(env.SLOT_COOLDOWN_MS, DEFAULT_SLOT_COOLDOWN_MS),
    requestTimeoutMs: positiveInt(env.REQUEST_TIMEOUT_MS, DEFAULT_REQUEST_TIMEOUT_MS),
    defaultDomain,
    defaultCurrency,
    defaultLocale,
    itemsPerPage,
    outputDir: isEnabled(env.SAVE_OUTPUT) ? OUTPUT_DIR : undefined,
    loggingEnabled: parseLoggingEnabled(env.LOGGING),
  };
}
