import { describe, expect, it } from 'vitest';
import { evaluateRewardAcquisitionOffer, optimizeRewardAcquisition } from './acquisition.js';
import type { RewardAcquisitionOffer, RewardProductVersion, RewardSpendItem } from './types.js';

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
  date: string,
  extra: Partial<RewardSpendItem> = {},
): RewardSpendItem {
  return { id, amountMinor, date, currency: 'USD', ...extra };
}

const period = { from: '2026-01-01', to: '2026-12-31' } as const;
const offer: RewardAcquisitionOffer = {
  id: 'welcome-2026',
  label: 'Welcome offer',
  status: 'available',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  minimumSpendMinor: 100_000,
  spendWindowDays: 90,
  bonus: { rewardCurrencyId: 'cash-usd', units: { numerator: 20_000, denominator: 1 } },
  firstYearFeeWaiverMinor: 9_500,
};

describe('acquisition economics evaluator', () => {
  it('tracks chronological spend, refunds, and an inclusive window boundary once', () => {
    const result = evaluateRewardAcquisitionOffer(
      product('fee-card', 2, {
        costs: [
          {
            id: 'annual-fee',
            kind: 'annual_fee',
            cadence: 'annual',
            amountMinor: 9_500,
            label: '$95 annual fee',
            required: true,
          },
        ],
      }),
      [
        spend('first', 50_000, '2026-01-01'),
        spend('second', 60_000, '2026-01-02'),
        spend('refund', -10_000, '2026-01-03', { refundOfId: 'second' }),
        spend('boundary', 10_000, '2026-03-31'),
        spend('outside', 100_000, '2026-04-01'),
      ],
      offer,
      { firstYear: { period }, applicationDate: '2026-01-01' },
    );

    expect(result.qualifyingSpendMinor).toBe(110_000);
    expect(result.minimumSpendRemainingMinor).toBe(0);
    expect(result.bonusValueMinor).toBe(20_000);
    expect(result.firstYearFeeWaiverMinor).toBe(9_500);
    expect(result.firstYearCostsMinor).toBe(0);
    expect(result.netFirstYearValueMinor).toBe(result.grossFirstYearValueMinor);
    expect(result.breakEvenSpendMinor).toBe(0);
  });

  it('keeps an unmet minimum explicit and marks unknown qualification evidence provisional', () => {
    const result = evaluateRewardAcquisitionOffer(
      product('category-card', 2),
      [spend('uncategorized', 200_000, '2026-01-15')],
      {
        ...offer,
        minimumSpendMinor: 100_000,
        qualification: { rewardCategoryIds: ['travel'] },
      },
      { firstYear: { period }, applicationDate: '2026-01-01' },
    );

    expect(result.bonusValueMinor).toBe(0);
    expect(result.minimumSpendRemainingMinor).toBe(100_000);
    expect(result.status).toBe('provisional');
    expect(result.warnings.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'ACQUISITION_WINDOW_CATEGORY_UNKNOWN',
        'ACQUISITION_MINIMUM_NOT_MET',
      ]),
    );
  });

  it('reuses the reward cap ledger while valuing a partial first-year horizon', () => {
    const result = evaluateRewardAcquisitionOffer(
      product('capped-card', 3, {
        costs: [
          {
            id: 'annual-fee',
            kind: 'annual_fee',
            cadence: 'annual',
            amountMinor: 10_000,
            label: '$100 annual fee',
            required: true,
          },
        ],
        rules: [
          {
            id: 'base',
            kind: 'base',
            scope: 'all_eligible_purchases',
            earnRate: { numerator: 3, denominator: 100 },
            rewardCurrencyId: 'cash-usd',
            redemptionValue: { numerator: 1, denominator: 1 },
            cap: {
              id: 'calendar-year-cap',
              metric: 'eligible_spend',
              amountMinor: 50_000,
              period: 'calendar_year',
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
      }),
      [spend('january', 60_000, '2026-01-15'), spend('february', 40_000, '2026-02-15')],
      { ...offer, minimumSpendMinor: 100_000 },
      {
        firstYear: {
          period: { from: '2026-01-01', to: '2026-06-30' },
          costTreatment: 'prorated',
        },
        applicationDate: '2026-01-01',
      },
    );

    expect(result.qualifyingSpendMinor).toBe(100_000);
    expect(result.firstYearRewardMinor).toBe(2_000);
    expect(result.firstYearCostsMinor).toBeLessThan(10_000);
  });

  it('reports ongoing value and downgrade delta separately from first-year bonus economics', () => {
    const result = evaluateRewardAcquisitionOffer(
      product('premium-card', 3, {
        costs: [
          {
            id: 'annual-fee',
            kind: 'annual_fee',
            cadence: 'annual',
            amountMinor: 10_000,
            label: '$100 annual fee',
            required: true,
          },
        ],
      }),
      [spend('annual', 1_000_000, '2026-02-01')],
      {
        ...offer,
        firstYearFeeWaiverMinor: 0,
        minimumSpendMinor: 10_000,
        downgradeProductId: 'no-fee-downgrade',
      },
      {
        firstYear: { period },
        ongoing: { period: { from: '2027-01-01', to: '2027-12-31' } },
        applicationDate: '2026-01-01',
        downgradeProduct: product('no-fee-downgrade', 1),
      },
    );

    expect(result.firstYearCostsMinor).toBe(10_000);
    expect(result.ongoingCostsMinor).toBe(10_000);
    expect(result.downgradeProductId).toBe('no-fee-downgrade');
    expect(result.downgradeOngoingValueMinor).toBe(0);
    expect(result.downgradeValueDeltaMinor).toBe(result.ongoingValueMinor);
  });
});

describe('acquisition goal optimizer', () => {
  it('uses exact bounded subsets and preserves a current-card baseline', () => {
    const spendItems = [spend('annual', 1_000_000, '2026-02-01')];
    const result = optimizeRewardAcquisition(
      [
        {
          product: product('two-percent', 2),
          offer: { ...offer, id: 'two-percent-offer', bonus: undefined },
        },
        { product: product('three-percent', 3), offer },
      ],
      spendItems,
      {
        goal: 'maximize_first_year_value',
        firstYear: { period },
        applicationDate: '2026-01-01',
        baselineFirstYearValueMinor: 25_000,
        baselineOngoingValueMinor: 25_000,
      },
    );

    expect(result.selected).toHaveLength(1);
    expect(result.selected[0]?.candidate.product.productId).toBe('three-percent');
    expect(result.firstYearGainMinor).toBeGreaterThan(0);
  });

  it('enforces no-annual-fee and maximum-card constraints', () => {
    const feeCard = product('fee-card', 4, {
      costs: [
        {
          id: 'annual-fee',
          kind: 'annual_fee',
          cadence: 'annual',
          amountMinor: 10_000,
          label: '$100 annual fee',
          required: true,
        },
      ],
    });
    const result = optimizeRewardAcquisition(
      [
        { product: feeCard, offer: { ...offer, id: 'fee-offer', bonus: undefined } },
        {
          product: product('no-fee-card', 2),
          offer: { ...offer, id: 'free-offer', bonus: undefined },
        },
      ],
      [spend('annual', 1_000_000, '2026-02-01')],
      {
        goal: 'maximum_new_cards',
        maxNewCards: 1,
        firstYear: { period },
        applicationDate: '2026-01-01',
      },
    );
    expect(result.selected).toHaveLength(1);

    const noAnnualFee = optimizeRewardAcquisition(
      [{ product: feeCard, offer: { ...offer, id: 'fee-offer', bonus: undefined } }],
      [spend('annual', 1_000_000, '2026-02-01')],
      { goal: 'no_annual_fee', firstYear: { period }, applicationDate: '2026-01-01' },
    );
    expect(noAnnualFee.selected).toHaveLength(0);
  });

  it('supports ongoing-value and minimum-gain objectives independently', () => {
    const spendItems = [spend('annual', 1_000_000, '2026-02-01')];
    const candidates = [
      { product: product('one-percent', 1), offer: { ...offer, id: 'bonus-offer' } },
      {
        product: product('two-percent', 2),
        offer: { ...offer, id: 'no-bonus-offer', bonus: undefined },
      },
    ];
    const ongoing = optimizeRewardAcquisition(candidates, spendItems, {
      goal: 'maximize_ongoing_value',
      firstYear: { period },
      applicationDate: '2026-01-01',
    });
    expect(ongoing.selected[0]?.candidate.product.productId).toBe('two-percent');

    const meaningful = optimizeRewardAcquisition(candidates, spendItems, {
      goal: 'minimum_meaningful_gain',
      minimumMeaningfulGainMinor: 10_000,
      baselineFirstYearValueMinor: 10_000,
      firstYear: { period },
      applicationDate: '2026-01-01',
    });
    expect(meaningful.selected[0]?.candidate.product.productId).toBe('one-percent');
    expect(meaningful.firstYearGainMinor).toBeGreaterThanOrEqual(10_000);
  });
});
