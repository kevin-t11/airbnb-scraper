/**
 * Airbnb `StaysSearch` GraphQL persisted-query client.
 * Sends filters in both `staysSearchRequest.rawParams` and `staysMapSearchRequestV2.rawParams`,
 * forces gzip compression, supports cursor pagination (`itemsPerGrid=40`), and auto-refreshes
 * persisted query hashes on `persisted_query_not_found`.
 */
import type { AirbnbDomain } from "../config/domains";
import { PersistedQueryExpiredError, UpstreamError } from "../errors";
import type { HttpProxyPool } from "../http/proxy-pool";
import type { AirbnbBootstrap } from "./bootstrap";

export interface RawFilterParam {
  filterName: string;
  filterValues: string[];
}

export interface StaysSearchPageOptions {
  domain: AirbnbDomain;
  locale: string;
  currency: string;
  /** Search filters (applied to both `staysSearchRequest` and `staysMapSearchRequestV2`). */
  filters: RawFilterParam[];
  itemsPerGrid: number;
  /** Zero-based listing offset for cursor pagination (`0`, `40`, `80`, ...). */
  itemsOffset?: number;
  /** Explicit cursor override returned by Airbnb's `paginationInfo.pageCursors`. */
  cursor?: string;
}

export interface StaysSearchPageResponse {
  rawResults: unknown[];
  pageCursors: string[];
  heading: string | null;
  canonicalLocation: string | null;
  pricingDisclaimer: string | null;
}

export function encodeCursor(itemsOffset: number): string {
  return Buffer.from(
    JSON.stringify({ section_offset: 0, items_offset: itemsOffset, version: 1 }),
    "utf8",
  ).toString("base64");
}

export function decodeCursor(cursor: string): { section_offset: number; items_offset: number; version: number } | null {
  try {
    return JSON.parse(Buffer.from(cursor, "base64").toString("utf8")) as {
      section_offset: number;
      items_offset: number;
      version: number;
    };
  } catch {
    return null;
  }
}

export async function fetchStaysSearchPage(
  http: HttpProxyPool,
  bootstrap: AirbnbBootstrap,
  options: StaysSearchPageOptions,
): Promise<StaysSearchPageResponse> {
  try {
    return await executeSearchPage(http, bootstrap, options);
  } catch (error) {
    if (error instanceof PersistedQueryExpiredError) {
      await bootstrap.refresh();
      return executeSearchPage(http, bootstrap, options);
    }
    throw error;
  }
}

async function executeSearchPage(
  http: HttpProxyPool,
  bootstrap: AirbnbBootstrap,
  options: StaysSearchPageOptions,
): Promise<StaysSearchPageResponse> {
  const state = await bootstrap.ensureReady();
  const hash = state.hashes.StaysSearch;

  const baseParams: RawFilterParam[] = [
    { filterName: "cdnCacheSafe", filterValues: ["false"] },
    { filterName: "refinementPaths", filterValues: ["/homes"] },
    { filterName: "screenSize", filterValues: ["large"] },
    { filterName: "tabId", filterValues: ["home_tab"] },
    { filterName: "version", filterValues: [state.version] },
  ];

  // Caller filters override any base default with the same `filterName`.
  const mergedMap = new Map<string, RawFilterParam>();
  for (const param of baseParams) mergedMap.set(param.filterName, param);
  for (const param of options.filters) {
    if (param.filterValues.length > 0) {
      mergedMap.set(param.filterName, param);
    }
  }
  const sharedParams = [...mergedMap.values()];

  const cursor = options.cursor ?? (options.itemsOffset && options.itemsOffset > 0 ? encodeCursor(options.itemsOffset) : undefined);

  const searchRawParams: RawFilterParam[] = [
    ...sharedParams,
    { filterName: "itemsPerGrid", filterValues: [String(options.itemsPerGrid)] },
  ];
  if (cursor) {
    searchRawParams.push({ filterName: "cursor", filterValues: [cursor] });
  }

  const extensions = {
    persistedQuery: {
      version: 1,
      sha256Hash: hash,
    },
  };

  // Disabling map pin duplication (`metadataOnly: true`, `maxMapItems: 0`) drops ~100 KB of unused JSON,
  // and using GET with `Accept-Encoding: gzip, br` enables Akamai Brotli (~29 KB wire vs ~107 KB POST gzip).
  const variables = {
    staysSearchRequest: {
      maxMapItems: 0,
      metadataOnly: false,
      rawParams: searchRawParams,
      requestedPageType: "STAYS_SEARCH",
      treatmentFlags: [] as string[],
    },
    staysMapSearchRequestV2: {
      metadataOnly: true,
      rawParams: [] as RawFilterParam[],
      requestedPageType: "STAYS_SEARCH",
      treatmentFlags: [] as string[],
    },
  };

  const baseUrl = `https://${options.domain.wwwHost}/api/v3/StaysSearch/${hash}`;
  const getParams = new URLSearchParams({
    operationName: "StaysSearch",
    locale: options.locale,
    currency: options.currency,
    variables: JSON.stringify(variables),
    extensions: JSON.stringify(extensions),
  });
  const getUrl = `${baseUrl}?${getParams.toString()}`;

  const res =
    getUrl.length <= 6000
      ? await http.fetch(getUrl, {
          method: "GET",
          headers: {
            accept: "application/json",
            "x-airbnb-api-key": state.apiKey,
          },
        })
      : await http.fetch(
          `${baseUrl}?operationName=StaysSearch&locale=${encodeURIComponent(options.locale)}&currency=${encodeURIComponent(options.currency)}`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              accept: "application/json",
              "x-airbnb-api-key": state.apiKey,
            },
            body: JSON.stringify({ operationName: "StaysSearch", extensions, variables }),
          },
        );

  if (!res.ok) {
    throw new UpstreamError(`StaysSearch returned HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    errors?: Array<{ message?: string; extensions?: { code?: string } }>;
    data?: {
      presentation?: {
        staysSearch?: {
          results?: {
            searchResults?: unknown[];
            paginationInfo?: { pageCursors?: string[] };
            pricingDisclaimer?: string | null;
            loggingMetadata?: { remarketingLoggingData?: { canonicalLocation?: string | null } };
            sectionConfiguration?: {
              pageTitleSections?: {
                sections?: Array<{ sectionData?: { structuredTitle?: string | null } }>;
              };
            };
          };
        };
      };
    };
  };

  if (json.errors?.length) {
    const expired = json.errors.some(
      (err) =>
        err.extensions?.code === "PERSISTED_QUERY_NOT_FOUND" ||
        (err.message ?? "").toLowerCase().includes("persisted_query_not_found") ||
        (err.message ?? "").toLowerCase().includes("persistedquerynotfound"),
    );
    if (expired) {
      throw new PersistedQueryExpiredError("StaysSearch persisted query hash expired");
    }
    if (!json.data?.presentation?.staysSearch?.results) {
      throw new UpstreamError(`StaysSearch GraphQL error: ${json.errors[0]?.message ?? "unknown"}`);
    }
  }

  const results = json.data?.presentation?.staysSearch?.results;
  if (!results) {
    throw new UpstreamError("StaysSearch response missing results");
  }

  const heading =
    results.sectionConfiguration?.pageTitleSections?.sections?.[0]?.sectionData?.structuredTitle ?? null;

  return {
    rawResults: results.searchResults ?? [],
    pageCursors: results.paginationInfo?.pageCursors ?? [],
    heading,
    canonicalLocation: results.loggingMetadata?.remarketingLoggingData?.canonicalLocation ?? null,
    pricingDisclaimer: results.pricingDisclaimer ?? null,
  };
}
