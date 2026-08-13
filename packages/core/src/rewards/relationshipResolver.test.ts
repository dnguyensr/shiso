import { describe, expect, it } from 'vitest';
import { resolveRewardRelationshipTiers } from './relationship.js';
import { GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES } from './relationshipFixtures.js';
import { BUILTIN_REWARD_RELATIONSHIP_PROGRAMS } from './catalog.js';
import type { RewardRelationshipProgramVersion } from './types.js';

const fixture = GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES[0]!;
const baseVersion = fixture.program.versions[0]!;

function version(
  measurementPolicy: RewardRelationshipProgramVersion['measurementPolicy'],
  overrides: Partial<RewardRelationshipProgramVersion> = {},
): RewardRelationshipProgramVersion {
  return { ...baseVersion, measurementPolicy, ...overrides };
}

describe('relationship tier resolver', () => {
  it('resolves exact threshold boundaries and the next-tier shortfall', () => {
    const exact = resolveRewardRelationshipTiers({
      programVersions: [version({ method: 'current_balance' })],
      profile: {
        id: 'manual-exact',
        programId: fixture.program.id,
        effectiveFrom: '2026-01-01',
        ownershipScope: 'individual',
        evidenceMode: 'manual_balance',
        balanceMinor: 1_000_000,
        currency: 'USD',
        measurementDate: '2026-08-12',
      },
      dates: ['2026-08-12'],
    });
    expect(exact.status).toBe('resolved');
    expect(exact.points[0]).toMatchObject({
      tierId: 'preferred',
      balanceBasis: { numerator: 1_000_000, denominator: 1 },
      nextTierId: 'premium',
      shortfallMinor: 4_000_000,
      confidence: 'estimated',
    });

    const below = resolveRewardRelationshipTiers({
      programVersions: [version({ method: 'current_balance' })],
      profile: {
        id: 'manual-below',
        programId: fixture.program.id,
        effectiveFrom: '2026-01-01',
        ownershipScope: 'individual',
        evidenceMode: 'manual_balance',
        balanceMinor: 999_999,
        currency: 'USD',
        measurementDate: '2026-08-12',
      },
      dates: ['2026-08-12'],
    });
    expect(below.points[0]).toMatchObject({
      nextTierId: 'preferred',
      shortfallMinor: 1,
    });
    expect(below.points[0]?.tierId).toBeUndefined();
  });

  it('computes an exact daily average with stable ordering', () => {
    const input = {
      programVersions: [version({ method: 'daily_average' as const, lookbackDays: 3 })],
      profile: {
        id: 'daily-linked',
        programId: fixture.program.id,
        effectiveFrom: '2026-01-01',
        ownershipScope: 'individual' as const,
        evidenceMode: 'linked_accounts' as const,
        accountIds: [1],
        balanceSamples: [
          {
            accountId: 1,
            accountKind: 'savings' as const,
            currency: 'USD',
            date: '2026-08-11',
            balanceMinor: 4_000_000,
          },
          {
            accountId: 1,
            accountKind: 'savings' as const,
            currency: 'USD',
            date: '2026-08-09',
            balanceMinor: 1_000_000,
          },
        ],
      },
      dates: ['2026-08-11'],
    };
    const result = resolveRewardRelationshipTiers(input);
    const reversed = resolveRewardRelationshipTiers({
      ...input,
      profile: { ...input.profile, balanceSamples: [...input.profile.balanceSamples].reverse() },
    });

    expect(result).toEqual(reversed);
    expect(result.points[0]).toMatchObject({
      status: 'resolved',
      balanceWindow: { from: '2026-08-09', to: '2026-08-11' },
      balanceBasis: { numerator: 2_000_000, denominator: 1 },
      tierId: 'preferred',
    });
  });

  it('averages complete calendar months and fails closed for missing history', () => {
    const program = version({ method: 'monthly_average', lookbackMonths: 2 });
    const complete = resolveRewardRelationshipTiers({
      programVersions: [program],
      profile: {
        id: 'monthly-linked',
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
            date: '2026-05-31',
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
      },
      dates: ['2026-08-12'],
    });
    expect(complete.points[0]).toMatchObject({
      status: 'resolved',
      balanceWindow: { from: '2026-06-01', to: '2026-07-31' },
      balanceBasis: { numerator: 3_000_000, denominator: 1 },
      tierId: 'preferred',
      shortfallMinor: 2_000_000,
    });

    const incomplete = resolveRewardRelationshipTiers({
      programVersions: [program],
      profile: {
        id: 'incomplete-monthly',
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
            date: '2026-07-01',
            balanceMinor: 5_000_000,
          },
        ],
      },
      dates: ['2026-08-12'],
    });
    expect(incomplete.status).toBe('provisional');
    expect(incomplete.points[0]?.tierId).toBeUndefined();
    expect(incomplete.warnings.map((item) => item.code)).toContain('INCOMPLETE_MEASUREMENT_WINDOW');
  });

  it('follows known effective-dated program versions across the horizon', () => {
    const first = version({ method: 'current_balance' }, { effectiveTo: '2026-06-30' });
    const second = version(
      { method: 'current_balance' },
      {
        id: 'synthetic-preferred-relationship-v2026-07',
        effectiveFrom: '2026-07-01',
        tiers: baseVersion.tiers.map((tier) => ({
          ...tier,
          minimumBalanceMinor: tier.minimumBalanceMinor + 1_000_000,
        })),
      },
    );
    const result = resolveRewardRelationshipTiers({
      programVersions: [second, first],
      profile: {
        id: 'version-transition',
        programId: fixture.program.id,
        effectiveFrom: '2026-01-01',
        ownershipScope: 'individual',
        evidenceMode: 'manual_balance',
        balanceMinor: 1_500_000,
        currency: 'USD',
        measurementDate: '2026-01-01',
      },
      dates: ['2026-07-01', '2026-06-30'],
    });

    expect(
      result.points.map((point) => [point.date, point.programVersionId, point.tierId]),
    ).toEqual([
      ['2026-06-30', first.id, 'preferred'],
      ['2026-07-01', second.id, undefined],
    ]);
  });

  it('keeps confirmed tiers distinct and exposes stale or invalid evidence', () => {
    const confirmed = resolveRewardRelationshipTiers({
      programVersions: [version({ method: 'issuer_reported_tier' })],
      profile: {
        id: 'issuer-tier',
        programId: fixture.program.id,
        effectiveFrom: '2026-01-01',
        ownershipScope: 'individual',
        evidenceMode: 'issuer_reported_tier',
        tierId: 'premium',
        measurementDate: '2026-01-01',
      },
      dates: ['2026-08-12'],
      maxSampleAgeDays: 30,
    });
    expect(confirmed.points[0]).toMatchObject({
      tierId: 'premium',
      status: 'provisional',
      confidence: 'incomplete',
    });
    expect(confirmed.warnings.map((item) => item.code)).toContain('STALE_BALANCE_EVIDENCE');

    const invalid = resolveRewardRelationshipTiers({
      programVersions: [version({ method: 'issuer_reported_tier' })],
      profile: {
        id: 'unknown-tier',
        programId: fixture.program.id,
        effectiveFrom: '2026-01-01',
        ownershipScope: 'individual',
        evidenceMode: 'issuer_reported_tier',
        tierId: 'unknown',
        measurementDate: '2026-08-12',
      },
      dates: ['2026-08-12'],
    });
    expect(invalid.status).toBe('unavailable');
    expect(invalid.warnings.map((item) => item.code)).toContain('UNKNOWN_ISSUER_TIER');
  });

  it('treats negative qualifying balances as zero and provisional', () => {
    const result = resolveRewardRelationshipTiers({
      programVersions: [version({ method: 'current_balance' })],
      profile: {
        id: 'negative-balance',
        programId: fixture.program.id,
        effectiveFrom: '2026-01-01',
        ownershipScope: 'individual',
        evidenceMode: 'linked_accounts',
        accountIds: [1],
        balanceSamples: [
          {
            accountId: 1,
            accountKind: 'checking',
            currency: 'USD',
            date: '2026-08-12',
            balanceMinor: -10_000,
          },
        ],
      },
      dates: ['2026-08-12'],
    });

    expect(result.status).toBe('provisional');
    expect(result.points[0]).toMatchObject({
      balanceBasis: { numerator: 0, denominator: 1 },
      nextTierId: 'preferred',
      shortfallMinor: 1_000_000,
    });
    expect(result.warnings.map((item) => item.code)).toContain('NEGATIVE_BALANCE_IGNORED');
  });

  it('fails closed when linked BofA evidence omits the required checking account', () => {
    const bofa = {
      ...BUILTIN_REWARD_RELATIONSHIP_PROGRAMS[0]!.versions[0]!,
      measurementPolicy: { method: 'current_balance' as const },
    };
    const result = resolveRewardRelationshipTiers({
      programVersions: [bofa],
      profile: {
        id: 'investment-only',
        programId: bofa.programId,
        effectiveFrom: '2026-05-27',
        ownershipScope: 'individual',
        evidenceMode: 'linked_accounts',
        accountIds: [1],
        balanceSamples: [
          {
            accountId: 1,
            accountKind: 'investment',
            currency: 'USD',
            date: '2026-08-13',
            balanceMinor: 10_000_000,
          },
        ],
      },
      dates: ['2026-08-13'],
    });
    expect(result.status).toBe('unavailable');
    expect(result.points[0]?.tierId).toBe('preferred-honors');
    expect(result.warnings.map((item) => item.code)).toContain('MISSING_REQUIRED_ACCOUNT_KIND');
  });

  it('marks manual BofA balances provisional because account eligibility is unverified', () => {
    const bofa = {
      ...BUILTIN_REWARD_RELATIONSHIP_PROGRAMS[0]!.versions[0]!,
      measurementPolicy: { method: 'current_balance' as const },
    };
    const result = resolveRewardRelationshipTiers({
      programVersions: [bofa],
      profile: {
        id: 'manual-bofa',
        programId: bofa.programId,
        effectiveFrom: '2026-05-27',
        ownershipScope: 'individual',
        evidenceMode: 'manual_balance',
        balanceMinor: 3_000_000,
        currency: 'USD',
        measurementDate: '2026-08-13',
      },
      dates: ['2026-08-13'],
    });
    expect(result.points[0]).toMatchObject({ status: 'provisional', tierId: 'preferred-plus' });
    expect(result.warnings.map((item) => item.code)).toContain('MISSING_REQUIRED_ACCOUNT_KIND');
  });
});
