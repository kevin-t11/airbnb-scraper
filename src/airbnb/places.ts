/**
 * Airbnb location autocomplete (`GET /api/v2/autocompletes-personalized`).
 * Returns `placeId`, query text, country code, and bounding box.
 */
import type { AirbnbDomain } from "../config/domains";
import { UpstreamError } from "../errors";
import type { HttpProxyPool } from "../http/proxy-pool";
import type { AirbnbBootstrap } from "./bootstrap";

export interface PlaceBoundingBox {
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
}

export interface PlaceSuggestion {
  displayName: string;
  query: string;
  placeId: string | null;
  countryCode: string | null;
  types: string[];
  boundingBox: PlaceBoundingBox | null;
}

export interface SuggestPlacesOptions {
  query: string;
  limit?: number;
  domain: AirbnbDomain;
  locale: string;
  currency: string;
}

interface RawAutocompleteTerm {
  display_name?: string;
  explore_search_params?: {
    place_id?: string;
    query?: string;
  };
  location?: {
    location_name?: string;
    google_place_id?: string;
    country_code?: string;
    countryCode?: string;
    types?: string[];
    bounding_box?: {
      sw_lat?: number;
      sw_lng?: number;
      ne_lat?: number;
      ne_lng?: number;
    };
  };
}

const AUTOCOMPLETE_OPTIONS =
  "should_filter_by_vertical_refinement|hide_nav_results|should_show_stays|simple_search";

export async function suggestPlaces(
  http: HttpProxyPool,
  bootstrap: AirbnbBootstrap,
  options: SuggestPlacesOptions,
): Promise<PlaceSuggestion[]> {
  const state = await bootstrap.ensureReady();
  const language = options.locale.split("-")[0] || "en";
  const params = new URLSearchParams({
    user_input: options.query,
    num_results: String(options.limit ?? 5),
    locale: options.locale,
    language,
    currency: options.currency,
    key: state.apiKey,
    api_version: "1.2.0",
    vertical_refinement: "homes",
    options: AUTOCOMPLETE_OPTIONS,
  });

  const url = `https://${options.domain.wwwHost}/api/v2/autocompletes-personalized?${params.toString()}`;
  const res = await http.fetch(url, {
    headers: {
      accept: "application/json",
      "x-airbnb-api-key": state.apiKey,
    },
  });

  if (!res.ok) {
    throw new UpstreamError(`Airbnb autocomplete returned HTTP ${res.status}`);
  }

  const json = (await res.json()) as { autocomplete_terms?: RawAutocompleteTerm[] };
  const terms = json.autocomplete_terms ?? [];

  return terms
    .filter((term) => term.display_name || term.explore_search_params?.query)
    .map((term): PlaceSuggestion => {
      const box = term.location?.bounding_box;
      const boundingBox =
        box &&
        typeof box.sw_lat === "number" &&
        typeof box.sw_lng === "number" &&
        typeof box.ne_lat === "number" &&
        typeof box.ne_lng === "number"
          ? { swLat: box.sw_lat, swLng: box.sw_lng, neLat: box.ne_lat, neLng: box.ne_lng }
          : null;

      return {
        displayName: term.display_name ?? term.explore_search_params?.query ?? "",
        query: term.explore_search_params?.query ?? term.location?.location_name ?? term.display_name ?? "",
        placeId: term.explore_search_params?.place_id ?? term.location?.google_place_id ?? null,
        countryCode: term.location?.country_code ?? term.location?.countryCode ?? null,
        types: term.location?.types ?? [],
        boundingBox,
      };
    });
}
