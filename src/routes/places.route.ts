/**
 * `GET /places?q=lisbon&limit=5`: Airbnb location autocomplete.
 * Optional `domain`, `currency`, `locale` match `/search`.
 * Returns `placeId`, `query`, `countryCode`, and `boundingBox` for use in `POST /search`.
 */
import { createLogger, formatDuration } from "../utils/logger";
import type { RouteContext } from "./route-context";
import { failureCodeFor, HTTP_STATUS, parseListOptions } from "./url.route";

const MAX_QUERY_LENGTH = 100;

export function createPlacesRoute({ search, config, apiKey }: RouteContext) {
  return {
    async GET(req: Request): Promise<Response> {
      if (apiKey && req.headers.get("x-api-key") !== apiKey) {
        return Response.json({ error: "missing or invalid x-api-key" }, { status: 401 });
      }
      const params = new URL(req.url).searchParams;
      const query = (params.get("q") ?? "").trim();
      if (!query || query.length > MAX_QUERY_LENGTH) {
        return Response.json({ error: `\`q\` is required (1..${MAX_QUERY_LENGTH} characters)` }, { status: 400 });
      }

      const limitRaw = params.get("limit");
      const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 5;
      if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
        return Response.json({ error: "`limit` must be an integer 1..10" }, { status: 400 });
      }

      let domain = config.defaultDomain;
      let currency = config.defaultCurrency;
      let locale = config.defaultLocale;
      try {
        ({ domain, currency, locale } = parseListOptions(
          {
            domain: params.get("domain"),
            currency: params.get("currency"),
            locale: params.get("locale"),
          },
          { domain, currency, locale },
        ));
      } catch (error) {
        return Response.json({ error: (error as Error).message }, { status: 400 });
      }

      const log = createLogger("places", { timed: true });
      try {
        const places = await search.suggestPlaces(query, { limit, domain, locale, currency });
        log.info(`GET /places q=${JSON.stringify(query)} · ${places.length} places · ${formatDuration(log.elapsedMs())}`);
        return Response.json({ query, domain: domain.host, places });
      } catch (error) {
        const code = failureCodeFor(error);
        const message = code === "internal_error" ? "internal error" : (error as Error).message;
        log.warn(`GET /places q=${JSON.stringify(query)} failed · ${code}: ${(error as Error).message}`);
        return Response.json({ error: message, code }, { status: HTTP_STATUS[code] });
      }
    },
  };
}
