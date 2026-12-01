/**
 * Airbnb listing detail queries (`StaysPdpSections` and `StaysPDPSeoStructuredDataQuery`).
 * Uses Airbnb's live variable schema with all 9 `include*` flags disabled and targeted `sectionIds`
 * so responses stay compact while returning full amenities, host/co-host details, and things to know.
 */
import type { AirbnbDomain } from "../config/domains";
import { PersistedQueryExpiredError, UpstreamError } from "../errors";
import type { HttpProxyPool } from "../http/proxy-pool";
import type { AirbnbBootstrap } from "./bootstrap";

const DEFAULT_SECTION_IDS = [
  "TITLE_DEFAULT",
  "DESCRIPTION_DEFAULT",
  "HIGHLIGHTS_DEFAULT",
  "AMENITIES_DEFAULT",
  "SLEEPING_ARRANGEMENT_WITH_IMAGES",
  "MEET_YOUR_HOST",
  "POLICIES_DEFAULT",
  "LOCATION_DEFAULT",
  "REVIEWS_DEFAULT",
];

export interface ListingDetailsOptions {
  listingId: string;
  domain: AirbnbDomain;
  locale: string;
  currency: string;
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  sectionIds?: string[];
}

export function encodeStayListingId(listingId: string): string {
  return Buffer.from(`StayListing:${listingId}`, "utf8").toString("base64");
}

export function encodeDemandStayListingId(listingId: string): string {
  return Buffer.from(`DemandStayListing:${listingId}`, "utf8").toString("base64");
}

export function decodeListingId(encoded: string): string | null {
  try {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const match = /^(?:DemandStayListing|StayListing):(\d+)$/.exec(decoded);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export async function fetchListingSections(
  http: HttpProxyPool,
  bootstrap: AirbnbBootstrap,
  options: ListingDetailsOptions,
): Promise<unknown> {
  try {
    return await executeListingSections(http, bootstrap, options);
  } catch (error) {
    if (error instanceof PersistedQueryExpiredError) {
      await bootstrap.refresh();
      return executeListingSections(http, bootstrap, options);
    }
    throw error;
  }
}

async function executeListingSections(
  http: HttpProxyPool,
  bootstrap: AirbnbBootstrap,
  options: ListingDetailsOptions,
): Promise<unknown> {
  const state = await bootstrap.ensureReady();
  const hash = state.hashes.StaysPdpSections;
  if (!hash) throw new UpstreamError("StaysPdpSections hash unavailable");

  const impressionId = `p3_${Math.floor(Date.now() / 1000)}_${crypto.randomUUID().slice(0, 8)}`;

  const variables = {
    amenityIds: null,
    categoryTag: null,
    causeId: null,
    dateRange: null,
    demandStayListingId: encodeDemandStayListingId(options.listingId),
    federatedSearchId: null,
    federatedSearchSessionId: null,
    guestCounts: null,
    id: encodeStayListingId(options.listingId),
    includeGpBookItFragment: false,
    includeGpPropertyAvailableRoomsFragment: false,
    includePdpLayoutPipelineInputs: false,
    includePdpMigrationBookItCalendarSheetFragment: false,
    includePdpMigrationBookItFloatingFooterFragment: false,
    includePdpMigrationBookItNavFragment: false,
    includePdpMigrationBookItSidebarFragment: false,
    includePdpMigrationPropertyAvailableRoomsFragment: false,
    includePdpOffers: false,
    numberOfChildren: null,
    numberOfInfants: null,
    numberOfPets: null,
    p3ImpressionId: impressionId,
    pdpSectionsRequest: {
      adults: String(options.adults ?? 1),
      amenityFilters: null,
      bypassTargetings: false,
      categoryTag: null,
      causeId: null,
      checkIn: options.checkIn ?? null,
      checkOut: options.checkOut ?? null,
      children: null,
      directBookingParams: null,
      disasterId: null,
      discountedGuestFeeVersion: null,
      federatedSearchId: null,
      forceBoostPriorityMessageType: null,
      guestAges: null,
      hostPreview: false,
      infants: null,
      interactionType: null,
      layouts: ["SIDEBAR", "SINGLE_COLUMN"],
      logPricingViewEvent: false,
      p3ImpressionId: impressionId,
      partner: null,
      partnerProgram: null,
      pdpTypeOverride: null,
      pets: 0,
      photoId: null,
      preview: false,
      previousStateCheckIn: null,
      previousStateCheckOut: null,
      priceDropSource: null,
      privateBooking: false,
      promotionUuid: null,
      relaxedAmenityIds: null,
      searchId: null,
      sectionIds: options.sectionIds ?? DEFAULT_SECTION_IDS,
      selectedBookableOptionId: null,
      selectedCancellationPolicyId: null,
      selectedRatePlanId: null,
      splitStays: null,
      staysBookingMigrationEnabled: false,
      targetPromotion: null,
      translateUgc: null,
      useNewSectionWrapperApi: false,
    },
    photoId: null,
    targetPromotion: null,
  };

  const extensions = {
    persistedQuery: { version: 1, sha256Hash: hash },
  };

  const params = new URLSearchParams({
    operationName: "StaysPdpSections",
    locale: options.locale,
    currency: options.currency,
    variables: JSON.stringify(variables),
    extensions: JSON.stringify(extensions),
  });

  const url = `https://${options.domain.wwwHost}/api/v3/StaysPdpSections/${hash}?${params.toString()}`;
  const res = await http.fetch(url, {
    headers: {
      accept: "application/json",
      "x-airbnb-api-key": state.apiKey,
    },
  });
  if (!res.ok) throw new UpstreamError(`StaysPdpSections returned HTTP ${res.status}`);

  const json = (await res.json()) as {
    errors?: Array<{ message?: string; extensions?: { code?: string } }>;
    data?: unknown;
  };
  if (
    json.errors?.some(
      (e) =>
        (e.message ?? "").toLowerCase().includes("persisted_query_not_found") ||
        e.extensions?.code === "PERSISTED_QUERY_NOT_FOUND",
    )
  ) {
    throw new PersistedQueryExpiredError("StaysPdpSections persisted query hash expired");
  }
  if (json.errors?.length && !json.data) {
    throw new UpstreamError(`StaysPdpSections GraphQL error: ${json.errors[0]?.message ?? "unknown"}`);
  }
  return json.data ?? null;
}

export async function fetchListingSeo(
  http: HttpProxyPool,
  bootstrap: AirbnbBootstrap,
  options: Pick<ListingDetailsOptions, "listingId" | "domain" | "locale" | "currency">,
): Promise<unknown> {
  try {
    return await executeListingSeo(http, bootstrap, options);
  } catch (error) {
    if (error instanceof PersistedQueryExpiredError) {
      await bootstrap.refresh();
      return executeListingSeo(http, bootstrap, options);
    }
    throw error;
  }
}

async function executeListingSeo(
  http: HttpProxyPool,
  bootstrap: AirbnbBootstrap,
  options: Pick<ListingDetailsOptions, "listingId" | "domain" | "locale" | "currency">,
): Promise<unknown> {
  const state = await bootstrap.ensureReady();
  const hash = state.hashes.StaysPDPSeoStructuredDataQuery;
  if (!hash) throw new UpstreamError("StaysPDPSeoStructuredDataQuery hash unavailable");

  const params = new URLSearchParams({
    operationName: "StaysPDPSeoStructuredDataQuery",
    locale: options.locale,
    currency: options.currency,
    variables: JSON.stringify({ id: encodeDemandStayListingId(options.listingId) }),
    extensions: JSON.stringify({ persistedQuery: { version: 1, sha256Hash: hash } }),
  });

  const url = `https://${options.domain.wwwHost}/api/v3/StaysPDPSeoStructuredDataQuery/${hash}?${params.toString()}`;
  const res = await http.fetch(url, {
    headers: {
      accept: "application/json",
      "x-airbnb-api-key": state.apiKey,
    },
  });
  if (!res.ok) throw new UpstreamError(`StaysPDPSeoStructuredDataQuery returned HTTP ${res.status}`);

  const json = (await res.json()) as {
    errors?: Array<{ message?: string; extensions?: { code?: string } }>;
    data?: unknown;
  };
  if (
    json.errors?.some(
      (e) =>
        (e.message ?? "").toLowerCase().includes("persisted_query_not_found") ||
        e.extensions?.code === "PERSISTED_QUERY_NOT_FOUND",
    )
  ) {
    throw new PersistedQueryExpiredError("StaysPDPSeoStructuredDataQuery persisted query hash expired");
  }
  return json.data ?? null;
}
