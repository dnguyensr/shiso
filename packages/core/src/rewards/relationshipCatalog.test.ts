import { describe, expect, it } from 'vitest';
import {
  assertValidRewardRelationshipCatalog,
  validateRewardRelationshipCatalog,
} from './catalog.js';
import { GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES } from './relationshipFixtures.js';

const fixture = GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES[0]!;

describe('relationship catalog validation', () => {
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
});
