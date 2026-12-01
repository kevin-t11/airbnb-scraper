/** HTTP bootstrap only: starts Bun's server with the routes from `routes/`. */
import { createRoutes, type RouteContext } from "./routes";

export interface HttpServerOptions extends RouteContext {
  port: number;
  hostname?: string;
}

export function createHttpServer(options: HttpServerOptions) {
  const { port, hostname, ...context } = options;
  return Bun.serve({
    port,
    hostname,
    // Multi-page searches across paced IPs can take 10-60s; Bun's default idle timeout is 10s.
    idleTimeout: 90,
    routes: createRoutes(context),
    fetch: () => Response.json({ error: "not found" }, { status: 404 }),
  });
}
