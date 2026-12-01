/**
 * High-level Airbnb search service: paginates `StaysSearch` (`itemsPerGrid=40`), deduplicates listings,
 * normalizes prices/ratings per locale, sorts if requested, and delegates autocomplete to `places.ts`.
 */
import type { AirbnbBootstrap } from "../airbnb/bootstrap";
import { suggestPlaces, type PlaceSuggestion } from "../airbnb/places";
import { encodeCursor, fetchStaysSearchPage, type RawFilterParam } from "../airbnb/search-api";
import type { AppConfig } from "../config/app-config";
import type { AirbnbDomain } from "../config/domains";
import type { HttpProxyPool } from "../http/proxy-pool";
import { normalizeListing } from "../parsers/listing-normalizer";
import { buildAirbnbSearchUrl } from "../parsers/search-url";
import type { Listing, SortOrder } from "../types/listing";
import { formatDuration, type Logger } from "../utils/logger";

export interface StaySearchRequest {
  domain: AirbnbDomain;
  currency: string;
  locale: string;
  filters: RawFilterParam[];
  maxItems: number;
  sort: SortOrder;
  /** Optional starting offset (default `0`; offsets 270 and 540+ also work on Airbnb). */
  offset?: number;
  /** Original URL when invoked via `/url`; built from filters for `/search`. */
  searchUrl?: string;
}

export interface StaySearchResult {
  complete: boolean;
  pagesFetched: number;
  counts: { total: number; failed: number; returned: number };
  heading: string | null;
  canonicalLocation: string | null;
  pricingDisclaimer: string | null;
  searchUrl: string;
  listings: Listing[];
}

export interface StaySearch {
  search(request: StaySearchRequest, log: Logger): Promise<StaySearchResult>;
  suggestPlaces(query: string, options: { limit?: number; domain: AirbnbDomain; locale: string; currency: string }): Promise<PlaceSuggestion[]>;
}

const MAX_PAGES_HARD_CAP = 20;

export class StaySearchService implements StaySearch {
  constructor(
    private readonly http: HttpProxyPool,
    private readonly bootstrap: AirbnbBootstrap,
    private readonly config: AppConfig,
  ) {}

  async search(request: StaySearchRequest, log: Logger): Promise<StaySearchResult> {
    const itemsPerPage = Math.min(this.config.itemsPerPage, Math.max(18, request.maxItems));
    const startOffset = request.offset ?? 0;

    const seenIds = new Set<string>();
    const collected: Listing[] = [];
    let failedCount = 0;
    let pagesFetched = 0;
    let complete = false;
    let heading: string | null = null;
    let canonicalLocation: string | null = null;
    let pricingDisclaimer: string | null = null;
    let knownCursors: string[] = [];

    for (let page = 0; page < MAX_PAGES_HARD_CAP && collected.length < request.maxItems; page++) {
      const offset = startOffset + page * itemsPerPage;
      const cursor =
        offset === 0
          ? undefined
          : knownCursors[page] ?? encodeCursor(offset);

      const pageStartedAt = performance.now();
      const response = await fetchStaysSearchPage(this.http, this.bootstrap, {
        domain: request.domain,
        locale: request.locale,
        currency: request.currency,
        filters: request.filters,
        itemsPerGrid: itemsPerPage,
        itemsOffset: offset,
        cursor,
      });
      pagesFetched++;

      if (page === 0) {
        heading = response.heading;
        canonicalLocation = response.canonicalLocation;
        pricingDisclaimer = response.pricingDisclaimer;
        if (startOffset === 0 && response.pageCursors.length > 0) {
          knownCursors = response.pageCursors;
        }
      }

      let addedThisPage = 0;
      for (const rawItem of response.rawResults) {
        const listing = normalizeListing(rawItem, {
          domain: request.domain,
          currency: request.currency,
          locale: request.locale,
        });
        if (!listing) {
          failedCount++;
          continue;
        }
        if (seenIds.has(listing.id)) continue;
        seenIds.add(listing.id);
        collected.push(listing);
        addedThisPage++;
      }

      log.info(
        `page ${page + 1} (offset ${offset}) · ${addedThisPage} new (${collected.length} total) · ${formatDuration(performance.now() - pageStartedAt)}`,
      );

      // Stop if Airbnb returned an empty page or fewer items than a full page with no new listings.
      if (response.rawResults.length === 0 || addedThisPage === 0) {
        complete = true;
        break;
      }
      if (response.rawResults.length < itemsPerPage) {
        complete = true;
        break;
      }
    }

    if (collected.length >= request.maxItems) {
      complete = true;
    }

    const sorted = sortListings(collected, request.sort);
    const returned = sorted.slice(0, request.maxItems);

    return {
      complete,
      pagesFetched,
      counts: {
        total: collected.length,
        failed: failedCount,
        returned: returned.length,
      },
      heading,
      canonicalLocation,
      pricingDisclaimer,
      searchUrl:
        request.searchUrl ??
        buildAirbnbSearchUrl(request.domain, request.filters, {
          currency: request.currency,
          locale: request.locale,
        }),
      listings: returned,
    };
  }

  async suggestPlaces(
    query: string,
    options: { limit?: number; domain: AirbnbDomain; locale: string; currency: string },
  ): Promise<PlaceSuggestion[]> {
    return suggestPlaces(this.http, this.bootstrap, { query, ...options });
  }
}

function sortListings(listings: Listing[], sort: SortOrder): Listing[] {
  if (sort === "relevance") return listings;
  const copy = [...listings];
  if (sort === "price_asc") {
    return copy.sort((a, b) => (a.price.amount ?? Infinity) - (b.price.amount ?? Infinity));
  }
  if (sort === "price_desc") {
    return copy.sort((a, b) => (b.price.amount ?? -Infinity) - (a.price.amount ?? -Infinity));
  }
  if (sort === "rating_desc") {
    return copy.sort(
      (a, b) =>
        (b.rating.average ?? -1) - (a.rating.average ?? -1) ||
        (b.rating.reviewCount ?? -1) - (a.rating.reviewCount ?? -1),
    );
  }
  return copy;
}
