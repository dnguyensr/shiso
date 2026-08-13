import { describe, expect, it } from 'vitest';
import {
  assertValidRewardRelationshipCatalog,
  BUILTIN_REWARD_CATALOG,
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  findRewardRelationshipCatalogReviewDue,
  validateRewardRelationshipCatalog,
} from './catalog.js';
import { GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES } from './relationshipFixtures.js';

const fixture = GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES[0]!;

describe('relationship catalog validation', () => {
  it('ships a current, source-backed BofA Rewards program', () => {
    expect(
      validateRewardRelationshipCatalog(
        BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
        BUILTIN_REWARD_CATALOG,
        { asOf: '2026-08-13', maxSourceAgeDays: 365 },
      ),
    ).toEqual([]);
    const version = BUILTIN_REWARD_RELATIONSHIP_PROGRAMS[0]!.versions[0]!;
    expect(version).toMatchObject({
      effectiveFrom: '2026-05-27',
      requiredAccountKinds: ['checking'],
      measurementPolicy: { method: 'monthly_average', lookbackMonths: 3 },
    });
    expect(version.tiers.map((tier) => tier.minimumBalanceMinor)).toEqual([
      0, 3_000_000, 10_000_000, 100_000_000,
    ]);
    expect(
      version.tiers.map((tier) =>
        tier.benefits[0]!.kind === 'reward_multiplier' ? tier.benefits[0].multiplier : undefined,
      ),
    ).toEqual([
      { numerator: 11, denominator: 10 },
      { numerator: 5, denominator: 4 },
      { numerator: 3, denominator: 2 },
      { numerator: 7, denominator: 4 },
    ]);
  });

  it('accepts the synthetic reward-modifier and fee-benefit fixture', () => {
    expect(validateRewardRelationshipCatalog([fixture.program], fixture.products)).toEqual([]);
    expect(() =>
      assertValidRewardRelationshipCatalog([fixture.program], fixture.products),
    ).not.toThrow();
  });

  it('rejects overlapping thresholds, ambiguous modifier order, and broken targets', () => {
    const version = fixture.program.versions[0]!;
    const broken = {
      ...fixture.program,
      versions: [
        {
          ...version,
          tiers: [
            version.tiers[0]!,
            {
              ...version.tiers[1]!,
              minimumBalanceMinor: version.tiers[0]!.minimumBalanceMinor,
              benefits: [
                {
                  ...version.tiers[1]!.benefits[0]!,
                  ruleIds: ['missing-rule'],
                  priority: 10,
                },
                {
                  ...version.tiers[1]!.benefits[1]!,
                  costIds: ['missing-cost'],
                  priority: 10,
                },
              ],
            },
          ],
        },
      ],
    };

    const issues = validateRewardRelationshipCatalog([broken], fixture.products);
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'INVALID_RELATIONSHIP_THRESHOLD',
        'INVALID_RELATIONSHIP_BENEFIT',
        'UNKNOWN_RELATIONSHIP_RULE',
        'UNKNOWN_RELATIONSHIP_COST',
      ]),
    );
    expect(() => assertValidRewardRelationshipCatalog([broken], fixture.products)).toThrow(
      'relationship catalog validation failed',
    );
  });

  it('rejects overlapping versions, invalid source evidence, and unknown products', () => {
    const version = fixture.program.versions[0]!;
    const brokenVersion = {
      ...version,
      id: `${version.id}-next`,
      effectiveFrom: '2026-06-01',
      tiers: version.tiers.map((tier) => ({
        ...tier,
        benefits: tier.benefits.map((benefit) => ({
          ...benefit,
          productId: 'missing-product',
        })),
      })),
      sources: [
        {
          ...version.sources![0]!,
          url: 'http://example.test/unsafe',
          reviewedAt: 'not-a-date',
        },
      ],
    };
    const issues = validateRewardRelationshipCatalog(
      [{ ...fixture.program, versions: [version, brokenVersion] }],
      fixture.products,
    );

    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'OVERLAPPING_RELATIONSHIP_VERSIONS',
        'UNKNOWN_RELATIONSHIP_PRODUCT',
        'UNSAFE_SOURCE_URL',
        'INVALID_SOURCE_DATE',
      ]),
    );
  });

  it('reports stale relationship sources as warnings', () => {
    const issues = validateRewardRelationshipCatalog([fixture.program], fixture.products, {
      asOf: '2027-08-11',
      maxSourceAgeDays: 30,
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'STALE_SOURCE', severity: 'warning' });
  });

  it('includes relationship sources in review-due reporting', () => {
    const due = findRewardRelationshipCatalogReviewDue(BUILTIN_REWARD_RELATIONSHIP_PROGRAMS, {
      asOf: '2027-08-14',
      maxAgeDays: 365,
    });
    expect(due[0]).toMatchObject({
      catalogKind: 'relationship_program',
      catalogId: 'bank-of-america-bofa-rewards',
      reason: 'stale',
    });
  });

  it('rejects required account kinds outside the qualifying set', () => {
    const version = fixture.program.versions[0]!;
    const issues = validateRewardRelationshipCatalog(
      [
        {
          ...fixture.program,
          versions: [{ ...version, requiredAccountKinds: ['retirement', 'retirement'] }],
        },
      ],
      fixture.products,
    );
    expect(issues.map((item) => item.code)).toContain('INVALID_RELATIONSHIP_BENEFIT');
  });
});
