/**
 * `POST /search`: search Airbnb stays from structured fields instead of a URL.
 *
 * Example body:
 *   {
 *     "query": "Lisbon, Portugal",
 *     "checkin": "2027-02-10",
 *     "checkout": "2027-02-15",
 *     "adults": 2,
 *     "priceMin": 50,
 *     "priceMax": 250,
 *     "domain": "airbnb.co.uk",
 *     "currency": "GBP",
 *     "max": 40,
 *     "sort": "relevance"
 *   }
 */
import type { RawFilterParam } from "../airbnb/search-api";
import { buildAirbnbSearchUrl, snakeToCamel } from "../parsers/search-url";
import type { RouteContext } from "./route-context";
import {
  createStaySearchRoute,
  describeListOptions,
  InvalidRequestError,
  isBlank,
  parseListOptions,
  summarizeListOptions,
  textOrNull,
  type ParsedSearchRequest,
  type RawSearchInput,
  type SearchRequestSummary,
} from "./url.route";

const DAY_MS = 86_400_000;

function parseDateField(input: RawSearchInput, field: "checkin" | "checkout"): string | null {
  const value = input[field];
  if (isBlank(value)) return null;
  const parsed = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new InvalidRequestError(`\`${field}\` must be a date YYYY-MM-DD`);
  }
  if (Date.parse(`${value}T00:00:00Z`) < Date.now() - DAY_MS) {
    throw new InvalidRequestError(`\`${field}\` is in the past`);
  }
  return value as string;
}

function parseNonNegInt(input: RawSearchInput, field: string, max: number): number | null {
  const value = input[field];
  if (isBlank(value)) return null;
  const num = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(num) || num < 0 || num > max) {
    throw new InvalidRequestError(`\`${field}\` must be an integer 0..${max}`);
  }
  return num;
}

function parseStringArray(input: RawSearchInput, field: string): string[] {
  const value = input[field];
  if (isBlank(value)) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string" || typeof item === "number")) {
    throw new InvalidRequestError(`\`${field}\` must be an array of strings or numbers`);
  }
  return value.map((item) => String(item).trim()).filter(Boolean);
}

function parseBounds(input: RawSearchInput): { neLat: number; neLng: number; swLat: number; swLng: number } | null {
  const value = input.bounds;
  if (isBlank(value)) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidRequestError("`bounds` must be an object with neLat, neLng, swLat, swLng");
  }
  const obj = value as Record<string, unknown>;
  const neLat = Number(obj.neLat);
  const neLng = Number(obj.neLng);
  const swLat = Number(obj.swLat);
  const swLng = Number(obj.swLng);
  if (![neLat, neLng, swLat, swLng].every(Number.isFinite)) {
    throw new InvalidRequestError("`bounds` requires numeric neLat, neLng, swLat, swLng");
  }
  return { neLat, neLng, swLat, swLng };
}

function createParser(context: RouteContext) {
  return (input: RawSearchInput): ParsedSearchRequest => {
    const query = typeof input.query === "string" ? input.query.trim() : "";
    const placeId = typeof input.placeId === "string" ? input.placeId.trim() : "";
    const bounds = parseBounds(input);

    if (!query && !placeId && !bounds) {
      throw new InvalidRequestError("at least one of `query`, `placeId`, or `bounds` is required");
    }

    const checkin = parseDateField(input, "checkin");
    const checkout = parseDateField(input, "checkout");
    if ((checkin && !checkout) || (!checkin && checkout)) {
      throw new InvalidRequestError("`checkin` and `checkout` must be provided together");
    }
    if (checkin && checkout && checkout <= checkin) {
      throw new InvalidRequestError("`checkout` must be after `checkin`");
    }

    const adults = parseNonNegInt(input, "adults", 16);
    const children = parseNonNegInt(input, "children", 16);
    const infants = parseNonNegInt(input, "infants", 5);
    const pets = parseNonNegInt(input, "pets", 5);
    const priceMin = parseNonNegInt(input, "priceMin", 1_000_000);
    const priceMax = parseNonNegInt(input, "priceMax", 1_000_000);
    if (priceMin !== null && priceMax !== null && priceMax < priceMin) {
      throw new InvalidRequestError("`priceMax` must be >= `priceMin`");
    }
    const minBedrooms = parseNonNegInt(input, "minBedrooms", 20);
    const minBeds = parseNonNegInt(input, "minBeds", 50);
    const minBathrooms = parseNonNegInt(input, "minBathrooms", 20);
    const roomTypes = parseStringArray(input, "roomTypes");
    const amenities = parseStringArray(input, "amenities");

    const options = parseListOptions(input, {
      domain: context.config.defaultDomain,
      currency: context.config.defaultCurrency,
      locale: context.config.defaultLocale,
    });

    const filters: RawFilterParam[] = [];
    const push = (filterName: string, value: string | number | boolean | null | undefined) => {
      if (value === null || value === undefined || value === "") return;
      filters.push({ filterName, filterValues: [String(value)] });
    };

    if (query) push("query", query);
    if (placeId) push("placeId", placeId);
    if (bounds) {
      push("neLat", bounds.neLat);
      push("neLng", bounds.neLng);
      push("swLat", bounds.swLat);
      push("swLng", bounds.swLng);
      push("searchByMap", "true");
    }
    if (checkin && checkout) {
      push("checkin", checkin);
      push("checkout", checkout);
    }
    if (adults !== null) push("adults", adults);
    if (children !== null) push("children", children);
    if (infants !== null) push("infants", infants);
    if (pets !== null) push("pets", pets);
    if (priceMin !== null) push("priceMin", priceMin);
    if (priceMax !== null) push("priceMax", priceMax);
    if (minBedrooms !== null) push("minBedrooms", minBedrooms);
    if (minBeds !== null) push("minBeds", minBeds);
    if (minBathrooms !== null) push("minBathrooms", minBathrooms);
    if (roomTypes.length) filters.push({ filterName: "roomTypes", filterValues: roomTypes });
    if (amenities.length) filters.push({ filterName: "amenities", filterValues: amenities });
    if (input.superhost === true) push("superhost", "true");
    if (input.instantBook === true || input.ib === true) push("ib", "true");

    // Forward any additional raw Airbnb filters (`filters: { l2_property_type_ids: ["1"] }`).
    if (input.filters && typeof input.filters === "object" && !Array.isArray(input.filters)) {
      for (const [rawKey, rawVal] of Object.entries(input.filters as Record<string, unknown>)) {
        const filterName = snakeToCamel(rawKey);
        if (Array.isArray(rawVal)) {
          const vals = rawVal.map((v) => String(v).trim()).filter(Boolean);
          if (vals.length) filters.push({ filterName, filterValues: vals });
        } else if (!isBlank(rawVal)) {
          filters.push({ filterName, filterValues: [String(rawVal)] });
        }
      }
    }

    const searchUrl = buildAirbnbSearchUrl(options.domain, filters, {
      currency: options.currency,
      locale: options.locale,
    });

    return {
      request: {
        domain: options.domain,
        currency: options.currency,
        locale: options.locale,
        filters,
        maxItems: options.maxItems,
        offset: options.offset,
        sort: options.sort,
        searchUrl,
      },
      summary: {
        searchUrl,
        query: query || null,
        placeId: placeId || null,
        checkin,
        checkout,
        adults,
        children,
        infants,
        pets,
        ...summarizeListOptions(options),
      },
      outputSlug: query || placeId || "map-search",
    };
  };
}

const describeFieldsInput = (input: RawSearchInput): SearchRequestSummary => ({
  query: textOrNull(input.query),
  placeId: textOrNull(input.placeId),
  checkin: textOrNull(input.checkin),
  checkout: textOrNull(input.checkout),
  adults: typeof input.adults === "number" ? input.adults : null,
  ...describeListOptions(input),
});

export const createSearchRoute = (context: RouteContext) =>
  createStaySearchRoute(context, {
    path: "/search",
    logFields: ["query", "placeId", "checkin", "checkout", "adults", "domain", "currency", "sort", "max", "offset"],
    parse: createParser(context),
    describe: describeFieldsInput,
  });
