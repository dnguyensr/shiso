import { describe, it, expect } from 'vitest';
import {
  spendingByCategory,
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
    expect(row).toEqual({ categoryId: 20, budget: 10000, actual: -3000, remaining: 13000, over: false });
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
});

describe('budgetProgress', () => {
  it('compares actual spend against monthly targets', () => {
    const result = budgetProgress(txns, [{ categoryId: 10, amount: 6000 }], '2024-01');
    expect(result[0]).toEqual({ categoryId: 10, budget: 6000, actual: 8000, remaining: -2000, over: true });
  });
});
