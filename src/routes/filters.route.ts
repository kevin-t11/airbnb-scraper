/** `GET /filters`: returns all supported Airbnb search filter names, aliases, and IDs. */
import { FILTER_CATALOG } from "../config/filters";

export function createFiltersRoute() {
  return {
    GET: (): Response => Response.json(FILTER_CATALOG),
  };
}
