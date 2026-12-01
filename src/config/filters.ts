/**
 * Complete Airbnb search filter catalog (extracted from Airbnb's live `StaysSearch` filter panel).
 * Callers can pass either human-readable names (e.g. `"wifi"`, `"pool"`, `"house"`, `"en"`)
 * or raw Airbnb numeric/string IDs.
 */

export const AMENITY_IDS: Readonly<Record<string, string>> = {
  wifi: "4",
  air_conditioning: "5",
  ac: "5",
  pool: "7",
  kitchen: "8",
  free_parking: "9",
  parking: "9",
  smoking_allowed: "11",
  gym: "15",
  breakfast: "16",
  hot_tub: "25",
  indoor_fireplace: "27",
  fireplace: "27",
  heating: "30",
  washer: "33",
  dryer: "34",
  smoke_alarm: "35",
  carbon_monoxide_alarm: "36",
  hair_dryer: "45",
  iron: "46",
  dedicated_workspace: "47",
  workspace: "47",
  self_check_in: "51",
  tv: "58",
  ev_charger: "97",
  bbq_grill: "99",
  crib: "286",
  king_bed: "1000",
};

export const ACCESSIBILITY_IDS: Readonly<Record<string, string>> = {
  step_free_access: "110",
  wide_entrance: "111",
  disabled_parking: "114",
  step_free_bedroom: "115",
  wide_bedroom_entrance: "116",
  step_free_bathroom: "120",
  wide_bathroom_entrance: "121",
  ceiling_hoist: "291",
  shower_grab_bar: "294",
  toilet_grab_bar: "295",
  step_free_shower: "296",
  shower_chair: "297",
};

export const ROOM_TYPE_MAP: Readonly<Record<string, string>> = {
  entire_home: "Entire home/apt",
  entire_place: "Entire home/apt",
  "entire home/apt": "Entire home/apt",
  private_room: "Private room",
  "private room": "Private room",
  hotel_room: "Hotel room",
  "hotel room": "Hotel room",
  shared_room: "Shared room",
  "shared room": "Shared room",
};

export const PROPERTY_TYPE_IDS: Readonly<Record<string, { filterName: "l2PropertyTypeIds" | "kgAndTags"; value: string }>> = {
  house: { filterName: "l2PropertyTypeIds", value: "1" },
  guesthouse: { filterName: "l2PropertyTypeIds", value: "2" },
  apartment: { filterName: "l2PropertyTypeIds", value: "3" },
  hotel: { filterName: "kgAndTags", value: "Tag:9613" },
};

export const LOCATION_TAG_IDS: Readonly<Record<string, string>> = {
  waterfront: "Tag:686",
  beachfront: "Tag:789",
  hotel: "Tag:9613",
};

export const HOST_LANGUAGES: Readonly<Record<string, string>> = {
  english: "en",
  hindi: "hi",
  gujarati: "gu",
  bengali: "bn",
  kannada: "kn",
  punjabi: "pa",
  tamil: "ta",
  telugu: "te",
  urdu: "ur",
  spanish: "es",
  french: "fr",
  german: "de",
  italian: "it",
  portuguese: "pt",
  japanese: "ja",
  korean: "ko",
  chinese: "zh",
  russian: "ru",
  arabic: "ar",
  dutch: "nl",
  swedish: "sv",
  norwegian: "no",
  danish: "da",
  finnish: "fi",
  polish: "pl",
  turkish: "tr",
  greek: "el",
  hebrew: "he",
  thai: "th",
  vietnamese: "vi",
  indonesian: "id",
  malay: "ms",
  czech: "cs",
  hungarian: "hu",
  romanian: "ro",
  ukrainian: "uk",
  croatian: "hr",
  catalan: "ca",
  persian: "fa",
  swahili: "sw",
  tagalog: "tl",
  filipino: "fil",
  sign_language: "sgn",
};

const normalizeKey = (raw: string) => raw.trim().toLowerCase().replace(/[\s-]+/g, "_");

export function resolveAmenity(value: string): string | null {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  const key = normalizeKey(trimmed);
  return AMENITY_IDS[key] ?? ACCESSIBILITY_IDS[key] ?? null;
}

export function resolveAccessibility(value: string): string | null {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  return ACCESSIBILITY_IDS[normalizeKey(trimmed)] ?? null;
}

export function resolveRoomType(value: string): string | null {
  const trimmed = value.trim();
  return ROOM_TYPE_MAP[trimmed.toLowerCase()] ?? ROOM_TYPE_MAP[normalizeKey(trimmed)] ?? null;
}

export function resolvePropertyType(value: string): { filterName: "l2PropertyTypeIds" | "kgAndTags"; value: string } | null {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return { filterName: "l2PropertyTypeIds", value: trimmed };
  return PROPERTY_TYPE_IDS[normalizeKey(trimmed)] ?? null;
}

export function resolveHostLanguage(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (/^[a-z]{2,3}$/.test(trimmed)) return trimmed;
  return HOST_LANGUAGES[normalizeKey(trimmed)] ?? null;
}

export function resolveLocationTag(value: string): string | null {
  const trimmed = value.trim();
  if (/^Tag:\d+$/.test(trimmed)) return trimmed;
  return LOCATION_TAG_IDS[normalizeKey(trimmed)] ?? null;
}

export const FILTER_CATALOG = {
  roomTypes: [...new Set(Object.values(ROOM_TYPE_MAP))],
  roomTypeAliases: ["entire_home", "private_room", "hotel_room", "shared_room"],
  propertyTypes: Object.keys(PROPERTY_TYPE_IDS),
  amenities: AMENITY_IDS,
  accessibility: ACCESSIBILITY_IDS,
  locationTags: LOCATION_TAG_IDS,
  bookingOptions: ["instantBook", "selfCheckIn", "freeCancellation", "allowsPets"],
  topTierStays: ["superhost", "guestFavorite", "luxe"],
  roomsAndBeds: ["minBedrooms", "minBeds", "minBathrooms", "privateBathroom"],
  pricing: ["priceMin", "priceMax", "priceFilterType (nightly | total)"],
  hostLanguages: HOST_LANGUAGES,
};
