import { describe, expect, it } from 'vitest';
import { evaluateRewardProduct } from './evaluate.js';
import { resolveRewardAccountTerms, validateRewardAccountTermsRecords } from './accountTerms.js';
import { parseRewardAccountTermsRecord } from './types.js';
import type {
  ProductSource,
  RewardAccountTermsRecord,
  RewardProductTimeline,
  RewardProductVersion,
} from './types.js';

const source: ProductSource = {
  id: 'issuer-letter',
  url: 'https://issuer.example/terms',
  title: 'Issuer account terms',
  retrievedAt: '2026-01-02T00:00:00Z',
  reviewedAt: '2026-01-02T00:00:00Z',
};

function version(id: string, variantId?: string, rate = 1): RewardProductVersion {
  return {
    id,
    productId: 'card',
    ...(variantId ? { variantId } : {}),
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
        earnRate: { numerator: rate, denominator: 100 },
        rewardCurrencyId: 'cash-usd',
        redemptionValue: { numerator: 1, denominator: 1 },
        cap: {
          id: 'annual-cap',
          metric: 'eligible_spend',
          amountMinor: 1_000_000,
          period: 'cardmember_year',
          splitTransactions: true,
        },
      },
    ],
    costs: [
      {
        id: 'annual-fee',
        kind: 'annual_fee',
        cadence: 'annual',
        amountMinor: 9_500,
        label: 'Annual fee',
        required: true,
      },
    ],
  };
}

function record(options: Partial<RewardAccountTermsRecord> = {}): RewardAccountTermsRecord {
  return {
    id: 'terms-1',
    accountId: 1,
    productId: 'card',
    effectiveFrom: '2026-01-01',
    observedAt: '2026-01-02T00:00:00Z',
    recordedAt: '2026-01-02T00:00:00Z',
    provenance: 'issuer_document',
    source,
    overrides: [],
    ...options,
  };
}

describe('account-specific reward terms', () => {
  it('applies an anniversary anchor and typed override without mutating another account', () => {
    const catalog = version('card-v1');
    const timeline: RewardProductTimeline = { productId: 'card', versions: [catalog] };
    const records = [
      record({
        accountOpenedDate: '2024-04-17',
        overrides: [
          {
            id: 'special-rate',
            kind: 'rule_earn_rate',
            ruleId: 'base',
            earnRate: { numerator: 3, denominator: 100 },
            provenance: 'user_supplied',
            observedAt: '2026-01-02T00:00:00Z',
            effectiveFrom: '2026-01-01',
          },
        ],
      }),
    ];

    const owned = resolveRewardAccountTerms(timeline, records, 1, '2026-06-01');
    const other = resolveRewardAccountTerms(timeline, records, 2, '2026-06-01');
    expect(owned.status).toBe('provisional');
    expect(owned.effectiveProductVersion?.rules[0]?.earnRate.numerator).toBe(3);
    expect(owned.effectiveProductVersion?.rules[0]?.cap?.anchorDate).toBe('2024-04-17');
    expect(other.status).toBe('resolved');
    expect(other.effectiveProductVersion?.rules[0]?.earnRate.numerator).toBe(1);
    expect(catalog.rules[0]?.cap?.anchorDate).toBeUndefined();
  });

  it('selects a grandfathered variant and resolves future account changes by date', () => {
    const standard = version('standard-v1', undefined, 1);
    const legacy = version('legacy-v1', 'legacy', 2);
    const timeline: RewardProductTimeline = { productId: 'card', versions: [standard, legacy] };
    const records = [
      record({ id: 'legacy-old', variantId: 'legacy', effectiveTo: '2026-06-30' }),
      record({
        id: 'legacy-new',
        variantId: 'legacy',
        effectiveFrom: '2026-07-01',
        overrides: [
          {
            id: 'new-fee',
            kind: 'cost_amount',
            costId: 'annual-fee',
            amountMinor: 12_500,
            provenance: 'issuer_document',
            observedAt: '2026-05-01T00:00:00Z',
            effectiveFrom: '2026-07-01',
            source,
          },
        ],
      }),
    ];

    const before = resolveRewardAccountTerms(timeline, records, 1, '2026-06-30');
    const after = resolveRewardAccountTerms(timeline, records, 1, '2026-07-01');
    expect(before.baseProductVersion?.id).toBe('legacy-v1');
    expect(before.effectiveProductVersion?.costs?.[0]?.amountMinor).toBe(9_500);
    expect(after.effectiveProductVersion?.costs?.[0]?.amountMinor).toBe(12_500);
    expect(after.precedence).toEqual([
      'saved_version_pin_or_scheduled_catalog',
      'mapped_variant',
      'account_overrides',
      'relationship_modifiers',
    ]);
  });

  it('passes resolved terms into relationship evaluation at the documented precedence', () => {
    const timeline: RewardProductTimeline = { productId: 'card', versions: [version('card-v1')] };
    const resolved = resolveRewardAccountTerms(
      timeline,
      [
        record({
          accountOpenedDate: '2025-01-01',
          overrides: [
            {
              id: 'two-percent',
              kind: 'rule_earn_rate',
              ruleId: 'base',
              earnRate: { numerator: 2, denominator: 100 },
              provenance: 'issuer_document',
              observedAt: '2026-01-02T00:00:00Z',
              effectiveFrom: '2026-01-01',
              source,
            },
          ],
        }),
      ],
      1,
      '2026-06-01',
    );
    const result = evaluateRewardProduct(
      resolved.effectiveProductVersion!,
      [{ id: 'spend', date: '2026-06-01', amountMinor: 10_000, currency: 'USD' }],
      {
        period: { from: '2026-01-01', to: '2026-12-31' },
        relationship: {
          programVersions: [
            {
              id: 'program-v1',
              programId: 'program',
              displayName: 'Program',
              effectiveFrom: '2026-01-01',
              recordedAt: '2026-01-01T00:00:00Z',
              region: 'US',
              currency: 'USD',
              ownershipScope: 'individual',
              qualifyingAccountKinds: ['checking'],
              measurementPolicy: { method: 'issuer_reported_tier' },
              tiers: [
                {
                  id: 'boosted',
                  label: 'Boosted',
                  minimumBalanceMinor: 0,
                  benefits: [
                    {
                      id: 'double',
                      kind: 'reward_multiplier',
                      productId: 'card',
                      priority: 1,
                      ruleIds: ['base'],
                      multiplier: { numerator: 2, denominator: 1 },
                    },
                  ],
                },
              ],
            },
          ],
          profile: {
            id: 'profile',
            programId: 'program',
            effectiveFrom: '2026-01-01',
            ownershipScope: 'individual',
            evidenceMode: 'issuer_reported_tier',
            tierId: 'boosted',
            measurementDate: '2026-01-01',
          },
        },
      },
    );
    expect(result.grossRewardMinor).toBe(400);
    expect(result.relationship?.rewardValueDeltaMinor).toBe(200);
  });

  it('rejects overlaps, undocumented issuer overrides, and generic patch fields', () => {
    expect(
      validateRewardAccountTermsRecords([
        record({ effectiveTo: '2026-08-01' }),
        record({ id: 'terms-2', effectiveFrom: '2026-08-01' }),
      ]).map((issue) => issue.code),
    ).toContain('OVERLAPPING_RECORDS');
    expect(() =>
      parseRewardAccountTermsRecord({
        ...record(),
        overrides: [
          {
            id: 'bad',
            kind: 'rule_earn_rate',
            ruleId: 'base',
            earnRate: { numerator: 2, denominator: 100 },
            provenance: 'issuer_document',
            observedAt: '2026-01-01',
            effectiveFrom: '2026-01-01',
            patch: { arbitrary: true },
          },
        ],
      }),
    ).toThrow();
  });
});
