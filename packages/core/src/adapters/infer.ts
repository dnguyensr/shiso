import Papa from 'papaparse';
import { parseDate } from '../dates.js';
import { adapterConfigSchema, type AdapterConfig } from './types.js';

/**
 * Heuristic adapter authoring aids. `sampleCsv` splits raw CSV into a header row
 * plus a few data rows for the mapping grid; `inferAdapter` makes a best guess at
 * the column mapping, date format, amount strategy, and separators. Both are pure
 * and unit-tested against real institution headers. The editor uses them only to
 * *prefill* the form — the user can override every field, and the live preview
 * runs the very same `parseCsv` the importer uses, so a saved adapter behaves
 * identically to what the preview showed.
 */

/** Date formats tried during inference, most-specific/common first. Because the
 * date tokens accept 1–2 digits, `MM/DD/YYYY` already covers unpadded `M/D`. */
const DATE_FORMATS = [
  'YYYY-MM-DD',
  'YYYY/MM/DD',
  'MM/DD/YYYY',
  'DD/MM/YYYY',
  'MM-DD-YYYY',
  'MMM DD, YYYY',
  'MMMM DD, YYYY',
  'DD MMM YYYY',
  'MMM D YYYY',
];

export interface CsvSample {
  /** The detected header row, trimmed. */
  headers: string[];
  /** Data rows following the header (up to the requested max). */
  rows: string[][];
  /** Number of preamble lines dropped before the header (some exports prepend a
   * summary block). Maps directly to `AdapterConfig.skipLines`. */
  skipLines: number;
}

const NUMERIC_RE = /^\s*[-+(]?\s*[$€£]?\s*\d[\d.,\s]*\)?\s*$/;
const KEYWORDS = {
  date: ['date', 'posted', 'posting', 'run date', 'trans date'],
  description: ['description', 'payee', 'merchant', 'name', 'details'],
  memo: ['memo', 'notes', 'note'],
  amount: ['amount', 'amt'],
  debit: ['debit', 'withdrawal', 'withdrawals'],
  credit: ['credit', 'deposit', 'deposits'],
  balance: ['balance', 'running bal', 'bal'],
  externalId: ['reference', 'transaction id', 'ref number', 'confirmation'],
  categoryHint: ['category'],
};

const norm = (s: string) => s.trim().toLowerCase();
const looksNumeric = (v: string) => v.trim() !== '' && NUMERIC_RE.test(v);
const matchesAny = (header: string, needles: string[]) => needles.some((n) => norm(header).includes(n));

/** Does a raw row look like a header (labels) rather than data (dates/numbers)? */
function looksLikeHeader(cells: string[]): boolean {
  const nonEmpty = cells.filter((c) => c.trim() !== '');
  if (nonEmpty.length < 2) return false;
  const known = nonEmpty.some((c) => Object.values(KEYWORDS).some((ks) => matchesAny(c, ks)));
  const texty = nonEmpty.filter((c) => /[a-z]/i.test(c) && !looksNumeric(c)).length;
  return known || texty >= Math.ceil(nonEmpty.length / 2);
}

/**
 * Permissively split CSV text into a header row + sample data rows, skipping any
 * leading preamble. Delimiter is auto-detected. No adapter needed — this is what
 * seeds the mapping grid before a config exists.
 */
export function sampleCsv(csvText: string, maxRows = 20): CsvSample {
  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  // Keep empty lines so a row index equals its physical line number — this makes
  // `skipLines` line up exactly with parseCsv's raw-line slicing when a preamble
  // contains blank lines.
  const parsed = Papa.parse<string[]>(text, { header: false, skipEmptyLines: false });
  const data = (parsed.data ?? []).map((r) => r.map((c) => (c ?? '').trim()));
  if (data.length === 0) return { headers: [], rows: [], skipLines: 0 };

  // Find the header: first row (within the first 15) that looks like labels.
  let headerIdx = data.slice(0, 15).findIndex(looksLikeHeader);
  if (headerIdx < 0) headerIdx = 0;

  const isEmpty = (r: string[]) => r.every((c) => c.trim() === '');
  const rows = data.slice(headerIdx + 1).filter((r) => !isEmpty(r)).slice(0, maxRows);
  return { headers: data[headerIdx]!, rows, skipLines: headerIdx };
}

export interface InferResult {
  config: AdapterConfig;
  /** Fields the inference could not confidently determine (shown as hints). */
  warnings: string[];
}

/** Column values across the sample, for one column index. */
const columnValues = (rows: string[][], col: number) => rows.map((r) => r[col] ?? '').filter((v) => v.trim() !== '');

/** Best-fitting date format for a column, and the fraction of values it parses. */
function detectDateFormat(values: string[]): { format: string; rate: number } {
  let best = { format: DATE_FORMATS[0]!, rate: 0 };
  if (values.length === 0) return best;
  for (const format of DATE_FORMATS) {
    const hits = values.filter((v) => parseDate(v, format) !== null).length;
    const rate = hits / values.length;
    if (rate > best.rate) best = { format, rate };
  }
  return best;
}

/** Guess decimal/thousands separators from sample amount values (European vs US). */
function detectSeparators(values: string[]): { decimal: string; thousands: string } {
  for (const v of values) {
    const m = v.match(/[.,](\d{1,})\s*\)?\s*$/); // trailing group after the last separator
    if (!m) continue;
    const sepIndex = v.lastIndexOf(m[0]![0]!);
    const sep = v[sepIndex];
    // A trailing 2-digit group after ',' with '.' used earlier => European (1.234,56).
    if (sep === ',' && m[1]!.length <= 2) return { decimal: ',', thousands: '.' };
    if (sep === '.' && m[1]!.length <= 2) return { decimal: '.', thousands: ',' };
  }
  return { decimal: '.', thousands: ',' };
}

/**
 * Infer a full adapter config from a header row and sample data rows. Always
 * returns a schema-valid config (falling back to the first column where a field
 * can't be found) plus a list of low-confidence `warnings` for the UI to surface.
 */
export function inferAdapter(headers: string[], rows: string[][]): InferResult {
  const warnings: string[] = [];
  const ref = (col: number) => headers[col]?.trim() || String(col);
  const cols = headers.map((_, i) => i);

  const dateStats = cols.map((c) => detectDateFormat(columnValues(rows, c)));
  const numericRate = cols.map((c) => {
    const vals = columnValues(rows, c);
    return vals.length ? vals.filter(looksNumeric).length / vals.length : 0;
  });

  // ---- date column: header keyword, tie-broken by parse rate -----------------
  const headerDate = cols.filter((c) => matchesAny(ref(c), KEYWORDS.date));
  const dateCol =
    (headerDate.length
      ? headerDate.sort((a, b) => dateStats[b]!.rate - dateStats[a]!.rate)[0]
      : cols.slice().sort((a, b) => dateStats[b]!.rate - dateStats[a]!.rate)[0]) ?? 0;
  if (dateStats[dateCol]!.rate < 0.5) warnings.push('date');
  const dateFormat = dateStats[dateCol]!.rate > 0 ? dateStats[dateCol]!.format : 'MM/DD/YYYY';

  // ---- amount: debit/credit pair, else a single signed column ----------------
  const debitCol = cols.find((c) => matchesAny(ref(c), KEYWORDS.debit));
  const creditCol = cols.find((c) => matchesAny(ref(c), KEYWORDS.credit));
  const balanceCol = cols.find((c) => matchesAny(ref(c), KEYWORDS.balance));

  let amount: AdapterConfig['amount'];
  const amountValuesFor = (c: number) => columnValues(rows, c);
  if (debitCol !== undefined && creditCol !== undefined) {
    amount = { kind: 'debitCredit', debitColumn: ref(debitCol), creditColumn: ref(creditCol), debitIsNegative: true };
  } else {
    const headerAmount = cols.find((c) => matchesAny(ref(c), KEYWORDS.amount));
    const numericCol =
      headerAmount ??
      cols
        .filter((c) => c !== dateCol && c !== balanceCol && numericRate[c]! > 0.5)
        .sort((a, b) => numericRate[b]! - numericRate[a]!)[0];
    if (numericCol === undefined) {
      warnings.push('amount');
      amount = { kind: 'signed', column: ref(cols.find((c) => c !== dateCol) ?? 0), negativeIsDebit: true, invert: false };
    } else {
      amount = { kind: 'signed', column: ref(numericCol), negativeIsDebit: true, invert: false };
    }
  }

  const sepSource =
    amount.kind === 'signed' ? amountValuesFor(cols.find((c) => ref(c) === amount.column) ?? 0) : [];
  const { decimal, thousands } = detectSeparators(sepSource);

  // ---- description + optional columns ----------------------------------------
  const usedForAmount = new Set(
    amount.kind === 'debitCredit' ? [debitCol, creditCol] : [cols.find((c) => ref(c) === amount.column)],
  );
  const isFree = (c: number) => c !== dateCol && c !== balanceCol && !usedForAmount.has(c);

  const headerDesc = cols.find((c) => isFree(c) && matchesAny(ref(c), KEYWORDS.description));
  const fallbackDesc = cols
    .filter(isFree)
    .sort((a, b) => {
      const len = (col: number) => columnValues(rows, col).reduce((s, v) => s + v.length, 0);
      return len(b) - len(a);
    })[0];
  const descCol = headerDesc ?? fallbackDesc ?? cols.find((c) => c !== dateCol) ?? 0;
  if (headerDesc === undefined) warnings.push('description');

  const findOptional = (needles: string[], exclude: Set<number>) => {
    const c = cols.find((col) => matchesAny(ref(col), needles) && !exclude.has(col));
    return c !== undefined ? ref(c) : undefined;
  };
  const claimed = new Set<number>([dateCol, descCol, ...usedForAmount].filter((c): c is number => c !== undefined));
  const memo = findOptional(KEYWORDS.memo, claimed);
  const externalId = findOptional(KEYWORDS.externalId, claimed);
  const categoryHint = findOptional(KEYWORDS.categoryHint, claimed);

  const columns: AdapterConfig['columns'] = {
    date: ref(dateCol),
    description: ref(descCol),
    ...(memo ? { memo } : {}),
    ...(balanceCol !== undefined ? { balance: ref(balanceCol) } : {}),
    ...(externalId ? { externalId } : {}),
    ...(categoryHint ? { categoryHint } : {}),
  };

  const config = adapterConfigSchema.parse({
    columns,
    amount,
    dateFormat,
    decimalSeparator: decimal,
    thousandsSeparator: thousands,
    hasHeader: true,
  });

  return { config, warnings };
}
