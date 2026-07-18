import Papa from 'papaparse';
import type { PositionsAdapterConfig } from '../adapters/positions.js';
import { QUANTITY_SCALE } from '../money.js';
import type { ParsedHolding, PositionsParseResult, RowError } from '../types.js';
import { field, parseNumeric, stripPreamble } from './csvShared.js';

/**
 * A real ticker: a short, spaceless alnum token (with the usual class/exchange
 * punctuation, e.g. BRK.B, RDS-A). Footer labels the export puts in the symbol
 * column ("Account Total", "Cash & Cash Investments") contain spaces or run long,
 * so this cleanly separates a holding whose quantity failed to parse (an error we
 * must surface) from a non-holding summary line (skipped silently).
 */
function looksLikeTicker(symbol: string): boolean {
  return /^[A-Z0-9.-]{1,10}$/.test(symbol);
}

/**
 * Parse a brokerage positions/holdings snapshot CSV into normalized holdings.
 *
 * Positions exports mix real holding rows with non-holding lines — cash balances,
 * "Account Total" / "Pending Activity" footers, disclaimers. A row is treated as a
 * holding only if it has both a symbol and a parseable quantity; anything else is
 * counted in `skipped` (not an error) so summary rows don't look like failures. A
 * row that has a symbol but no usable quantity is a genuine problem and goes to
 * `errors` (never silently dropped), mirroring parseCsv's contract.
 */
export function parsePositions(csvText: string, config: PositionsAdapterConfig): PositionsParseResult {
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

  const rows: Record<string, string>[] = config.hasHeader
    ? (parsed.data as Record<string, string>[])
    : (parsed.data as string[][]).map((arr) => Object.fromEntries(arr.map((v, i) => [String(i), v])));

  const holdings: ParsedHolding[] = [];
  const errors: RowError[] = [];
  let skipped = 0;
  let cashValue: number | undefined;
  let accountTotal: number | undefined;
  const headerOffset = config.hasHeader ? 2 : 1; // header row + 1-based

  const cols = config.columns;

  rows.forEach((row, index) => {
    const sourceLine = index + headerOffset + droppedLines;

    const symbolRaw = field(row, cols.symbol);
    const symbol = symbolRaw && symbolRaw.trim() ? symbolRaw.trim().toUpperCase() : undefined;

    // No symbol → a cash/subtotal/footer line, not a holding. Skip, don't error.
    if (!symbol) {
      skipped += 1;
      return;
    }

    const summaryLabel = symbol.replace(/\s+/g, ' ').trim();
    const summaryValue = cols.marketValue ? parseNumeric(row, config, cols.marketValue) : undefined;
    if (/^(CASH|CASH & CASH INVESTMENTS|CASH AND CASH INVESTMENTS)$/.test(summaryLabel)) {
      cashValue = summaryValue ?? cashValue;
      skipped += 1;
      return;
    }
    if (/^(ACCOUNT TOTAL|TOTAL ACCOUNT VALUE)$/.test(summaryLabel)) {
      accountTotal = summaryValue ?? accountTotal;
      skipped += 1;
      return;
    }

    const quantity = parseNumeric(row, config, cols.quantity, QUANTITY_SCALE);
    if (quantity == null) {
      // Missing quantity: a footer label ("Account Total", "Cash & Cash
      // Investments") is a non-holding → skip silently; but a real ticker with no
      // parseable quantity is a genuine problem → surface it rather than drop it.
      if (looksLikeTicker(symbol)) {
        errors.push({ sourceLine, raw: row, reason: 'Missing or unparseable quantity' });
      } else {
        skipped += 1;
      }
      return;
    }

    const nameRaw = cols.name ? field(row, cols.name) : undefined;
    const name = nameRaw && nameRaw.trim() ? nameRaw.trim() : undefined;

    const price = cols.price ? parseNumeric(row, config, cols.price) : undefined;
    const marketValue = cols.marketValue ? parseNumeric(row, config, cols.marketValue) : undefined;
    const costBasisTotal = cols.costBasisTotal ? parseNumeric(row, config, cols.costBasisTotal) : undefined;

    holdings.push({ symbol, name, quantity, price, marketValue, costBasisTotal, sourceLine });
  });

  return { holdings, errors, skipped, cashValue, accountTotal };
}
