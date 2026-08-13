import { describe, expect, it } from 'vitest';
import { evaluateRewardRenewal } from './renewal.js';
import type { RewardRenewalScenario } from './renewal.js';
import type { RewardProductVersion, RewardSpendItem } from './types.js';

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

const keepProduct = product('keep-card', 2);
const downgradeProduct = product('no-fee-card', 1);
const horizon = { from: '2026-01-01', to: '2026-12-31' } as const;
const spend: RewardSpendItem[] = [
  { id: 'jan', date: '2026-01-10', amountMinor: 100_000, currency: 'USD' },
  { id: 'dec', date: '2026-12-10', amountMinor: 100_000, currency: 'USD' },
];

const scenario = (overrides: Partial<RewardRenewalScenario>): RewardRenewalScenario => ({
  id: 'keep',
  kind: 'keep',
  label: 'Keep card',
  product: keepProduct,
  feeStatus: 'known',
  feeEvents: [{ id: 'annual-fee', date: '2026-01-15', amountMinor: 9_500, label: 'Annual fee' }],
  creditStatus: 'none',
  forfeitureStatus: 'none',
  provenance: 'user_supplied',
  ...overrides,
});

describe('renewal-cycle economics', () => {
  it('compares keep, no-fee downgrade, and close with exact fee/credit/forfeiture math', () => {
    const result = evaluateRewardRenewal(
      horizon,
      spend,
      [
        scenario({
          creditStatus: 'known',
          creditMinor: 2_500,
          creditDate: '2026-02-01',
        }),
        scenario({
          id: 'downgrade',
          kind: 'downgrade',
          label: 'Downgrade',
          product: downgradeProduct,
          feeStatus: 'none',
          feeEvents: [],
          switchDate: '2026-07-01',
        }),
        scenario({
          id: 'close',
          kind: 'close',
          label: 'Close',
          product: undefined,
          feeStatus: 'none',
          feeEvents: [],
          switchDate: '2026-01-15',
          forfeitureStatus: 'known',
          forfeitureMinor: 3_000,
          forfeitureDate: '2026-01-15',
        }),
      ],
      {},
    );
    expect(result.status).toBe('eligible');
    expect(result.baselineScenarioId).toBe('keep');
    expect(result.scenarios[0]).toMatchObject({
      grossRewardMinor: 4_000,
      feeMinor: 9_500,
      creditMinor: 2_500,
      netValueMinor: -3_000,
      netDeltaMinor: 0,
    });
    expect(result.scenarios[1]).toMatchObject({
      grossRewardMinor: 1_000,
      feeMinor: 0,
      netValueMinor: 1_000,
      netDeltaMinor: 4_000,
      effectiveFrom: '2026-07-01',
    });
    expect(result.scenarios[2]).toMatchObject({
      grossRewardMinor: 0,
      forfeitureMinor: 3_000,
      netValueMinor: -3_000,
      netDeltaMinor: 0,
    });
  });

  it('keeps unknown fee, credit, and forfeiture facts provisional', () => {
    const result = evaluateRewardRenewal(
      horizon,
      spend,
      [
        scenario({
          feeStatus: 'unknown',
          feeEvents: undefined,
          creditStatus: 'unknown',
          forfeitureStatus: 'unknown',
        }),
      ],
      {},
    );
    expect(result.status).toBe('provisional');
    expect(result.scenarios[0]?.status).toBe('provisional');
    expect(result.scenarios[0]?.warnings.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'RENEWAL_FEE_UNKNOWN',
        'RENEWAL_CREDIT_UNKNOWN',
        'RENEWAL_FORFEITURE_UNKNOWN',
      ]),
    );
  });

  it('does not assume a downgrade switch date silently and calculates break-even spend', () => {
    const result = evaluateRewardRenewal(
      horizon,
      spend,
      [
        scenario({
          feeStatus: 'known',
          feeEvents: [{ id: 'fee', date: '2026-01-01', amountMinor: 10_000, label: 'Fee' }],
        }),
        scenario({
          id: 'downgrade',
          kind: 'downgrade',
          label: 'Downgrade',
          product: downgradeProduct,
          feeStatus: 'none',
          feeEvents: [],
        }),
      ],
      {},
    );
    expect(result.scenarios[1]?.status).toBe('provisional');
    expect(result.scenarios[1]?.warnings.map((item) => item.code)).toContain(
      'RENEWAL_SWITCH_DATE_ASSUMED',
    );
    expect(result.scenarios[0]?.breakEvenSpendMinor).toBe(500_000);
  });
});
