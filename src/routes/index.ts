/**
 * Every HTTP endpoint in one place:
 *   POST /search   search stays by structured fields
 *   POST /url      search stays from an Airbnb search URL
 *   GET  /places   location autocomplete (placeId, query, boundingBox, countryCode)
 *   GET  /health   proxy pool & bootstrap state
 */
import { createHealthRoute } from "./health.route";
import { createPlacesRoute } from "./places.route";
import type { RouteContext } from "./route-context";
import { createSearchRoute } from "./search.route";
import { createUrlRoute } from "./url.route";

export type { RouteContext } from "./route-context";

export function createRoutes(context: RouteContext) {
  return {
    "/search": createSearchRoute(context),
    "/url": createUrlRoute(context),
    "/places": createPlacesRoute(context),
    "/health": createHealthRoute(context),
  };
}
