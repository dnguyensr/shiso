import { describe, expect, it } from 'vitest';
import { GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES } from './relationshipFixtures.js';
import { normalizeRewardRelationshipProfiles } from './relationship.js';
import { parseRewardRelationshipProfile, parseRewardRelationshipProgramVersion } from './types.js';
import type { RewardRelationshipProfile } from './types.js';

const fixture = GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES[0]!;
const programVersion = fixture.program.versions[0]!;

function manualProfile(
  overrides: Partial<Extract<RewardRelationshipProfile, { evidenceMode: 'manual_balance' }>> = {},
): Extract<RewardRelationshipProfile, { evidenceMode: 'manual_balance' }> {
  return {
    id: 'manual-profile',
    programId: fixture.program.id,
    effectiveFrom: '2026-01-01',
    ownershipScope: 'individual',
    evidenceMode: 'manual_balance',
    balanceMinor: 1_000_000,
    currency: 'USD',
    measurementDate: '2026-08-01',
    ...overrides,
  };
}

describe('relationship program and evidence contracts', () => {
  it('accepts exact-rational reward and fee benefits', () => {
    expect(parseRewardRelationshipProgramVersion(programVersion)).toEqual(programVersion);
    expect(programVersion.tiers.map((tier) => tier.id)).toEqual(fixture.expectedTierIds);
    expect(
      programVersion.tiers.flatMap((tier) => tier.benefits.map((benefit) => benefit.kind)),
    ).toEqual(fixture.expectedBenefitKinds);
  });

  it('preserves exact-threshold and just-below-threshold balances', () => {
    expect(parseRewardRelationshipProfile(manualProfile()).balanceMinor).toBe(1_000_000);
    expect(
      parseRewardRelationshipProfile(manualProfile({ id: 'just-below', balanceMinor: 999_999 }))
        .balanceMinor,
    ).toBe(999_999);
  });

  it('normalizes a current manual estimate without inferring a tier', () => {
    const result = normalizeRewardRelationshipProfiles([manualProfile()], {
      asOf: '2026-08-11',
      programVersions: [programVersion],
      maxEvidenceAgeDays: 30,
    });

    expect(result.status).toBe('valid');
    expect(result.issues).toEqual([]);
    expect(result.activeProfiles).toHaveLength(1);
    expect(result.activeProfiles[0]).toMatchObject({
      lifecycle: 'active',
      status: 'valid',
      confidence: 'estimated',
      programVersion: { id: programVersion.id },
    });
  });

  it('marks linked evidence incomplete and rejects unsupported account facts', () => {
    const result = normalizeRewardRelationshipProfiles(
      [
        {
          id: 'linked-profile',
          programId: fixture.program.id,
          effectiveFrom: '2026-01-01',
          ownershipScope: 'individual',
          evidenceMode: 'linked_accounts',
          accountIds: [1, 2, 3],
          balanceSamples: [
            {
              accountId: 1,
              accountKind: 'savings',
              currency: 'USD',
              date: '2026-08-01',
              balanceMinor: 1_000_000,
            },
            {
              accountId: 2,
              accountKind: 'other',
              currency: 'EUR',
              date: '2026-08-01',
              balanceMinor: 500_000,
            },
          ],
        },
      ],
      { asOf: '2026-08-11', programVersions: [programVersion] },
    );

    expect(result.status).toBe('invalid');
    expect(result.profiles[0]?.confidence).toBe('incomplete');
    expect(result.issues.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'MISSING_BALANCE_HISTORY',
        'UNSUPPORTED_CURRENCY',
        'UNSUPPORTED_ACCOUNT_KIND',
      ]),
    );
  });

  it('distinguishes issuer-confirmed, stale, expired, and future evidence', () => {
    const result = normalizeRewardRelationshipProfiles(
      [
        {
          id: 'expired-tier',
          programId: fixture.program.id,
          effectiveFrom: '2026-01-01',
          effectiveTo: '2026-06-30',
          ownershipScope: 'individual',
          evidenceMode: 'issuer_reported_tier',
          tierId: 'premium',
          measurementDate: '2026-01-15',
        },
        {
          id: 'future-tier',
          programId: fixture.program.id,
          effectiveFrom: '2026-09-01',
          ownershipScope: 'individual',
          evidenceMode: 'issuer_reported_tier',
          tierId: 'preferred',
          measurementDate: '2026-08-01',
        },
      ],
      {
        asOf: '2026-08-11',
        programVersions: [programVersion],
        maxEvidenceAgeDays: 30,
      },
    );

    expect(result.status).toBe('provisional');
    expect(result.activeProfiles).toEqual([]);
    expect(result.profiles.map((item) => item.lifecycle)).toEqual(['expired', 'future']);
    expect(result.profiles.map((item) => item.confidence)).toEqual([
      'incomplete',
      'issuer_confirmed',
    ]);
    expect(result.issues.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'EXPIRED_PROFILE',
        'FUTURE_PROFILE',
        'STALE_EVIDENCE',
        'NO_ACTIVE_PROFILE',
      ]),
    );
  });

  it('fails closed for overlapping profiles and a mismatched version pin', () => {
    const result = normalizeRewardRelationshipProfiles(
      [
        manualProfile({ effectiveTo: '2026-12-31' }),
        manualProfile({
          id: 'overlap',
          effectiveFrom: '2026-06-01',
          programVersionId: 'different-program-version',
        }),
      ],
      {
        asOf: '2026-08-11',
        programVersions: [
          programVersion,
          { ...programVersion, id: 'different-program-version', programId: 'different-program' },
        ],
      },
    );

    expect(result.status).toBe('invalid');
    expect(result.issues.map((item) => item.code)).toEqual(
      expect.arrayContaining(['OVERLAPPING_PROFILES', 'PROGRAM_VERSION_MISMATCH']),
    );
  });

  it('rejects malformed dates and samples outside the linked account set', () => {
    expect(() =>
      parseRewardRelationshipProfile({
        id: 'invalid-linked-profile',
        programId: fixture.program.id,
        effectiveFrom: 'not-a-date',
        ownershipScope: 'individual',
        evidenceMode: 'linked_accounts',
        accountIds: [1],
        balanceSamples: [
          {
            accountId: 2,
            accountKind: 'savings',
            currency: 'USD',
            date: '2026-08-01',
            balanceMinor: 100,
          },
        ],
      }),
    ).toThrow();
  });

  it('rejects unsupported measurement windows and duplicate modifier priorities', () => {
    expect(() =>
      parseRewardRelationshipProgramVersion({
        ...programVersion,
        measurementPolicy: { method: 'daily_average', lookbackDays: 0 },
      }),
    ).toThrow();
    expect(() =>
      parseRewardRelationshipProgramVersion({
        ...programVersion,
        tiers: [
          {
            ...programVersion.tiers[1]!,
            benefits: programVersion.tiers[1]!.benefits.map((benefit) => ({
              ...benefit,
              priority: 10,
            })),
          },
        ],
      }),
    ).toThrow(/priorities/i);
  });
});
