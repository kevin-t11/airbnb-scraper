/** `GET /health`: HTTP proxy pool status, bootstrap state, and counters. */
import type { RouteContext } from "./route-context";

export function createHealthRoute({ health }: RouteContext) {
  return {
    GET: (): Response => {
      const state = health();
      return Response.json(state, { status: state.status === "ok" ? 200 : 503 });
    },
  };
}
