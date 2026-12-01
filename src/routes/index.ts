/**
 * Every HTTP endpoint in one place:
 *   POST /search        search stays by structured fields (all Airbnb filters + optional includeDetails)
 *   POST /url           search stays from an Airbnb search URL (+ optional includeDetails)
 *   GET  /listing/:id   full listing details (amenities, host/co-hosts, things to know, description, ratings)
 *   GET  /places        location autocomplete (placeId, query, boundingBox, countryCode)
 *   GET  /filters       full catalog of supported filter names, aliases, and IDs
 *   GET  /health        proxy pool & bootstrap state
 */
import { createFiltersRoute } from "./filters.route";
import { createHealthRoute } from "./health.route";
import { createListingRoute } from "./listing.route";
import { createPlacesRoute } from "./places.route";
import type { RouteContext } from "./route-context";
import { createSearchRoute } from "./search.route";
import { createUrlRoute } from "./url.route";

export type { RouteContext } from "./route-context";

export function createRoutes(context: RouteContext) {
  return {
    "/search": createSearchRoute(context),
    "/url": createUrlRoute(context),
    "/listing/:id": createListingRoute(context),
    "/places": createPlacesRoute(context),
    "/filters": createFiltersRoute(),
    "/health": createHealthRoute(context),
  };
}
