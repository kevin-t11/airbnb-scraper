/**
 * Locale-aware price number parser using `Intl.NumberFormat`.
 * Airbnb formats prices according to the request `locale` (e.g. `$1,234.56` in `en`,
 * `1.234,56 €` in `de`/`es`, `1 234,56 €` in `fr`, `₹1,23,456` in `en-IN`).
 */

interface LocaleNumberSeparators {
  group: string;
  decimal: string;
}

const separatorCache = new Map<string, LocaleNumberSeparators>();

function getSeparators(locale: string): LocaleNumberSeparators {
  const cached = separatorCache.get(locale);
  if (cached) return cached;

  let group = ",";
  let decimal = ".";
  try {
    const parts = new Intl.NumberFormat(locale).formatToParts(12345.67);
    group = parts.find((part) => part.type === "group")?.value ?? ",";
    decimal = parts.find((part) => part.type === "decimal")?.value ?? ".";
  } catch {
    // Unknown locale tag: fall back to standard English separators.
  }

  const resolved = { group, decimal };
  separatorCache.set(locale, resolved);
  return resolved;
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Parses a localized currency string into a JS number, e.g.:
 * - `"$444"` (`en`) -> `444`
 * - `"-$171.25"` (`en`) -> `-171.25`
 * - `"1.234,56 €"` (`de`) -> `1234.56`
 * - `"1\u202f234,50 €"` (`fr`) -> `1234.5`
 * - `"₹1,23,456"` (`en-IN`) -> `123456`
 */
export function parseLocalizedNumber(text: string | null | undefined, locale = "en"): number | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  const isNegative = /[-−]/.test(trimmed);
  const { group, decimal } = getSeparators(locale);

  // Keep only digits and the locale's group/decimal separators (including ASCII/Unicode spaces if group is a space).
  const isSpaceGroup = /\s/.test(group);
  let numeric = trimmed;

  // Strip currency symbols and letters while preserving digits, dots, commas, and spaces.
  numeric = numeric.replace(/[^\d.,\s\u00a0\u202f]/g, "").trim();
  if (!numeric) return null;

  if (isSpaceGroup) {
    numeric = numeric.replace(/[\s\u00a0\u202f]+/g, "");
  } else {
    numeric = numeric.replace(new RegExp(escapeRegex(group), "g"), "");
    numeric = numeric.replace(/[\s\u00a0\u202f]+/g, "");
  }

  if (decimal !== ".") {
    numeric = numeric.replace(new RegExp(escapeRegex(decimal), "g"), ".");
  }

  // Handle cases where a locale's decimal separator wasn't present but a fallback separator appears.
  const value = Number.parseFloat(numeric);
  if (!Number.isFinite(value)) return null;
  return isNegative ? -value : value;
}
