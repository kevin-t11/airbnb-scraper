#!/usr/bin/env bash
# Verifies `/health`, `/places`, and one live `/search` using PORT and API_KEY from .env.
set -euo pipefail
cd "$(dirname "$0")/.."

env_value() { "$HOME/.bun/bin/bun" -e "import { readDotEnv } from './src/config/dotenv'; console.log(readDotEnv()['$1'] ?? '')"; }
PORT="$(env_value PORT)"
BASE="http://localhost:${PORT:-8000}"
KEY="$(env_value API_KEY)"
CHECKIN="$(date -d '+30 days' +%Y-%m-%d)"
CHECKOUT="$(date -d '+35 days' +%Y-%m-%d)"

printf 'health  '
curl -fs "$BASE/health"
echo

printf 'places  '
curl -fs "$BASE/places?q=Lisbon&limit=2" -H "x-api-key: $KEY" \
  | "$HOME/.bun/bin/bun" -e '
    const r = await Bun.stdin.json();
    console.log(`${r.places?.length ?? 0} places · top=${r.places?.[0]?.query ?? "-"}`);
    process.exit(r.places?.length ? 0 : 1);'

printf 'search  '
curl -s "$BASE/search" -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -d "{\"query\":\"Lisbon, Portugal\",\"checkin\":\"$CHECKIN\",\"checkout\":\"$CHECKOUT\",\"adults\":2,\"max\":5}" \
  | "$HOME/.bun/bin/bun" -e '
    const r = await Bun.stdin.json();
    const top = r.result?.listings?.[0];
    console.log(r.status === "pass"
      ? `pass · ${r.result.counts.returned} listings · top ${top?.price?.formatted ?? "-"} · ${r.timeElapsedMs} ms`
      : `fail · ${r.failed?.code}: ${r.failed?.message}`);
    process.exit(r.status === "pass" ? 0 : 1);'
