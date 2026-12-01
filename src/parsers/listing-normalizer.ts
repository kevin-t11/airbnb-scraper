/**
 * Normalizes raw Airbnb `StaySearchResult` objects into typed `Listing` records,
 * parsing localized prices with `Intl` and decoding base64 listing IDs.
 */
import { decodeListingId } from "../airbnb/listing-details";
import type { AirbnbDomain } from "../config/domains";
import type { Listing, ListingPrice, PriceBreakdownItem } from "../types/listing";
import { parseLocalizedNumber } from "./price";

interface RawPriceLine {
  __typename?: string;
  price?: string | null;
  discountedPrice?: string | null;
  originalPrice?: string | null;
  qualifier?: string | null;
  accessibilityLabel?: string | null;
  orderedComponents?: Array<{
    __typename?: string;
    price?: string | null;
    discountedPrice?: string | null;
    originalPrice?: string | null;
    qualifier?: string | null;
  }>;
}

interface RawSearchResult {
  __typename?: string;
  title?: string | null;
  subtitle?: string | null;
  eyebrowLocation?: string | null;
  avgRatingLocalized?: string | null;
  avgRatingA11yLabel?: string | null;
  nameLocalized?: { localizedStringWithTranslationPreference?: string | null } | null;
  demandStayListing?: {
    id?: string | null;
    location?: { coordinate?: { latitude?: number; longitude?: number } | null } | null;
    description?: { name?: { localizedStringWithTranslationPreference?: string | null } | null } | null;
  } | null;
  structuredDisplayPrice?: {
    primaryLine?: RawPriceLine | null;
    secondaryLine?: RawPriceLine | null;
    explanationData?: {
      priceDetails?: Array<{
        items?: Array<{
          description?: string | null;
          priceString?: string | null;
        }>;
      }>;
    } | null;
  } | null;
  structuredContent?: {
    primaryLine?: Array<{ body?: string | null }> | null;
  } | null;
  badges?: Array<{ text?: string | null }> | null;
  paymentMessages?: Array<{ text?: string | null }> | null;
  contextualPictures?: Array<{ picture?: string | null }> | null;
}

function extractPriceLine(line: RawPriceLine | null | undefined): {
  formatted: string | null;
  originalFormatted: string | null;
  qualifier: string | null;
} {
  if (!line) return { formatted: null, originalFormatted: null, qualifier: null };

  if (Array.isArray(line.orderedComponents) && line.orderedComponents.length > 0) {
    let formatted: string | null = null;
    let originalFormatted: string | null = null;
    let qualifier: string | null = null;
    for (const component of line.orderedComponents) {
      if (component.discountedPrice) formatted = component.discountedPrice;
      else if (component.price && !formatted) formatted = component.price;
      if (component.originalPrice) originalFormatted = component.originalPrice;
      if (component.qualifier) qualifier = component.qualifier;
    }
    return { formatted, originalFormatted, qualifier };
  }

  return {
    formatted: line.discountedPrice ?? line.price ?? null,
    originalFormatted: line.originalPrice ?? null,
    qualifier: line.qualifier ?? null,
  };
}

function parsePrice(
  raw: RawSearchResult["structuredDisplayPrice"],
  currency: string,
  locale: string,
): ListingPrice {
  const primary = extractPriceLine(raw?.primaryLine);
  const secondary = extractPriceLine(raw?.secondaryLine);

  const formatted = primary.formatted ?? secondary.formatted;
  const originalFormatted = primary.originalFormatted ?? secondary.originalFormatted;
  const qualifier = primary.qualifier ?? secondary.qualifier;

  const breakdown: PriceBreakdownItem[] = [];
  for (const group of raw?.explanationData?.priceDetails ?? []) {
    for (const item of group.items ?? []) {
      if (!item.description || !item.priceString) continue;
      breakdown.push({
        description: item.description,
        priceFormatted: item.priceString,
        amount: parseLocalizedNumber(item.priceString, locale),
      });
    }
  }

  return {
    amount: parseLocalizedNumber(formatted, locale),
    originalAmount: parseLocalizedNumber(originalFormatted, locale),
    currency,
    formatted,
    originalFormatted,
    qualifier,
    breakdown,
  };
}

function parseRating(localized: string | null | undefined, a11yLabel: string | null | undefined) {
  const text = localized?.trim() || null;
  if (!text) return { average: null, reviewCount: null, localized: null };

  // Localized string examples: "4.94 (345)", "4,94 (345)", "5.0 (12)", "New"
  const match = /^(\d+[.,]\d+|\d+)\s*(?:\(([\d.,\s]+)\))?/.exec(text);
  let average: number | null = null;
  let reviewCount: number | null = null;

  if (match) {
    const avgParsed = Number.parseFloat(match[1]!.replace(",", "."));
    if (Number.isFinite(avgParsed)) average = avgParsed;
    if (match[2]) {
      const countDigits = match[2].replace(/[^\d]/g, "");
      if (countDigits) reviewCount = Number.parseInt(countDigits, 10);
    }
  }

  if (reviewCount === null && a11yLabel) {
    const countMatch = /(\d[\d,\s]*)\s+review/i.exec(a11yLabel);
    if (countMatch?.[1]) {
      reviewCount = Number.parseInt(countMatch[1].replace(/[^\d]/g, ""), 10);
    }
  }

  return { average, reviewCount, localized: text };
}

export function normalizeListing(
  rawInput: unknown,
  options: { domain: AirbnbDomain; currency: string; locale: string },
): Listing | null {
  if (!rawInput || typeof rawInput !== "object") return null;
  const raw = rawInput as RawSearchResult;
  const encodedId = raw.demandStayListing?.id;
  if (!encodedId) return null;
  const id = decodeListingId(encodedId);
  if (!id) return null;

  const coord = raw.demandStayListing?.location?.coordinate;
  const coordinates =
    coord && typeof coord.latitude === "number" && typeof coord.longitude === "number"
      ? { lat: coord.latitude, lng: coord.longitude }
      : null;

  const name =
    raw.nameLocalized?.localizedStringWithTranslationPreference ??
    raw.demandStayListing?.description?.name?.localizedStringWithTranslationPreference ??
    null;

  const details = (raw.structuredContent?.primaryLine ?? [])
    .map((line) => line.body?.trim())
    .filter((body): body is string => Boolean(body));

  const badges = (raw.badges ?? [])
    .map((badge) => badge.text?.trim())
    .filter((text): text is string => Boolean(text));

  const highlights = (raw.paymentMessages ?? [])
    .map((msg) => msg.text?.trim())
    .filter((text): text is string => Boolean(text));

  const photos = (raw.contextualPictures ?? [])
    .map((pic) => pic.picture?.trim())
    .filter((url): url is string => Boolean(url));

  return {
    id,
    url: `https://${options.domain.wwwHost}/rooms/${id}`,
    title: raw.title?.trim() || name || `Listing ${id}`,
    name,
    subtitle: raw.subtitle?.trim() || null,
    location: raw.eyebrowLocation?.trim() || null,
    price: parsePrice(raw.structuredDisplayPrice, options.currency, options.locale),
    rating: parseRating(raw.avgRatingLocalized, raw.avgRatingA11yLabel),
    coordinates,
    details,
    badges,
    highlights,
    photos,
  };
}
