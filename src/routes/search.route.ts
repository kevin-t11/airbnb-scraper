/**
 * `POST /search`: search Airbnb stays from structured fields with full filter support
 * (rooms/beds/baths, price range, room types, property types, amenities, accessibility,
 * booking options, top-tier stays, location tags, host languages, neighborhoods, and raw filters)
 * plus optional `includeDetails: true` for full PDP details (amenities, host/co-hosts, things to know).
 */
import type { RawFilterParam } from "../airbnb/search-api";
import {
  AMENITY_IDS,
  resolveAccessibility,
  resolveAmenity,
  resolveHostLanguage,
  resolveLocationTag,
  resolvePropertyType,
  resolveRoomType,
} from "../config/filters";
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

    const options = parseListOptions(input, {
      domain: context.config.defaultDomain,
      currency: context.config.defaultCurrency,
      locale: context.config.defaultLocale,
    });

    const filterMap = new Map<string, string[]>();
    const addValue = (filterName: string, value: string) => {
      const existing = filterMap.get(filterName);
      if (existing) {
        if (!existing.includes(value)) existing.push(value);
      } else {
        filterMap.set(filterName, [value]);
      }
    };
    const setSingle = (filterName: string, value: string | number | null | undefined) => {
      if (value === null || value === undefined || value === "") return;
      filterMap.set(filterName, [String(value)]);
    };

    if (query) setSingle("query", query);
    if (placeId) setSingle("placeId", placeId);
    if (bounds) {
      setSingle("neLat", bounds.neLat);
      setSingle("neLng", bounds.neLng);
      setSingle("swLat", bounds.swLat);
      setSingle("swLng", bounds.swLng);
      setSingle("searchByMap", "true");
    }
    if (checkin && checkout) {
      setSingle("checkin", checkin);
      setSingle("checkout", checkout);
    }
    if (adults !== null) setSingle("adults", adults);
    if (children !== null) setSingle("children", children);
    if (infants !== null) setSingle("infants", infants);
    if (pets !== null) setSingle("pets", pets);
    else if (input.allowsPets === true) setSingle("pets", 1);

    if (priceMin !== null) setSingle("priceMin", priceMin);
    if (priceMax !== null) setSingle("priceMax", priceMax);
    if (!isBlank(input.priceFilterType)) {
      const pft = String(input.priceFilterType).trim().toLowerCase();
      if (pft === "nightly" || pft === "0") setSingle("priceFilterInputType", "0");
      else if (pft === "total" || pft === "2") setSingle("priceFilterInputType", "2");
      else throw new InvalidRequestError("`priceFilterType` must be `nightly` or `total`");
    }

    if (minBedrooms !== null) setSingle("minBedrooms", minBedrooms);
    if (minBeds !== null) setSingle("minBeds", minBeds);
    if (minBathrooms !== null) setSingle("minBathrooms", minBathrooms);
    if (input.privateBathroom === true) setSingle("bathroomPrivacy", "ENSUITE");

    // Room types (names or Airbnb strings)
    for (const raw of parseStringArray(input, "roomTypes")) {
      const resolved = resolveRoomType(raw);
      if (!resolved) {
        throw new InvalidRequestError(
          `unknown roomType ${JSON.stringify(raw)}; use entire_home, private_room, hotel_room, or shared_room`,
        );
      }
      addValue("roomTypes", resolved);
    }

    // Property types (house, apartment, guesthouse, hotel, or numeric IDs)
    for (const raw of parseStringArray(input, "propertyTypes")) {
      const resolved = resolvePropertyType(raw);
      if (!resolved) {
        throw new InvalidRequestError(
          `unknown propertyType ${JSON.stringify(raw)}; use house, apartment, guesthouse, hotel, or a numeric ID (see GET /filters)`,
        );
      }
      addValue(resolved.filterName, resolved.value);
    }

    // Amenities (names like "wifi", "pool", "ac" or numeric IDs)
    for (const raw of parseStringArray(input, "amenities")) {
      const resolved = resolveAmenity(raw);
      if (!resolved) {
        throw new InvalidRequestError(`unknown amenity ${JSON.stringify(raw)}; see GET /filters for supported names and IDs`);
      }
      addValue("amenities", resolved);
    }

    // Accessibility features (names or numeric IDs -> Airbnb amenities[])
    for (const raw of parseStringArray(input, "accessibility")) {
      const resolved = resolveAccessibility(raw);
      if (!resolved) {
        throw new InvalidRequestError(`unknown accessibility feature ${JSON.stringify(raw)}; see GET /filters`);
      }
      addValue("amenities", resolved);
    }

    // Booking options & top-tier stays
    if (input.instantBook === true || input.ib === true) setSingle("ib", "true");
    if (input.selfCheckIn === true) addValue("amenities", AMENITY_IDS.self_check_in!);
    if (input.freeCancellation === true) setSingle("flexibleCancellation", "true");
    if (input.superhost === true) setSingle("superhost", "true");
    if (input.guestFavorite === true) setSingle("guestFavorite", "true");
    if (input.luxe === true) addValue("tierIds", "2");

    // Location tags (beachfront, waterfront, or Tag:...)
    if (input.beachfront === true) addValue("kgAndTags", "Tag:789");
    if (input.waterfront === true) addValue("kgAndTags", "Tag:686");
    for (const raw of parseStringArray(input, "tags")) {
      const resolved = resolveLocationTag(raw);
      if (!resolved) throw new InvalidRequestError(`unknown tag ${JSON.stringify(raw)}; use beachfront, waterfront, or Tag:<id>`);
      addValue("kgAndTags", resolved);
    }

    // Host languages (ISO code like "en", "hi" or name like "English", "Hindi")
    for (const raw of parseStringArray(input, "hostLanguages")) {
      const resolved = resolveHostLanguage(raw);
      if (!resolved) throw new InvalidRequestError(`unknown hostLanguage ${JSON.stringify(raw)}; use ISO code (e.g. en, hi) or name`);
      addValue("hostLanguages", resolved);
    }

    // Neighborhood IDs
    for (const raw of parseStringArray(input, "neighborhoodIds")) {
      addValue("neighborhoodIds", raw);
    }

    // Arbitrary raw Airbnb filters (`filters: { category_tag: "Tag:8678" }`)
    if (input.filters && typeof input.filters === "object" && !Array.isArray(input.filters)) {
      for (const [rawKey, rawVal] of Object.entries(input.filters as Record<string, unknown>)) {
        const filterName = snakeToCamel(rawKey);
        if (Array.isArray(rawVal)) {
          for (const v of rawVal) {
            const s = String(v).trim();
            if (s) addValue(filterName, s);
          }
        } else if (!isBlank(rawVal)) {
          addValue(filterName, String(rawVal));
        }
      }
    }

    const filters: RawFilterParam[] = [...filterMap.entries()].map(([filterName, filterValues]) => ({
      filterName,
      filterValues,
    }));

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
        includeDetails: options.includeDetails,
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
    logFields: ["query", "placeId", "checkin", "checkout", "adults", "domain", "currency", "sort", "max", "offset", "includeDetails"],
    parse: createParser(context),
    describe: describeFieldsInput,
  });
