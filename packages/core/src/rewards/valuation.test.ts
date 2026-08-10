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
    const transferTerms = {
      partnerId: 'airline',
      partnerName: 'Example Airline',
      destinationCurrencyId: 'airline-miles',
      ratio: { numerator: 2, denominator: 1 },
      bonuses: [
        {
          id: 'summer-bonus',
          label: 'Summer transfer bonus',
          effectiveFrom: '2026-06-01',
          effectiveTo: '2026-06-30',
          bonusRate: { numerator: 1, denominator: 4 },
        },
      ],
      minimumTransferUnits: { numerator: 10_000, denominator: 1 },
      expirationDays: 365,
      forfeiture: 'on_expiration' as const,
    };
    const transferProduct = pointsProduct();
    transferProduct.redemptionOptions = transferProduct.redemptionOptions!.map((option) =>
      option.id === 'travel-card-portal' ? { ...option, transfer: transferTerms } : option,
    );
    expect(parseRewardProductVersion(transferProduct)).toEqual(transferProduct);
    expect(
      parseRewardValuationProfile({
        id: 'cash-floor',
        label: 'Cash floor',
        valuations: { 'travel-card-cash': { numerator: 1, denominator: 1 } },
        allowedRedemptionOptionIds: ['travel-card-cash'],
      }),
    ).toEqual({
      id: 'cash-floor',
      label: 'Cash floor',
      valuations: { 'travel-card-cash': { numerator: 1, denominator: 1 } },
      allowedRedemptionOptionIds: ['travel-card-cash'],
    });
  });

  it('applies a dated transfer ratio and temporary bonus with exact arithmetic', () => {
    const product = pointsProduct();
    product.redemptionOptions = product.redemptionOptions!.map((option) =>
      option.id === 'travel-card-portal'
        ? {
            ...option,
            value: { numerator: 1, denominator: 1 },
            transfer: {
              partnerId: 'airline',
              partnerName: 'Example Airline',
              destinationCurrencyId: 'airline-miles',
              ratio: { numerator: 2, denominator: 1 },
              bonuses: [
                {
                  id: 'summer-bonus',
                  label: 'Summer transfer bonus',
                  effectiveFrom: '2026-06-01',
                  effectiveTo: '2026-06-30',
                  bonusRate: { numerator: 1, denominator: 4 },
                },
              ],
            },
          }
        : option,
    );
    const result = evaluateRewardProduct(product, spend, { period });

    expect(result.grossRewardMinor).toBe(25_000);
    expect(result.valuations[0]).toEqual(
      expect.objectContaining({
        transferPartnerId: 'airline',
        transferRatio: { numerator: 2, denominator: 1 },
        transferBonusId: 'summer-bonus',
        transferBonusRate: { numerator: 1, denominator: 4 },
        value: { numerator: 5, denominator: 2 },
      }),
    );
  });

  it('values a transfer destination currency from the user profile', () => {
    const product = pointsProduct();
    product.redemptionOptions = product.redemptionOptions!.map((option) =>
      option.id === 'travel-card-portal'
        ? {
            ...option,
            value: { numerator: 1, denominator: 1 },
            transfer: {
              partnerId: 'airline',
              partnerName: 'Example Airline',
              destinationCurrencyId: 'airline-miles',
              ratio: { numerator: 2, denominator: 1 },
            },
          }
        : option,
    );
    const result = evaluateRewardProduct(product, spend, {
      period,
      valuationProfile: {
        id: 'miles-profile',
        label: 'Miles estimate',
        valuations: { 'airline-miles': { numerator: 3, denominator: 2 } },
      },
    });

    expect(result.grossRewardMinor).toBe(30_000);
    expect(result.valuations[0]).toEqual(
      expect.objectContaining({ source: 'profile', value: { numerator: 3, denominator: 1 } }),
    );
  });

  it('withholds a redemption below the minimum increment and honors profile constraints', () => {
    const product = pointsProduct();
    product.redemptionOptions = product.redemptionOptions!.map((option) =>
      option.id === 'travel-card-portal'
        ? { ...option, minimumRedemptionUnits: { numerator: 20_000, denominator: 1 } }
        : option,
    );
    const minimum = evaluateRewardProduct(product, spend, { period });
    expect(minimum.grossRewardMinor).toBe(0);
    expect(minimum.status).toBe('provisional');
    expect(minimum.warnings.map((item) => item.code)).toContain('MINIMUM_REDEMPTION_NOT_MET');

    const constrained = evaluateRewardProduct(product, spend, {
      period,
      valuationProfile: {
        id: 'cash-only',
        label: 'Cash only',
        valuations: {},
        allowedRedemptionOptionIds: ['travel-card-cash'],
      },
    });
    expect(constrained.grossRewardMinor).toBe(0);
    expect(constrained.warnings.map((item) => item.code)).toContain('REDEMPTION_CONSTRAINT');
  });

  it('forfeits expired transferred rewards when the option requires it', () => {
    const product = pointsProduct();
    product.redemptionOptions = product.redemptionOptions!.map((option) =>
      option.id === 'travel-card-portal'
        ? {
            ...option,
            transfer: {
              partnerId: 'airline',
              partnerName: 'Example Airline',
              destinationCurrencyId: 'airline-miles',
              ratio: { numerator: 1, denominator: 1 },
              expirationDays: 30,
              forfeiture: 'on_expiration' as const,
            },
          }
        : option,
    );
    const result = evaluateRewardProduct(product, [{ ...spend[0]!, date: '2026-06-01' }], {
      period: { from: '2026-01-01', to: '2026-08-01' },
    });

    expect(result.grossRewardMinor).toBe(0);
    expect(result.warnings.map((item) => item.code)).toContain('REWARD_EXPIRATION');
  });

  it('applies transfer minimums and account-closure forfeiture', () => {
    const product = pointsProduct();
    product.redemptionOptions = product.redemptionOptions!.map((option) =>
      option.id === 'travel-card-portal'
        ? {
            ...option,
            transfer: {
              partnerId: 'airline',
              partnerName: 'Example Airline',
              destinationCurrencyId: 'airline-miles',
              ratio: { numerator: 1, denominator: 1 },
              minimumTransferUnits: { numerator: 20_000, denominator: 1 },
              forfeiture: 'on_account_closure' as const,
            },
          }
        : option,
    );
    const minimum = evaluateRewardProduct(product, spend, { period });
    expect(minimum.grossRewardMinor).toBe(0);
    expect(minimum.warnings.map((item) => item.code)).toContain('MINIMUM_REDEMPTION_NOT_MET');

    const closed = evaluateRewardProduct(product, spend, {
      period,
      accountClosedDate: '2026-07-01',
    });
    expect(closed.grossRewardMinor).toBe(0);
    expect(closed.warnings.map((item) => item.code)).toContain('REWARD_EXPIRATION');
  });
});
