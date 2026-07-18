import type { Minor } from './money.js';
import type { NormalizedAction } from './adapters/actions.js';

/** A transaction row after parsing/normalization, before it hits the database. */
export interface ParsedTransaction {
  /** ISO 'YYYY-MM-DD'. */
  postedDate: string;
  /** Signed amount in minor units (negative = money out). */
  amount: Minor;
  /** Cleaned, human-readable description. */
  description: string;
  /** Lowercased/collapsed description used for hashing and rule matching. */
  normalizedDescription: string;
  /** Running balance in minor units, if the export provided one. */
  balance?: Minor;
  /** Institution-provided unique id for this row, if any. */
  externalId?: string;
  /** Institution-provided category hint, if any. */
  categoryHint?: string;
  /** Deterministic hash over (date, amount, normalizedDescription). */
  contentHash: string;
  /** 1-based line number in the source CSV (for error reporting). */
  sourceLine: number;

  /**
   * Investment fields, populated only when the adapter maps the corresponding
   * columns (brokerage transaction-history exports). Absent on cash adapters.
   */
  /** Normalized action type derived from the raw action column. */
  action?: NormalizedAction;
  /** The raw, un-normalized action string as it appeared in the export. */
  rawAction?: string;
  /** Security ticker/symbol (uppercased), if present. */
  symbol?: string;
  /** Share quantity in integer micro-shares (see QUANTITY_SCALE), if present. */
  quantity?: number;
  /** Per-share price in minor units, if present. */
  price?: Minor;
  /** Commissions/fees in minor units, if present. */
  fees?: Minor;
}

/** A row the adapter could not parse, surfaced to the user rather than dropped. */
export interface RowError {
  sourceLine: number;
  raw: Record<string, string>;
  reason: string;
}

/** A parseable row whose semantics need user attention before relying on reports. */
export interface RowWarning {
  sourceLine: number;
  raw: Record<string, string>;
  reason: string;
}

export interface ParseResult {
  transactions: ParsedTransaction[];
  errors: RowError[];
  warnings: RowWarning[];
}

/**
 * One position from a brokerage positions/holdings snapshot export (the Tier-2,
 * offline current-value source). Unlike a transaction it has no date/amount — it's
 * a point-in-time holding: how many shares, and optionally the current mark, market
 * value and cost basis the brokerage computed. The snapshot's as-of date is supplied
 * at import time, not per row.
 */
export interface ParsedHolding {
  /** Security ticker/symbol (uppercased). */
  symbol: string;
  /** Authoritative security name from the export, if the column was mapped. */
  name?: string;
  /** Share quantity in integer micro-shares (see QUANTITY_SCALE). */
  quantity: number;
  /** Per-share market price in minor units, if the export provided one. */
  price?: Minor;
  /** Current market value of the position in minor units, if present. */
  marketValue?: Minor;
  /** Total cost basis of the position in minor units, if present. */
  costBasisTotal?: Minor;
  /** 1-based line number in the source CSV (for error reporting). */
  sourceLine: number;
}

export interface PositionsParseResult {
  holdings: ParsedHolding[];
  /** Explicit cash balance captured from a brokerage summary row, if present. */
  cashValue?: Minor;
  /** Explicit total account value captured from a brokerage summary row, if present. */
  accountTotal?: Minor;
  /** Rows that had a symbol but failed to yield a usable holding. */
  errors: RowError[];
  /**
   * Non-holding rows skipped intentionally (cash lines, subtotal/"Account Total"
   * footers). Their values are captured above when available. Counted, not
   * errored, so the UI can say "3 summary rows skipped"
   * without flagging them as problems.
   */
  skipped: number;
}

export type CategoryKind = 'income' | 'expense' | 'transfer';
