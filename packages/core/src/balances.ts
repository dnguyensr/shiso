/**
 * Balance classification and derivation. Everything here is pure and unit-tested,
 * so the "what counts as spendable / how liquid is it" policy lives in one place
 * instead of being re-decided ad hoc by alerts, goals, and each dashboard.
 *
 * Two orthogonal axes:
 *
 * - **Class** (`accountClass`) — what kind of thing the account is: cash, a
 *   credit line, an investment, a loan. Drives asset-vs-liability grouping.
 * - **Liquidity** (`liquidityTier`) — how quickly the money can be spent. Cash is
 *   not one thing: a wallet, a checking account, and a CD are all money, but only
 *   some of it is spendable today.
 *
 * Amounts are signed minor units throughout; liabilities stay negative so a total
 * is always a plain sum. Cross-currency amounts are **never** added together —
 * see `balanceSummary`.
 */

/** Account types as stored in `accounts.type`. */
export type AccountType =
  | 'checking'
  | 'savings'
  | 'credit_card'
  | 'debit_card'
  | 'cash'
  | 'investment'
  | 'loan'
  | 'other';

export type AccountClass = 'cash' | 'credit' | 'investment' | 'loan' | 'other';

/**
 * How quickly an account's money can be spent.
 *
 * - `on_hand`   — physical money. No counterparty, no settlement.
 * - `available` — spendable today.
 * - `near`      — a few days to reach, no penalty.
 * - `term`      — locked, or costs something to exit early (CDs, Treasuries).
 *
 * `null` means "not cash at all" and keeps the account out of every cash total.
 */
export type LiquidityTier = 'on_hand' | 'available' | 'near' | 'term';

/** Tiers ordered most-liquid first. The display order for tier breakdowns. */
export const LIQUIDITY_TIERS: readonly LiquidityTier[] = [
  'on_hand',
  'available',
  'near',
  'term',
] as const;

const CLASS_BY_TYPE: Record<AccountType, AccountClass> = {
  checking: 'cash',
  savings: 'cash',
  cash: 'cash',
  debit_card: 'cash',
  credit_card: 'credit',
  loan: 'loan',
  investment: 'investment',
  other: 'other',
};

/**
 * What kind of thing an account is. Unknown types (a database written by a newer
 * build) fall back to 'other' rather than throwing — a mystery account should
 * degrade to "not counted", never crash a dashboard.
 */
export function accountClass(type: string): AccountClass {
  return CLASS_BY_TYPE[type as AccountType] ?? 'other';
}

/** True when a negative balance is normal for this account (you owe money). */
export function isLiability(type: string): boolean {
  const cls = accountClass(type);
  return cls === 'credit' || cls === 'loan';
}

const TIER_BY_TYPE: Partial<Record<AccountType, LiquidityTier>> = {
  cash: 'on_hand',
  checking: 'available',
  debit_card: 'available',
  savings: 'near',
};

/**
 * What a user may store as a per-account override. The four tiers, plus
 * `'excluded'` for "I don't count this as cash" — one column rather than a tier
 * plus a separate exclude flag, so there is exactly one way to say it. A stored
 * `null`/absent means "derive from the type".
 */
export type LiquidityOverride = LiquidityTier | 'excluded';

/** An account as far as liquidity is concerned. */
export interface LiquidityInput {
  type: string;
  /** Stored override; `null`/absent derives from `type`. */
  liquidityTier?: LiquidityOverride | null;
}

/**
 * The account's liquidity tier: a stored override when present, otherwise derived
 * from the type. `null` means the account is not cash and stays out of every cash
 * total — either because its type is not a cash type, or because the user
 * explicitly excluded it.
 *
 * `term` is never derived — a CD is stored as a savings account and only becomes
 * `term` because the user says so, since nothing about the type reveals it.
 */
export function liquidityTier(account: LiquidityInput): LiquidityTier | null {
  const override = account.liquidityTier;
  if (override) return override === 'excluded' ? null : override;
  return TIER_BY_TYPE[account.type as AccountType] ?? null;
}

/**
 * True when the tier counts toward "cash on hand" — money spendable now or in a
 * few days. `term` is deliberately excluded: money you cannot spend today must
 * not appear in the number you use to decide whether you can spend today.
 */
export function isSpendableTier(tier: LiquidityTier | null): boolean {
  return tier === 'on_hand' || tier === 'available' || tier === 'near';
}

// ---- daily balances --------------------------------------------------------

export interface BalanceTxn {
  postedDate: string; // 'YYYY-MM-DD'
  amount: number; // signed minor units
}

export interface BalancePoint {
  date: string; // 'YYYY-MM-DD'
  balance: number; // signed minor units
}

export interface DailyBalanceOptions {
  /** Opening balance before any transaction is applied. Default 0. */
  startingBalance?: number;
  /**
   * The starting balance is the *closing* balance on this date, so rows on or
   * before it are already represented by it and the account is unknown earlier.
   */
  startingBalanceDate?: string | null;
  /** Inclusive ISO bounds of the returned series. */
  from?: string;
  to?: string;
}

const DAY = 86_400_000;
const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => new Date(toUTC(d) + n * DAY).toISOString().slice(0, 10);

/**
 * Balance at the end of each day, carried forward through days without activity —
 * the daily analogue of `netWorthOverTime`, which only emits month ends. A month
 * that dips to almost nothing mid-month and recovers looks flat at month-end
 * granularity; this is what makes that dip visible.
 *
 * The series runs from the first relevant date through `to` (default: the last
 * transaction), so the tail after the final transaction is still carried.
 * Returns `[]` when there is nothing to say.
 */
export function dailyBalances(
  txns: readonly BalanceTxn[],
  opts: DailyBalanceOptions = {},
): BalancePoint[] {
  const seedDate = opts.startingBalanceDate ?? null;
  const startingBalance = opts.startingBalance ?? 0;

  // Rows on/before a dated seed are already inside it; rows after `to` are out of
  // scope entirely.
  const applicable = txns
    .filter((t) => !(seedDate && t.postedDate <= seedDate))
    .filter((t) => !(opts.to && t.postedDate > opts.to))
    .sort((a, b) => a.postedDate.localeCompare(b.postedDate));

  // With a dated seed the account simply does not exist before that date.
  const firstKnown = seedDate ?? applicable[0]?.postedDate;
  if (!firstKnown) return [];

  const lastDate = opts.to ?? applicable.at(-1)?.postedDate ?? firstKnown;
  if (lastDate < firstKnown) return [];

  const deltas = new Map<string, number>();
  for (const t of applicable) {
    deltas.set(t.postedDate, (deltas.get(t.postedDate) ?? 0) + t.amount);
  }

  const points: BalancePoint[] = [];
  let running = startingBalance;
  for (let date = firstKnown; date <= lastDate; date = addDays(date, 1)) {
    running += deltas.get(date) ?? 0;
    if (opts.from && date < opts.from) continue;
    points.push({ date, balance: running });
  }
  return points;
}

// ---- summary ---------------------------------------------------------------

/** One account's contribution to the summary. */
export interface SummaryAccount {
  type: string;
  currency: string;
  /** Current balance, signed minor units. */
  balance: number;
  liquidityTier?: LiquidityOverride | null;
}

export interface CurrencyTotals {
  currency: string;
  /** Spendable now or within days — `on_hand` + `available` + `near`. */
  cashOnHand: number;
  /** Cash-like but locked or penalty-bearing. Reported beside cash, never inside it. */
  term: number;
  /** Credit-card balances, signed (negative = owed). */
  credit: number;
  investment: number;
  loan: number;
  other: number;
  /** Sum of everything, liabilities included at their signed value. */
  netWorth: number;
  /** Per-tier subtotals; absent tiers are 0. */
  byTier: Record<LiquidityTier, number>;
  /** How many accounts contributed, for "2 accounts" style captions. */
  accountCount: number;
}

export interface BalanceSummary {
  /** Totals keyed by currency code. */
  byCurrency: Record<string, CurrencyTotals>;
  /** Currency codes present, sorted — `['USD']` for almost every user. */
  currencies: string[];
}

function emptyTotals(currency: string): CurrencyTotals {
  return {
    currency,
    cashOnHand: 0,
    term: 0,
    credit: 0,
    investment: 0,
    loan: 0,
    other: 0,
    netWorth: 0,
    byTier: { on_hand: 0, available: 0, near: 0, term: 0 },
    accountCount: 0,
  };
}

/**
 * Subtotals by class and liquidity tier, **bucketed by currency first**.
 *
 * Adding yen to dollars is wrong and no FX rate is available offline, so there is
 * deliberately no single cross-currency scalar to reach for. Single-currency
 * users — nearly everyone — get exactly one bucket, which renders as the plain
 * total it would otherwise have been.
 *
 * `term` money is kept out of `cashOnHand` on purpose (see `isSpendableTier`) but
 * still counts toward `netWorth`, because it is unquestionably money you own.
 */
export function balanceSummary(accounts: readonly SummaryAccount[]): BalanceSummary {
  const byCurrency: Record<string, CurrencyTotals> = {};

  for (const account of accounts) {
    const currency = account.currency || 'USD';
    const totals = (byCurrency[currency] ??= emptyTotals(currency));
    totals.accountCount += 1;
    totals.netWorth += account.balance;

    const cls = accountClass(account.type);
    if (cls === 'credit') totals.credit += account.balance;
    else if (cls === 'investment') totals.investment += account.balance;
    else if (cls === 'loan') totals.loan += account.balance;
    else if (cls !== 'cash') totals.other += account.balance;

    const tier = liquidityTier(account);
    if (tier) {
      totals.byTier[tier] += account.balance;
      if (isSpendableTier(tier)) totals.cashOnHand += account.balance;
      else totals.term += account.balance;
    } else if (cls === 'cash') {
      // Cash-class but excluded from the cash totals by the user. It is still
      // theirs, so it stays in net worth and falls into `other`.
      totals.other += account.balance;
    }
  }

  return { byCurrency, currencies: Object.keys(byCurrency).sort() };
}

/**
 * The single currency shared by every account in the set, or `null` when they
 * disagree (or the set is empty). Callers that genuinely need one scalar — a
 * goal's combined balance — use this to refuse rather than to guess.
 */
export function singleCurrency(accounts: readonly { currency: string }[]): string | null {
  if (accounts.length === 0) return null;
  const first = accounts[0]!.currency || 'USD';
  return accounts.every((a) => (a.currency || 'USD') === first) ? first : null;
}

// ---- reconciliation --------------------------------------------------------

/**
 * `balanced` — the ledger agrees with the authority.
 * `short`    — the ledger says less than reality; money arrived that isn't recorded.
 * `over`     — the ledger says more than reality; money left that isn't recorded.
 */
export type ReconcileStatus = 'balanced' | 'short' | 'over';

export interface Reconciliation {
  computed: number;
  asserted: number;
  /** `asserted - computed`: the amount an adjustment would have to add. */
  delta: number;
  status: ReconcileStatus;
}

/**
 * Compare what the ledger computed against what an authority says is true.
 *
 * Deliberately free of any opinion about *why* they differ, because the answer
 * depends on the account: for a bank account a gap means the ledger is wrong
 * (a missed import), while for a wallet it means the ledger is incomplete (cash
 * spent without recording it). Callers apply that meaning; this only measures.
 */
export function reconcile(computed: number, asserted: number): Reconciliation {
  const delta = asserted - computed;
  return {
    computed,
    asserted,
    delta,
    status: delta === 0 ? 'balanced' : delta > 0 ? 'short' : 'over',
  };
}
