/**
 * Action taxonomy for investment/brokerage transaction history. Brokerage CSVs
 * describe each row with a free-text "action" ("YOU BOUGHT", "Reinvest
 * Dividend", "DIVIDEND RECEIVED", …) that varies per institution. We normalize
 * those into a small, stable set of action types the cost-basis and income
 * analytics can reason about, independent of the source format.
 *
 * Direction of a `transfer` (cash/shares in vs. out) is deliberately NOT encoded
 * here — a bare "TRANSFER" string can't tell you which way — it is derived
 * downstream from the sign of the amount/quantity.
 */

export const NORMALIZED_ACTIONS = [
  'buy',
  'sell',
  'dividend',
  'interest',
  'reinvest',
  'fee',
  'transfer',
  'split',
  'other',
] as const;

export type NormalizedAction = (typeof NORMALIZED_ACTIONS)[number];

/** A per-adapter override: if the raw action contains `contains`, use `action`. */
export interface ActionMapRule {
  contains: string;
  action: NormalizedAction;
}

/**
 * Default keyword rules, matched case-insensitively as substrings in priority
 * order (first match wins). Order matters: "Reinvest Dividend" must classify as
 * `reinvest` before the `dividend` rule, and a split must be caught before the
 * generic buy/sell verbs.
 */
const DEFAULT_RULES: ActionMapRule[] = [
  { contains: 'reinvest', action: 'reinvest' },
  { contains: 'split', action: 'split' },
  { contains: 'bought', action: 'buy' },
  { contains: 'buy', action: 'buy' },
  { contains: 'purchase', action: 'buy' },
  { contains: 'sold', action: 'sell' },
  { contains: 'sell', action: 'sell' },
  { contains: 'redemption', action: 'sell' },
  { contains: 'redeem', action: 'sell' },
  { contains: 'dividend', action: 'dividend' },
  { contains: 'interest', action: 'interest' },
  { contains: 'commission', action: 'fee' },
  { contains: 'fee', action: 'fee' },
  { contains: 'transfer', action: 'transfer' },
  { contains: 'journal', action: 'transfer' },
  { contains: 'moneylink', action: 'transfer' },
  { contains: 'wire', action: 'transfer' },
  { contains: 'deposit', action: 'transfer' },
  { contains: 'withdrawal', action: 'transfer' },
  { contains: 'contribution', action: 'transfer' },
  { contains: 'distribution', action: 'transfer' },
  { contains: 'rollover', action: 'transfer' },
  { contains: 'ach', action: 'transfer' },
];

/**
 * Classify a raw brokerage action string into a NormalizedAction. Adapter-supplied
 * `overrides` are consulted first (in order), then the built-in default rules;
 * anything unmatched (including empty/undefined) falls back to `other`.
 */
export function resolveAction(raw: string | undefined, overrides?: ActionMapRule[]): NormalizedAction {
  const hay = (raw ?? '').toLowerCase();
  if (hay.trim() === '') return 'other';
  for (const rule of overrides ?? []) {
    if (rule.contains && hay.includes(rule.contains.toLowerCase())) return rule.action;
  }
  for (const rule of DEFAULT_RULES) {
    if (hay.includes(rule.contains)) return rule.action;
  }
  return 'other';
}
