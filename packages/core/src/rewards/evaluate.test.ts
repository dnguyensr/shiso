import { describe, expect, it } from 'vitest';
import {
  evaluateRewardProduct,
  optimizeCatchAllPortfolio,
  optimizeCatchAllPortfolioTimeline,
} from './evaluate.js';
import { BUILTIN_REWARD_CATALOG } from './catalog.js';
import type { RewardCategoryId } from './categories.js';
import type { RewardProductTimeline, RewardProductVersion, RewardSpendItem } from './types.js';

const period = { from: '2026-01-01', to: '2026-12-31' } as const;

function product(
  id: string,
  rateNumerator: number,
  options: Partial<RewardProductVersion> = {},
): RewardProductVersion {
  return {
    id: `${id}-v1`,
    productId: id,
    displayName: id,
    productKind: 'credit_card',
    status: 'active',
    currency: 'USD',
    effectiveFrom: '2026-01-01',
    recordedAt: '2026-01-01T00:00:00Z',
    baseRuleId: 'base',
    rules: [
      {
        id: 'base',
        kind: 'base',
        scope: 'all_eligible_purchases',
        earnRate: { numerator: rateNumerator, denominator: 100 },
        rewardCurrencyId: 'cash-usd',
        redemptionValue: { numerator: 1, denominator: 1 },
      },
    ],
    ...options,
  };
}

function spend(
  id: string,
  amountMinor: number,
  date = '2026-06-15',
  rewardCategoryId?: RewardCategoryId,
): RewardSpendItem {
  return {
    id,
    date,
    amountMinor,
    currency: 'USD',
    ...(rewardCategoryId ? { rewardCategoryId } : {}),
  };
}

describe('evaluateRewardProduct', () => {
  it('evaluates an unlimited catch-all rate with integer minor-unit math', () => {
    const result = evaluateRewardProduct(product('two-percent', 2), [spend('annual', 2_400_000)], {
      period,
    });
    expect(result.status).toBe('eligible');
    expect(result.eligibleSpendMinor).toBe(2_400_000);
    expect(result.grossRewardMinor).toBe(48_000);
    expect(result.netRewardMinor).toBe(48_000);
    expect(result.effectiveRateBps).toBe(200);
  });

  it('uses a lower fallback after a monthly cap and resets the cap', () => {
    const capped = product('capped', 3, {
      rules: [
        {
          id: 'base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'monthly-high',
            metric: 'eligible_spend',
            amountMinor: 100_000,
            period: 'calendar_month',
            splitTransactions: true,
          },
          fallbackRuleId: 'fallback',
        },
        {
          id: 'fallback',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 1, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
    });
    const result = evaluateRewardProduct(
      capped,
      [spend('june', 150_000, '2026-06-15'), spend('july', 100_000, '2026-07-01')],
      { period },
    );
    // June: 3% of $1,000 + 1% of $500 = $35; July: 3% of $1,000 = $30.
    expect(result.grossRewardMinor).toBe(6_500);
    expect(result.capUsage).toEqual([
      expect.objectContaining({ periodKey: '2026-06', usedMinor: 100_000, remainingMinor: 0 }),
      expect.objectContaining({ periodKey: '2026-07', usedMinor: 100_000, remainingMinor: 0 }),
    ]);
    expect(result.segments.map((segment) => segment.ruleId)).toEqual(['base', 'fallback', 'base']);
  });

  it('supports cardmember-year caps anchored to the account date', () => {
    const capped = product('anniversary', 3, {
      rules: [
        {
          id: 'base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'member-year',
            metric: 'eligible_spend',
            amountMinor: 100_000,
            period: 'cardmember_year',
            anchorDate: '2025-08-20',
            splitTransactions: true,
          },
          fallbackRuleId: 'fallback',
        },
        {
          id: 'fallback',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 1, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
    });
    const result = evaluateRewardProduct(
      capped,
      [
        spend('before-anniversary', 100_000, '2026-08-19'),
        spend('after-anniversary', 100_000, '2026-08-20'),
      ],
      { period: { from: '2026-01-01', to: '2026-12-31' } },
    );
    expect(result.grossRewardMinor).toBe(6_000);
    expect(result.capUsage.map((row) => row.periodKey)).toEqual(['2025-08-20', '2026-08-20']);
  });

  it('uses a fallback when a conditional base rate is unknown or unmet', () => {
    const conditional = product('conditional', 3, {
      rules: [
        {
          id: 'base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          requirements: [{ key: 'membership', label: 'Membership active', expected: true }],
          fallbackRuleId: 'fallback',
        },
        {
          id: 'fallback',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 200 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
    });
    const unknown = evaluateRewardProduct(conditional, [spend('purchase', 100_000)], { period });
    expect(unknown.grossRewardMinor).toBe(1_500);
    expect(unknown.status).toBe('provisional');
    expect(unknown.warnings.some((item) => item.code === 'MISSING_PREREQUISITE')).toBe(true);

    const met = evaluateRewardProduct(conditional, [spend('purchase', 100_000)], {
      period,
      facts: { membership: true },
    });
    expect(met.grossRewardMinor).toBe(3_000);
    expect(met.status).toBe('eligible');
  });

  it('evaluates category-scoped rules through effective-dated elections', () => {
    const categoryCard = product('category-card', 1, {
      baseRuleId: 'bonus',
      rules: [
        {
          id: 'bonus',
          kind: 'bonus',
          scope: 'reward_categories',
          categoryIds: ['groceries'],
          electionKey: 'quarterly-bonus',
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          fallbackRuleId: 'base',
        },
        {
          id: 'base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 1, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
    });
    const selected = evaluateRewardProduct(
      categoryCard,
      [
        spend('groceries', 100_000, '2026-06-15', 'groceries'),
        spend('dining', 100_000, '2026-06-16', 'dining'),
      ],
      {
        period,
        categoryElections: [
          {
            key: 'quarterly-bonus',
            effectiveFrom: '2026-04-01',
            effectiveTo: '2026-06-30',
            categoryIds: ['groceries'],
            maxSelections: 1,
          },
        ],
      },
    );
    expect(selected.status).toBe('eligible');
    expect(selected.grossRewardMinor).toBe(4_000);
    expect(selected.segments.map((segment) => segment.ruleId)).toEqual(['bonus', 'base']);

    const missingElection = evaluateRewardProduct(
      categoryCard,
      [spend('groceries', 100_000, '2026-06-15', 'groceries')],
      { period },
    );
    expect(missingElection.grossRewardMinor).toBe(1_000);
    expect(missingElection.status).toBe('provisional');
    expect(missingElection.warnings.some((item) => item.code === 'MISSING_CATEGORY_ELECTION')).toBe(
      true,
    );

    const missingCategory = evaluateRewardProduct(categoryCard, [spend('unknown', 100_000)], {
      period,
      categoryElections: [
        {
          key: 'quarterly-bonus',
          effectiveFrom: '2026-04-01',
          effectiveTo: '2026-06-30',
          categoryIds: ['groceries'],
        },
      ],
    });
    expect(missingCategory.grossRewardMinor).toBe(1_000);
    expect(missingCategory.status).toBe('provisional');
    expect(missingCategory.warnings.some((item) => item.code === 'MISSING_CATEGORY')).toBe(true);
  });

  it('subtracts required annual costs and supports prorated scenarios', () => {
    const withFee = product('with-fee', 2, {
      costs: [
        {
          id: 'annual-fee',
          kind: 'annual_fee',
          cadence: 'annual',
          amountMinor: 5_000,
          label: '$50 annual fee',
          required: true,
        },
      ],
    });
    const result = evaluateRewardProduct(withFee, [spend('spend', 2_400_000)], {
      period,
      includeCosts: true,
    });
    expect(result.grossRewardMinor).toBe(48_000);
    expect(result.costsMinor).toBe(5_000);
    expect(result.netRewardMinor).toBe(43_000);

    const halfYear = evaluateRewardProduct(withFee, [spend('spend', 1_200_000)], {
      period: { from: '2026-01-01', to: '2026-06-30' },
      includeCosts: true,
      costTreatment: 'prorated',
    });
    expect(halfYear.costsMinor).toBe(2_479);
  });

  it('reverses a linked refund against the original cap tranche', () => {
    const capped = product('refunds', 3, {
      rules: [
        {
          id: 'base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'month',
            metric: 'eligible_spend',
            amountMinor: 100_000,
            period: 'calendar_month',
            splitTransactions: true,
          },
          fallbackRuleId: 'fallback',
        },
        {
          id: 'fallback',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 1, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
    });
    const result = evaluateRewardProduct(
      capped,
      [
        spend('purchase', 100_000),
        { ...spend('refund', -50_000, '2026-06-20'), refundOfId: 'purchase' },
        spend('later', 50_000, '2026-06-21'),
      ],
      { period },
    );
    expect(result.grossRewardMinor).toBe(3_000);
    expect(result.capUsage[0]?.usedMinor).toBe(100_000);
    expect(result.segments.map((segment) => segment.rewardValueMinor)).toEqual([
      3_000, -1_500, 1_500,
    ]);
  });
});

describe('optimizeCatchAllPortfolio', () => {
  it('splits a large purchase at the cap and routes overflow to the next card', () => {
    const capped = product('three-percent-capped', 3, {
      rules: [
        {
          id: 'base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
          cap: {
            id: 'month',
            metric: 'eligible_spend',
            amountMinor: 100_000,
            period: 'calendar_month',
            splitTransactions: true,
          },
        },
      ],
    });
    const baseline = product('two-percent', 2);
    const result = optimizeCatchAllPortfolio([capped, baseline], [spend('large', 150_000)], {
      period: { from: '2026-06-01', to: '2026-06-30' },
    });
    expect(result.status).toBe('eligible');
    expect(result.grossRewardMinor).toBe(4_000);
    expect(result.allocations).toEqual([
      expect.objectContaining({
        productId: 'three-percent-capped',
        amountMinor: 100_000,
        rewardValueMinor: 3_000,
      }),
      expect.objectContaining({
        productId: 'two-percent',
        amountMinor: 50_000,
        rewardValueMinor: 1_000,
      }),
    ]);
  });

  it('does not include fixed costs for cards that received no spend', () => {
    const feeCard = product('fee-card', 3, {
      costs: [
        {
          id: 'fee',
          kind: 'annual_fee',
          cadence: 'annual',
          amountMinor: 10_000,
          label: 'Fee',
          required: true,
        },
      ],
    });
    const freeCard = product('free-card', 2);
    const result = optimizeCatchAllPortfolio([feeCard, freeCard], [spend('purchase', 100_000)], {
      period,
      includeCosts: true,
    });
    expect(result.allocations[0]?.productId).toBe('fee-card');
    expect(result.costsMinor).toBe(10_000);
    expect(result.netRewardMinor).toBe(-7_000);
  });
});

describe('optimizeCatchAllPortfolioTimeline', () => {
  it('routes spend to the version effective on each transaction date', () => {
    const older = product('versioned-card', 1, { effectiveTo: '2026-06-30' });
    const newer = product('versioned-card', 3, {
      id: 'versioned-card-v2',
      effectiveFrom: '2026-07-01',
      supersedesVersionId: older.id,
    });
    const timeline: RewardProductTimeline = {
      productId: 'versioned-card',
      versions: [older, newer],
    };
    const result = optimizeCatchAllPortfolioTimeline(
      [timeline],
      [spend('before-change', 10_000, '2026-06-30'), spend('after-change', 10_000, '2026-07-01')],
      { period },
    );
    expect(result.status).toBe('eligible');
    expect(result.grossRewardMinor).toBe(400);
    expect(result.allocations).toEqual([
      expect.objectContaining({
        productId: 'versioned-card',
        amountMinor: 10_000,
        rewardValueMinor: 100,
      }),
      expect.objectContaining({
        productId: 'versioned-card',
        amountMinor: 10_000,
        rewardValueMinor: 300,
      }),
    ]);
    expect(result.perProduct.map((evaluation) => evaluation.productVersionId)).toEqual([
      older.id,
      newer.id,
    ]);
  });

  it('marks a spend line provisional when no version covers its date', () => {
    const future = product('future-card', 2, { effectiveFrom: '2027-01-01' });
    const result = optimizeCatchAllPortfolioTimeline(
      [{ productId: 'future-card', versions: [future] }],
      [spend('too-early', 10_000, '2026-12-31')],
      { period: { from: '2026-12-01', to: '2026-12-31' } },
    );
    expect(result.status).toBe('provisional');
    expect(result.grossRewardMinor).toBe(0);
    expect(result.warnings[0]?.code).toBe('MISSING_VERSION');
  });
});

describe('Fidelity Rewards Visa Signature catalog template', () => {
  const fidelity = BUILTIN_REWARD_CATALOG.find(
    (item) => item.id === 'fidelity-rewards-visa-signature',
  )!.versions[0]!;
  const fidelityPeriod = { from: '2026-08-15', to: '2027-08-14' } as const;
  const facts = {
    fidelityEligibleAccountOpen: true,
    redemptionMethod: 'fidelity_account_deposit',
  } as const;

  it('values two points per dollar at one cent when deposited into a Fidelity account', () => {
    const result = evaluateRewardProduct(fidelity, [spend('annual', 2_400_000, '2026-09-01')], {
      period: fidelityPeriod,
      facts,
    });
    expect(result.status).toBe('eligible');
    expect(result.grossRewardMinor).toBe(48_000);
    expect(result.netRewardMinor).toBe(48_000);
    expect(result.effectiveRateBps).toBe(200);
  });

  it('fails closed instead of assuming a redemption value when the account is unconfirmed', () => {
    const result = evaluateRewardProduct(fidelity, [spend('annual', 2_400_000, '2026-09-01')], {
      period: fidelityPeriod,
    });
    expect(result.status).toBe('provisional');
    expect(result.grossRewardMinor).toBe(0);
    expect(result.warnings.some((item) => item.code === 'MISSING_PREREQUISITE')).toBe(true);
  });

  it('ties the unconditional floor comparison to Wells Fargo Active Cash', () => {
    const activeCash = BUILTIN_REWARD_CATALOG.find((item) => item.id === 'wells-fargo-active-cash')!
      .versions[0]!;
    const items = [spend('annual', 2_400_000, '2026-09-01')];
    const fidelityResult = evaluateRewardProduct(fidelity, items, {
      period: fidelityPeriod,
      facts,
    });
    const activeCashResult = evaluateRewardProduct(activeCash, items, { period: fidelityPeriod });
    expect(fidelityResult.grossRewardMinor).toBe(activeCashResult.grossRewardMinor);
    expect(fidelityResult.effectiveRateBps).toBe(activeCashResult.effectiveRateBps);
  });
});

describe('selectable-category catalog templates', () => {
  it('applies PayPal monthly category rewards, cap overflow, and fallback', () => {
    const product = BUILTIN_REWARD_CATALOG.find((item) => item.id === 'paypal-debit-card')!
      .versions[0]!;
    const result = evaluateRewardProduct(
      product,
      [
        {
          id: 'groceries',
          date: '2026-08-10',
          amountMinor: 120_000,
          currency: 'USD',
          rewardCategoryId: 'groceries',
        },
        {
          id: 'dining',
          date: '2026-08-10',
          amountMinor: 10_000,
          currency: 'USD',
          rewardCategoryId: 'dining',
        },
      ],
      {
        period: { from: '2026-08-01', to: '2026-08-31' },
        categoryElections: [
          {
            key: 'paypal-monthly-category',
            effectiveFrom: '2026-08-01',
            effectiveTo: '2026-08-31',
            categoryIds: ['groceries'],
            maxSelections: 1,
          },
        ],
      },
    );
    expect(result.status).toBe('eligible');
    expect(result.grossRewardMinor).toBe(5_300);
    expect(result.capUsage[0]).toMatchObject({ usedMinor: 100_000, remainingMinor: 0 });
  });

  it('routes U.S. Bank Cash+ selections through distinct quarterly pools', () => {
    const product = BUILTIN_REWARD_CATALOG.find((item) => item.id === 'us-bank-cash-plus')!
      .versions[0]!;
    const result = evaluateRewardProduct(
      product,
      [
        {
          id: 'groceries',
          date: '2026-05-01',
          amountMinor: 100_000,
          currency: 'USD',
          rewardCategoryId: 'groceries',
        },
        {
          id: 'dining',
          date: '2026-05-01',
          amountMinor: 50_000,
          currency: 'USD',
          rewardCategoryId: 'dining',
        },
        {
          id: 'streaming',
          date: '2026-05-01',
          amountMinor: 10_000,
          currency: 'USD',
          rewardCategoryId: 'streaming',
        },
      ],
      {
        period: { from: '2026-04-01', to: '2026-06-30' },
        categoryElections: [
          {
            key: 'us-bank-cash-plus-quarterly-five-percent',
            effectiveFrom: '2026-04-01',
            effectiveTo: '2026-06-30',
            categoryIds: ['groceries', 'dining'],
            maxSelections: 2,
          },
          {
            key: 'us-bank-cash-plus-quarterly-two-percent',
            effectiveFrom: '2026-04-01',
            effectiveTo: '2026-06-30',
            categoryIds: ['streaming'],
            maxSelections: 1,
          },
        ],
      },
    );
    expect(result.status).toBe('eligible');
    expect(result.grossRewardMinor).toBe(7_700);
    expect(result.capUsage[0]).toMatchObject({ usedMinor: 150_000, remainingMinor: 50_000 });
  });

  it('applies Blue Cash Everyday annual caps independently by category', () => {
    const product = BUILTIN_REWARD_CATALOG.find((item) => item.id === 'amex-blue-cash-everyday')!
      .versions[0]!;
    const result = evaluateRewardProduct(
      product,
      [
        {
          id: 'groceries',
          date: '2026-08-10',
          amountMinor: 700_000,
          currency: 'USD',
          rewardCategoryId: 'groceries',
        },
        {
          id: 'gas',
          date: '2026-08-10',
          amountMinor: 700_000,
          currency: 'USD',
          rewardCategoryId: 'gas',
        },
        {
          id: 'online-retail',
          date: '2026-08-10',
          amountMinor: 700_000,
          currency: 'USD',
          rewardCategoryId: 'online_retail',
        },
        {
          id: 'dining',
          date: '2026-08-10',
          amountMinor: 100_000,
          currency: 'USD',
          rewardCategoryId: 'dining',
        },
      ],
      { period: { from: '2026-01-01', to: '2026-12-31' } },
    );
    expect(result.status).toBe('eligible');
    expect(result.grossRewardMinor).toBe(58_000);
    expect(result.capUsage).toHaveLength(3);
    expect(result.capUsage.every((usage) => usage.usedMinor === 600_000)).toBe(true);
  });
});
