import { describe, expect, test } from "bun:test";
import { decodeListingId, encodeDemandStayListingId, encodeStayListingId } from "../src/airbnb/listing-details";
import { decodeCursor, encodeCursor } from "../src/airbnb/search-api";
import { loadAppConfig } from "../src/config/app-config";
import { AIRBNB_CURRENCIES, normalizeCurrency } from "../src/config/currencies";
import { AIRBNB_DOMAINS, resolveDomain } from "../src/config/domains";
import {
  FILTER_CATALOG,
  resolveAccessibility,
  resolveAmenity,
  resolveHostLanguage,
  resolvePropertyType,
  resolveRoomType,
} from "../src/config/filters";
import { HttpProxyPool } from "../src/http/proxy-pool";
import { formatProxyUrl, parseProxyUrl } from "../src/http/proxy-settings";
import { normalizeListingDetails } from "../src/parsers/listing-details-normalizer";
import { normalizeListing } from "../src/parsers/listing-normalizer";
import { parseLocalizedNumber } from "../src/parsers/price";
import { buildAirbnbSearchUrl, decodeLocationSlug, parseAirbnbSearchUrl, snakeToCamel } from "../src/parsers/search-url";

describe("currencies & domains", () => {
  test("validates all 47 supported currencies", () => {
    expect(AIRBNB_CURRENCIES.size).toBe(47);
    expect(normalizeCurrency("usd")).toBe("USD");
    expect(normalizeCurrency("INR")).toBe("INR");
    expect(normalizeCurrency("gbp")).toBe("GBP");
    expect(normalizeCurrency("ARS")).toBeNull();
    expect(normalizeCurrency("XXX")).toBeNull();
  });

  test("resolves Airbnb country domains and defaults", () => {
    expect(AIRBNB_DOMAINS.size).toBeGreaterThanOrEqual(80);
    expect(resolveDomain("www.airbnb.co.uk")).toEqual({
      host: "airbnb.co.uk",
      wwwHost: "www.airbnb.co.uk",
      currency: "GBP",
      locale: "en-GB",
    });
    expect(resolveDomain("co.in")?.currency).toBe("INR");
    // Legacy non-supported currency (RUB) falls back to USD
    expect(resolveDomain("airbnb.ru")?.currency).toBe("USD");
    expect(resolveDomain("example.com")).toBeNull();
  });
});

describe("locale-aware price parsing", () => {
  test("parses English, German, French, and Indian formatted prices", () => {
    expect(parseLocalizedNumber("$444", "en")).toBe(444);
    expect(parseLocalizedNumber("$1,234.56", "en")).toBe(1234.56);
    expect(parseLocalizedNumber("-$171.25", "en")).toBe(-171.25);
    expect(parseLocalizedNumber("1.234,56 €", "de")).toBe(1234.56);
    expect(parseLocalizedNumber("1\u202f234,50 €", "fr")).toBe(1234.5);
    expect(parseLocalizedNumber("₹1,23,456", "en-IN")).toBe(123456);
    expect(parseLocalizedNumber(null, "en")).toBeNull();
  });
});

describe("Airbnb URL parser", () => {
  test("maps slug, snake_case params, and x[] arrays to StaysSearch filters", () => {
    expect(decodeLocationSlug("Lisbon--Portugal")).toBe("Lisbon, Portugal");
    expect(snakeToCamel("price_min")).toBe("priceMin");
    expect(snakeToCamel("amenities[]")).toBe("amenities");

    const parsed = parseAirbnbSearchUrl(
      "https://www.airbnb.co.uk/s/Lisbon--Portugal/homes?checkin=2027-02-10&checkout=2027-02-15&adults=2&price_min=100&amenities[]=4&amenities[]=8&room_types[]=Entire%20home/apt&currency=EUR",
    );
    expect(parsed.domain.host).toBe("airbnb.co.uk");
    expect(parsed.currency).toBe("EUR");
    expect(parsed.query).toBe("Lisbon, Portugal");

    const byName = new Map(parsed.filters.map((f) => [f.filterName, f.filterValues]));
    expect(byName.get("query")).toEqual(["Lisbon, Portugal"]);
    expect(byName.get("checkin")).toEqual(["2027-02-10"]);
    expect(byName.get("checkout")).toEqual(["2027-02-15"]);
    expect(byName.get("adults")).toEqual(["2"]);
    expect(byName.get("priceMin")).toEqual(["100"]);
    expect(byName.get("amenities")).toEqual(["4", "8"]);
    expect(byName.get("roomTypes")).toEqual(["Entire home/apt"]);
  });

  test("builds canonical Airbnb search URLs", () => {
    const domain = resolveDomain("airbnb.com")!;
    const url = buildAirbnbSearchUrl(
      domain,
      [
        { filterName: "query", filterValues: ["Lisbon, Portugal"] },
        { filterName: "checkin", filterValues: ["2027-02-10"] },
        { filterName: "priceMin", filterValues: ["100"] },
        { filterName: "amenities", filterValues: ["4", "8"] },
      ],
      { currency: "USD" },
    );
    expect(url).toContain("https://www.airbnb.com/s/Lisbon--Portugal/homes?");
    expect(url).toContain("checkin=2027-02-10");
    expect(url).toContain("price_min=100");
    expect(url).toContain("amenities%5B%5D=4");
  });
});

describe("listing normalizer & cursors", () => {
  test("encodes and decodes cursors and listing IDs", () => {
    const cursor = encodeCursor(270);
    expect(decodeCursor(cursor)).toEqual({ section_offset: 0, items_offset: 270, version: 1 });
    expect(encodeStayListingId("38283736")).toBe(btoa("StayListing:38283736"));
    expect(decodeListingId(encodeDemandStayListingId("38283736"))).toBe("38283736");
  });

  test("normalizes OrderedDisplayPriceLine and DiscountedDisplayPriceLine", () => {
    const domain = resolveDomain("airbnb.com")!;
    const listing = normalizeListing(
      {
        title: "Apartment in Lisbon",
        subtitle: "Renovated flat",
        eyebrowLocation: "Lisbon",
        avgRatingLocalized: "4.94 (345)",
        demandStayListing: {
          id: encodeDemandStayListingId("38283736"),
          location: { coordinate: { latitude: 38.7094, longitude: -9.1385 } },
          description: { name: { localizedStringWithTranslationPreference: "Old Lisbon Flat" } },
        },
        structuredDisplayPrice: {
          primaryLine: {
            __typename: "OrderedDisplayPriceLine",
            orderedComponents: [
              { originalPrice: "$615" },
              { discountedPrice: "$444" },
              { qualifier: "for 5 nights" },
            ],
          },
        },
        structuredContent: { primaryLine: [{ body: "1 bedroom" }, { body: "2 beds" }] },
        badges: [{ text: "Guest favorite" }],
        paymentMessages: [{ text: "Free cancellation" }],
        contextualPictures: [{ picture: "https://a0.muscache.com/im/pictures/test.jpg" }],
      },
      { domain, currency: "USD", locale: "en" },
    );

    expect(listing).not.toBeNull();
    expect(listing!.id).toBe("38283736");
    expect(listing!.url).toBe("https://www.airbnb.com/rooms/38283736");
    expect(listing!.price.amount).toBe(444);
    expect(listing!.price.originalAmount).toBe(615);
    expect(listing!.price.qualifier).toBe("for 5 nights");
    expect(listing!.rating).toEqual({ average: 4.94, reviewCount: 345, localized: "4.94 (345)" });
    expect(listing!.coordinates).toEqual({ lat: 38.7094, lng: -9.1385 });
    expect(listing!.details).toEqual(["1 bedroom", "2 beds"]);
  });
});

describe("proxy settings & HTTP pool", () => {
  test("parses both URL and host:port:user:pass proxy formats", () => {
    expect(parseProxyUrl("http://user-1:pass@p.webshare.io:80").url).toBe("http://user-1:pass@p.webshare.io:80");
    expect(parseProxyUrl("p.webshare.io:80:user-1:p@ss:word").url).toBe("http://user-1:p%40ss%3Aword@p.webshare.io:80");
    expect(formatProxyUrl("http://user-{slot}:pass@p.webshare.io:80", { slot: 7 })).toBe("http://user-7:pass@p.webshare.io:80");
  });

  test("cools down a slot on 401 safety-net and retries on next slot / fallback", async () => {
    const config = loadAppConfig({
      PROXY_URL: "http://user-{slot}:pass@p.webshare.io:80",
      PROXY_SLOTS: "2",
      FALLBACK_PROXY_URL: "http://fb:pass@residential.example:1000",
      MAX_RPS_PER_IP: "100",
      SLOT_COOLDOWN_MS: "60000",
    });

    const seenProxies: string[] = [];
    const seenAcceptEncoding: string[] = [];

    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit & { proxy?: string }) => {
      seenProxies.push(init?.proxy ?? "direct");
      seenAcceptEncoding.push(new Headers(init?.headers).get("accept-encoding") ?? "");
      if (seenProxies.length <= 2) {
        return new Response('{"error":"safety-net"}', { status: 401 });
      }
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch;

    const pool = new HttpProxyPool(config, mockFetch);
    const res = await pool.fetch("https://www.airbnb.com/api/v3/StaysSearch/test");
    expect(res.status).toBe(200);
    expect(seenProxies).toEqual([
      "http://user-1:pass@p.webshare.io:80",
      "http://user-2:pass@p.webshare.io:80",
      "http://fb:pass@residential.example:1000",
    ]);
    expect(seenAcceptEncoding.every((v) => v === "gzip, br")).toBe(true);

    const health = pool.health();
    expect(health.blocked_401).toBe(2);
    expect(health.proxy_slots).toEqual({
      total: 2,
      ready: 0,
      cooling: 2,
      fallback_configured: true,
    });
    expect(health.status).toBe("ok");
  });
});

describe("filter catalog & full listing details normalizer", () => {
  test("resolves amenity, accessibility, room type, property type, and language filters", () => {
    expect(resolveAmenity("wifi")).toBe("4");
    expect(resolveAmenity("ac")).toBe("5");
    expect(resolveAmenity("pool")).toBe("7");
    expect(resolveAmenity("33")).toBe("33");
    expect(resolveAccessibility("step_free_access")).toBe("110");
    expect(resolveRoomType("entire_home")).toBe("Entire home/apt");
    expect(resolvePropertyType("house")).toEqual({ filterName: "l2PropertyTypeIds", value: "1" });
    expect(resolvePropertyType("hotel")).toEqual({ filterName: "kgAndTags", value: "Tag:9613" });
    expect(resolveHostLanguage("Hindi")).toBe("hi");
    expect(resolveHostLanguage("en")).toBe("en");
    expect(FILTER_CATALOG.roomTypes.length).toBe(4);
  });

  test("normalizes StaysPdpSections data into amenities, host/co-hosts, and thingsToKnow", () => {
    const domain = resolveDomain("airbnb.co.in")!;
    const details = normalizeListingDetails(
      {
        node: {
          propertyType: "Entire villa",
          spaceType: "Entire home",
          personCapacity: 6,
          isLuxe: false,
          isNewListing: false,
          cohosts: [{ id: btoa("DemandUser:99"), name: "Priya", profilePictureUrl: "https://example.com/p.jpg", isVerified: true }],
          listingRatingStats: {
            overallRatingStats: { ratingAverage: 4.92, ratingCount: "120" },
            categoryRatingStats: [{ categoryTypeA: "CLEANLINESS", value: { ratingAverage: 4.95 } }],
          },
          pdpPresentation: {
            title: "Beach Villa in Goa",
            localizedLocation: "Anjuna, Goa, India",
            descriptions: { longDescriptionHtml: { localizedStringWithTranslationPreference: "Spacious villa<br />near beach." } },
            amenities: {
              seeAllAmenitiesGroups: [
                {
                  title: "Essentials",
                  amenities: [
                    { title: "Wifi", available: true, subtitle: { text: "100 Mbps" } },
                    { title: "Heating", available: false, subtitle: null },
                  ],
                },
              ],
            },
            hostInfo: {
              passportData: {
                name: "Rohan",
                userId: btoa("DemandUser:42"),
                titleText: "Superhost",
                isSuperhost: true,
                isVerified: true,
                ratingAverage: 4.92,
                ratingCount: 120,
                timeAsHost: { years: 5, months: 3 },
              },
              responseRateText: "Response rate: 100%",
              responseTimeText: "Responds within an hour",
            },
            rules: {
              description: "Treat home with care",
              groupItems: [{ title: "Standard house rules", items: [{ title: "No smoking", description: null }] }],
            },
            safetyAndProperty: {
              description: "Safety info",
              groupItems: [{ title: "Safety devices", items: [{ title: "Smoke alarm installed", description: null }] }],
            },
          },
        },
      },
      { listingId: "123456", domain },
    );

    expect(details).not.toBeNull();
    expect(details!.amenities.available).toEqual(["Wifi"]);
    expect(details!.amenities.unavailable).toEqual(["Heating"]);
    expect(details!.host?.name).toBe("Rohan");
    expect(details!.host?.id).toBe("42");
    expect(details!.coHosts).toEqual([{ id: "99", name: "Priya", profilePictureUrl: "https://example.com/p.jpg", isVerified: true }]);
    expect(details!.thingsToKnow.houseRules.groups[0]?.items[0]?.title).toBe("No smoking");
    expect(details!.thingsToKnow.safetyAndProperty.groups[0]?.items[0]?.title).toBe("Smoke alarm installed");
    expect(details!.ratings.cleanliness).toBe(4.95);
    expect(details!.description).toBe("Spacious villa\nnear beach.");
  });
});
