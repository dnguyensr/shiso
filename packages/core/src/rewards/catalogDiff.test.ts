import { describe, expect, it } from 'vitest';
import { BUILTIN_REWARD_CATALOG, BUILTIN_REWARD_RELATIONSHIP_PROGRAMS } from './catalog.js';
import { diffRewardProductVersions, diffRewardRelationshipProgramVersions } from './catalogDiff.js';

describe('reward catalog semantic diff', () => {
  it('ignores generated identity metadata and reports economic changes', () => {
    const version = BUILTIN_REWARD_CATALOG[0]!.versions[0]!;
    const changed = {
      ...version,
      id: `${version.id}-next`,
      recordedAt: '2027-01-01T00:00:00Z',
      effectiveFrom: '2027-01-01',
      rules: [
        {
          ...version.rules[0]!,
          id: 'new-rule-id',
          earnRate: { numerator: 1, denominator: 50 },
        },
      ],
    };
    const changes = diffRewardProductVersions(version, changed);
    expect(changes.some((change) => change.path === 'id')).toBe(false);
    expect(changes.some((change) => change.path === 'recordedAt')).toBe(false);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'effectiveFrom', kind: 'changed' }),
        expect.objectContaining({ path: 'rules[0].earnRate.numerator', after: 1 }),
        expect.objectContaining({ path: 'rules[0].earnRate.denominator', after: 50 }),
      ]),
    );
  });

  it('reports additions and removals in nested terms', () => {
    const version = BUILTIN_REWARD_CATALOG[0]!.versions[0]!;
    const changed = {
      ...version,
      costs: [
        {
          id: 'annual-fee',
          kind: 'annual_fee' as const,
          cadence: 'annual' as const,
          amountMinor: 1_000,
          label: 'Annual fee',
          required: true,
        },
      ],
    };
    const added = diffRewardProductVersions(version, changed);
    expect(added).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'costs[0].amountMinor', kind: 'added', after: 1_000 }),
      ]),
    );
    const removed = diffRewardProductVersions(changed, version);
    expect(removed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'costs[0].amountMinor', kind: 'removed', before: 1_000 }),
      ]),
    );
  });

  it('reports relationship threshold and multiplier changes but ignores version identity', () => {
    const version = BUILTIN_REWARD_RELATIONSHIP_PROGRAMS[0]!.versions[0]!;
    const changed = {
      ...version,
      id: `${version.id}-next`,
      programId: `${version.programId}-generated`,
      recordedAt: '2027-01-01T00:00:00Z',
      tiers: version.tiers.map((tier, index) =>
        index === 1
          ? {
              ...tier,
              minimumBalanceMinor: tier.minimumBalanceMinor + 1,
              benefits: tier.benefits.map((benefit) =>
                benefit.kind === 'reward_multiplier'
                  ? { ...benefit, multiplier: { numerator: 13, denominator: 10 } }
                  : benefit,
              ),
            }
          : tier,
      ),
    };
    const changes = diffRewardRelationshipProgramVersions(version, changed);
    expect(changes.some((change) => change.path === 'id')).toBe(false);
    expect(changes.some((change) => change.path === 'programId')).toBe(false);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'tiers[1].minimumBalanceMinor', after: 3_000_001 }),
        expect.objectContaining({ path: 'tiers[1].benefits[0].multiplier.numerator', after: 13 }),
      ]),
    );
  });
});
