/**
 * Currencies supported by Airbnb's search API (47 ISO 4217 codes).
 * Any other code silently falls back to the domain's default currency, so requests are validated against this set.
 */
export const SUPPORTED_CURRENCIES = [
  "AED", "AUD", "BGN", "BRL", "CAD", "CHF", "CLP", "CNY", "COP", "CRC",
  "CZK", "DKK", "EGP", "EUR", "GBP", "GHS", "HKD", "HUF", "IDR", "ILS",
  "INR", "JPY", "KES", "KRW", "KZT", "MAD", "MXN", "MYR", "NOK", "NZD",
  "PEN", "PHP", "PLN", "QAR", "RON", "SAR", "SEK", "SGD", "THB", "TRY",
  "TWD", "UAH", "UGX", "USD", "UYU", "VND", "ZAR",
] as const;

export const AIRBNB_CURRENCIES: ReadonlySet<string> = new Set(SUPPORTED_CURRENCIES);

export function normalizeCurrency(value: string): string | null {
  const code = value.trim().toUpperCase();
  return AIRBNB_CURRENCIES.has(code) ? code : null;
}
