import type { Minor } from '../money.js';
import { parseAmountToMinor } from '../money.js';

/**
 * Plumbing shared by the transaction parser (parseCsv) and the positions/holdings
 * parser (parsePositions): case-insensitive column lookup, preamble stripping, and
 * scaled-integer number parsing. Both parsers accept different adapter configs but
 * share these mechanics, so they live here rather than being duplicated.
 */

/** Number-format knobs common to both adapter configs. */
export interface NumberFormat {
  decimalSeparator: string;
  thousandsSeparator: string;
  minorUnitsPerMajor: number;
}

/** Case-insensitive lookup of a column value from a parsed CSV row. */
export function field(row: Record<string, string>, columnName: string): string | undefined {
  if (columnName in row) return row[columnName];
  const lower = columnName.toLowerCase();
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === lower) return row[key];
  }
  return undefined;
}

/**
 * Parse an optional numeric column into scaled integer units. `scale` overrides
 * the config's minor-units (used for share quantities, which scale by
 * QUANTITY_SCALE rather than the currency's minor units). Returns undefined for a
 * missing/blank/unparseable cell.
 */
export function parseNumeric(
  row: Record<string, string>,
  fmt: NumberFormat,
  columnName: string,
  scale?: number,
): number | undefined {
  const raw = field(row, columnName);
  if (raw == null || raw.trim() === '') return undefined;
  const value = parseAmountToMinor(raw, {
    decimalSeparator: fmt.decimalSeparator,
    thousandsSeparator: fmt.thousandsSeparator,
    minorUnitsPerMajor: scale ?? fmt.minorUnitsPerMajor,
  });
  return value ?? undefined;
}

/** Alias for readability where the parsed value is money in minor units. */
export type { Minor };

export interface PreambleOptions {
  /** If set, drop everything before the first line containing this substring. */
  headerContains?: string;
  /** Otherwise, drop this many leading lines. */
  skipLines: number;
}

/**
 * Strip a leading UTF-8 BOM and any variable-length preamble some exports prepend
 * before the real header. `headerContains` (keep from the first line containing the
 * marker) wins over `skipLines` when it matches. Returns the trimmed text and how
 * many lines were dropped (for accurate source-line numbers in errors).
 */
export function stripPreamble(csvText: string, opts: PreambleOptions): { text: string; droppedLines: number } {
  let text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  let droppedLines = 0;
  if (opts.headerContains) {
    const lines = text.split(/\r?\n/);
    const idx = lines.findIndex((l) => l.includes(opts.headerContains!));
    if (idx > 0) {
      text = lines.slice(idx).join('\n');
      droppedLines = idx;
    }
  } else if (opts.skipLines > 0) {
    text = text.split(/\r?\n/).slice(opts.skipLines).join('\n');
    droppedLines = opts.skipLines;
  }
  return { text, droppedLines };
}
