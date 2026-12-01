/** Entry point: load `.env` config, warm up Airbnb bootstrap state, and start the HTTP server. */
import { AirbnbBootstrap } from "./airbnb/bootstrap";
import { loadAppConfig } from "./config/app-config";
import { HttpProxyPool } from "./http/proxy-pool";
import { createHttpServer } from "./server";
import { StaySearchService } from "./services/stay-search.service";
import { createLogger, setLoggingEnabled } from "./utils/logger";

const config = loadAppConfig();
setLoggingEnabled(config.loggingEnabled);
const log = createLogger("server");

const httpPool = new HttpProxyPool(config);
const bootstrap = new AirbnbBootstrap(httpPool);
const staySearch = new StaySearchService(httpPool, bootstrap, config);

const server = createHttpServer({
  search: staySearch,
  health: () => ({
    ...httpPool.health(),
    bootstrapped: bootstrap.current !== null,
    query_hashes_refreshed_at: bootstrap.current?.refreshedAt ?? null,
  }),
  config,
  apiKey: config.apiKey,
  outputDir: config.outputDir,
  port: config.port,
  hostname: config.hostname,
});

const proxyDesc = config.proxySlots
  ? `${config.proxySlots} slots${config.fallbackProxyUrl ? " + fallback" : ""}`
  : config.proxyUrl
    ? "single proxy"
    : "direct";

log.info(
  `listening on http://${server.hostname}:${server.port} · default ${config.defaultDomain.host} (${config.defaultCurrency}/${config.defaultLocale}) · proxy ${proxyDesc}`,
);

// Warm bootstrap hashes in the background so the first search is fast.
void bootstrap.ensureReady().catch((error) => {
  log.warn(`initial bootstrap failed (will retry on first request): ${(error as Error).message}`);
});

async function shutdown(signal: string): Promise<void> {
  log.info(`${signal} received, shutting down`);
  await server.stop();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
