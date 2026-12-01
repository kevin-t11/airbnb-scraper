/** What every route handler can use; built once in `server.ts`. */
import type { AppConfig } from "../config/app-config";
import type { HttpPoolHealth } from "../http/proxy-pool";
import type { StaySearch } from "../services/stay-search.service";

export interface RouteContext {
  search: StaySearch;
  health: () => HttpPoolHealth & { bootstrapped: boolean; query_hashes_refreshed_at: string | null };
  config: AppConfig;
  /** When set, protected routes require `x-api-key: <apiKey>`. */
  apiKey?: string;
  /** When set, every `/url` and `/search` response is also saved there as a JSON file. */
  outputDir?: string;
}
