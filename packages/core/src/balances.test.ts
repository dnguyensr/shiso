import { describe, expect, it } from 'vitest';
import {
  accountClass,
  balanceSummary,
  dailyBalances,
  isLiability,
  isSpendableTier,
  liquidityTier,
  reconcile,
  singleCurrency,
} from './balances.js';

describe('accountClass', () => {
  it('groups the cash-like types together', () => {
    expect(accountClass('checking')).toBe('cash');
    expect(accountClass('savings')).toBe('cash');
    expect(accountClass('cash')).toBe('cash');
    expect(accountClass('debit_card')).toBe('cash');
  });

  it('separates credit, loan, and investment', () => {
    expect(accountClass('credit_card')).toBe('credit');
    expect(accountClass('loan')).toBe('loan');
    expect(accountClass('investment')).toBe('investment');
  });

  it('degrades an unknown type to other rather than throwing', () => {
    expect(accountClass('crypto_wallet')).toBe('other');
  });

  it('marks only credit and loan as liabilities', () => {
    expect(isLiability('credit_card')).toBe(true);
    expect(isLiability('loan')).toBe(true);
    expect(isLiability('checking')).toBe(false);
    expect(isLiability('investment')).toBe(false);
  });
});

describe('liquidityTier', () => {
  it('derives a tier from the account type', () => {
    expect(liquidityTier({ type: 'cash' })).toBe('on_hand');
    expect(liquidityTier({ type: 'checking' })).toBe('available');
    expect(liquidityTier({ type: 'debit_card' })).toBe('available');
    expect(liquidityTier({ type: 'savings' })).toBe('near');
  });

  it('never derives term — it is always an explicit choice', () => {
    for (const type of ['cash', 'checking', 'savings', 'debit_card', 'investment']) {
      expect(liquidityTier({ type })).not.toBe('term');
    }
  });

  it('returns null for non-cash types', () => {
    expect(liquidityTier({ type: 'credit_card' })).toBeNull();
    expect(liquidityTier({ type: 'loan' })).toBeNull();
    expect(liquidityTier({ type: 'investment' })).toBeNull();
    expect(liquidityTier({ type: 'other' })).toBeNull();
  });

  it('lets a stored override win over the derived tier', () => {
    // A CD is a savings account until the user says it is term money.
    expect(liquidityTier({ type: 'savings', liquidityTier: 'term' })).toBe('term');
    // A Treasury ladder held in a brokerage becomes cash-adjacent.
    expect(liquidityTier({ type: 'investment', liquidityTier: 'term' })).toBe('term');
  });

  it('treats an explicit exclusion as not-cash', () => {
    expect(liquidityTier({ type: 'cash', liquidityTier: 'excluded' })).toBeNull();
  });

  it('derives when the override is null or absent', () => {
    expect(liquidityTier({ type: 'savings', liquidityTier: null })).toBe('near');
    expect(liquidityTier({ type: 'savings' })).toBe('near');
  });

  it('counts everything but term as spendable', () => {
    expect(isSpendableTier('on_hand')).toBe(true);
    expect(isSpendableTier('available')).toBe(true);
    expect(isSpendableTier('near')).toBe(true);
    expect(isSpendableTier('term')).toBe(false);
    expect(isSpendableTier(null)).toBe(false);
  });
});

describe('dailyBalances', () => {
  it('returns an empty series when there is nothing to say', () => {
    expect(dailyBalances([])).toEqual([]);
  });

  it('carries the balance forward through days without activity', () => {
    const points = dailyBalances(
      [
        { postedDate: '2026-03-01', amount: 1000 },
        { postedDate: '2026-03-04', amount: -250 },
      ],
      { startingBalance: 0 },
    );
    expect(points).toEqual([
      { date: '2026-03-01', balance: 1000 },
      { date: '2026-03-02', balance: 1000 },
      { date: '2026-03-03', balance: 1000 },
      { date: '2026-03-04', balance: 750 },
    ]);
  });

  it('sums several transactions landing on the same day', () => {
    const points = dailyBalances([
      { postedDate: '2026-03-01', amount: 500 },
      { postedDate: '2026-03-01', amount: -200 },
    ]);
    expect(points).toEqual([{ date: '2026-03-01', balance: 300 }]);
  });

  it('applies an undated starting balance before the first transaction', () => {
    const points = dailyBalances([{ postedDate: '2026-03-02', amount: -500 }], {
      startingBalance: 10_000,
    });
    expect(points.at(-1)).toEqual({ date: '2026-03-02', balance: 9500 });
  });

  it('treats a dated seed as a closing balance and ignores rows up to it', () => {
    const points = dailyBalances(
      [
        // Already inside the seed — must not be applied again.
        { postedDate: '2026-02-20', amount: -9999 },
        { postedDate: '2026-03-01', amount: -9999 },
        { postedDate: '2026-03-02', amount: -500 },
      ],
      { startingBalance: 10_000, startingBalanceDate: '2026-03-01' },
    );
    expect(points[0]).toEqual({ date: '2026-03-01', balance: 10_000 });
    expect(points.at(-1)).toEqual({ date: '2026-03-02', balance: 9500 });
  });

  it('does not report an account before its dated seed', () => {
    const points = dailyBalances([{ postedDate: '2026-01-05', amount: 100 }], {
      startingBalance: 500,
      startingBalanceDate: '2026-03-01',
    });
    expect(points.every((p) => p.date >= '2026-03-01')).toBe(true);
  });

  it('carries the tail forward to an explicit `to`', () => {
    const points = dailyBalances([{ postedDate: '2026-03-01', amount: 1000 }], {
      to: '2026-03-05',
    });
    expect(points).toHaveLength(5);
    expect(points.at(-1)).toEqual({ date: '2026-03-05', balance: 1000 });
  });

  it('excludes transactions after `to` entirely', () => {
    const points = dailyBalances(
      [
        { postedDate: '2026-03-01', amount: 1000 },
        { postedDate: '2026-04-01', amount: 5000 },
      ],
      { to: '2026-03-31' },
    );
    expect(points.at(-1)!.balance).toBe(1000);
  });

  it('trims the head to `from` while still applying earlier rows', () => {
    const points = dailyBalances(
      [
        { postedDate: '2026-03-01', amount: 1000 },
        { postedDate: '2026-03-10', amount: -400 },
      ],
      { from: '2026-03-09', to: '2026-03-10' },
    );
    expect(points).toEqual([
      { date: '2026-03-09', balance: 1000 },
      { date: '2026-03-10', balance: 600 },
    ]);
  });

  it('spans a month boundary without local-time drift', () => {
    const points = dailyBalances([{ postedDate: '2026-01-30', amount: 100 }], {
      to: '2026-02-02',
    });
    expect(points.map((p) => p.date)).toEqual([
      '2026-01-30',
      '2026-01-31',
      '2026-02-01',
      '2026-02-02',
    ]);
  });

  it('shows a mid-period dip that month-end granularity would hide', () => {
    // Starts at 4000, dips to 60 on the 28th, recovers to 3800 by month end.
    const points = dailyBalances(
      [
        { postedDate: '2026-03-28', amount: -394_000 },
        { postedDate: '2026-03-30', amount: 374_000 },
      ],
      { startingBalance: 400_000, startingBalanceDate: '2026-03-01', to: '2026-03-31' },
    );
    const minimum = Math.min(...points.map((p) => p.balance));
    expect(minimum).toBe(6000);
    expect(points.at(-1)!.balance).toBe(380_000);
  });
});

describe('balanceSummary', () => {
  const usd = (type: string, balance: number, extra = {}) => ({
    type,
    currency: 'USD',
    balance,
    ...extra,
  });

  it('returns an empty summary for no accounts', () => {
    expect(balanceSummary([])).toEqual({ byCurrency: {}, currencies: [] });
  });

  it('sums spendable cash across wallet, checking, and savings', () => {
    const summary = balanceSummary([
      usd('cash', 4000),
      usd('checking', 231_000),
      usd('savings', 800_000),
    ]);
    const totals = summary.byCurrency.USD!;
    expect(totals.cashOnHand).toBe(1_035_000);
    expect(totals.byTier).toEqual({
      on_hand: 4000,
      available: 231_000,
      near: 800_000,
      term: 0,
    });
  });

  it('keeps term money out of cash on hand but inside net worth', () => {
    const summary = balanceSummary([
      usd('checking', 100_000),
      usd('savings', 1_000_000, { liquidityTier: 'term' }),
    ]);
    const totals = summary.byCurrency.USD!;
    expect(totals.cashOnHand).toBe(100_000);
    expect(totals.term).toBe(1_000_000);
    expect(totals.netWorth).toBe(1_100_000);
  });

  it('excludes credit cards from cash and keeps them signed in net worth', () => {
    const summary = balanceSummary([usd('checking', 800_000), usd('credit_card', -600_000)]);
    const totals = summary.byCurrency.USD!;
    expect(totals.cashOnHand).toBe(800_000);
    expect(totals.credit).toBe(-600_000);
    expect(totals.netWorth).toBe(200_000);
  });

  it('subtracts a loan from net worth', () => {
    const summary = balanceSummary([usd('checking', 500_000), usd('loan', -2_000_000)]);
    expect(summary.byCurrency.USD!.netWorth).toBe(-1_500_000);
    expect(summary.byCurrency.USD!.cashOnHand).toBe(500_000);
  });

  it('keeps an investment account out of every cash total', () => {
    const summary = balanceSummary([usd('investment', 5_000_000)]);
    const totals = summary.byCurrency.USD!;
    expect(totals.cashOnHand).toBe(0);
    expect(totals.term).toBe(0);
    expect(totals.investment).toBe(5_000_000);
    expect(totals.netWorth).toBe(5_000_000);
  });

  it('drops a user-excluded wallet from cash but keeps it in net worth', () => {
    const summary = balanceSummary([
      usd('checking', 100_000),
      usd('cash', 25_000, { liquidityTier: 'excluded' }),
    ]);
    const totals = summary.byCurrency.USD!;
    expect(totals.cashOnHand).toBe(100_000);
    expect(totals.other).toBe(25_000);
    expect(totals.netWorth).toBe(125_000);
  });

  it('never adds one currency to another', () => {
    const summary = balanceSummary([
      { type: 'checking', currency: 'USD', balance: 231_000 },
      { type: 'cash', currency: 'EUR', balance: 4000 },
      { type: 'cash', currency: 'JPY', balance: 40_000 },
    ]);
    expect(summary.currencies).toEqual(['EUR', 'JPY', 'USD']);
    expect(summary.byCurrency.USD!.cashOnHand).toBe(231_000);
    expect(summary.byCurrency.EUR!.cashOnHand).toBe(4000);
    expect(summary.byCurrency.JPY!.cashOnHand).toBe(40_000);
  });

  it('gives a single-currency user exactly one bucket', () => {
    const summary = balanceSummary([usd('checking', 100_000), usd('savings', 200_000)]);
    expect(summary.currencies).toEqual(['USD']);
    expect(summary.byCurrency.USD!.accountCount).toBe(2);
  });

  it('defaults a blank currency to USD rather than creating an empty bucket', () => {
    const summary = balanceSummary([{ type: 'checking', currency: '', balance: 100 }]);
    expect(summary.currencies).toEqual(['USD']);
  });
});

describe('reconcile', () => {
  it('reports a match', () => {
    expect(reconcile(421_055, 421_055)).toEqual({
      computed: 421_055,
      asserted: 421_055,
      delta: 0,
      status: 'balanced',
    });
  });

  it('reports short when reality holds more than the ledger says', () => {
    const r = reconcile(100_000, 118_000);
    expect(r.delta).toBe(18_000);
    expect(r.status).toBe('short');
  });

  it('reports over when the ledger says more than reality', () => {
    const r = reconcile(220_00, 40_00);
    expect(r.delta).toBe(-18_000);
    expect(r.status).toBe('over');
  });

  it('gives a delta that closes the gap when added', () => {
    const r = reconcile(50_000, 62_500);
    expect(r.computed + r.delta).toBe(r.asserted);
  });

  it('handles negative balances on both sides', () => {
    const r = reconcile(-60_000, -75_000);
    expect(r.delta).toBe(-15_000);
    expect(r.status).toBe('over');
  });
});

describe('singleCurrency', () => {
  it('returns the shared currency', () => {
    expect(singleCurrency([{ currency: 'USD' }, { currency: 'USD' }])).toBe('USD');
  });

  it('refuses rather than guessing when they disagree', () => {
    expect(singleCurrency([{ currency: 'USD' }, { currency: 'EUR' }])).toBeNull();
  });

  it('returns null for an empty set', () => {
    expect(singleCurrency([])).toBeNull();
  });
});
