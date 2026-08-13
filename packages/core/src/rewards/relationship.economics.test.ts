import { describe, expect, it } from 'vitest';
import { evaluateRewardAcquisitionOffer } from './acquisition.js';
import {
  evaluateRewardProduct,
  optimizeCatchAllPortfolio,
  optimizeCatchAllPortfolioTimeline,
} from './evaluate.js';
import { GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES } from './relationshipFixtures.js';
import { BUILTIN_REWARD_CATALOG, BUILTIN_REWARD_RELATIONSHIP_PROGRAMS } from './catalog.js';
import type {
  RewardEvaluationContext,
  RewardProductVersion,
  RewardRelationshipProfile,
  RewardSpendItem,
} from './types.js';

const fixture = GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES[0]!;
const relationshipProduct = fixture.products[0]!.versions[0]!;
const programVersion = {
  ...fixture.program.versions[0]!,
  measurementPolicy: { method: 'current_balance' as const },
};
const period = { from: '2026-01-01', to: '2026-12-31' } as const;

function spend(
  id: string,
  amountMinor: number,
  date = '2026-06-15',
  rewardCategoryId?: 'groceries' | 'other',
): RewardSpendItem {
  return {
    id,
    amountMinor,
    date,
    currency: 'USD',
    ...(rewardCategoryId ? { rewardCategoryId } : {}),
  };
}

function manualProfile(balanceMinor: number): RewardRelationshipProfile {
  return {
    id: `manual-${balanceMinor}`,
    programId: fixture.program.id,
    effectiveFrom: '2026-01-01',
    ownershipScope: 'individual',
    evidenceMode: 'manual_balance',
    balanceMinor,
    currency: 'USD',
    measurementDate: '2026-01-01',
  };
}

function context(
  profile: RewardRelationshipProfile,
  includeCosts = false,
): RewardEvaluationContext {
  return {
    period,
    includeCosts,
    relationship: { programVersions: [programVersion], profile },
  };
}

function flatProduct(id: string, rateNumerator: number): RewardProductVersion {
  return {
    id: `${id}-v1`,
    productId: id,
    displayName: id,
    productKind: 'credit_card',
    status: 'active',
    currency: 'USD',
    effectiveFrom: '2026-01-01',
    recordedAt: '2026-01-01T00:00:00Z',
    baseRuleId: `${id}-base`,
    rules: [
      {
        id: `${id}-base`,
        kind: 'base',
        scope: 'all_eligible_purchases',
        earnRate: { numerator: rateNumerator, denominator: 10_000 },
        rewardCurrencyId: 'cash-usd',
        redemptionValue: { numerator: 1, denominator: 1 },
      },
    ],
  };
}

describe('relationship-adjusted reward economics', () => {
  it('produces exact reviewed BofA Rewards boundary outputs', () => {
    const product = BUILTIN_REWARD_CATALOG.find(
      (item) => item.id === 'bank-of-america-unlimited-cash-rewards',
    )!.versions[0]!;
    const reviewedProgram = BUILTIN_REWARD_RELATIONSHIP_PROGRAMS[0]!.versions[0]!;
    const program = {
      ...reviewedProgram,
      measurementPolicy: { method: 'current_balance' as const },
    };
    const expected = [
      [0, 1_650, 'member'],
      [3_000_000, 1_875, 'preferred-plus'],
      [10_000_000, 2_250, 'preferred-honors'],
      [100_000_000, 2_625, 'premier'],
    ] as const;

    for (const [balanceMinor, grossRewardMinor, tierId] of expected) {
      const profile: RewardRelationshipProfile = {
        id: `bofa-${tierId}`,
        programId: program.programId,
        effectiveFrom: '2026-05-27',
        ownershipScope: 'individual',
        evidenceMode: 'linked_accounts',
        accountIds: [1, 2],
        balanceSamples: [
          {
            accountId: 1,
            accountKind: 'checking',
            currency: 'USD',
            date: '2026-08-13',
            balanceMinor: 0,
          },
          {
            accountId: 2,
            accountKind: 'investment',
            currency: 'USD',
            date: '2026-08-13',
            balanceMinor,
          },
        ],
      };
      const result = evaluateRewardProduct(
        product,
        [spend(`bofa-spend-${tierId}`, 100_000, '2026-08-13')],
        {
          period,
          relationship: { programVersions: [program], profile },
        },
      );
      expect(result.grossRewardMinor).toBe(grossRewardMinor);
      expect(result.relationship?.tierTimeline[0]).toMatchObject({ tierId, status: 'resolved' });
    }
  });

  it('applies an exact multiplier and explains its incremental value', () => {
    const result = evaluateRewardProduct(
      relationshipProduct,
      [spend('purchase', 100_000)],
      context(manualProfile(1_000_000)),
    );

    expect(result.status).toBe('eligible');
    expect(result.grossRewardMinor).toBe(2_500);
    expect(result.effectiveRateBps).toBe(250);
    expect(result.segments[0]).toMatchObject({
      rewardValueMinor: 2_500,
      relationshipRewardDeltaMinor: 500,
      relationshipBenefitIds: ['preferred-reward-multiplier'],
      relationshipTierId: 'preferred',
    });
    expect(result.relationship).toMatchObject({
      status: 'eligible',
      rewardValueDeltaMinor: 500,
      feeBenefitMinor: 0,
    });
  });

  it('applies an additive rate and a fee waiver without mutating base terms', () => {
    const result = evaluateRewardProduct(
      relationshipProduct,
      [spend('purchase', 100_000)],
      context(manualProfile(5_000_000), true),
    );

    expect(result.grossRewardMinor).toBe(3_000);
    expect(result.costsMinor).toBe(0);
    expect(result.netRewardMinor).toBe(3_000);
    expect(result.costs[0]).toMatchObject({
      amountMinor: 0,
      baseAmountMinor: 9_500,
      relationshipBenefitMinor: 9_500,
      relationshipBenefitIds: ['premium-fee-waiver'],
      relationshipTierId: 'premium',
      relationshipQualificationDate: '2026-12-31',
    });
    expect(result.relationship).toMatchObject({
      rewardValueDeltaMinor: 1_000,
      feeBenefitMinor: 9_500,
    });
    expect(relationshipProduct.rules[0]!.earnRate).toEqual({ numerator: 2, denominator: 100 });
    expect(relationshipProduct.costs![0]!.amountMinor).toBe(9_500);
  });

  it('composes multiple modifiers in explicit priority order', () => {
    const orderedProgram = {
      ...programVersion,
      tiers: [
        {
          ...programVersion.tiers[0]!,
          benefits: [
            {
              ...programVersion.tiers[0]!.benefits[0]!,
              multiplier: { numerator: 2, denominator: 1 },
              priority: 10,
            },
            {
              id: 'preferred-rate-addition',
              kind: 'reward_rate_addition' as const,
              productId: relationshipProduct.productId,
              ruleIds: [relationshipProduct.rules[0]!.id],
              rewardCurrencyId: 'cash-usd',
              rate: { numerator: 1, denominator: 100 },
              priority: 20,
            },
          ],
        },
        programVersion.tiers[1]!,
      ],
    };
    const result = evaluateRewardProduct(relationshipProduct, [spend('purchase', 100_000)], {
      period,
      relationship: {
        programVersions: [orderedProgram],
        profile: manualProfile(1_000_000),
      },
    });

    // (2% * 2) + 1% = 5%. Reversing the documented order would produce 6%.
    expect(result.grossRewardMinor).toBe(5_000);
    expect(result.segments[0]?.relationshipBenefitIds).toEqual([
      'preferred-reward-multiplier',
      'preferred-rate-addition',
    ]);
    expect(result.segments[0]?.relationshipBenefits).toEqual([
      { benefitId: 'preferred-reward-multiplier', valueMinor: 2_000 },
      { benefitId: 'preferred-rate-addition', valueMinor: 1_000 },
    ]);
    expect(result.relationship?.rewardValueDeltaMinor).toBe(3_000);
  });

  it('uses boosted reward units for redemption constraints', () => {
    const constrained: RewardProductVersion = {
      ...relationshipProduct,
      redemptionOptions: [
        {
          id: 'minimum-cash',
          label: 'Minimum cash redemption',
          kind: 'cash',
          rewardCurrencyId: 'cash-usd',
          value: { numerator: 1, denominator: 1 },
          minimumRedemptionUnits: { numerator: 2_500, denominator: 1 },
        },
      ],
      rules: [
        {
          ...relationshipProduct.rules[0]!,
          redemptionOptionId: 'minimum-cash',
        },
      ],
    };
    const result = evaluateRewardProduct(
      constrained,
      [spend('purchase', 100_000)],
      context(manualProfile(1_000_000)),
    );

    expect(result.grossRewardMinor).toBe(2_500);
    expect(result.warnings.map((warning) => warning.code)).not.toContain(
      'MINIMUM_REDEMPTION_NOT_MET',
    );
  });

  it('preserves category, cap, and fallback semantics when a relationship boost applies', () => {
    const capped: RewardProductVersion = {
      ...relationshipProduct,
      rules: [
        {
          ...relationshipProduct.rules[0]!,
          scope: 'reward_categories',
          categoryIds: ['groceries'],
          cap: {
            id: 'relationship-cap',
            metric: 'eligible_spend',
            amountMinor: 100_000,
            period: 'calendar_year',
            splitTransactions: true,
          },
          fallbackRuleId: 'relationship-fallback',
        },
        {
          id: 'relationship-fallback',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 1, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
    };
    const result = evaluateRewardProduct(
      capped,
      [
        spend('capped-purchase', 150_000, '2026-06-15', 'groceries'),
        spend('other-purchase', 100_000, '2026-06-16', 'other'),
      ],
      context(manualProfile(1_000_000)),
    );

    expect(result.grossRewardMinor).toBe(4_000);
    expect(result.segments.map((segment) => [segment.ruleId, segment.rewardValueMinor])).toEqual([
      ['synthetic-relationship-card-v2026-base', 2_500],
      ['relationship-fallback', 500],
      ['relationship-fallback', 1_000],
    ]);
    expect(result.capUsage[0]).toMatchObject({ usedMinor: 100_000, remainingMinor: 0 });
    expect(result.relationship?.rewardValueDeltaMinor).toBe(500);
  });

  it('resolves tier changes per spend date across the projection', () => {
    const profile: RewardRelationshipProfile = {
      id: 'tier-transition',
      programId: fixture.program.id,
      effectiveFrom: '2026-01-01',
      ownershipScope: 'individual',
      evidenceMode: 'linked_accounts',
      accountIds: [1],
      balanceSamples: [
        {
          accountId: 1,
          accountKind: 'investment',
          currency: 'USD',
          date: '2026-01-01',
          balanceMinor: 1_000_000,
        },
        {
          accountId: 1,
          accountKind: 'investment',
          currency: 'USD',
          date: '2026-07-01',
          balanceMinor: 5_000_000,
        },
      ],
    };
    const result = evaluateRewardProduct(
      relationshipProduct,
      [spend('first-half', 100_000, '2026-06-30'), spend('second-half', 100_000, '2026-07-01')],
      context(profile),
    );

    expect(result.grossRewardMinor).toBe(5_500);
    expect(result.segments.map((segment) => segment.relationshipTierId)).toEqual([
      'preferred',
      'premium',
    ]);
    expect(result.relationship?.tierTimeline.map((point) => [point.date, point.tierId])).toEqual([
      ['2026-06-30', 'preferred'],
      ['2026-07-01', 'premium'],
    ]);
  });

  it('reverses relationship value and cap use with a linked refund', () => {
    const capped: RewardProductVersion = {
      ...relationshipProduct,
      rules: [
        {
          ...relationshipProduct.rules[0]!,
          cap: {
            id: 'refundable-relationship-cap',
            metric: 'eligible_spend',
            amountMinor: 100_000,
            period: 'calendar_year',
            splitTransactions: true,
          },
        },
      ],
    };
    const result = evaluateRewardProduct(
      capped,
      [
        spend('purchase', 100_000, '2026-06-15'),
        { ...spend('refund', -50_000, '2026-06-20'), refundOfId: 'purchase' },
      ],
      context(manualProfile(1_000_000)),
    );

    expect(result.grossRewardMinor).toBe(1_250);
    expect(result.relationship?.rewardValueDeltaMinor).toBe(250);
    expect(result.capUsage[0]).toMatchObject({ usedMinor: 50_000, remainingMinor: 50_000 });
  });

  it('fails closed to base economics when relationship evidence is incomplete', () => {
    const profile: RewardRelationshipProfile = {
      id: 'missing-history',
      programId: fixture.program.id,
      effectiveFrom: '2026-01-01',
      ownershipScope: 'individual',
      evidenceMode: 'linked_accounts',
      accountIds: [1],
      balanceSamples: [],
    };
    const result = evaluateRewardProduct(
      relationshipProduct,
      [spend('purchase', 100_000)],
      context(profile),
    );

    expect(result.status).toBe('provisional');
    expect(result.grossRewardMinor).toBe(2_000);
    expect(result.relationship?.rewardValueDeltaMinor).toBe(0);
    expect(result.warnings.map((warning) => warning.code)).toContain(
      'RELATIONSHIP_EVIDENCE_INCOMPLETE',
    );
  });

  it('routes each portfolio dollar once using relationship-adjusted marginal value', () => {
    const other = flatProduct('other-card', 225);
    const result = optimizeCatchAllPortfolio(
      [other, relationshipProduct],
      [spend('purchase', 100_000)],
      context(manualProfile(1_000_000)),
    );

    expect(result.eligibleSpendMinor).toBe(100_000);
    expect(result.allocations).toEqual([
      expect.objectContaining({
        spendItemId: 'purchase',
        productId: relationshipProduct.productId,
        amountMinor: 100_000,
        rewardValueMinor: 2_500,
      }),
    ]);
    expect(result.allocations.reduce((sum, allocation) => sum + allocation.amountMinor, 0)).toBe(
      100_000,
    );
    expect(
      result.relationships?.map((relationship) => relationship.rewardValueDeltaMinor),
    ).toContain(500);
  });

  it('applies relationship terms to each effective-dated product version once', () => {
    const first = { ...relationshipProduct, effectiveTo: '2026-06-30' };
    const second: RewardProductVersion = {
      ...relationshipProduct,
      id: 'synthetic-relationship-card-v2026-07',
      effectiveFrom: '2026-07-01',
      baseRuleId: 'synthetic-relationship-card-v2026-07-base',
      rules: [
        {
          ...relationshipProduct.rules[0]!,
          id: 'synthetic-relationship-card-v2026-07-base',
        },
      ],
    };
    const timelineProgram = {
      ...programVersion,
      tiers: programVersion.tiers.map((tier) => ({
        ...tier,
        benefits: tier.benefits.map((benefit) =>
          benefit.kind === 'reward_multiplier'
            ? {
                ...benefit,
                ruleIds: [...benefit.ruleIds, 'synthetic-relationship-card-v2026-07-base'],
              }
            : benefit,
        ),
      })),
    };
    const result = optimizeCatchAllPortfolioTimeline(
      [{ productId: relationshipProduct.productId, versions: [second, first] }],
      [spend('first', 100_000, '2026-06-30'), spend('second', 100_000, '2026-07-01')],
      {
        period,
        relationship: {
          programVersions: [timelineProgram],
          profile: manualProfile(1_000_000),
        },
      },
    );

    expect(result.grossRewardMinor).toBe(5_000);
    expect(result.allocations).toHaveLength(2);
    expect(result.relationships?.map((item) => item.productVersionId).sort()).toEqual([
      first.id,
      second.id,
    ]);
    expect(result.relationships?.reduce((sum, item) => sum + item.rewardValueDeltaMinor, 0)).toBe(
      1_000,
    );
  });

  it('does not double-count relationship value or fee waivers in acquisition economics', () => {
    const result = evaluateRewardAcquisitionOffer(
      relationshipProduct,
      [spend('purchase', 100_000, '2026-01-15')],
      {
        id: 'welcome',
        label: 'Synthetic welcome offer',
        status: 'available',
        effectiveFrom: '2026-01-01',
        minimumSpendMinor: 100_000,
        spendWindowDays: 90,
        firstYearFeeWaiverMinor: 9_500,
      },
      {
        firstYear: context(manualProfile(5_000_000), true),
        applicationDate: '2026-01-01',
      },
    );

    expect(result.qualifyingSpendMinor).toBe(100_000);
    expect(result.firstYearRewardMinor).toBe(3_000);
    expect(result.firstYearCostsMinor).toBe(0);
    // The relationship already waived the fee, so the acquisition waiver has nothing left to waive.
    expect(result.firstYearFeeWaiverMinor).toBe(0);
    expect(result.netFirstYearValueMinor).toBe(3_000);
  });
});
