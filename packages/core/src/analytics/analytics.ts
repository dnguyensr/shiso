import type { CategoryKind } from '../types.js';

/**
 * Dashboard analytics. All functions are pure and operate on a minimal
 * transaction shape, so they are unit-tested without a database and reused by
 * every dashboard (spending, cash flow, net worth, budgets). Amounts are in
 * minor units, signed. Income/expense is decided by the transaction's *category
 * kind* (falling back to the amount sign when uncategorized), so a refund posted
 * into an expense category nets *down* that category's spending rather than
 * showing up as income — a category's net spend can therefore go negative.
 * Transfers between the user's own accounts are excluded from income/expense.
 */

export interface AnalyticsTxn {
  postedDate: string; // 'YYYY-MM-DD'
  amount: number; // minor units, signed
  accountId: number;
  categoryId: number | null;
  isTransfer: boolean;
  /** The category's kind. Drives income-vs-expense classification; when absent
   * (uncategorized) the amount sign is used instead. */
  kind?: CategoryKind | null;
}

/**
 * Which cash-flow bucket a transaction contributes to. An expense-kind category
 * always contributes to `expense` (a positive refund therefore *reduces* it);
 * an income-kind category to `income`; a transfer-kind category is skipped.
 * Uncategorized rows fall back to the amount sign.
 */
function bucketFor(kind: CategoryKind | null | undefined, amount: number): 'income' | 'expense' | 'skip' {
  if (kind === 'transfer') return 'skip';
  if (kind === 'expense') return 'expense';
  if (kind === 'income') return 'income';
  return amount < 0 ? 'expense' : 'income';
}

export interface DateRange {
  /** Inclusive ISO date, or undefined for open-ended. */
  from?: string;
  to?: string;
}

function inRange(date: string, range: DateRange): boolean {
  if (range.from && date < range.from) return false;
  if (range.to && date > range.to) return false;
  return true;
}

/** 'YYYY-MM-DD' -> 'YYYY-MM'. */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function filterTxns(
  txns: readonly AnalyticsTxn[],
  opts: { range?: DateRange; accountIds?: ReadonlySet<number>; includeTransfers?: boolean } = {},
): AnalyticsTxn[] {
  const range = opts.range ?? {};
  return txns.filter((t) => {
    if (!opts.includeTransfers && t.isTransfer) return false;
    if (opts.accountIds && !opts.accountIds.has(t.accountId)) return false;
    return inRange(t.postedDate, range);
  });
}

export interface CategoryTotal {
  categoryId: number | null;
  total: number; // positive minor units of spending
}

/**
 * Net spending per category over the filtered set, descending. Every transaction
 * in an expense-kind category counts (a refund nets the total *down*, possibly
 * below zero); uncategorized rows count only their negative (spending) side.
 * Income/transfer categories are excluded. Categories that net to exactly zero
 * are dropped so charts don't show empty slices.
 */
export function spendingByCategory(
  txns: readonly AnalyticsTxn[],
  opts: { range?: DateRange; accountIds?: ReadonlySet<number> } = {},
): CategoryTotal[] {
  const filtered = filterTxns(txns, opts);
  const totals = new Map<number | null, number>();
  for (const t of filtered) {
    if (bucketFor(t.kind, t.amount) !== 'expense') continue;
    totals.set(t.categoryId, (totals.get(t.categoryId) ?? 0) + -t.amount);
  }
  return [...totals.entries()]
    .map(([categoryId, total]) => ({ categoryId, total }))
    .filter((c) => c.total !== 0)
    .sort((a, b) => b.total - a.total);
}

/**
 * Net income per category over the filtered set, descending. The mirror of
 * spendingByCategory: only income-bucket rows count (an income-kind category
 * always, or a positive uncategorized amount), and a reversal nets the total
 * down. Categories that net to exactly zero are dropped.
 */
export function incomeByCategory(
  txns: readonly AnalyticsTxn[],
  opts: { range?: DateRange; accountIds?: ReadonlySet<number> } = {},
): CategoryTotal[] {
  const filtered = filterTxns(txns, opts);
  const totals = new Map<number | null, number>();
  for (const t of filtered) {
    if (bucketFor(t.kind, t.amount) !== 'income') continue;
    totals.set(t.categoryId, (totals.get(t.categoryId) ?? 0) + t.amount);
  }
  return [...totals.entries()]
    .map(([categoryId, total]) => ({ categoryId, total }))
    .filter((c) => c.total !== 0)
    .sort((a, b) => b.total - a.total);
}

export interface MonthlyCashFlow {
  month: string; // 'YYYY-MM'
  income: number; // positive minor units
  expense: number; // positive minor units
  net: number; // income - expense
}

/** Income vs expense per month (transfers excluded), ascending by month. */
export function cashFlowByMonth(
  txns: readonly AnalyticsTxn[],
  opts: { range?: DateRange; accountIds?: ReadonlySet<number> } = {},
): MonthlyCashFlow[] {
  const filtered = filterTxns(txns, opts);
  const byMonth = new Map<string, { income: number; expense: number }>();
  for (const t of filtered) {
    const bucket = bucketFor(t.kind, t.amount);
    if (bucket === 'skip') continue;
    const m = monthOf(t.postedDate);
    const acc = byMonth.get(m) ?? { income: 0, expense: 0 };
    // Refunds in an expense category reduce expense; reversals in an income
    // category reduce income — so each side can dip negative, but net still
    // equals the signed sum.
    if (bucket === 'income') acc.income += t.amount;
    else acc.expense += -t.amount;
    byMonth.set(m, acc);
  }
  return [...byMonth.entries()]
    .map(([month, v]) => ({ month, income: v.income, expense: v.expense, net: v.income - v.expense }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export interface AccountSeed {
  accountId: number;
  startingBalance: number; // minor units
  /** Closing balance on this ISO date. Transactions on or before it are
   * already represented by the seed and must not be applied again. */
  startingBalanceDate?: string | null;
}

export interface NetWorthPoint {
  month: string; // 'YYYY-MM'
  perAccount: Record<number, number>;
  total: number;
}

export interface NetWorthOptions {
  /** Display range. Transactions before `from` still establish the opening
   * balance; transactions after `to` are ignored. */
  range?: DateRange;
}

/** Increment a `YYYY-MM` string without using local-time date arithmetic. */
function nextMonth(month: string): string {
  const [year, month1] = month.split('-').map(Number) as [number, number];
  const nextYear = month1 === 12 ? year + 1 : year;
  const nextMonth1 = month1 === 12 ? 1 : month1 + 1;
  return `${nextYear}-${String(nextMonth1).padStart(2, '0')}`;
}

/**
 * Net worth timeline: end-of-month balance per account (starting balance plus
 * the running sum of all that account's applicable transactions, transfers
 * included, since transfers move real money between accounts). Dated seeds are
 * closing balances: the account is unknown before the seed date, and rows on or
 * before that date are already represented by the seed. Output months are
 * continuous, carrying balances through months without activity.
 */
export function netWorthOverTime(
  txns: readonly AnalyticsTxn[],
  seeds: readonly AccountSeed[],
  opts: NetWorthOptions = {},
): NetWorthPoint[] {
  if (txns.length === 0 && seeds.length === 0) return [];

  const range = opts.range ?? {};
  const fromMonth = range.from ? monthOf(range.from) : undefined;
  const toMonth = range.to ? monthOf(range.to) : undefined;

  // Last seed wins if a caller accidentally supplies the same account twice.
  // Transactions without an explicit seed retain the legacy zero opening.
  const seedByAccount = new Map<number, AccountSeed>();
  for (const seed of seeds) seedByAccount.set(seed.accountId, seed);
  for (const txn of txns) {
    if (!seedByAccount.has(txn.accountId)) {
      seedByAccount.set(txn.accountId, { accountId: txn.accountId, startingBalance: 0 });
    }
  }

  const running = new Map<number, number>();
  const known = new Set<number>();
  const activations = new Map<string, AccountSeed[]>();
  const calculationMonths = new Set<string>();

  for (const seed of seedByAccount.values()) {
    if (seed.startingBalanceDate) {
      if (range.to && seed.startingBalanceDate > range.to) continue;
      const month = monthOf(seed.startingBalanceDate);
      const list = activations.get(month);
      if (list) list.push(seed);
      else activations.set(month, [seed]);
      calculationMonths.add(month);
    } else {
      running.set(seed.accountId, seed.startingBalance);
      known.add(seed.accountId);
    }
  }

  // Sum transaction deltas per (account, month).
  const deltas = new Map<string, Map<number, number>>();
  for (const t of txns) {
    if (range.to && t.postedDate > range.to) continue;
    const seedDate = seedByAccount.get(t.accountId)?.startingBalanceDate;
    if (seedDate && t.postedDate <= seedDate) continue;
    const m = monthOf(t.postedDate);
    calculationMonths.add(m);
    let perAcc = deltas.get(m);
    if (!perAcc) {
      perAcc = new Map();
      deltas.set(m, perAcc);
    }
    perAcc.set(t.accountId, (perAcc.get(t.accountId) ?? 0) + t.amount);
  }

  // An undated seed is known before imported history. A requested range can
  // therefore display it even when there is no transaction in that month.
  if (fromMonth && known.size > 0) calculationMonths.add(fromMonth);

  const firstMonth = [...calculationMonths].sort()[0];
  const lastEventMonth = [...calculationMonths].sort().at(-1);
  if (!firstMonth || !lastEventMonth) return [];
  const lastMonth = toMonth && toMonth > lastEventMonth ? toMonth : lastEventMonth;

  const points: NetWorthPoint[] = [];
  for (let month = firstMonth; month <= lastMonth; month = nextMonth(month)) {
    for (const seed of activations.get(month) ?? []) {
      running.set(seed.accountId, seed.startingBalance);
      known.add(seed.accountId);
    }
    const perAcc = deltas.get(month);
    if (perAcc) {
      for (const [id, delta] of perAcc) running.set(id, (running.get(id) ?? 0) + delta);
    }
    if (fromMonth && month < fromMonth) continue;
    if (toMonth && month > toMonth) continue;
    if (known.size === 0) continue;

    const perAccount: Record<number, number> = {};
    let total = 0;
    for (const id of known) {
      const bal = running.get(id) ?? 0;
      perAccount[id] = bal;
      total += bal;
    }
    points.push({ month, perAccount, total });
  }

  return points;
}

export interface BudgetTarget {
  categoryId: number;
  amount: number; // positive minor units, this month's target
  /** Rolled-over balance from prior months (added to the effective budget). Default 0. */
  carryIn?: number;
}

export interface BudgetProgress {
  categoryId: number;
  baseBudget: number; // this month's own target
  carryIn: number; // rolled-over balance (0 when not a rollover budget)
  budget: number; // effective target = baseBudget + carryIn
  actual: number; // positive minor units spent (subtree total for a group budget)
  remaining: number; // budget - actual (negative = over budget)
  over: boolean;
}

/**
 * Actual-vs-budget for a single month. A budget on a parent ("group") category
 * counts its whole subtree when `opts.descendants` maps the category to its
 * descendant ids. `carryIn` on a target (computed upstream from prior months)
 * makes the effective budget compound for rollover budgets.
 */
export function budgetProgress(
  txns: readonly AnalyticsTxn[],
  budgets: readonly BudgetTarget[],
  month: string,
  opts: { accountIds?: ReadonlySet<number>; descendants?: ReadonlyMap<number, readonly number[]> } = {},
): BudgetProgress[] {
  const range: DateRange = { from: `${month}-01`, to: `${month}-31` };
  const spend = spendingByCategory(txns, { range, accountIds: opts.accountIds });
  const spentByCat = new Map<number | null, number>(spend.map((s) => [s.categoryId, s.total]));

  const actualFor = (categoryId: number): number => {
    let total = spentByCat.get(categoryId) ?? 0;
    for (const d of opts.descendants?.get(categoryId) ?? []) total += spentByCat.get(d) ?? 0;
    return total;
  };

  return budgets.map((b) => {
    const carryIn = b.carryIn ?? 0;
    const budget = b.amount + carryIn;
    const actual = actualFor(b.categoryId);
    const remaining = budget - actual;
    return { categoryId: b.categoryId, baseBudget: b.amount, carryIn, budget, actual, remaining, over: remaining < 0 };
  });
}
