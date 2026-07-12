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

export interface ParseResult {
  transactions: ParsedTransaction[];
  errors: RowError[];
}

export type CategoryKind = 'income' | 'expense' | 'transfer';
