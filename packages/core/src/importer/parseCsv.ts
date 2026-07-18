import Papa from 'papaparse';
import type { AdapterConfig } from '../adapters/types.js';
import { resolveAction } from '../adapters/actions.js';
import { parseDate } from '../dates.js';
import { parseAmountToMinor, QUANTITY_SCALE, type Minor } from '../money.js';
import { contentHash, normalizeDescription } from '../hash.js';
import type { ParseResult, ParsedTransaction, RowError, RowWarning } from '../types.js';
import { field, parseNumeric, stripPreamble } from './csvShared.js';

/** Parse an optional numeric column using this adapter's number format. */
function parseColumn(
  row: Record<string, string>,
  config: AdapterConfig,
  columnName: string,
  scale?: number,
): number | undefined {
  return parseNumeric(row, config, columnName, scale);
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
  const { text, droppedLines } = stripPreamble(csvText, {
    headerContains: config.headerContains,
    skipLines: config.skipLines,
  });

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
  const warnings: RowWarning[] = [];
  const headerOffset = config.hasHeader ? 2 : 1; // account for header + 1-based

  // Papa Parse reports malformed quoting and field-count mismatches separately
  // from its parsed data. Surface those through Shiso's row-error contract and
  // do not also import an affected row whose columns may have shifted.
  const structurallyInvalidRows = new Set<number>();
  const structuralErrorsByRow = new Map<number, (typeof parsed.errors)[number][]>();
  for (const parseError of parsed.errors) {
    // Quote/delimiter errors can omit `row` even though Papa still emitted one
    // affected data row. Associate those with the first row so a single broken
    // source line yields one coalesced Shiso error instead of a global duplicate.
    const key =
      parseError.row != null && rows.length
        ? Math.min(parseError.row, rows.length - 1)
        : parseError.row ?? (rows.length ? 0 : -1);
    const existing = structuralErrorsByRow.get(key);
    if (existing) existing.push(parseError);
    else structuralErrorsByRow.set(key, [parseError]);
  }
  for (const [key, parseErrors] of structuralErrorsByRow) {
    const rowIndex = key >= 0 ? key : undefined;
    if (rowIndex !== undefined) structurallyInvalidRows.add(rowIndex);
    errors.push({
      sourceLine: (rowIndex ?? 0) + headerOffset + droppedLines,
      raw: rowIndex !== undefined ? rows[rowIndex] ?? {} : {},
      reason: `Malformed CSV (${parseErrors.map((error) => error.code).join(', ')}): ${parseErrors
        .map((error) => error.message)
        .join('; ')}`,
    });
  }

  rows.forEach((row, index) => {
    const sourceLine = index + headerOffset + droppedLines;
    if (structurallyInvalidRows.has(index)) return;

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

    const balance = config.columns.balance ? parseColumn(row, config, config.columns.balance) : undefined;

    const externalIdRaw = config.columns.externalId ? field(row, config.columns.externalId) : undefined;
    const externalId = externalIdRaw && externalIdRaw.trim() ? externalIdRaw.trim() : undefined;

    const categoryHintRaw = config.columns.categoryHint ? field(row, config.columns.categoryHint) : undefined;
    const categoryHint = categoryHintRaw && categoryHintRaw.trim() ? categoryHintRaw.trim() : undefined;

    // Investment fields: populated only when the adapter maps them (brokerage
    // transaction-history exports). Absent columns leave the field undefined.
    const rawActionRaw = config.columns.action ? field(row, config.columns.action) : undefined;
    const rawAction = rawActionRaw && rawActionRaw.trim() ? rawActionRaw.trim() : undefined;
    const action = config.columns.action ? resolveAction(rawAction, config.actionMap) : undefined;

    const symbolRaw = config.columns.symbol ? field(row, config.columns.symbol) : undefined;
    const symbol = symbolRaw && symbolRaw.trim() ? symbolRaw.trim().toUpperCase() : undefined;

    const quantityRaw = config.columns.quantity ? field(row, config.columns.quantity) : undefined;
    const quantity = config.columns.quantity
      ? parseColumn(row, config, config.columns.quantity, QUANTITY_SCALE)
      : undefined;
    const price = config.columns.price ? parseColumn(row, config, config.columns.price) : undefined;
    const fees = config.columns.fees ? parseColumn(row, config, config.columns.fees) : undefined;

    if (action === 'buy' || action === 'reinvest' || action === 'sell') {
      const problems: string[] = [];
      if (!symbol) problems.push('symbol is required');
      if (quantity == null) {
        problems.push(
          quantityRaw && quantityRaw.trim()
            ? `quantity is unparseable: "${quantityRaw.trim()}"`
            : 'a positive quantity is required',
        );
      } else if (quantity <= 0) {
        problems.push('quantity must be positive');
      }
      if (problems.length) {
        errors.push({
          sourceLine,
          raw: row,
          reason: `Invalid ${action} action: ${problems.join('; ')}`,
        });
        return;
      }
    }

    if (config.columns.action && action === 'other') {
      warnings.push({
        sourceLine,
        raw: row,
        reason: rawAction
          ? `Unknown brokerage action "${rawAction}"; imported as unsupported other activity`
          : 'Missing brokerage action; imported as unsupported other activity',
      });
    } else if (action === 'split') {
      warnings.push({
        sourceLine,
        raw: row,
        reason: 'Stock split imported, but share and lot adjustments are not yet supported',
      });
    } else if (action === 'transfer' && (symbol || (quantityRaw && quantityRaw.trim()))) {
      warnings.push({
        sourceLine,
        raw: row,
        reason: 'Share-carrying transfer imported, but transferred lots are not yet applied to cost basis',
      });
    }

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
      action,
      rawAction,
      symbol,
      quantity,
      price,
      fees,
    });
  });

  return { transactions, errors, warnings };
}
