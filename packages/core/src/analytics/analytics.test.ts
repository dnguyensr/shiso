import { describe, it, expect } from 'vitest';
import {
  spendingByCategory,
  incomeByCategory,
  cashFlowByMonth,
  netWorthOverTime,
  budgetProgress,
  type AnalyticsTxn,
} from './analytics.js';

const txns: AnalyticsTxn[] = [
  { postedDate: '2024-01-05', amount: -5000, accountId: 1, categoryId: 10, isTransfer: false }, // groceries
  { postedDate: '2024-01-20', amount: -3000, accountId: 1, categoryId: 10, isTransfer: false }, // groceries
  { postedDate: '2024-01-25', amount: -2000, accountId: 1, categoryId: 11, isTransfer: false }, // dining
  { postedDate: '2024-01-31', amount: 250000, accountId: 1, categoryId: 1, isTransfer: false }, // income
  { postedDate: '2024-02-10', amount: -1000, accountId: 1, categoryId: 10, isTransfer: false }, // groceries
  { postedDate: '2024-01-15', amount: -100000, accountId: 1, categoryId: null, isTransfer: true }, // transfer out
  { postedDate: '2024-01-15', amount: 100000, accountId: 2, categoryId: null, isTransfer: true }, // transfer in
];

describe('spendingByCategory', () => {
  it('sums expenses per category, excluding transfers and income', () => {
    const result = spendingByCategory(txns, { range: { from: '2024-01-01', to: '2024-01-31' } });
    expect(result).toEqual([
      { categoryId: 10, total: 8000 },
      { categoryId: 11, total: 2000 },
    ]);
  });
});

describe('incomeByCategory', () => {
  it('sums income per category, excluding expenses and transfers', () => {
    const result = incomeByCategory(txns);
    expect(result).toEqual([{ categoryId: 1, total: 250000 }]);
  });
});

describe('cashFlowByMonth', () => {
  it('computes income and expense per month, transfers excluded', () => {
    const result = cashFlowByMonth(txns);
    expect(result).toEqual([
      { month: '2024-01', income: 250000, expense: 10000, net: 240000 },
      { month: '2024-02', income: 0, expense: 1000, net: -1000 },
    ]);
  });
});

describe('kind-aware netting of refunds', () => {
  // A purchase and a larger refund, both in the same expense-kind category.
  const refunded: AnalyticsTxn[] = [
    { postedDate: '2024-01-05', amount: -5000, accountId: 1, categoryId: 20, isTransfer: false, kind: 'expense' },
    { postedDate: '2024-01-18', amount: 8000, accountId: 1, categoryId: 20, isTransfer: false, kind: 'expense' },
  ];

  it('nets the refund against category spending and allows it to go negative', () => {
    // 5000 spent - 8000 refunded = -3000 net spend.
    expect(spendingByCategory(refunded)).toEqual([{ categoryId: 20, total: -3000 }]);
  });

  it('a refund reduces expense in cash flow rather than showing up as income', () => {
    expect(cashFlowByMonth(refunded)).toEqual([{ month: '2024-01', income: 0, expense: -3000, net: 3000 }]);
  });

  it('budget actual reflects the net (over-refunded shows as under budget)', () => {
    const [row] = budgetProgress(refunded, [{ categoryId: 20, amount: 10000 }], '2024-01');
    expect(row).toEqual({ categoryId: 20, baseBudget: 10000, carryIn: 0, budget: 10000, actual: -3000, remaining: 13000, over: false });
  });

  it('a reversal in an income category reduces income, not expense', () => {
    const income: AnalyticsTxn[] = [
      { postedDate: '2024-03-01', amount: 200000, accountId: 1, categoryId: 1, isTransfer: false, kind: 'income' },
      { postedDate: '2024-03-15', amount: -50000, accountId: 1, categoryId: 1, isTransfer: false, kind: 'income' },
    ];
    expect(cashFlowByMonth(income)).toEqual([{ month: '2024-03', income: 150000, expense: 0, net: 150000 }]);
    // Income categories never appear in the spending breakdown.
    expect(spendingByCategory(income)).toEqual([]);
  });
});

describe('netWorthOverTime', () => {
  it('tracks running balances per account including transfers', () => {
    const points = netWorthOverTime(txns, [
      { accountId: 1, startingBalance: 100000 },
      { accountId: 2, startingBalance: 0 },
    ]);
    const jan = points.find((p) => p.month === '2024-01')!;
    // Account 1: 100000 - 5000 - 3000 - 2000 + 250000 - 100000 = 240000
    expect(jan.perAccount[1]).toBe(240000);
    // Account 2: 0 + 100000 = 100000
    expect(jan.perAccount[2]).toBe(100000);
    expect(jan.total).toBe(340000);

    const feb = points.find((p) => p.month === '2024-02')!;
    expect(feb.perAccount[1]).toBe(239000);
    expect(feb.total).toBe(339000);
  });

  it('treats a dated seed as the closing balance on that date', () => {
    const points = netWorthOverTime(
      [
        { postedDate: '2024-01-14', amount: 50_000, accountId: 1, categoryId: null, isTransfer: false },
        { postedDate: '2024-01-15', amount: 20_000, accountId: 1, categoryId: null, isTransfer: false },
        { postedDate: '2024-01-16', amount: -10_000, accountId: 1, categoryId: null, isTransfer: false },
      ],
      [{ accountId: 1, startingBalance: 100_000, startingBalanceDate: '2024-01-15' }],
    );

    expect(points).toEqual([{ month: '2024-01', perAccount: { 1: 90_000 }, total: 90_000 }]);
  });

  it('does not infer a dated account before its seed month', () => {
    const points = netWorthOverTime(
      [{ postedDate: '2023-12-10', amount: 50_000, accountId: 1, categoryId: null, isTransfer: false }],
      [{ accountId: 1, startingBalance: 100_000, startingBalanceDate: '2024-01-15' }],
    );

    expect(points.map((p) => p.month)).toEqual(['2024-01']);
    expect(points[0]!.perAccount).toEqual({ 1: 100_000 });
  });

  it('uses pre-range history to establish the displayed opening balance', () => {
    const points = netWorthOverTime(
      [
        { postedDate: '2024-01-10', amount: 10_000, accountId: 1, categoryId: null, isTransfer: false },
        { postedDate: '2024-02-10', amount: 20_000, accountId: 1, categoryId: null, isTransfer: false },
        { postedDate: '2024-03-10', amount: 30_000, accountId: 1, categoryId: null, isTransfer: false },
      ],
      [{ accountId: 1, startingBalance: 100_000 }],
      { range: { from: '2024-03-01', to: '2024-03-31' } },
    );

    expect(points).toEqual([{ month: '2024-03', perAccount: { 1: 160_000 }, total: 160_000 }]);
  });

  it('carries balances through months without activity', () => {
    const points = netWorthOverTime(
      [
        { postedDate: '2024-01-10', amount: 10_000, accountId: 1, categoryId: null, isTransfer: false },
        { postedDate: '2024-03-10', amount: 20_000, accountId: 1, categoryId: null, isTransfer: false },
      ],
      [{ accountId: 1, startingBalance: 100_000 }],
    );

    expect(points.map((p) => [p.month, p.total])).toEqual([
      ['2024-01', 110_000],
      ['2024-02', 110_000],
      ['2024-03', 130_000],
    ]);
  });

  it('combines accounts only after each dated seed becomes known', () => {
    const points = netWorthOverTime(
      [],
      [
        { accountId: 1, startingBalance: 100_000, startingBalanceDate: '2024-01-15' },
        { accountId: 2, startingBalance: 200_000, startingBalanceDate: '2024-03-15' },
      ],
      { range: { from: '2024-01-01', to: '2024-04-30' } },
    );

    expect(points).toEqual([
      { month: '2024-01', perAccount: { 1: 100_000 }, total: 100_000 },
      { month: '2024-02', perAccount: { 1: 100_000 }, total: 100_000 },
      { month: '2024-03', perAccount: { 1: 100_000, 2: 200_000 }, total: 300_000 },
      { month: '2024-04', perAccount: { 1: 100_000, 2: 200_000 }, total: 300_000 },
    ]);
  });
});

describe('budgetProgress', () => {
  it('compares actual spend against monthly targets', () => {
    const result = budgetProgress(txns, [{ categoryId: 10, amount: 6000 }], '2024-01');
    expect(result[0]).toEqual({
      categoryId: 10,
      baseBudget: 6000,
      carryIn: 0,
      budget: 6000,
      actual: 8000,
      remaining: -2000,
      over: true,
    });
  });

  it('a group budget counts the category subtree (descendants)', () => {
    // Budget the parent (1) with children 10 (groceries) + 11 (dining) as descendants.
    const descendants = new Map<number, number[]>([[1, [10, 11]]]);
    const [row] = budgetProgress(txns, [{ categoryId: 1, amount: 15000 }], '2024-01', { descendants });
    // Jan groceries 8000 + dining 2000 = 10000 across the subtree.
    expect(row).toMatchObject({ categoryId: 1, budget: 15000, actual: 10000, remaining: 5000, over: false });
  });

  it('carryIn compounds the effective budget', () => {
    const [row] = budgetProgress(txns, [{ categoryId: 10, amount: 6000, carryIn: 2500 }], '2024-01');
    // Effective 8500 vs actual 8000 -> $5 under.
    expect(row).toMatchObject({ baseBudget: 6000, carryIn: 2500, budget: 8500, actual: 8000, remaining: 500, over: false });
  });
});
