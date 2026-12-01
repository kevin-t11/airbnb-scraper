/**
 * High-level Airbnb search service:
 * - Fetches page 1, then paginates remaining pages in parallel across proxy slots (`itemsPerGrid=40`)
 * - Deduplicates listings, normalizes prices/ratings per locale, sorts if requested
 * - Optionally enriches returned listings with full PDP details (`includeDetails: true`)
 * - Exposes `getListingDetails` (`GET /listing/:id`) and `suggestPlaces` (`GET /places`)
 */
import type { AirbnbBootstrap } from "../airbnb/bootstrap";
import { fetchListingSections, type ListingDetailsOptions } from "../airbnb/listing-details";
import { suggestPlaces, type PlaceSuggestion } from "../airbnb/places";
import { encodeCursor, fetchStaysSearchPage, type RawFilterParam, type StaysSearchPageResponse } from "../airbnb/search-api";
import type { AppConfig } from "../config/app-config";
import type { AirbnbDomain } from "../config/domains";
import type { HttpProxyPool } from "../http/proxy-pool";
import { normalizeListingDetails } from "../parsers/listing-details-normalizer";
import { normalizeListing } from "../parsers/listing-normalizer";
import { buildAirbnbSearchUrl } from "../parsers/search-url";
import type { Listing, ListingFullDetails, SortOrder } from "../types/listing";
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
  /** When `true`, fetches `StaysPdpSections` for each returned listing (full amenities, host/co-hosts, things to know). */
  includeDetails?: boolean;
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
  getListingDetails(options: ListingDetailsOptions): Promise<ListingFullDetails | null>;
  suggestPlaces(
    query: string,
    options: { limit?: number; domain: AirbnbDomain; locale: string; currency: string },
  ): Promise<PlaceSuggestion[]>;
}

const MAX_PAGES_HARD_CAP = 20;
const PAGE_FETCH_CONCURRENCY = 4;
const DETAILS_FETCH_CONCURRENCY = 8;

async function mapConcurrent<T, R>(items: T[], concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      results[idx] = await fn(items[idx]!, idx);
    }
  });

  await Promise.all(workers);
  return results;
}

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

    const ingestPage = (response: StaysSearchPageResponse): number => {
      let added = 0;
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
        added++;
      }
      return added;
    };

    // Fetch page 1 first to get metadata, cursors, and confirm there are more results.
    const page1Start = performance.now();
    const firstPage = await fetchStaysSearchPage(this.http, this.bootstrap, {
      domain: request.domain,
      locale: request.locale,
      currency: request.currency,
      filters: request.filters,
      itemsPerGrid: itemsPerPage,
      itemsOffset: startOffset,
      cursor: startOffset > 0 ? encodeCursor(startOffset) : undefined,
    });
    pagesFetched++;

    const firstAdded = ingestPage(firstPage);
    log.info(
      `page 1 (offset ${startOffset}) · ${firstAdded} new (${collected.length} total) · ${formatDuration(performance.now() - page1Start)}`,
    );

    const knownCursors = startOffset === 0 ? firstPage.pageCursors : [];

    if (firstPage.rawResults.length < itemsPerPage || firstAdded === 0 || collected.length >= request.maxItems) {
      complete = true;
    } else {
      // Fetch remaining needed pages in parallel batches (estimate pages with slight buffer for dedup).
      let nextPageIndex = 1;
      while (collected.length < request.maxItems && nextPageIndex < MAX_PAGES_HARD_CAP) {
        const remainingNeeded = request.maxItems - collected.length;
        const estimatedPages = Math.min(
          PAGE_FETCH_CONCURRENCY,
          MAX_PAGES_HARD_CAP - nextPageIndex,
          Math.max(1, Math.ceil(remainingNeeded / Math.max(1, Math.min(itemsPerPage, firstAdded)))),
        );
        const batchIndices = Array.from({ length: estimatedPages }, (_, i) => nextPageIndex + i);
        nextPageIndex += estimatedPages;

        const batchStart = performance.now();
        const batchResponses = await mapConcurrent(batchIndices, PAGE_FETCH_CONCURRENCY, async (pageIdx) => {
          const offset = startOffset + pageIdx * itemsPerPage;
          const cursor = knownCursors[pageIdx] ?? encodeCursor(offset);
          const response = await fetchStaysSearchPage(this.http, this.bootstrap, {
            domain: request.domain,
            locale: request.locale,
            currency: request.currency,
            filters: request.filters,
            itemsPerGrid: itemsPerPage,
            itemsOffset: offset,
            cursor,
          });
          return { pageIdx, offset, response };
        });

        pagesFetched += batchResponses.length;
        let batchAdded = 0;
        let sawShortOrEmpty = false;
        for (const { response } of batchResponses) {
          const added = ingestPage(response);
          batchAdded += added;
          if (response.rawResults.length < itemsPerPage || added === 0) {
            sawShortOrEmpty = true;
          }
        }
        log.info(
          `pages ${batchIndices[0]! + 1}..${batchIndices[batchIndices.length - 1]! + 1} (parallel) · ${batchAdded} new (${collected.length} total) · ${formatDuration(performance.now() - batchStart)}`,
        );

        if (sawShortOrEmpty || batchAdded === 0) {
          complete = true;
          break;
        }
      }
    }

    if (collected.length >= request.maxItems) {
      complete = true;
    }

    const sorted = sortListings(collected, request.sort);
    const returned = sorted.slice(0, request.maxItems);

    if (request.includeDetails && returned.length > 0) {
      const checkin = request.filters.find((f) => f.filterName === "checkin")?.filterValues[0];
      const checkout = request.filters.find((f) => f.filterName === "checkout")?.filterValues[0];
      const adultsStr = request.filters.find((f) => f.filterName === "adults")?.filterValues[0];
      const adults = adultsStr ? Number.parseInt(adultsStr, 10) : undefined;

      const detailsStart = performance.now();
      let enriched = 0;
      await mapConcurrent(returned, DETAILS_FETCH_CONCURRENCY, async (listing) => {
        try {
          listing.fullDetails = await this.getListingDetails({
            listingId: listing.id,
            domain: request.domain,
            locale: request.locale,
            currency: request.currency,
            checkIn: checkin,
            checkOut: checkout,
            adults: Number.isFinite(adults) ? adults : undefined,
          });
          if (listing.fullDetails) enriched++;
        } catch {
          listing.fullDetails = null;
        }
      });
      log.info(`details enriched ${enriched}/${returned.length} listings · ${formatDuration(performance.now() - detailsStart)}`);
    }

    return {
      complete,
      pagesFetched,
      counts: {
        total: collected.length,
        failed: failedCount,
        returned: returned.length,
      },
      heading: firstPage.heading,
      canonicalLocation: firstPage.canonicalLocation,
      pricingDisclaimer: firstPage.pricingDisclaimer,
      searchUrl:
        request.searchUrl ??
        buildAirbnbSearchUrl(request.domain, request.filters, {
          currency: request.currency,
          locale: request.locale,
        }),
      listings: returned,
    };
  }

  async getListingDetails(options: ListingDetailsOptions): Promise<ListingFullDetails | null> {
    const rawData = await fetchListingSections(this.http, this.bootstrap, options);
    return normalizeListingDetails(rawData, { listingId: options.listingId, domain: options.domain });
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
