/**
 * Airbnb listing detail queries (`StaysPdpSections` and `StaysPDPSeoStructuredDataQuery`).
 * Keeps responses compact (~15-22 KB for PDP sections, ~1 KB for SEO structured data) by
 * disabling `include*` flags and requesting only needed `sectionIds`.
 */
import type { AirbnbDomain } from "../config/domains";
import { PersistedQueryExpiredError, UpstreamError } from "../errors";
import type { HttpProxyPool } from "../http/proxy-pool";
import type { AirbnbBootstrap } from "./bootstrap";

const DEFAULT_SECTION_IDS = [
  "TITLE_DEFAULT",
  "DESCRIPTION_DEFAULT",
  "AMENITIES_DEFAULT",
  "LOCATION_DEFAULT",
  "REVIEWS_DEFAULT",
  "POLICIES_DEFAULT",
  "MEET_YOUR_HOST",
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

  const variables = {
    id: encodeStayListingId(options.listingId),
    demandStayListingId: encodeDemandStayListingId(options.listingId),
    pdpSectionsRequest: {
      adults: String(options.adults ?? 1),
      bypassTargetings: false,
      categoryTag: null,
      causeId: null,
      checkIn: options.checkIn ?? null,
      checkOut: options.checkOut ?? null,
      children: null,
      disasterId: null,
      discountedGuestFeeVersion: null,
      displayExtensions: null,
      federatedSearchId: null,
      forceBoostPriorityMessageType: null,
      infants: null,
      interactionType: null,
      layouts: ["SIDEBAR", "SINGLE_COLUMN"],
      pets: 0,
      pdpTypeOverride: null,
      photoId: null,
      preview: false,
      previousStateCheckIn: null,
      previousStateCheckOut: null,
      priceDropSource: null,
      privateBooking: false,
      promotionUuid: null,
      relaxedAmenityIds: null,
      searchId: null,
      selectedCancellationPolicyId: null,
      selectedRatePlanId: null,
      splitStays: null,
      staysBookingMigrationEnabled: false,
      translateUgc: null,
      useNewSectionWrapperApi: false,
      sectionIds: options.sectionIds ?? DEFAULT_SECTION_IDS,
    },
    includePricePreview: false,
    includeAvailability: false,
    includeReviews: false,
    includeHostProfile: false,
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
  if (json.errors?.some((e) => (e.message ?? "").toLowerCase().includes("persisted_query_not_found") || e.extensions?.code === "PERSISTED_QUERY_NOT_FOUND")) {
    throw new PersistedQueryExpiredError("StaysPdpSections persisted query hash expired");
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
  if (json.errors?.some((e) => (e.message ?? "").toLowerCase().includes("persisted_query_not_found") || e.extensions?.code === "PERSISTED_QUERY_NOT_FOUND")) {
    throw new PersistedQueryExpiredError("StaysPDPSeoStructuredDataQuery persisted query hash expired");
  }
  return json.data ?? null;
}
