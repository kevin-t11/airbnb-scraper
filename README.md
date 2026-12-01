# Airbnb Scraper

Plain-HTTP Airbnb stays scraper built with Bun. No browser required.

## Endpoints

- `POST /search` — Search stays by structured fields with all Airbnb filters (`query`, `placeId`, `bounds`, `checkin`, `checkout`, `adults`, `children`, `infants`, `pets`, `priceMin`, `priceMax`, `priceFilterType`, `minBedrooms`, `minBeds`, `minBathrooms`, `privateBathroom`, `roomTypes`, `propertyTypes`, `amenities`, `accessibility`, `instantBook`, `selfCheckIn`, `freeCancellation`, `allowsPets`, `superhost`, `guestFavorite`, `luxe`, `beachfront`, `waterfront`, `tags`, `hostLanguages`, `neighborhoodIds`, `filters`, `domain`, `currency`, `locale`, `max`, `offset`, `sort`, `includeDetails`).
- `POST /url` — Search stays from an Airbnb search URL (supports `includeDetails: true`).
- `GET /listing/:id` — Full listing details (categorized amenities, host & co-hosts, things to know: house rules + safety & property, full description, highlights, sleeping arrangements, category ratings, accessibility).
- `GET /places?q=...` — Location autocomplete returning `placeId`, `query`, `countryCode`, and `boundingBox`.
- `GET /filters` — Complete catalog of supported filter names, aliases, and Airbnb IDs.
- `GET /health` — Proxy pool status, bootstrap state, and request/401 counters.

## Configuration

Settings are loaded only from `.env` in the working directory (copy `.env.example` to `.env`):

- `PROXY_URL` — Supports `{slot}` (1..`PROXY_SLOTS` fixed-IP lists) and `{session}` (sticky residential proxies). Leave empty for direct HTTP.
- `FALLBACK_PROXY_URL` — Used when all `{slot}` IPs are cooling down after HTTP 401 `safety-net` blocks.
- `MAX_RPS_PER_IP` — Per-IP rate limit (default `2.5`).
- `SLOT_COOLDOWN_MS` — Cooldown after a 401 block (default `1800000`, 30 min).
- `API_KEY` — Optional `x-api-key` header required on `/search`, `/url`, `/listing/:id`, and `/places`.

## Development

```bash
bun install
cp .env.example .env
bun run start
bun test
bun run typecheck
```

## Deploy (Ubuntu / Lightsail)

```bash
bash deploy/deploy.sh
bash deploy/check.sh
```
