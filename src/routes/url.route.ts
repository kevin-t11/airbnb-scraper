/**
 * `POST /url` (JSON body) and the shared search route handling used by `POST /search`:
 *   1. request validation (`max`, `offset`, `sort`, `domain`, `currency`, `locale`)
 *   2. `SearchEnvelope` (`pass` / `fail`)
 *   3. handler (`createStaySearchRoute`): auth, execution, logging, optional output saving
 */
import { normalizeCurrency } from "../config/currencies";
import { resolveDomain, type AirbnbDomain } from "../config/domains";
import {
  InvalidSearchUrlError,
  NoProxyAvailableError,
  RateLimitedError,
  UpstreamError,
} from "../errors";
import { parseAirbnbSearchUrl } from "../parsers/search-url";
import type { StaySearchRequest, StaySearchResult } from "../services/stay-search.service";
import { SORT_ORDERS, type Listing, type SortOrder } from "../types/listing";
import { createLogger, formatDuration, type Logger } from "../utils/logger";
import { saveSearchOutput } from "../utils/output-writer";
import type { RouteContext } from "./route-context";

const DEFAULT_MAX_ITEMS = 40;
const MAX_ITEMS_LIMIT = 600;
const DEFAULT_SORT: SortOrder = "relevance";

export class InvalidRequestError extends Error {}

export type RawSearchInput = Record<string, unknown>;

export interface ParsedSearchRequest {
  request: StaySearchRequest;
  summary: SearchRequestSummary;
  outputSlug: string;
}

export const isBlank = (value: unknown): boolean => value === undefined || value === null || value === "";
export const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

export interface ListOptions {
  maxItems: number;
  offset: number;
  sort: SortOrder;
  domain: AirbnbDomain;
  currency: string;
  locale: string;
  includeDetails: boolean;
}

export function parseListOptions(
  input: RawSearchInput,
  defaults: { domain: AirbnbDomain; currency: string; locale: string },
): ListOptions {
  const maxItems = isBlank(input.max)
    ? DEFAULT_MAX_ITEMS
    : typeof input.max === "number" || typeof input.max === "string"
      ? Number(input.max)
      : NaN;
  if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > MAX_ITEMS_LIMIT) {
    throw new InvalidRequestError(`\`max\` must be an integer 1..${MAX_ITEMS_LIMIT}`);
  }

  const offset = isBlank(input.offset)
    ? 0
    : typeof input.offset === "number" || typeof input.offset === "string"
      ? Number(input.offset)
      : NaN;
  if (!Number.isInteger(offset) || offset < 0 || offset > 2_000) {
    throw new InvalidRequestError("`offset` must be an integer 0..2000");
  }

  const sort = isBlank(input.sort) ? DEFAULT_SORT : input.sort;
  if (!SORT_ORDERS.includes(sort as SortOrder)) {
    throw new InvalidRequestError(`\`sort\` must be one of ${SORT_ORDERS.join(", ")}`);
  }

  let domain = defaults.domain;
  let domainWasExplicit = false;
  if (!isBlank(input.domain)) {
    const resolved = typeof input.domain === "string" ? resolveDomain(input.domain) : null;
    if (!resolved) {
      throw new InvalidRequestError("`domain` must be a supported Airbnb domain, e.g. airbnb.com, airbnb.co.uk, airbnb.co.in");
    }
    domain = resolved;
    domainWasExplicit = true;
  }

  let currency: string;
  if (!isBlank(input.currency)) {
    const normalized = typeof input.currency === "string" ? normalizeCurrency(input.currency) : null;
    if (!normalized) {
      throw new InvalidRequestError("`currency` must be an Airbnb-supported ISO 4217 code, e.g. USD, EUR, GBP, INR");
    }
    currency = normalized;
  } else {
    currency = domainWasExplicit ? domain.currency : defaults.currency;
  }

  const locale = !isBlank(input.locale)
    ? typeof input.locale === "string" && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,4})?$/.test(input.locale.trim())
      ? input.locale.trim()
      : (() => {
          throw new InvalidRequestError("`locale` must be a BCP-47 locale tag, e.g. en, en-GB, de, fr");
        })()
    : domainWasExplicit
      ? domain.locale
      : defaults.locale;

  const includeDetails = input.includeDetails === true || input.includeDetails === "true";

  return { maxItems, offset, sort: sort as SortOrder, domain, currency, locale, includeDetails };
}

export function describeListOptions(input: RawSearchInput): Pick<SearchRequestSummary, "maxItems" | "offset" | "sorting" | "domain" | "currency" | "locale" | "includeDetails"> {
  const max = isBlank(input.max) ? DEFAULT_MAX_ITEMS : Number(input.max);
  const offset = isBlank(input.offset) ? 0 : Number(input.offset);
  return {
    maxItems: Number.isFinite(max) ? max : null,
    offset: Number.isFinite(offset) ? offset : null,
    sorting: isBlank(input.sort) ? DEFAULT_SORT : textOrNull(input.sort),
    domain: isBlank(input.domain) ? null : textOrNull(input.domain),
    currency: isBlank(input.currency) ? null : textOrNull(input.currency),
    locale: isBlank(input.locale) ? null : textOrNull(input.locale),
    includeDetails: input.includeDetails === true || input.includeDetails === "true",
  };
}

export const summarizeListOptions = (options: ListOptions) => ({
  maxItems: options.maxItems,
  offset: options.offset,
  sorting: options.sort,
  domain: options.domain.host,
  currency: options.currency,
  locale: options.locale,
  includeDetails: options.includeDetails,
});

// ── response envelope ──

export type FailureCode =
  | "invalid_request"
  | "unauthorized"
  | "no_proxy"
  | "rate_limited"
  | "upstream_error"
  | "internal_error";

export interface SearchFailure {
  code: FailureCode;
  message: string;
}

export interface SearchRequestSummary {
  maxItems: number | null;
  offset: number | null;
  sorting: string | null;
  domain: string | null;
  currency: string | null;
  locale: string | null;
  [field: string]: string | number | boolean | unknown[] | Record<string, unknown> | null;
}

export interface SearchResultSummary {
  complete: boolean;
  pagesFetched: number;
  counts: { total: number; failed: number; returned: number };
  heading: string | null;
  canonicalLocation: string | null;
  pricingDisclaimer: string | null;
  searchUrl: string;
  listings: Listing[];
}

export interface SearchEnvelope {
  status: "pass" | "fail";
  timeElapsedMs: number;
  request: SearchRequestSummary;
  result: SearchResultSummary | null;
  failed: SearchFailure | Record<string, never>;
}

function passEnvelope(request: SearchRequestSummary, result: StaySearchResult, timeElapsedMs: number): SearchEnvelope {
  return {
    status: "pass",
    timeElapsedMs,
    request,
    result: {
      complete: result.complete,
      pagesFetched: result.pagesFetched,
      counts: result.counts,
      heading: result.heading,
      canonicalLocation: result.canonicalLocation,
      pricingDisclaimer: result.pricingDisclaimer,
      searchUrl: result.searchUrl,
      listings: result.listings,
    },
    failed: {},
  };
}

const failEnvelope = (failure: SearchFailure, timeElapsedMs: number, request: SearchRequestSummary): SearchEnvelope => ({
  status: "fail",
  timeElapsedMs,
  request,
  result: null,
  failed: failure,
});

// ── handler ──

export const HTTP_STATUS: Record<FailureCode, number> = {
  invalid_request: 400,
  unauthorized: 401,
  no_proxy: 503,
  rate_limited: 502,
  upstream_error: 502,
  internal_error: 500,
};

export function failureCodeFor(error: unknown): FailureCode {
  if (error instanceof InvalidRequestError || error instanceof InvalidSearchUrlError) return "invalid_request";
  if (error instanceof NoProxyAvailableError) return "no_proxy";
  if (error instanceof RateLimitedError) return "rate_limited";
  if (error instanceof UpstreamError) return "upstream_error";
  return "internal_error";
}

const newRequestId = () => crypto.randomUUID().slice(0, 6);

const envelopeResponse = (envelope: SearchEnvelope, requestId: string, code?: FailureCode) =>
  Response.json(envelope, { status: code ? HTTP_STATUS[code] : 200, headers: { "x-request-id": requestId } });

const formatInputValue = (value: unknown, fallback: string): string => {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return `<${Array.isArray(value) ? "array" : typeof value}>`;
};

const describeInput = (input: RawSearchInput, fields: string[]) =>
  fields
    .map((field) => `${field}=${formatInputValue(input[field], field === "sort" ? DEFAULT_SORT : field === "max" ? String(DEFAULT_MAX_ITEMS) : "-")}`)
    .join(" ");

export interface StaySearchRouteSpec {
  path: string;
  logFields: string[];
  parse: (input: RawSearchInput) => ParsedSearchRequest;
  describe: (input: RawSearchInput) => SearchRequestSummary;
}

function logOutcome(log: Logger, envelope: SearchEnvelope): void {
  if (envelope.status === "pass" && envelope.result) {
    const { counts, pagesFetched, listings } = envelope.result;
    const top = listings[0];
    const topLabel = top?.price.formatted ? ` · top ${top.price.formatted}` : "";
    log.info(
      `pass · ${counts.returned}/${counts.total} listings (${pagesFetched}p, ${counts.failed} failed)${topLabel} · ${formatDuration(envelope.timeElapsedMs)}`,
    );
  } else {
    const failure = envelope.failed as { code?: string; message?: string };
    log.warn(`fail · ${failure.code}: ${failure.message} · ${formatDuration(envelope.timeElapsedMs)}`);
  }
}

export function createStaySearchRoute({ search, apiKey, outputDir }: RouteContext, spec: StaySearchRouteSpec) {
  const isAuthorized = (req: Request) => !apiKey || req.headers.get("x-api-key") === apiKey;

  async function finish(
    envelope: SearchEnvelope,
    requestId: string,
    slug: string,
    log: Logger,
    code?: FailureCode,
  ): Promise<Response> {
    logOutcome(log, envelope);
    if (outputDir) {
      try {
        log.info(`saved ${await saveSearchOutput(outputDir, slug, envelope.status, envelope, requestId)}`);
      } catch (error) {
        log.warn(`could not save output: ${(error as Error).message}`);
      }
    }
    return envelopeResponse(envelope, requestId, code);
  }

  async function handleSearch(input: RawSearchInput): Promise<Response> {
    const requestId = newRequestId();
    const log = createLogger(`req ${requestId}`, { timed: true });
    log.info(`POST ${spec.path} ${describeInput(input, spec.logFields)}`);
    let parsed: ParsedSearchRequest | undefined;
    try {
      parsed = spec.parse(input);
      const result = await search.search(parsed.request, log);
      return await finish(passEnvelope(parsed.summary, result, log.elapsedMs()), requestId, parsed.outputSlug, log);
    } catch (error) {
      const code = failureCodeFor(error);
      if (code === "internal_error") log.error(`unexpected error: ${(error as Error).stack ?? error}`);
      const message = code === "internal_error" ? "internal error" : (error as Error).message;
      const envelope = failEnvelope({ code, message }, log.elapsedMs(), parsed?.summary ?? spec.describe(input));
      return await finish(envelope, requestId, parsed?.outputSlug ?? "invalid", log, code);
    }
  }

  function rejectInput(input: RawSearchInput, code: FailureCode, message: string): Response {
    const requestId = newRequestId();
    createLogger(`req ${requestId}`).warn(`rejected · ${code}: ${message}`);
    return envelopeResponse(failEnvelope({ code, message }, 0, spec.describe(input)), requestId, code);
  }

  return {
    GET: (): Response =>
      Response.json({ error: `use POST ${spec.path} with a JSON body` }, { status: 405, headers: { allow: "POST" } }),
    async POST(req: Request): Promise<Response> {
      if (!isAuthorized(req)) return rejectInput({}, "unauthorized", "missing or invalid x-api-key");
      const body: unknown = await req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return rejectInput({}, "invalid_request", "body must be a JSON object");
      }
      return handleSearch(body as RawSearchInput);
    },
  };
}

export function createUrlRoute(context: RouteContext) {
  return createStaySearchRoute(context, {
    path: "/url",
    logFields: ["domain", "currency", "locale", "sort", "max", "offset", "url"],
    parse: (input) => {
      const rawUrl = input.url;
      if (typeof rawUrl !== "string" || !rawUrl.trim()) {
        throw new InvalidRequestError("`url` is required");
      }
      const parsedUrl = parseAirbnbSearchUrl(rawUrl);
      const options = parseListOptions(input, {
        domain: parsedUrl.domain,
        currency: parsedUrl.currency ?? parsedUrl.domain.currency,
        locale: parsedUrl.locale ?? parsedUrl.domain.locale,
      });
      return {
        request: {
          domain: options.domain,
          currency: options.currency,
          locale: options.locale,
          filters: parsedUrl.filters,
          maxItems: options.maxItems,
          offset: options.offset,
          sort: options.sort,
          includeDetails: options.includeDetails,
          searchUrl: parsedUrl.searchUrl,
        },
        summary: {
          searchUrl: parsedUrl.searchUrl,
          query: parsedUrl.query,
          ...summarizeListOptions(options),
        },
        outputSlug: parsedUrl.query ?? parsedUrl.domain.host,
      };
    },
    describe: (input) => ({
      searchUrl: textOrNull(input.url),
      ...describeListOptions(input),
    }),
  });
}
