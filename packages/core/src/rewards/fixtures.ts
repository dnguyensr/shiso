import type { RewardEvaluationContext, RewardProductVersion, RewardSpendItem } from './types.js';

export interface RewardGoldenFixture {
  id: string;
  description: string;
  product: RewardProductVersion;
  spend: readonly RewardSpendItem[];
  context: RewardEvaluationContext;
  expected: {
    status: 'eligible' | 'provisional' | 'ineligible';
    grossRewardMinor: number;
    netRewardMinor: number;
  };
}

const period = { from: '2026-01-01', to: '2026-12-31' } as const;

function product(
  id: string,
  rateNumerator: number,
  options: Partial<RewardProductVersion> = {},
  rateDenominator = 100,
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
        earnRate: { numerator: rateNumerator, denominator: rateDenominator },
        rewardCurrencyId: 'cash-usd',
        redemptionValue: { numerator: 1, denominator: 1 },
      },
    ],
    ...options,
  };
}

function spend(id: string, amountMinor: number, date = '2026-06-15'): RewardSpendItem {
  return { id, date, amountMinor, currency: 'USD' };
}

const cappedMonthly = product('capped-monthly', 3, {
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

const cappedCalendarYear = product('capped-calendar-year', 3, {
  rules: [
    {
      id: 'base',
      kind: 'base',
      scope: 'all_eligible_purchases',
      earnRate: { numerator: 3, denominator: 100 },
      rewardCurrencyId: 'cash-usd',
      redemptionValue: { numerator: 1, denominator: 1 },
      cap: {
        id: 'annual-high',
        metric: 'eligible_spend',
        amountMinor: 100_000,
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
});

const conditionalThreePercent = product('conditional-three-percent', 3, {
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

const customLegacy = product(
  'custom-legacy',
  5,
  {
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
  },
  200,
);

/** Reviewable Phase 1 inputs and exact expected minor-unit outputs. */
export const GOLDEN_REWARD_FIXTURES: readonly RewardGoldenFixture[] = [
  {
    id: 'unlimited-1-5-percent',
    description: '$24,000 at an unlimited 1.5% catch-all rate',
    product: product('unlimited-1-5-percent', 3, {}, 200),
    spend: [spend('annual', 2_400_000)],
    context: { period },
    expected: { status: 'eligible', grossRewardMinor: 36_000, netRewardMinor: 36_000 },
  },
  {
    id: 'unlimited-2-percent',
    description: '$24,000 at an unlimited 2% catch-all rate',
    product: product('unlimited-2-percent', 2),
    spend: [spend('annual', 2_400_000)],
    context: { period },
    expected: { status: 'eligible', grossRewardMinor: 48_000, netRewardMinor: 48_000 },
  },
  {
    id: 'conditional-3-percent-met',
    description: 'Conditional 3% rate when the prerequisite is met',
    product: conditionalThreePercent,
    spend: [spend('purchase', 100_000)],
    context: { period, facts: { membership: true } },
    expected: { status: 'eligible', grossRewardMinor: 3_000, netRewardMinor: 3_000 },
  },
  {
    id: 'conditional-3-percent-missing',
    description: 'Missing prerequisite falls back provisionally to 1.5%',
    product: conditionalThreePercent,
    spend: [spend('purchase', 100_000)],
    context: { period },
    expected: { status: 'provisional', grossRewardMinor: 1_500, netRewardMinor: 1_500 },
  },
  {
    id: 'monthly-cap-with-fallback',
    description: '3% on the first $1,000 each month, then 1% fallback',
    product: cappedMonthly,
    spend: [spend('june', 150_000, '2026-06-15'), spend('july', 100_000, '2026-07-01')],
    context: { period },
    expected: { status: 'eligible', grossRewardMinor: 6_500, netRewardMinor: 6_500 },
  },
  {
    id: 'calendar-year-cap-reset',
    description: 'Calendar-year cap resets on January 1',
    product: cappedCalendarYear,
    spend: [spend('2026', 100_000, '2026-12-31'), spend('2027', 100_000, '2027-01-01')],
    context: { period: { from: '2026-01-01', to: '2027-12-31' } },
    expected: { status: 'eligible', grossRewardMinor: 6_000, netRewardMinor: 6_000 },
  },
  {
    id: 'custom-legacy-with-fee',
    description: 'Custom legacy 2.5% card with a $50 annual fee',
    product: customLegacy,
    spend: [spend('annual', 2_400_000)],
    context: { period, includeCosts: true },
    expected: { status: 'eligible', grossRewardMinor: 60_000, netRewardMinor: 55_000 },
  },
];
