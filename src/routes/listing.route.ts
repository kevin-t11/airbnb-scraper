/**
 * `GET /listing/:id`: returns full listing details via `StaysPdpSections`
 * (full categorized amenities, host & co-host details, things to know / house rules / safety & property,
 * full description, highlights, sleeping arrangements, category ratings, and accessibility features).
 *
 * Optional query params: `domain`, `currency`, `locale`, `checkin`, `checkout`, `adults`.
 */
import { createLogger, formatDuration } from "../utils/logger";
import type { RouteContext } from "./route-context";
import { failureCodeFor, HTTP_STATUS, parseListOptions } from "./url.route";

const LISTING_ID_REGEX = /^\d{4,25}$/;

export function createListingRoute({ search, config, apiKey }: RouteContext) {
  return {
    async GET(req: Request & { params?: { id?: string } }): Promise<Response> {
      if (apiKey && req.headers.get("x-api-key") !== apiKey) {
        return Response.json({ error: "missing or invalid x-api-key" }, { status: 401 });
      }

      const url = new URL(req.url);
      const id = (req.params?.id ?? url.pathname.split("/").pop() ?? "").trim();
      if (!LISTING_ID_REGEX.test(id)) {
        return Response.json({ error: "listing `id` must be a numeric Airbnb listing ID" }, { status: 400 });
      }

      const params = url.searchParams;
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

      const checkIn = params.get("checkin")?.trim() || undefined;
      const checkOut = params.get("checkout")?.trim() || undefined;
      const adultsRaw = params.get("adults");
      const adults = adultsRaw ? Number.parseInt(adultsRaw, 10) : undefined;
      if (adultsRaw && (!Number.isInteger(adults) || (adults ?? 0) < 1 || (adults ?? 0) > 16)) {
        return Response.json({ error: "`adults` must be an integer 1..16" }, { status: 400 });
      }

      const log = createLogger(`listing ${id}`, { timed: true });
      try {
        const listing = await search.getListingDetails({
          listingId: id,
          domain,
          locale,
          currency,
          checkIn,
          checkOut,
          adults,
        });
        if (!listing) {
          return Response.json({ error: "listing not found", code: "not_found" }, { status: 404 });
        }
        log.info(
          `GET /listing/${id} · ${listing.amenities.available.length} amenities · host=${listing.host?.name ?? "-"} · ${formatDuration(log.elapsedMs())}`,
        );
        return Response.json({
          status: "pass",
          timeElapsedMs: log.elapsedMs(),
          listing,
        });
      } catch (error) {
        const code = failureCodeFor(error);
        const message = code === "internal_error" ? "internal error" : (error as Error).message;
        log.warn(`GET /listing/${id} failed · ${code}: ${(error as Error).message}`);
        return Response.json({ status: "fail", error: message, code }, { status: HTTP_STATUS[code] });
      }
    },
  };
}
