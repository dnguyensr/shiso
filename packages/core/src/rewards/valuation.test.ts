import { describe, expect, it } from 'vitest';
import { evaluateRewardProduct } from './evaluate.js';
import {
  parseRewardProductVersion,
  parseRewardValuationProfile,
  type RewardProductVersion,
} from './types.js';

const period = { from: '2026-01-01', to: '2026-12-31' } as const;

function pointsProduct(): RewardProductVersion {
  return {
    id: 'travel-card-v2026',
    productId: 'travel-card',
    displayName: 'Travel Card',
    productKind: 'credit_card',
    status: 'active',
    currency: 'USD',
    effectiveFrom: '2026-01-01',
    recordedAt: '2026-01-01T00:00:00Z',
    baseRuleId: 'base',
    redemptionOptions: [
      {
        id: 'travel-card-cash',
        label: 'Statement credit',
        kind: 'statement_credit',
        rewardCurrencyId: 'travel-points',
        value: { numerator: 1, denominator: 1 },
        cashFloor: true,
      },
      {
        id: 'travel-card-portal',
        label: 'Travel portal',
        kind: 'travel_portal',
        rewardCurrencyId: 'travel-points',
        value: { numerator: 3, denominator: 2 },
      },
    ],
    rules: [
      {
        id: 'base',
        kind: 'base',
        scope: 'all_eligible_purchases',
        earnRate: { numerator: 1, denominator: 1 },
        rewardCurrencyId: 'travel-points',
        redemptionValue: { numerator: 1, denominator: 1 },
        redemptionOptionId: 'travel-card-portal',
      },
    ],
  };
}

const spend = [{ id: 'purchase', date: '2026-06-15', amountMinor: 10_000, currency: 'USD' }];

describe('reward redemption valuation foundation', () => {
  it('uses a catalog redemption option while preserving the earn rate', () => {
    const result = evaluateRewardProduct(pointsProduct(), spend, { period });

    expect(result.grossRewardMinor).toBe(15_000);
    expect(result.segments[0]?.redemptionOptionId).toBe('travel-card-portal');
    expect(result.valuations).toEqual([
      expect.objectContaining({
        redemptionOptionId: 'travel-card-portal',
        source: 'catalog_option',
        value: { numerator: 3, denominator: 2 },
      }),
    ]);
  });

  it('applies a user profile override without mutating product terms', () => {
    const product = pointsProduct();
    const result = evaluateRewardProduct(product, spend, {
      period,
      valuationProfile: {
        id: 'travel-heavy',
        label: 'Travel-heavy estimate',
        valuations: { 'travel-card-portal': { numerator: 2, denominator: 1 } },
      },
    });

    expect(result.grossRewardMinor).toBe(20_000);
    expect(result.valuations[0]).toEqual(
      expect.objectContaining({ source: 'profile', value: { numerator: 2, denominator: 1 } }),
    );
    expect(product.redemptionOptions?.[1]?.value).toEqual({ numerator: 3, denominator: 2 });
  });

  it('supports currency-wide profile overrides for rules without an option id', () => {
    const product = pointsProduct();
    product.rules = [
      {
        ...product.rules[0]!,
        redemptionOptionId: undefined,
      },
    ];
    const result = evaluateRewardProduct(product, spend, {
      period,
      valuationProfile: {
        id: 'cash-floor',
        label: 'Cash floor',
        valuations: { 'travel-points': { numerator: 1, denominator: 2 } },
      },
    });

    expect(result.grossRewardMinor).toBe(5_000);
    expect(result.valuations[0]?.source).toBe('profile');
  });

  it('fails closed on an unknown redemption option and retains the rule default', () => {
    const product = pointsProduct();
    product.rules = [{ ...product.rules[0]!, redemptionOptionId: 'missing-option' }];
    const result = evaluateRewardProduct(product, spend, { period });

    expect(result.grossRewardMinor).toBe(10_000);
    expect(result.status).toBe('provisional');
    expect(result.warnings.map((item) => item.code)).toContain('UNKNOWN_REDEMPTION_OPTION');
    expect(result.valuations[0]?.source).toBe('rule_default');
  });

  it('validates valuation profiles and redemption options through the public schemas', () => {
    expect(parseRewardProductVersion(pointsProduct())).toEqual(pointsProduct());
    expect(
      parseRewardValuationProfile({
        id: 'cash-floor',
        label: 'Cash floor',
        valuations: { 'travel-card-cash': { numerator: 1, denominator: 1 } },
      }),
    ).toEqual({
      id: 'cash-floor',
      label: 'Cash floor',
      valuations: { 'travel-card-cash': { numerator: 1, denominator: 1 } },
    });
  });
});
