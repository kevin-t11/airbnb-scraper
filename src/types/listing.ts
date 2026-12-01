/** Normalized Airbnb stay listing types returned by `/search` and `/url`. */

export const SORT_ORDERS = ["relevance", "price_asc", "price_desc", "rating_desc"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export interface PriceBreakdownItem {
  description: string;
  priceFormatted: string;
  amount: number | null;
}

export interface ListingPrice {
  /** Parsed numeric price in `currency` (discounted price if on sale). */
  amount: number | null;
  /** Parsed original numeric price before discount, when discounted. */
  originalAmount: number | null;
  currency: string;
  /** Formatted price text as displayed by Airbnb, e.g. `$444`. */
  formatted: string | null;
  /** Formatted original price when discounted, e.g. `$615`. */
  originalFormatted: string | null;
  /** Price qualifier text, e.g. `for 5 nights` or `night`. */
  qualifier: string | null;
  /** Itemized breakdown when provided by Airbnb's explanation data. */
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
}
