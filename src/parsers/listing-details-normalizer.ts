/**
 * Normalizes raw `StaysPdpSections` GraphQL `data` into `ListingFullDetails`:
 * full categorized amenities, host & co-hosts, things to know (house rules, safety & property,
 * disclaimers), description, highlights, sleeping arrangements, category ratings, and accessibility.
 */
import type { AirbnbDomain } from "../config/domains";
import type {
  ListingAmenityGroup,
  ListingCoHost,
  ListingFullDetails,
  ListingHost,
  ListingRatingBreakdown,
  ListingRuleGroup,
  ListingSleepingArrangement,
} from "../types/listing";

const stripHtml = (html: string): string =>
  html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const extractText = (value: unknown): string | null => {
  if (!value) return null;
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of [
      "localizedStringWithTranslationPreference",
      "localizedString",
      "localizedContent",
      "text",
      "title",
      "source",
    ]) {
      if (typeof obj[key] === "string" && (obj[key] as string).trim()) {
        return (obj[key] as string).trim();
      }
    }
    if (obj.content) return extractText(obj.content);
  }
  return null;
};

const decodeUserId = (encoded: string | null | undefined): string | null => {
  if (!encoded) return null;
  try {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const match = /:(\d+)$/.exec(decoded);
    return match?.[1] ?? encoded;
  } catch {
    return encoded;
  }
};

function parseRuleGroups(raw: unknown): ListingRuleGroup[] {
  if (!raw || typeof raw !== "object") return [];
  const groups = (raw as { groupItems?: unknown[] }).groupItems;
  if (!Array.isArray(groups)) return [];

  return groups
    .map((group): ListingRuleGroup | null => {
      if (!group || typeof group !== "object") return null;
      const g = group as { title?: unknown; items?: unknown[] };
      const title = extractText(g.title) ?? "Details";
      const items = (Array.isArray(g.items) ? g.items : [])
        .map((item) => {
          if (!item || typeof item !== "object") return null;
          const it = item as { title?: unknown; description?: unknown };
          const itemTitle = extractText(it.title);
          if (!itemTitle) return null;
          return { title: itemTitle, description: extractText(it.description) };
        })
        .filter((x): x is { title: string; description: string | null } => x !== null);
      return items.length ? { title, items } : null;
    })
    .filter((x): x is ListingRuleGroup => x !== null);
}

function parseAmenities(rawAmenities: unknown): ListingFullDetails["amenities"] {
  const groups: ListingAmenityGroup[] = [];
  const available: string[] = [];
  const unavailable: string[] = [];

  if (!rawAmenities || typeof rawAmenities !== "object") {
    return { groups, available, unavailable };
  }

  const rawGroups = (rawAmenities as { seeAllAmenitiesGroups?: unknown[] }).seeAllAmenitiesGroups ?? [];
  for (const rawGroup of rawGroups) {
    if (!rawGroup || typeof rawGroup !== "object") continue;
    const g = rawGroup as { title?: unknown; amenities?: unknown[] };
    const category = extractText(g.title) ?? "Other";
    const items = (Array.isArray(g.amenities) ? g.amenities : [])
      .map((rawItem) => {
        if (!rawItem || typeof rawItem !== "object") return null;
        const it = rawItem as { title?: unknown; subtitle?: unknown; available?: boolean };
        const title = extractText(it.title);
        if (!title) return null;
        const isAvailable = it.available !== false;
        if (isAvailable) available.push(title);
        else unavailable.push(title);
        return {
          title,
          subtitle: extractText(it.subtitle),
          available: isAvailable,
        };
      })
      .filter((x): x is { title: string; subtitle: string | null; available: boolean } => x !== null);

    if (items.length) groups.push({ category, items });
  }

  return { groups, available, unavailable };
}

function parseHost(hostInfo: unknown): ListingHost | null {
  if (!hostInfo || typeof hostInfo !== "object") return null;
  const info = hostInfo as {
    passportData?: {
      name?: string | null;
      userId?: string | null;
      titleText?: string | null;
      profilePictureUrl?: string | null;
      isSuperhost?: boolean;
      isVerified?: boolean;
      ratingCount?: number | null;
      ratingAverage?: number | null;
      timeAsHost?: { years?: number | null; months?: number | null } | null;
    } | null;
    responseRateText?: string | null;
    responseTimeText?: string | null;
    about?: unknown;
    highlights?: unknown[];
  };

  const p = info.passportData;
  if (!p?.name) return null;

  const highlights = (Array.isArray(info.highlights) ? info.highlights : [])
    .map((h) => extractText(h))
    .filter((x): x is string => Boolean(x));

  return {
    id: decodeUserId(p.userId),
    name: p.name,
    title: p.titleText ?? null,
    isSuperhost: Boolean(p.isSuperhost),
    isVerified: Boolean(p.isVerified),
    profilePictureUrl: p.profilePictureUrl ?? null,
    ratingAverage: typeof p.ratingAverage === "number" ? p.ratingAverage : null,
    ratingCount: typeof p.ratingCount === "number" ? p.ratingCount : null,
    yearsHosting: typeof p.timeAsHost?.years === "number" ? p.timeAsHost.years : null,
    monthsHosting: typeof p.timeAsHost?.months === "number" ? p.timeAsHost.months : null,
    responseRate: info.responseRateText ?? null,
    responseTime: info.responseTimeText ?? null,
    about: extractText(info.about),
    highlights,
  };
}

function parseCoHosts(rawCoHosts: unknown): ListingCoHost[] {
  if (!Array.isArray(rawCoHosts)) return [];
  return rawCoHosts
    .map((raw): ListingCoHost | null => {
      if (!raw || typeof raw !== "object") return null;
      const c = raw as {
        id?: string | null;
        userId?: string | null;
        name?: string | null;
        firstName?: string | null;
        profilePictureUrl?: string | null;
        pictureUrl?: string | null;
        isVerified?: boolean;
      };
      const name = c.name ?? c.firstName ?? null;
      if (!name) return null;
      return {
        id: decodeUserId(c.userId ?? c.id),
        name,
        profilePictureUrl: c.profilePictureUrl ?? c.pictureUrl ?? null,
        isVerified: Boolean(c.isVerified),
      };
    })
    .filter((x): x is ListingCoHost => x !== null);
}

function parseRatings(rawStats: unknown): ListingRatingBreakdown {
  const result: ListingRatingBreakdown = {
    overall: null,
    reviewCount: null,
    accuracy: null,
    checkin: null,
    cleanliness: null,
    communication: null,
    location: null,
    value: null,
  };
  if (!rawStats || typeof rawStats !== "object") return result;

  const stats = rawStats as {
    overallRatingStats?: { ratingAverage?: number | null; ratingCount?: string | number | null };
    categoryRatingStats?: Array<{ categoryTypeA?: string; value?: { ratingAverage?: number | null } }>;
  };

  if (typeof stats.overallRatingStats?.ratingAverage === "number") {
    result.overall = stats.overallRatingStats.ratingAverage;
  }
  if (stats.overallRatingStats?.ratingCount !== undefined && stats.overallRatingStats?.ratingCount !== null) {
    const count = Number.parseInt(String(stats.overallRatingStats.ratingCount), 10);
    if (Number.isFinite(count)) result.reviewCount = count;
  }

  for (const cat of stats.categoryRatingStats ?? []) {
    const val = cat.value?.ratingAverage;
    if (typeof val !== "number") continue;
    switch (cat.categoryTypeA) {
      case "ACCURACY":
        result.accuracy = val;
        break;
      case "CHECKIN":
        result.checkin = val;
        break;
      case "CLEANLINESS":
        result.cleanliness = val;
        break;
      case "COMMUNICATION":
        result.communication = val;
        break;
      case "LOCATION":
        result.location = val;
        break;
      case "VALUE":
        result.value = val;
        break;
    }
  }

  return result;
}

function parseSleepingArrangements(raw: unknown): ListingSleepingArrangement[] {
  if (!raw || typeof raw !== "object") return [];
  const stops = (raw as { stops?: unknown[] }).stops;
  if (!Array.isArray(stops)) return [];

  return stops
    .map((stop): ListingSleepingArrangement | null => {
      if (!stop || typeof stop !== "object") return null;
      const s = stop as { name?: unknown; description?: unknown; items?: unknown[] };
      const room = extractText(s.name);
      if (!room) return null;
      const descriptions: string[] = [];
      const desc = extractText(s.description);
      if (desc) descriptions.push(desc);

      const photos: string[] = [];
      for (const item of Array.isArray(s.items) ? s.items : []) {
        if (!item || typeof item !== "object") continue;
        const img = (item as { image?: { uri?: string; caption?: { user?: unknown } } }).image;
        if (img?.uri) photos.push(img.uri);
        const cap = extractText(img?.caption?.user);
        if (cap && !descriptions.includes(cap)) descriptions.push(cap);
      }
      return { room, descriptions, photos };
    })
    .filter((x): x is ListingSleepingArrangement => x !== null);
}

export function normalizeListingDetails(
  rawData: unknown,
  options: { listingId: string; domain: AirbnbDomain },
): ListingFullDetails | null {
  if (!rawData || typeof rawData !== "object") return null;
  const node = (rawData as { node?: Record<string, unknown> }).node;
  if (!node || typeof node !== "object") return null;
  const p = (node.pdpPresentation ?? {}) as Record<string, unknown>;

  const descriptionHtml = extractText((p.descriptions as Record<string, unknown> | undefined)?.longDescriptionHtml);
  const description = descriptionHtml ? stripHtml(descriptionHtml) : extractText(node.description);

  const rawHighlights = Array.isArray(p.highlights) ? p.highlights : [];
  const highlights = rawHighlights
    .map((h) => {
      if (!h || typeof h !== "object") return null;
      const obj = h as { headline?: unknown; body?: unknown };
      const headline = extractText(obj.headline);
      if (!headline) return null;
      return { headline, body: extractText(obj.body) };
    })
    .filter((x): x is { headline: string; body: string | null } => x !== null);

  const locationObj = (node.location ?? p.location) as { coordinate?: { latitude?: number; longitude?: number }; lat?: number; lng?: number } | undefined;
  const lat = locationObj?.coordinate?.latitude ?? locationObj?.lat;
  const lng = locationObj?.coordinate?.longitude ?? locationObj?.lng;
  const coordinates = typeof lat === "number" && typeof lng === "number" ? { lat, lng } : null;

  const disclaimers: string[] = [];
  if (p.disclaimers && typeof p.disclaimers === "object") {
    for (const val of Object.values(p.disclaimers as Record<string, unknown>)) {
      const text = extractText((val as { tooltipText?: unknown } | null)?.tooltipText ?? val);
      if (text) disclaimers.push(text);
    }
  }

  const accessibilityFeatures: string[] = [];
  const rawAccess = p.accessibilityFeatures as { featureGroups?: Array<{ features?: Array<{ title?: unknown }> }> } | undefined;
  for (const group of rawAccess?.featureGroups ?? []) {
    for (const feat of group.features ?? []) {
      const t = extractText(feat.title);
      if (t) accessibilityFeatures.push(t);
    }
  }

  const rulesObj = p.rules as { description?: unknown } | undefined;
  const safetyObj = p.safetyAndProperty as { description?: unknown } | undefined;

  return {
    id: options.listingId,
    url: `https://${options.domain.wwwHost}/rooms/${options.listingId}`,
    title: extractText(p.title),
    propertyType: extractText(node.propertyType),
    spaceType: extractText(node.spaceType),
    personCapacity: typeof node.personCapacity === "number" ? node.personCapacity : null,
    isLuxe: Boolean(node.isLuxe),
    isNewListing: Boolean(node.isNewListing),
    localizedLocation: extractText(p.localizedLocation),
    coordinates,
    description,
    descriptionHtml,
    highlights,
    amenities: parseAmenities(p.amenities),
    host: parseHost(p.hostInfo),
    coHosts: parseCoHosts(node.cohosts),
    thingsToKnow: {
      houseRules: {
        description: extractText(rulesObj?.description),
        groups: parseRuleGroups(p.rules),
      },
      safetyAndProperty: {
        description: extractText(safetyObj?.description),
        groups: parseRuleGroups(p.safetyAndProperty),
      },
      disclaimers,
    },
    sleepingArrangements: parseSleepingArrangements(p.sleepingArrangements),
    ratings: parseRatings(node.listingRatingStats),
    accessibilityFeatures,
  };
}
