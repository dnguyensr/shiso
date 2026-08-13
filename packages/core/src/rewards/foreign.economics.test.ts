import { describe, expect, it } from 'vitest';
import {
  evaluateRewardProduct,
  optimizeCatchAllPortfolio,
  optimizeCatchAllPortfolioTimeline,
} from './evaluate.js';
import { evaluateRewardAcquisitionOffer } from './acquisition.js';
import {
  parseRewardFxRateAssumption,
  parseRewardProductVersion,
  parseRewardSpendItem,
} from './types.js';
import type {
  RewardForeignTransactionFeeTerms,
  RewardProductVersion,
  RewardRule,
  RewardSpendItem,
} from './types.js';

const period = { from: '2026-01-01', to: '2026-12-31' } as const;
const threePercentFee: RewardForeignTransactionFeeTerms = {
  id: 'foreign-fee',
  label: 'Foreign transaction fee',
  rate: { numerator: 3, denominator: 100 },
  basis: 'settled_amount',
  rounding: 'nearest',
  refundPolicy: 'reversed_with_refund',
};

function product(
  id: string,
  rateNumerator = 2,
  foreignTransactionFee?: RewardForeignTransactionFeeTerms,
  rules?: readonly RewardRule[],
): RewardProductVersion {
  return {
    id: `${id}-v1`,
    productId: id,
    displayName: id,
    productKind: 'credit_card',
    status: 'active',
    currency: 'USD',
    effectiveFrom: period.from,
    recordedAt: `${period.from}T00:00:00Z`,
    baseRuleId: `${id}-base`,
    rules: rules ?? [
      {
        id: `${id}-base`,
        kind: 'base',
        scope: 'all_eligible_purchases',
        earnRate: { numerator: rateNumerator, denominator: 100 },
        rewardCurrencyId: 'cash-usd',
        redemptionValue: { numerator: 1, denominator: 1 },
      },
    ],
    ...(foreignTransactionFee ? { foreignTransactionFee } : {}),
  };
}

function spend(
  id: string,
  amountMinor: number,
  options: Partial<RewardSpendItem> = {},
): RewardSpendItem {
  return {
    id,
    date: '2026-06-15',
    amountMinor,
    currency: 'USD',
    ...options,
  };
}

const foreignEvidence = {
  status: 'foreign' as const,
  provenance: 'issuer_settlement' as const,
};

describe('foreign spend contracts', () => {
  it('rejects incomplete, sign-inconsistent, and impossible domestic evidence', () => {
    expect(() =>
      parseRewardSpendItem({
        ...spend('missing-currency', 10_000),
        foreignTransaction: {
          ...foreignEvidence,
          originalAmountMinor: 9_000,
        },
      }),
    ).toThrow(/amount and currency/i);
    expect(() =>
      parseRewardSpendItem({
        ...spend('wrong-sign', 10_000),
        foreignTransaction: {
          ...foreignEvidence,
          originalAmountMinor: -9_000,
          originalCurrency: 'EUR',
        },
      }),
    ).toThrow(/same sign/i);
    expect(() =>
      parseRewardSpendItem({
        ...spend('impossible-domestic', 10_000),
        foreignTransaction: {
          status: 'domestic',
          provenance: 'user_supplied',
          originalAmountMinor: 9_000,
          originalCurrency: 'EUR',
        },
      }),
    ).toThrow(/domestic spend/i);
  });

  it('rejects unsafe FX assumptions and ambiguous fee terms', () => {
    expect(() =>
      parseRewardFxRateAssumption({
        id: 'same-currency',
        sourceCurrency: 'USD',
        targetCurrency: 'USD',
        rate: { numerator: 1, denominator: 1 },
        rounding: 'nearest',
        effectiveFrom: '2026-01-01',
        observedAt: '2026-01-01T00:00:00Z',
        provenance: 'user_supplied',
      }),
    ).toThrow(/must differ/i);
    expect(() =>
      parseRewardProductVersion({
        ...product('invalid-fee'),
        foreignTransactionFee: {
          ...threePercentFee,
          rate: { numerator: 0, denominator: 100 },
        },
      }),
    ).toThrow(/must be positive/i);
  });
});

describe('foreign transaction fee economics', () => {
  it('applies no fee without terms and exact settled-amount fees when terms exist', () => {
    const item = spend('foreign-purchase', 10_000, { foreignTransaction: foreignEvidence });
    const noFee = evaluateRewardProduct(product('no-fee'), [item], { period });
    const withFee = evaluateRewardProduct(product('fee-card', 2, threePercentFee), [item], {
      period,
    });

    expect(noFee).toMatchObject({ grossRewardMinor: 200, costsMinor: 0, netRewardMinor: 200 });
    expect(withFee).toMatchObject({
      grossRewardMinor: 200,
      foreignTransactionFeesMinor: 300,
      costsMinor: 300,
      netRewardMinor: -100,
    });
    expect(withFee.foreignTransactionFees).toEqual([
      expect.objectContaining({
        spendItemId: 'foreign-purchase',
        basisMinor: 10_000,
        amountMinor: 300,
      }),
    ]);
  });

  it('does not infer foreign status from a currency or merchant context', () => {
    const result = evaluateRewardProduct(
      product('unknown-status', 2, threePercentFee),
      [spend('unknown', 10_000)],
      { period },
    );
    expect(result.status).toBe('provisional');
    expect(result.foreignTransactionFeesMinor).toBe(0);
    expect(result.warnings.map((warning) => warning.code)).toContain('FOREIGN_STATUS_UNKNOWN');
  });

  it('normalizes explicit FX assumptions before rewards and fees', () => {
    const result = evaluateRewardProduct(
      product('fx-card', 2, threePercentFee),
      [
        spend('euro-purchase', 10_000, {
          currency: 'EUR',
          foreignTransaction: {
            ...foreignEvidence,
            originalAmountMinor: 10_000,
            originalCurrency: 'EUR',
          },
        }),
      ],
      {
        period,
        fxRates: [
          {
            id: 'eur-usd-june',
            sourceCurrency: 'EUR',
            targetCurrency: 'USD',
            rate: { numerator: 11, denominator: 10 },
            rounding: 'nearest',
            effectiveFrom: '2026-06-01',
            effectiveTo: '2026-06-30',
            observedAt: '2026-06-15T00:00:00Z',
            provenance: 'user_supplied',
          },
        ],
      },
    );

    expect(result).toMatchObject({
      status: 'eligible',
      eligibleSpendMinor: 11_000,
      grossRewardMinor: 220,
      foreignTransactionFeesMinor: 330,
      netRewardMinor: -110,
    });
    expect(result.currencyConversions).toEqual([
      expect.objectContaining({
        fxRateId: 'eur-usd-june',
        sourceAmountMinor: 10_000,
        settledAmountMinor: 11_000,
      }),
    ]);
  });

  it('fails closed when FX evidence is missing or overlapping', () => {
    const euro = spend('euro', 10_000, { currency: 'EUR' });
    const missing = evaluateRewardProduct(product('missing-fx'), [euro], { period });
    expect(missing.status).toBe('provisional');
    expect(missing.grossRewardMinor).toBe(0);
    expect(missing.warnings.map((warning) => warning.code)).toContain('MISSING_FX_RATE');

    const assumption = {
      id: 'rate-1',
      sourceCurrency: 'EUR',
      targetCurrency: 'USD',
      rate: { numerator: 11, denominator: 10 },
      rounding: 'nearest' as const,
      effectiveFrom: '2026-01-01',
      observedAt: '2026-01-01T00:00:00Z',
      provenance: 'user_supplied' as const,
    };
    const ambiguous = evaluateRewardProduct(product('ambiguous-fx'), [euro], {
      period,
      fxRates: [assumption, { ...assumption, id: 'rate-2' }],
    });
    expect(ambiguous.warnings.map((warning) => warning.code)).toContain('AMBIGUOUS_FX_RATE');
  });

  it('uses deterministic fee rounding', () => {
    const result = evaluateRewardProduct(
      product('rounding-card', 2, { ...threePercentFee, rounding: 'ceil' }),
      [spend('small-foreign', 101, { foreignTransaction: foreignEvidence })],
      { period },
    );
    expect(result.foreignTransactionFeesMinor).toBe(4);
  });

  it('reverses a linked fee proportionally with a refund', () => {
    const result = evaluateRewardProduct(
      product('refund-card', 2, threePercentFee),
      [
        spend('purchase', 10_000, { foreignTransaction: foreignEvidence }),
        spend('refund', -5_000, {
          date: '2026-06-20',
          refundOfId: 'purchase',
          foreignTransaction: foreignEvidence,
        }),
      ],
      { period },
    );
    expect(result).toMatchObject({
      grossRewardMinor: 100,
      foreignTransactionFeesMinor: 150,
      costsMinor: 150,
      netRewardMinor: -50,
    });
    expect(result.foreignTransactionFees?.[1]).toMatchObject({
      spendItemId: 'refund',
      basisMinor: -5_000,
      amountMinor: -150,
      refundOfId: 'purchase',
    });
  });

  it('preserves cap fallback semantics after conversion', () => {
    const capped = product('capped-fx', 5, undefined, [
      {
        id: 'capped-fx-base',
        kind: 'base',
        scope: 'all_eligible_purchases',
        earnRate: { numerator: 5, denominator: 100 },
        rewardCurrencyId: 'cash-usd',
        redemptionValue: { numerator: 1, denominator: 1 },
        cap: {
          id: 'converted-cap',
          metric: 'eligible_spend',
          amountMinor: 10_000,
          period: 'calendar_year',
          splitTransactions: true,
        },
        fallbackRuleId: 'capped-fx-fallback',
      },
      {
        id: 'capped-fx-fallback',
        kind: 'fallback',
        scope: 'all_eligible_purchases',
        earnRate: { numerator: 1, denominator: 100 },
        rewardCurrencyId: 'cash-usd',
        redemptionValue: { numerator: 1, denominator: 1 },
      },
    ]);
    const result = evaluateRewardProduct(
      capped,
      [spend('converted-cap-spend', 10_000, { currency: 'EUR' })],
      {
        period,
        fxRates: [
          {
            id: 'eur-usd-cap',
            sourceCurrency: 'EUR',
            targetCurrency: 'USD',
            rate: { numerator: 6, denominator: 5 },
            rounding: 'nearest',
            effectiveFrom: period.from,
            observedAt: `${period.from}T00:00:00Z`,
            provenance: 'user_supplied',
          },
        ],
      },
    );
    expect(result.eligibleSpendMinor).toBe(12_000);
    expect(result.grossRewardMinor).toBe(520);
    expect(result.capUsage[0]).toMatchObject({ usedMinor: 10_000, remainingMinor: 0 });
  });

  it('routes by net marginal value after foreign fees in flat and timeline portfolios', () => {
    const highGrossWithFee = product('three-percent-with-fee', 3, threePercentFee);
    const lowerGrossNoFee = product('two-percent-no-fee', 2);
    const item = spend('portfolio-foreign', 10_000, { foreignTransaction: foreignEvidence });
    const flat = optimizeCatchAllPortfolio([highGrossWithFee, lowerGrossNoFee], [item], { period });
    const timeline = optimizeCatchAllPortfolioTimeline(
      [
        { productId: highGrossWithFee.productId, versions: [highGrossWithFee] },
        { productId: lowerGrossNoFee.productId, versions: [lowerGrossNoFee] },
      ],
      [item],
      { period },
    );

    expect(flat.allocations[0]?.productId).toBe('two-percent-no-fee');
    expect(timeline.allocations[0]?.productId).toBe('two-percent-no-fee');
    expect(flat.allocations.reduce((sum, allocation) => sum + allocation.amountMinor, 0)).toBe(
      10_000,
    );
  });

  it('conserves converted settlement spend in portfolio routing', () => {
    const noFee = product('converted-no-fee', 2);
    const result = optimizeCatchAllPortfolio(
      [noFee],
      [spend('portfolio-euro', 10_000, { currency: 'EUR' })],
      {
        period,
        fxRates: [
          {
            id: 'portfolio-eur-usd',
            sourceCurrency: 'EUR',
            targetCurrency: 'USD',
            rate: { numerator: 11, denominator: 10 },
            rounding: 'nearest',
            effectiveFrom: period.from,
            observedAt: `${period.from}T00:00:00Z`,
            provenance: 'user_supplied',
          },
        ],
      },
    );
    expect(result).toMatchObject({
      eligibleSpendMinor: 11_000,
      grossRewardMinor: 220,
      netRewardMinor: 220,
    });
    expect(result.allocations).toEqual([
      expect.objectContaining({ spendItemId: 'portfolio-euro', amountMinor: 11_000 }),
    ]);
    expect(result.currencyConversions?.[0]).toMatchObject({
      sourceAmountMinor: 10_000,
      settledAmountMinor: 11_000,
    });
  });

  it('includes foreign fees once in acquisition economics', () => {
    const feeCard = product('foreign-acquisition', 2, threePercentFee);
    const result = evaluateRewardAcquisitionOffer(
      feeCard,
      [
        spend('acquisition-foreign', 10_000, {
          date: '2026-01-15',
          foreignTransaction: foreignEvidence,
        }),
      ],
      {
        id: 'foreign-offer',
        label: 'Foreign-spend fixture offer',
        status: 'available',
        effectiveFrom: period.from,
        minimumSpendMinor: 10_000,
        spendWindowDays: 90,
      },
      {
        applicationDate: period.from,
        firstYear: { period },
      },
    );
    expect(result).toMatchObject({
      qualifyingSpendMinor: 10_000,
      firstYearRewardMinor: 200,
      firstYearCostsMinor: 300,
      netFirstYearValueMinor: -100,
      ongoingRewardMinor: 200,
      ongoingCostsMinor: 300,
      ongoingValueMinor: -100,
    });
  });
});
