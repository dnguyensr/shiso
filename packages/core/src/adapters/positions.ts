import { z } from 'zod';

/**
 * A PositionsAdapter is the holdings-snapshot counterpart to InstitutionAdapter
 * (see ./types.ts). Where a transaction adapter maps a history export's date /
 * amount / action columns, a positions adapter maps a point-in-time holdings
 * export's symbol / quantity / value / cost-basis columns. It reuses the same
 * CSV plumbing (preamble stripping, number formats, delimiter) but a different,
 * dateless column set. Adapters are data, not code: shipped as built-ins and
 * (later) authored in-app via the same column-mapping UI.
 *
 * NOTE: the built-in column mappings below follow each brokerage's publicly
 * documented positions-export layout. Per the brokerage-phase design note, they
 * still want a pass against a real exported file before being trusted — the
 * headers here are representative, not verified against a live download.
 */
export const positionsAdapterConfigSchema = z.object({
  /** Discriminates a positions adapter from a transaction adapter in shared UIs. */
  kind: z.literal('positions').default('positions'),
  columns: z.object({
    /** Security ticker/symbol column (required). */
    symbol: z.string(),
    /** Authoritative security name/description column. */
    name: z.string().optional(),
    /** Share quantity column (required; may be fractional). */
    quantity: z.string(),
    /** Per-share current price column. */
    price: z.string().optional(),
    /** Current market value column. */
    marketValue: z.string().optional(),
    /** Total cost basis column. */
    costBasisTotal: z.string().optional(),
  }),
  decimalSeparator: z.string().length(1).default('.'),
  thousandsSeparator: z.string().default(','),
  /** Minor units per major currency unit (100 for USD). */
  minorUnitsPerMajor: z.number().int().nonnegative().default(100),
  /** Rows to skip before the header (exports with fixed-length preambles). */
  skipLines: z.number().int().nonnegative().default(0),
  /**
   * If set, drop every line before the first containing this substring and treat
   * that line as the header. Handles variable-length preambles (Schwab's
   * "Positions for account …" banner) the same way transaction adapters do.
   */
  headerContains: z.string().optional(),
  hasHeader: z.boolean().default(true),
  /** Field delimiter; empty string means auto-detect. */
  delimiter: z.string().default(''),
});

export type PositionsAdapterConfig = z.infer<typeof positionsAdapterConfigSchema>;

export const positionsAdapterSchema = z.object({
  id: z.string(),
  name: z.string(),
  builtin: z.boolean().default(false),
  config: positionsAdapterConfigSchema,
});

export type PositionsAdapter = z.infer<typeof positionsAdapterSchema>;

/** Parse + validate an unknown positions-adapter config (from DB JSON or the UI). */
export function parsePositionsAdapterConfig(input: unknown): PositionsAdapterConfig {
  return positionsAdapterConfigSchema.parse(input);
}

function positionsAdapter(id: string, name: string, config: unknown): PositionsAdapter {
  return { id, name, builtin: true, config: positionsAdapterConfigSchema.parse(config) };
}

/* ------------------------------------------------------------------ Fidelity */

// Portfolio → Positions → Download. Flat, wide header (no preamble on the data
// rows); trailing disclaimer/"Pending Activity" lines have no Quantity and are
// skipped. Cost Basis Total is the total (not per-share) basis.
const fidelityPositions = positionsAdapter('fidelity-positions', 'Fidelity — Positions', {
  columns: {
    symbol: 'Symbol',
    name: 'Description',
    quantity: 'Quantity',
    price: 'Last Price',
    marketValue: 'Current Value',
    costBasisTotal: 'Cost Basis Total',
  },
});

/* ------------------------------------------------------------ Charles Schwab */

// Positions tab → Export. A "Positions for account … as of …" banner precedes
// the header, and "Cash & Cash Investments" / "Account Total" footer rows follow
// the holdings (no Qty → skipped). Mkt Val is market value; Cost Basis is total.
const schwabPositions = positionsAdapter('schwab-positions', 'Charles Schwab — Positions', {
  columns: {
    symbol: 'Symbol',
    name: 'Description',
    quantity: 'Qty (Quantity)',
    price: 'Price',
    marketValue: 'Mkt Val (Market Value)',
    costBasisTotal: 'Cost Basis',
  },
  headerContains: 'Symbol',
});

export const BUILTIN_POSITIONS_ADAPTERS: PositionsAdapter[] = [fidelityPositions, schwabPositions];
