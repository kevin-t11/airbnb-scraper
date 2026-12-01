/** Domain errors. The HTTP layer maps each one to a `failed.code`. */

/** The search URL is not a valid Airbnb stays search URL. */
export class InvalidSearchUrlError extends Error {}

/** No proxy IP is currently available (all slots cooling down with no fallback). */
export class NoProxyAvailableError extends Error {}

/** Airbnb returned HTTP 401 safety-net login wall or bot block. */
export class RateLimitedError extends Error {
  constructor(
    message: string,
    readonly statusCode = 401,
  ) {
    super(message);
  }
}

/** Airbnb answered, but not with usable results. */
export class UpstreamError extends Error {}

/** A persisted GraphQL query hash expired (`persisted_query_not_found`). */
export class PersistedQueryExpiredError extends UpstreamError {}
