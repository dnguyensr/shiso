import { describe, expect, it } from 'vitest';
import {
  assertValidRewardCatalog,
  BUILTIN_REWARD_CATALOG,
  validateRewardCatalog,
  type RewardCatalogProduct,
} from './catalog.js';

describe('reward catalog validation', () => {
  it('accepts the shipped starter catalog', () => {
    expect(validateRewardCatalog(BUILTIN_REWARD_CATALOG)).toEqual([]);
    expect(() => assertValidRewardCatalog(BUILTIN_REWARD_CATALOG)).not.toThrow();
  });

  it('flags overlapping versions and broken rule links', () => {
    const product = BUILTIN_REWARD_CATALOG[0]!;
    const version = product.versions[0]!;
    const broken: RewardCatalogProduct = {
      ...product,
      versions: [
        version,
        {
          ...version,
          id: `${version.id}-next`,
          effectiveFrom: '2026-06-01',
          baseRuleId: 'broken-base',
          rules: [
            {
              ...version.rules[0]!,
              id: 'broken-base',
              kind: 'fallback',
              fallbackRuleId: 'missing-fallback',
              earnRate: { numerator: 1, denominator: 0 },
            },
          ],
        },
      ],
    };

    const issues = validateRewardCatalog([broken]);
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'OVERLAPPING_VERSIONS',
        'INVALID_BASE_RULE_KIND',
        'UNKNOWN_FALLBACK_RULE',
        'INVALID_RATIO',
      ]),
    );
    expect(() => assertValidRewardCatalog([broken])).toThrow('validation failed');
  });

  it('reports stale sources as warnings when a freshness policy is supplied', () => {
    const issues = validateRewardCatalog(BUILTIN_REWARD_CATALOG, {
      asOf: '2027-08-09',
      maxSourceAgeDays: 30,
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((item) => item.code === 'STALE_SOURCE')).toBe(true);
    expect(issues.every((item) => item.severity === 'warning')).toBe(true);
    expect(() =>
      assertValidRewardCatalog(BUILTIN_REWARD_CATALOG, {
        asOf: '2027-08-09',
        maxSourceAgeDays: 30,
      }),
    ).not.toThrow();
  });
});
