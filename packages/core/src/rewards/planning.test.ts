import { describe, expect, it } from 'vitest';
import { projectRewardSpend } from './planning.js';

describe('projectRewardSpend', () => {
  it('expands recurring cadence and keeps budget and recurring sources separate', () => {
    const result = projectRewardSpend({
      from: '2026-01-01',
      to: '2026-03-31',
      budgets: [
        {
          id: 'budget:groceries:2026-02',
          month: '2026-02',
          amountMinor: 50_000,
          categoryId: 12,
          categoryName: 'Groceries',
          rewardCategoryId: 'groceries',
          rewardCategoryConfidenceBps: 9_400,
        },
      ],
      recurring: [
        {
          id: 'recurring:rent',
          label: 'Rent',
          cadence: 'monthly',
          intervalDays: 30,
          amountMinor: 120_000,
          nextDate: '2026-01-15',
          endDate: '2026-03-15',
          rewardCategoryConfidenceBps: 0,
        },
      ],
    });

    expect(result.items.map((item) => [item.sourceKind, item.date, item.amountMinor])).toEqual([
      ['recurring', '2026-01-15', 120_000],
      ['budget', '2026-02-01', 50_000],
      ['recurring', '2026-02-15', 120_000],
      ['recurring', '2026-03-15', 120_000],
    ]);
    expect(result.totalMinor).toBe(410_000);
    expect(result.expenseMinor).toBe(410_000);
    expect(result.creditMinor).toBe(0);
    expect(result.sourceTotals).toEqual([
      {
        sourceKind: 'budget',
        sourceId: 'budget:groceries:2026-02',
        sourceLabel: 'Groceries',
        occurrences: 1,
        totalMinor: 50_000,
      },
      {
        sourceKind: 'recurring',
        sourceId: 'recurring:rent',
        sourceLabel: 'Rent',
        occurrences: 3,
        totalMinor: 360_000,
      },
    ]);
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: 'unknown-category', sourceId: 'recurring:rent' }),
    ]);
  });

  it('preserves signed credits, applies deterministic inflation, and marks uncertain categories', () => {
    const result = projectRewardSpend({
      from: '2026-01-01',
      to: '2026-01-31',
      inflationBps: 500,
      recurring: [
        {
          id: 'recurring:refund',
          label: 'Merchant refund',
          cadence: 'monthly',
          intervalDays: 30,
          amountMinor: -10_000,
          nextDate: '2026-01-31',
          eligibility: 'excluded',
        },
      ],
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      amountMinor: -10_500,
      eligibility: 'excluded',
      assumptions: ['source recurring:recurring:refund', 'inflation override 500 bps'],
    });
    expect(result.totalMinor).toBe(-10_500);
    expect(result.expenseMinor).toBe(0);
    expect(result.creditMinor).toBe(10_500);
    expect(result.warnings).toEqual([]);
  });

  it('rejects invalid ranges and skips malformed sources with a warning', () => {
    expect(() => projectRewardSpend({ from: '2026-02-01', to: '2026-01-01' })).toThrow(/ordered/i);
    const result = projectRewardSpend({
      from: '2026-01-01',
      to: '2026-01-31',
      recurring: [
        {
          id: 'bad',
          label: 'Bad',
          cadence: 'weekly',
          intervalDays: 0,
          amountMinor: 100,
          nextDate: '2026-01-01',
        },
      ],
    });
    expect(result.items).toEqual([]);
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: 'invalid-source', sourceId: 'bad' }),
    ]);
  });

  it('uses calendar cadence steps for weekly, biweekly, quarterly, and yearly sources', () => {
    const result = projectRewardSpend({
      from: '2026-01-01',
      to: '2027-01-31',
      recurring: [
        {
          id: 'weekly',
          label: 'Weekly',
          cadence: 'weekly',
          intervalDays: 7,
          amountMinor: 100,
          nextDate: '2026-01-01',
          endDate: '2026-01-15',
        },
        {
          id: 'biweekly',
          label: 'Biweekly',
          cadence: 'biweekly',
          intervalDays: 14,
          amountMinor: 200,
          nextDate: '2026-01-01',
          endDate: '2026-01-31',
        },
        {
          id: 'quarterly',
          label: 'Quarterly',
          cadence: 'quarterly',
          intervalDays: 90,
          amountMinor: 300,
          nextDate: '2026-01-31',
          endDate: '2026-07-31',
        },
        {
          id: 'yearly',
          label: 'Yearly',
          cadence: 'yearly',
          intervalDays: 365,
          amountMinor: 400,
          nextDate: '2026-02-28',
          endDate: '2027-02-28',
        },
      ],
    });
    expect(
      result.items.filter((item) => item.sourceId === 'weekly').map((item) => item.date),
    ).toEqual(['2026-01-01', '2026-01-08', '2026-01-15']);
    expect(
      result.items.filter((item) => item.sourceId === 'biweekly').map((item) => item.date),
    ).toEqual(['2026-01-01', '2026-01-15', '2026-01-29']);
    expect(
      result.items.filter((item) => item.sourceId === 'quarterly').map((item) => item.date),
    ).toEqual(['2026-01-31', '2026-04-30', '2026-07-30']);
    expect(
      result.items.filter((item) => item.sourceId === 'yearly').map((item) => item.date),
    ).toEqual(['2026-02-28']);
  });
});
