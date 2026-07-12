import { z } from 'zod';
import { NORMALIZED_ACTIONS } from './actions.js';

/**
 * An InstitutionAdapter is a declarative description of one institution's CSV
 * export format. It says which columns hold which fields, how amounts and dates
 * are formatted, the sign convention, and which field(s) form the institution's
 * unique transaction id (used for deduplication). Adapters are data, not code —
 * they are stored in the DB, shipped as built-ins, and authored in-app via the
 * column-mapping UI.
 */

/** How the amount is encoded in the CSV. */
export const amountStrategySchema = z.discriminatedUnion('kind', [
  /** A single signed column. `negativeIsDebit` documents intent; sign is used as-is. */
  z.object({
    kind: z.literal('signed'),
    column: z.string(),
    /** If true, negative values are spending (typical). Purely informational. */
    negativeIsDebit: z.boolean().default(true),
    /** Multiply the parsed sign by -1 (some banks export spending as positive). */
    invert: z.boolean().default(false),
  }),
  /** Separate debit and credit columns (one is blank per row). */
  z.object({
    kind: z.literal('debitCredit'),
    debitColumn: z.string(),
    creditColumn: z.string(),
    /** Debits reduce the balance -> stored negative. */
    debitIsNegative: z.boolean().default(true),
  }),
]);

export type AmountStrategy = z.infer<typeof amountStrategySchema>;

export const adapterConfigSchema = z.object({
  /**
   * How CSV rows map to fields. Each value is a column reference: for exports
   * with a header row it is the column *name* (matched case-insensitively); for
   * headerless exports (hasHeader: false) it is the 0-based column *index* as a
   * string, e.g. '0', '4'.
   */
  columns: z.object({
    date: z.string(),
    description: z.string(),
    /** Optional secondary description / memo column, appended to description. */
    memo: z.string().optional(),
    /** Optional running-balance column (used to seed/validate net worth). */
    balance: z.string().optional(),
    /** Optional column carrying the institution's own unique id for the row. */
    externalId: z.string().optional(),
    /** Optional institution-provided category hint. */
    categoryHint: z.string().optional(),
    /**
     * Investment/brokerage columns (all optional; present only on brokerage
     * transaction-history adapters). When mapped, parseCsv captures them on the
     * parsed row so the investments phase can build lots / realized gains.
     */
    /** Raw action/transaction-type column ("YOU BOUGHT", "Reinvest Dividend"). */
    action: z.string().optional(),
    /** Security ticker/symbol column. */
    symbol: z.string().optional(),
    /** Share quantity column (may be fractional). */
    quantity: z.string().optional(),
    /** Per-share price column. */
    price: z.string().optional(),
    /** Commissions/fees column. */
    fees: z.string().optional(),
  }),
  amount: amountStrategySchema,
  /**
   * Per-adapter overrides for the action taxonomy: consulted (in order) before
   * the built-in keyword classifier when normalizing the raw `action` column.
   */
  actionMap: z
    .array(z.object({ contains: z.string(), action: z.enum(NORMALIZED_ACTIONS) }))
    .optional(),
  /** Date format string understood by parseDate (e.g. 'MM/DD/YYYY'). */
  dateFormat: z.string(),
  decimalSeparator: z.string().length(1).default('.'),
  thousandsSeparator: z.string().default(','),
  /** Minor units per major currency unit (100 for USD, 0 -> integer currency). */
  minorUnitsPerMajor: z.number().int().nonnegative().default(100),
  /** Rows to skip before the header (some exports have preamble lines). */
  skipLines: z.number().int().nonnegative().default(0),
  /**
   * If set, drop every line before the first line containing this substring and
   * treat that line as the start of the data. Used for exports (Bank of America,
   * Schwab, Fidelity) that prepend a variable-length summary/preamble before the
   * real header, e.g. 'Running Bal.', 'Run Date'. Overrides skipLines when it
   * matches.
   */
  headerContains: z.string().optional(),
  /** Whether the CSV has a header row naming the columns. */
  hasHeader: z.boolean().default(true),
  /** Field delimiter; empty string means auto-detect. */
  delimiter: z.string().default(''),
});

export type AdapterConfig = z.infer<typeof adapterConfigSchema>;

export const institutionAdapterSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** True for adapters shipped with Shiso (read-only defaults). */
  builtin: z.boolean().default(false),
  config: adapterConfigSchema,
});

export type InstitutionAdapter = z.infer<typeof institutionAdapterSchema>;

/** Parse + validate an unknown adapter config (e.g. from DB JSON or the UI). */
export function parseAdapterConfig(input: unknown): AdapterConfig {
  return adapterConfigSchema.parse(input);
}
