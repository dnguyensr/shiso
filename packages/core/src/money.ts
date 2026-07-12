/**
 * Money is represented throughout Shiso as an integer number of minor units
 * (e.g. cents for USD). This avoids binary floating-point rounding errors when
 * summing thousands of transactions. Convert to/from display strings only at
 * the edges (CSV parsing in, formatting out).
 */
export type Minor = number;

/**
 * Share quantities are stored as an integer number of micro-shares (1e-6 of a
 * share) for the same reason money uses minor units: fractional shares (reinvested
 * dividends, fractional-share buys) must not accumulate binary float error. Six
 * decimals covers equity/fund fractional-share reporting. Parse with
 * parseAmountToMinor(raw, { minorUnitsPerMajor: QUANTITY_SCALE }).
 */
export const QUANTITY_SCALE = 1_000_000;

export interface ParseAmountOptions {
  /** Character used to separate the integer part from the fraction. Default '.'. */
  decimalSeparator?: string;
  /** Character used to group thousands (stripped before parsing). Default ','. */
  thousandsSeparator?: string;
  /** Number of minor units per major unit (100 for USD/EUR, 0 for JPY). Default 100. */
  minorUnitsPerMajor?: number;
}

/**
 * Parse a human/institution-formatted amount string into integer minor units.
 * Handles surrounding whitespace, currency symbols, thousands separators,
 * parenthesized negatives — e.g. "(1,234.56)" and "-$1,234.56" both -> -123456.
 * Returns null when the string has no parseable numeric content.
 */
export function parseAmountToMinor(raw: string, opts: ParseAmountOptions = {}): Minor | null {
  const {
    decimalSeparator = '.',
    thousandsSeparator = ',',
    minorUnitsPerMajor = 100,
  } = opts;

  if (raw == null) return null;
  let s = String(raw).trim();
  if (s === '') return null;

  // Parenthesized negative accounting notation: (123.45)
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }

  // Strip currency symbols / letters / spaces, keep digits, sign, separators.
  const allowed = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '+', decimalSeparator, thousandsSeparator]);
  let cleaned = '';
  for (const ch of s) {
    if (allowed.has(ch)) cleaned += ch;
  }

  if (thousandsSeparator) cleaned = cleaned.split(thousandsSeparator).join('');
  // Normalize decimal separator to '.'
  if (decimalSeparator !== '.') cleaned = cleaned.split(decimalSeparator).join('.');

  if (cleaned.startsWith('-')) {
    negative = !negative;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  if (cleaned === '' || cleaned === '.') return null;

  const dot = cleaned.indexOf('.');
  // Reject anything that isn't a single optional decimal point over digits.
  if (dot !== -1 && cleaned.indexOf('.', dot + 1) !== -1) return null;
  if (!/^\d*\.?\d*$/.test(cleaned)) return null;

  const decimals = String(minorUnitsPerMajor).length - 1; // 100 -> 2, 1 -> 0
  let intPart: string;
  let fracPart: string;
  if (dot === -1) {
    intPart = cleaned;
    fracPart = '';
  } else {
    intPart = cleaned.slice(0, dot);
    fracPart = cleaned.slice(dot + 1);
  }
  fracPart = (fracPart + '0'.repeat(decimals)).slice(0, decimals);

  const major = intPart === '' ? 0 : Number.parseInt(intPart, 10);
  const minor = decimals === 0 ? 0 : Number.parseInt(fracPart || '0', 10);
  const total = major * minorUnitsPerMajor + minor;
  return negative ? -total : total;
}

/** Format integer minor units back to a plain decimal string, e.g. -123456 -> "-1234.56". */
export function formatMinor(value: Minor, minorUnitsPerMajor = 100): string {
  const decimals = String(minorUnitsPerMajor).length - 1;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (decimals === 0) return `${sign}${abs}`;
  const major = Math.floor(abs / minorUnitsPerMajor);
  const minor = abs % minorUnitsPerMajor;
  return `${sign}${major}.${String(minor).padStart(decimals, '0')}`;
}

/**
 * Format integer minor units as a localized currency string. The minor-units
 * exponent is taken from the currency itself (USD/EUR → 2, JPY → 0, BHD → 3),
 * which matches how amounts are scaled on import, so a JPY account renders "¥1,000"
 * and a USD one "$1,234.56". Unknown/malformed currency codes fall back to USD
 * formatting rather than throwing.
 */
export function formatMoney(value: Minor, currency = 'USD', locale?: string): string {
  let fmt: Intl.NumberFormat;
  try {
    fmt = new Intl.NumberFormat(locale, { style: 'currency', currency });
  } catch {
    fmt = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' });
  }
  const decimals = fmt.resolvedOptions().maximumFractionDigits ?? 2;
  return fmt.format(value / 10 ** decimals);
}
