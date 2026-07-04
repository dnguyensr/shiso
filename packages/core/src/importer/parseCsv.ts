import Papa from 'papaparse';
import type { AdapterConfig } from '../adapters/types.js';
import { parseDate } from '../dates.js';
import { parseAmountToMinor, type Minor } from '../money.js';
import { contentHash, normalizeDescription } from '../hash.js';
import type { ParseResult, ParsedTransaction, RowError } from '../types.js';

/** Case-insensitive lookup of a column value from a parsed CSV row. */
function field(row: Record<string, string>, columnName: string): string | undefined {
  if (columnName in row) return row[columnName];
  const lower = columnName.toLowerCase();
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === lower) return row[key];
  }
  return undefined;
}

function resolveAmount(row: Record<string, string>, config: AdapterConfig): Minor | null {
  const opts = {
    decimalSeparator: config.decimalSeparator,
    thousandsSeparator: config.thousandsSeparator,
    minorUnitsPerMajor: config.minorUnitsPerMajor,
  };
  const strat = config.amount;
  if (strat.kind === 'signed') {
    const raw = field(row, strat.column);
    if (raw == null) return null;
    const value = parseAmountToMinor(raw, opts);
    if (value == null) return null;
    return strat.invert ? -value : value;
  }
  // debitCredit
  const debitRaw = field(row, strat.debitColumn) ?? '';
  const creditRaw = field(row, strat.creditColumn) ?? '';
  const debit = parseAmountToMinor(debitRaw, opts);
  const credit = parseAmountToMinor(creditRaw, opts);
  if (debit != null && debit !== 0) {
    return strat.debitIsNegative ? -Math.abs(debit) : Math.abs(debit);
  }
  if (credit != null && credit !== 0) {
    return strat.debitIsNegative ? Math.abs(credit) : -Math.abs(credit);
  }
  return null;
}

/**
 * Parse raw CSV text into normalized transactions using an institution adapter.
 * Rows that fail to parse are collected into `errors` (never silently dropped)
 * so the import wizard can show the user exactly what didn't map.
 */
export function parseCsv(csvText: string, config: AdapterConfig): ParseResult {
  // Strip a leading UTF-8 BOM some exports prepend before the header.
  let text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  let droppedLines = 0;
  if (config.headerContains) {
    // Drop a variable-length preamble: keep from the first line that looks like
    // the header (contains the marker substring) onward.
    const lines = text.split(/\r?\n/);
    const idx = lines.findIndex((l) => l.includes(config.headerContains!));
    if (idx > 0) {
      text = lines.slice(idx).join('\n');
      droppedLines = idx;
    }
  } else if (config.skipLines > 0) {
    text = text.split(/\r?\n/).slice(config.skipLines).join('\n');
    droppedLines = config.skipLines;
  }

  const parsed = Papa.parse<string[] | Record<string, string>>(text, {
    header: config.hasHeader,
    skipEmptyLines: 'greedy',
    delimiter: config.delimiter || undefined,
    transformHeader: (h) => h.trim(),
  });

  // Headerless exports parse to string[]; key each row by its column index so
  // the same field() lookup works for '0', '1', … column references.
  const rows: Record<string, string>[] = config.hasHeader
    ? (parsed.data as Record<string, string>[])
    : (parsed.data as string[][]).map((arr) => Object.fromEntries(arr.map((v, i) => [String(i), v])));

  const transactions: ParsedTransaction[] = [];
  const errors: RowError[] = [];
  const headerOffset = config.hasHeader ? 2 : 1; // account for header + 1-based

  rows.forEach((row, index) => {
    const sourceLine = index + headerOffset + droppedLines;

    const rawDate = field(row, config.columns.date);
    const rawDesc = field(row, config.columns.description) ?? '';
    const postedDate = rawDate != null ? parseDate(rawDate, config.dateFormat) : null;
    const amount = resolveAmount(row, config);

    if (postedDate == null) {
      errors.push({ sourceLine, raw: row, reason: `Unparseable date: "${rawDate ?? ''}"` });
      return;
    }
    if (amount == null) {
      errors.push({ sourceLine, raw: row, reason: 'Unparseable or missing amount' });
      return;
    }

    const memo = config.columns.memo ? field(row, config.columns.memo) : undefined;
    const description = [rawDesc, memo].filter((s) => s && s.trim()).join(' — ').trim();
    const normalizedDescription = normalizeDescription(description);

    const balanceRaw = config.columns.balance ? field(row, config.columns.balance) : undefined;
    const balance =
      balanceRaw != null
        ? parseAmountToMinor(balanceRaw, {
            decimalSeparator: config.decimalSeparator,
            thousandsSeparator: config.thousandsSeparator,
            minorUnitsPerMajor: config.minorUnitsPerMajor,
          }) ?? undefined
        : undefined;

    const externalIdRaw = config.columns.externalId ? field(row, config.columns.externalId) : undefined;
    const externalId = externalIdRaw && externalIdRaw.trim() ? externalIdRaw.trim() : undefined;

    const categoryHintRaw = config.columns.categoryHint ? field(row, config.columns.categoryHint) : undefined;
    const categoryHint = categoryHintRaw && categoryHintRaw.trim() ? categoryHintRaw.trim() : undefined;

    transactions.push({
      postedDate,
      amount,
      description,
      normalizedDescription,
      balance,
      externalId,
      categoryHint,
      contentHash: contentHash(postedDate, amount, normalizedDescription),
      sourceLine,
    });
  });

  return { transactions, errors };
}
