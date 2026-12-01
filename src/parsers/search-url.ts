/**
 * Parses Airbnb search URLs into `StaysSearch` `rawParams` filters, and builds canonical Airbnb web URLs
 * from structured filters.
 *
 * Examples:
 *   https://www.airbnb.com/s/Lisbon--Portugal/homes?checkin=2027-02-10&checkout=2027-02-15&adults=2&price_min=100&amenities[]=4
 *   -> domain: airbnb.com
 *   -> filters: query="Lisbon, Portugal", checkin="2027-02-10", checkout="2027-02-15", adults="2", priceMin="100", amenities=["4"]
 */
import type { RawFilterParam } from "../airbnb/search-api";
import { normalizeCurrency } from "../config/currencies";
import { resolveDomain, type AirbnbDomain } from "../config/domains";
import { InvalidSearchUrlError } from "../errors";

/** URL params handled separately or purely client-side tracking (not forwarded as `rawParams`). */
const IGNORED_URL_PARAMS = new Set([
  "cursor",
  "currency",
  "locale",
  "federated_search_session_id",
  "pagination_search",
  "source",
  "search_mode",
  "flexible_trip_dates",
  "monthly_start_date",
  "monthly_length",
  "monthly_end_date",
]);

export interface ParsedAirbnbUrl {
  domain: AirbnbDomain;
  /** Currency from `?currency=...` if valid, else `null`. */
  currency: string | null;
  /** Locale from `?locale=...` if present, else `null`. */
  locale: string | null;
  /** Location query decoded from path slug or `?query=...`. */
  query: string | null;
  /** Mapped `StaysSearch` `rawParams`. */
  filters: RawFilterParam[];
  /** Normalized search URL. */
  searchUrl: string;
}

/** `price_min` -> `priceMin`, `room_types[]` -> `roomTypes`. */
export function snakeToCamel(key: string): string {
  const base = key.endsWith("[]") ? key.slice(0, -2) : key;
  return base.replace(/_([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

/** `priceMin` -> `price_min`, `roomTypes` -> `room_types`. */
export function camelToSnake(key: string): string {
  return key.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`);
}

/** `Lisbon--Portugal` -> `Lisbon, Portugal`, `New-York--NY--United-States` -> `New York, NY, United States`. */
export function decodeLocationSlug(slug: string): string {
  const decoded = decodeURIComponent(slug);
  return decoded
    .split("--")
    .map((part) => part.replace(/-/g, " ").trim())
    .filter(Boolean)
    .join(", ");
}

/** `Lisbon, Portugal` -> `Lisbon--Portugal`. */
export function encodeLocationSlug(query: string): string {
  return query
    .split(",")
    .map((part) => part.trim().replace(/\s+/g, "-"))
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join("--");
}

export function parseAirbnbSearchUrl(rawUrl: string): ParsedAirbnbUrl {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new InvalidSearchUrlError("`url` must be a valid http(s) URL");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new InvalidSearchUrlError("`url` must use http or https");
  }

  const domain = resolveDomain(url.hostname);
  if (!domain) {
    throw new InvalidSearchUrlError(`unsupported Airbnb domain: ${url.hostname}`);
  }

  // Match `/s/<slug>/homes`, `/s/<slug>/all`, `/s/homes`, or `/s/<slug>`
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments[0] !== "s") {
    throw new InvalidSearchUrlError("`url` must be an Airbnb search URL (path starting with /s/)");
  }

  let slugQuery: string | null = null;
  if (segments.length >= 2 && segments[1] !== "homes" && segments[1] !== "all") {
    slugQuery = decodeLocationSlug(segments[1]!);
  }

  const grouped = new Map<string, string[]>();
  const addFilter = (name: string, value: string) => {
    const existing = grouped.get(name);
    if (existing) {
      if (!existing.includes(value)) existing.push(value);
    } else {
      grouped.set(name, [value]);
    }
  };

  let currency: string | null = null;
  let locale: string | null = null;

  for (const [rawKey, rawValue] of url.searchParams.entries()) {
    const value = rawValue.trim();
    if (!value) continue;

    if (rawKey === "currency") {
      currency = normalizeCurrency(value);
      continue;
    }
    if (rawKey === "locale") {
      locale = value;
      continue;
    }

    const baseKey = rawKey.endsWith("[]") ? rawKey.slice(0, -2) : rawKey;
    if (IGNORED_URL_PARAMS.has(baseKey)) continue;

    const filterName = snakeToCamel(rawKey);
    addFilter(filterName, value);
  }

  if (!grouped.has("query") && slugQuery) {
    addFilter("query", slugQuery);
  }

  const query = grouped.get("query")?.[0] ?? null;
  const hasLocation =
    Boolean(query) ||
    grouped.has("placeId") ||
    (grouped.has("neLat") && grouped.has("neLng") && grouped.has("swLat") && grouped.has("swLng"));

  if (!hasLocation) {
    throw new InvalidSearchUrlError("Airbnb search URL must include a location slug, `query`, `place_id`, or bounding box");
  }

  const filters: RawFilterParam[] = [...grouped.entries()].map(([filterName, filterValues]) => ({
    filterName,
    filterValues,
  }));

  return {
    domain,
    currency,
    locale,
    query,
    filters,
    searchUrl: url.toString(),
  };
}

/** Builds a web-clickable Airbnb search URL for a set of `rawParams`. */
export function buildAirbnbSearchUrl(
  domain: AirbnbDomain,
  filters: RawFilterParam[],
  options: { currency?: string; locale?: string } = {},
): string {
  const queryFilter = filters.find((f) => f.filterName === "query")?.filterValues[0];
  const path = queryFilter ? `/s/${encodeLocationSlug(queryFilter)}/homes` : "/s/homes";
  const params = new URLSearchParams();

  for (const filter of filters) {
    if (filter.filterName === "query" && queryFilter) continue;
    const snake = camelToSnake(filter.filterName);
    if (filter.filterValues.length > 1 || filter.filterName === "amenities" || filter.filterName === "roomTypes") {
      for (const value of filter.filterValues) params.append(`${snake}[]`, value);
    } else if (filter.filterValues[0] !== undefined) {
      params.set(snake, filter.filterValues[0]);
    }
  }

  if (options.currency) params.set("currency", options.currency);
  if (options.locale) params.set("locale", options.locale);

  const qs = params.toString();
  return `https://${domain.wwwHost}${path}${qs ? `?${qs}` : ""}`;
}
