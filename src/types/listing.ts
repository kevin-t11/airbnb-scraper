/** Normalized Airbnb stay listing & full PDP detail types. */

export const SORT_ORDERS = ["relevance", "price_asc", "price_desc", "rating_desc"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export interface PriceBreakdownItem {
  description: string;
  priceFormatted: string;
  amount: number | null;
}

export interface ListingPrice {
  amount: number | null;
  originalAmount: number | null;
  currency: string;
  formatted: string | null;
  originalFormatted: string | null;
  qualifier: string | null;
  breakdown: PriceBreakdownItem[];
}

export interface ListingRating {
  average: number | null;
  reviewCount: number | null;
  localized: string | null;
}

export interface ListingCoordinates {
  lat: number;
  lng: number;
}

export interface ListingAmenityItem {
  title: string;
  subtitle: string | null;
  available: boolean;
}

export interface ListingAmenityGroup {
  category: string;
  items: ListingAmenityItem[];
}

export interface ListingHost {
  id: string | null;
  name: string | null;
  title: string | null;
  isSuperhost: boolean;
  isVerified: boolean;
  profilePictureUrl: string | null;
  ratingAverage: number | null;
  ratingCount: number | null;
  yearsHosting: number | null;
  monthsHosting: number | null;
  responseRate: string | null;
  responseTime: string | null;
  about: string | null;
  highlights: string[];
}

export interface ListingCoHost {
  id: string | null;
  name: string | null;
  profilePictureUrl: string | null;
  isVerified: boolean;
}

export interface ListingRuleItem {
  title: string;
  description: string | null;
}

export interface ListingRuleGroup {
  title: string;
  items: ListingRuleItem[];
}

export interface ListingThingsToKnow {
  houseRules: {
    description: string | null;
    groups: ListingRuleGroup[];
  };
  safetyAndProperty: {
    description: string | null;
    groups: ListingRuleGroup[];
  };
  disclaimers: string[];
}

export interface ListingSleepingArrangement {
  room: string;
  descriptions: string[];
  photos: string[];
}

export interface ListingRatingBreakdown {
  overall: number | null;
  reviewCount: number | null;
  accuracy: number | null;
  checkin: number | null;
  cleanliness: number | null;
  communication: number | null;
  location: number | null;
  value: number | null;
}

export interface ListingFullDetails {
  id: string;
  url: string;
  title: string | null;
  propertyType: string | null;
  spaceType: string | null;
  personCapacity: number | null;
  isLuxe: boolean;
  isNewListing: boolean;
  localizedLocation: string | null;
  coordinates: ListingCoordinates | null;
  description: string | null;
  descriptionHtml: string | null;
  highlights: Array<{ headline: string; body: string | null }>;
  amenities: {
    groups: ListingAmenityGroup[];
    available: string[];
    unavailable: string[];
  };
  host: ListingHost | null;
  coHosts: ListingCoHost[];
  thingsToKnow: ListingThingsToKnow;
  sleepingArrangements: ListingSleepingArrangement[];
  ratings: ListingRatingBreakdown;
  accessibilityFeatures: string[];
}

export interface Listing {
  id: string;
  url: string;
  title: string;
  name: string | null;
  subtitle: string | null;
  location: string | null;
  price: ListingPrice;
  rating: ListingRating;
  coordinates: ListingCoordinates | null;
  details: string[];
  badges: string[];
  highlights: string[];
  photos: string[];
  /** Populated when `includeDetails: true` is passed to `/search` or `/url`. */
  fullDetails?: ListingFullDetails | null;
}
