/**
 * Airbnb country domains with their default currency and locale (extracted from Airbnb's `coreV2` bundle).
 * The domain affects how prices are displayed (for example `airbnb.co.uk` and EU domains include taxes upfront).
 */
import { AIRBNB_CURRENCIES } from "./currencies";

export interface AirbnbDomain {
  /** Apex host without `www.`, e.g. `airbnb.co.uk`. */
  host: string;
  /** Full request host with `www.`, e.g. `www.airbnb.co.uk`. */
  wwwHost: string;
  /** Default supported currency for this domain (falls back to `USD` if Airbnb's legacy currency isn't supported). */
  currency: string;
  /** Default locale for this domain, e.g. `en-GB`. */
  locale: string;
}

const RAW_DOMAINS: ReadonlyArray<readonly [host: string, currency: string, locale: string]> = [
  ["airbnb.com", "USD", "en"],
  ["airbnb.de", "EUR", "de"],
  ["airbnb.it", "EUR", "it"],
  ["airbnb.es", "EUR", "es"],
  ["airbnb.fr", "EUR", "fr"],
  ["airbnb.com.br", "BRL", "pt"],
  ["airbnb.dk", "DKK", "da"],
  ["airbnb.co.uk", "GBP", "en-GB"],
  ["airbnb.ru", "RUB", "ru"],
  ["airbnb.pl", "PLN", "pl"],
  ["airbnb.co.kr", "KRW", "ko"],
  ["airbnb.cz", "CZK", "cs"],
  ["airbnb.hu", "HUF", "hu"],
  ["airbnb.at", "EUR", "de-AT"],
  ["airbnb.pt", "EUR", "pt-PT"],
  ["airbnb.gr", "EUR", "el"],
  ["airbnb.com.tr", "TRY", "tr"],
  ["airbnb.nl", "EUR", "nl"],
  ["airbnb.se", "SEK", "sv"],
  ["airbnb.com.tw", "TWD", "zh-TW"],
  ["airbnb.com.hk", "HKD", "zh-HK"],
  ["airbnb.com.sg", "SGD", "en-SG"],
  ["airbnb.co.id", "IDR", "id"],
  ["airbnb.com.my", "MYR", "ms"],
  ["airbnb.com.au", "AUD", "en-AU"],
  ["airbnb.jp", "JPY", "ja"],
  ["airbnb.is", "EUR", "is"],
  ["airbnb.no", "NOK", "no"],
  ["airbnb.ch", "CHF", "de-CH"],
  ["airbnb.co.nz", "NZD", "en-NZ"],
  ["airbnb.ca", "CAD", "en-CA"],
  ["airbnb.be", "EUR", "nl-BE"],
  ["airbnb.fi", "EUR", "fi"],
  ["airbnb.ie", "EUR", "en-IE"],
  ["airbnb.cat", "EUR", "ca"],
  ["airbnb.co.in", "INR", "en-IN"],
  ["airbnb.cn", "CNY", "zh-CN"],
  ["airbnb.mx", "MXN", "es-419"],
  ["airbnb.cl", "CLP", "es-XL"],
  ["airbnb.co.cr", "CRC", "es-XL"],
  ["airbnb.co.ve", "USD", "es-XL"],
  ["airbnb.com.ar", "ARS", "es-AR"],
  ["airbnb.com.bo", "USD", "es-XL"],
  ["airbnb.com.bz", "USD", "es-XL"],
  ["airbnb.com.co", "COP", "es-XL"],
  ["airbnb.com.ec", "USD", "es-XL"],
  ["airbnb.com.gt", "USD", "es-419"],
  ["airbnb.com.hn", "USD", "es-419"],
  ["airbnb.com.ni", "USD", "es-419"],
  ["airbnb.com.pa", "USD", "es-419"],
  ["airbnb.com.pe", "PEN", "es-XL"],
  ["airbnb.com.py", "USD", "es-AR"],
  ["airbnb.com.sv", "USD", "es-419"],
  ["airbnb.com.mt", "EUR", "en"],
  ["airbnb.gy", "USD", "en"],
  ["airbnb.ae", "AED", "en"],
  ["airbnb.co.il", "ILS", "he"],
  ["airbnb.co.th", "THB", "th"],
  ["airbnb.com.ph", "PHP", "tl"],
  ["airbnb.com.vn", "VND", "vi"],
  ["airbnb.co.za", "ZAR", "en"],
  ["airbnb.lu", "EUR", "fr"],
  ["airbnb.com.hr", "EUR", "hr"],
  ["airbnb.com.kh", "USD", "en"],
  ["airbnb.com.ua", "UAH", "uk"],
  ["airbnb.la", "USD", "en"],
  ["airbnb.kg", "USD", "ky"],
  ["airbnb.al", "USD", "sq"],
  ["airbnb.am", "USD", "hy"],
  ["airbnb.az", "USD", "az"],
  ["airbnb.ba", "USD", "bs"],
  ["airbnb.com.ee", "EUR", "et"],
  ["airbnb.com.ro", "RON", "ro"],
  ["airbnb.lt", "EUR", "lt"],
  ["airbnb.lv", "EUR", "lv"],
  ["airbnb.me", "EUR", "sr-ME"],
  ["airbnb.rs", "USD", "sr"],
  ["airbnb.si", "EUR", "sl"],
  ["airbnb.org", "USD", "en"],
  ["airbnb.design", "USD", "en"],
];

export const AIRBNB_DOMAINS: ReadonlyMap<string, AirbnbDomain> = new Map(
  RAW_DOMAINS.map(([host, rawCurrency, locale]) => {
    const currency = AIRBNB_CURRENCIES.has(rawCurrency) ? rawCurrency : "USD";
    return [host, { host, wwwHost: `www.${host}`, currency, locale }];
  }),
);

export const DEFAULT_DOMAIN: AirbnbDomain = AIRBNB_DOMAINS.get("airbnb.com")!;

/** Resolves `www.airbnb.co.uk`, `airbnb.co.uk`, or a country TLD suffix like `co.uk` -> `AirbnbDomain`. */
export function resolveDomain(input: string): AirbnbDomain | null {
  const cleaned = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (!cleaned) return null;
  const direct = AIRBNB_DOMAINS.get(cleaned);
  if (direct) return direct;
  if (!cleaned.startsWith("airbnb.")) {
    return AIRBNB_DOMAINS.get(`airbnb.${cleaned}`) ?? null;
  }
  return null;
}
