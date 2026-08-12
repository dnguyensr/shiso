import { rewardRelationshipProfileSchema } from './types.js';
import type { RewardRelationshipProfile, RewardRelationshipProgramVersion } from './types.js';

export type RewardRelationshipProfileIssueCode =
  | 'INVALID_PROFILE'
  | 'DUPLICATE_PROFILE_ID'
  | 'OVERLAPPING_PROFILES'
  | 'UNKNOWN_PROGRAM'
  | 'PROGRAM_VERSION_MISMATCH'
  | 'NO_EFFECTIVE_PROGRAM_VERSION'
  | 'OWNERSHIP_SCOPE_MISMATCH'
  | 'UNSUPPORTED_CURRENCY'
  | 'UNSUPPORTED_ACCOUNT_KIND'
  | 'UNKNOWN_ISSUER_TIER'
  | 'MISSING_BALANCE_HISTORY'
  | 'STALE_EVIDENCE'
  | 'EXPIRED_PROFILE'
  | 'FUTURE_PROFILE'
  | 'NO_ACTIVE_PROFILE';

export interface RewardRelationshipProfileIssue {
  code: RewardRelationshipProfileIssueCode;
  severity: 'error' | 'warning';
  message: string;
  profileId?: string;
  relatedProfileId?: string;
  accountId?: number;
}

export type RewardRelationshipProfileLifecycle = 'active' | 'expired' | 'future';
export type RewardRelationshipEvidenceConfidence = 'issuer_confirmed' | 'estimated' | 'incomplete';

export interface NormalizedRewardRelationshipProfile {
  profile: RewardRelationshipProfile;
  programVersion?: RewardRelationshipProgramVersion;
  lifecycle: RewardRelationshipProfileLifecycle;
  status: 'valid' | 'provisional' | 'invalid';
  confidence: RewardRelationshipEvidenceConfidence;
  issues: readonly RewardRelationshipProfileIssue[];
}

export interface RewardRelationshipProfileNormalizationOptions {
  asOf: string;
  programVersions: readonly RewardRelationshipProgramVersion[];
  /** Optional age policy for the newest supplied balance or tier measurement. */
  maxEvidenceAgeDays?: number;
}

export interface RewardRelationshipProfileNormalizationResult {
  profiles: readonly NormalizedRewardRelationshipProfile[];
  activeProfiles: readonly NormalizedRewardRelationshipProfile[];
  status: 'valid' | 'provisional' | 'invalid';
  issues: readonly RewardRelationshipProfileIssue[];
}

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(value: string): boolean {
  if (!isoDatePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function daysBetween(from: string, to: string): number {
  return Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function lifecycleFor(
  profile: RewardRelationshipProfile,
  asOf: string,
): RewardRelationshipProfileLifecycle {
  if (profile.effectiveFrom > asOf) return 'future';
  if (profile.effectiveTo !== undefined && profile.effectiveTo < asOf) return 'expired';
  return 'active';
}

function versionEffectiveOn(version: RewardRelationshipProgramVersion, date: string): boolean {
  return (
    version.effectiveFrom <= date &&
    (version.effectiveTo === undefined || version.effectiveTo >= date)
  );
}

function evidenceDate(profile: RewardRelationshipProfile): string | undefined {
  if (profile.evidenceMode !== 'linked_accounts') return profile.measurementDate;
  return [...profile.balanceSamples]
    .map((sample) => sample.date)
    .sort()
    .at(-1);
}

function recordStatus(
  issues: readonly RewardRelationshipProfileIssue[],
): NormalizedRewardRelationshipProfile['status'] {
  if (issues.some((item) => item.severity === 'error')) return 'invalid';
  if (issues.length > 0) return 'provisional';
  return 'valid';
}

function overallStatus(
  issues: readonly RewardRelationshipProfileIssue[],
): RewardRelationshipProfileNormalizationResult['status'] {
  if (issues.some((item) => item.severity === 'error')) return 'invalid';
  if (issues.length > 0) return 'provisional';
  return 'valid';
}

/**
 * Validate and normalize private relationship evidence without inferring a tier.
 * Tier resolution and measurement-window coverage belong to Phase 5B; this
 * boundary only proves that evidence can safely reach that evaluator.
 */
export function normalizeRewardRelationshipProfiles(
  values: readonly unknown[],
  options: RewardRelationshipProfileNormalizationOptions,
): RewardRelationshipProfileNormalizationResult {
  if (!isIsoDate(options.asOf))
    throw new Error(`Relationship as-of date is not ISO: ${options.asOf}`);
  if (
    options.maxEvidenceAgeDays !== undefined &&
    (!Number.isInteger(options.maxEvidenceAgeDays) || options.maxEvidenceAgeDays < 0)
  )
    throw new Error('maxEvidenceAgeDays must be a non-negative integer');

  const globalIssues: RewardRelationshipProfileIssue[] = [];
  const parsedProfiles: RewardRelationshipProfile[] = [];
  for (const value of values) {
    const parsed = rewardRelationshipProfileSchema.safeParse(value);
    if (parsed.success) parsedProfiles.push(parsed.data);
    else
      globalIssues.push({
        code: 'INVALID_PROFILE',
        severity: 'error',
        message: parsed.error.issues.map((item) => item.message).join('; '),
        profileId:
          typeof value === 'object' &&
          value !== null &&
          'id' in value &&
          typeof value.id === 'string'
            ? value.id
            : undefined,
      });
  }

  const issuesByProfile = new Map<string, RewardRelationshipProfileIssue[]>();
  const add = (profileId: string, issue: RewardRelationshipProfileIssue): void => {
    const current = issuesByProfile.get(profileId) ?? [];
    current.push(issue);
    issuesByProfile.set(profileId, current);
    globalIssues.push(issue);
  };

  const seenIds = new Set<string>();
  for (const profile of parsedProfiles) {
    if (seenIds.has(profile.id))
      add(profile.id, {
        code: 'DUPLICATE_PROFILE_ID',
        severity: 'error',
        message: `Relationship profile ID is repeated: ${profile.id}`,
        profileId: profile.id,
      });
    seenIds.add(profile.id);
  }

  const orderedProfiles = [...parsedProfiles].sort(
    (a, b) =>
      a.programId.localeCompare(b.programId) ||
      a.effectiveFrom.localeCompare(b.effectiveFrom) ||
      a.id.localeCompare(b.id),
  );
  for (let index = 1; index < orderedProfiles.length; index++) {
    const previous = orderedProfiles[index - 1]!;
    const current = orderedProfiles[index]!;
    if (
      previous.programId === current.programId &&
      (previous.effectiveTo === undefined || current.effectiveFrom <= previous.effectiveTo)
    ) {
      const message = `Relationship profiles ${previous.id} and ${current.id} overlap`;
      add(previous.id, {
        code: 'OVERLAPPING_PROFILES',
        severity: 'error',
        message,
        profileId: previous.id,
        relatedProfileId: current.id,
      });
      add(current.id, {
        code: 'OVERLAPPING_PROFILES',
        severity: 'error',
        message,
        profileId: current.id,
        relatedProfileId: previous.id,
      });
    }
  }

  const normalized = orderedProfiles.map((profile): NormalizedRewardRelationshipProfile => {
    const lifecycle = lifecycleFor(profile, options.asOf);
    if (lifecycle === 'expired')
      add(profile.id, {
        code: 'EXPIRED_PROFILE',
        severity: 'warning',
        message: `Relationship profile ${profile.id} expired before ${options.asOf}`,
        profileId: profile.id,
      });
    if (lifecycle === 'future')
      add(profile.id, {
        code: 'FUTURE_PROFILE',
        severity: 'warning',
        message: `Relationship profile ${profile.id} starts after ${options.asOf}`,
        profileId: profile.id,
      });

    const programVersions = options.programVersions.filter(
      (version) => version.programId === profile.programId,
    );
    if (programVersions.length === 0)
      add(profile.id, {
        code: 'UNKNOWN_PROGRAM',
        severity: 'error',
        message: `Unknown relationship program: ${profile.programId}`,
        profileId: profile.id,
      });

    let programVersion: RewardRelationshipProgramVersion | undefined;
    if (profile.programVersionId) {
      programVersion = options.programVersions.find(
        (version) => version.id === profile.programVersionId,
      );
      if (programVersion?.programId !== profile.programId) {
        add(profile.id, {
          code: 'PROGRAM_VERSION_MISMATCH',
          severity: 'error',
          message: `Program version ${profile.programVersionId} does not belong to ${profile.programId}`,
          profileId: profile.id,
        });
        programVersion = undefined;
      }
    } else {
      const resolutionDate = lifecycle === 'active' ? options.asOf : profile.effectiveFrom;
      programVersion = [...programVersions]
        .filter((version) => versionEffectiveOn(version, resolutionDate))
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
      if (!programVersion && programVersions.length > 0)
        add(profile.id, {
          code: 'NO_EFFECTIVE_PROGRAM_VERSION',
          severity: 'error',
          message: `No ${profile.programId} program version covers ${resolutionDate}`,
          profileId: profile.id,
        });
    }

    if (programVersion && programVersion.ownershipScope !== profile.ownershipScope)
      add(profile.id, {
        code: 'OWNERSHIP_SCOPE_MISMATCH',
        severity: 'error',
        message: `Profile ownership is ${profile.ownershipScope}; ${programVersion.id} requires ${programVersion.ownershipScope}`,
        profileId: profile.id,
      });

    let confidence: RewardRelationshipEvidenceConfidence =
      profile.evidenceMode === 'issuer_reported_tier' ? 'issuer_confirmed' : 'estimated';
    if (programVersion && profile.evidenceMode === 'issuer_reported_tier') {
      if (!programVersion.tiers.some((tier) => tier.id === profile.tierId)) {
        add(profile.id, {
          code: 'UNKNOWN_ISSUER_TIER',
          severity: 'error',
          message: `Tier ${profile.tierId} is not defined by ${programVersion.id}`,
          profileId: profile.id,
        });
        confidence = 'incomplete';
      }
    }
    if (programVersion && profile.evidenceMode === 'manual_balance') {
      if (profile.currency !== programVersion.currency) {
        add(profile.id, {
          code: 'UNSUPPORTED_CURRENCY',
          severity: 'error',
          message: `Manual balance currency ${profile.currency} does not match ${programVersion.currency}`,
          profileId: profile.id,
        });
        confidence = 'incomplete';
      }
    }
    if (programVersion && profile.evidenceMode === 'linked_accounts') {
      for (const accountId of profile.accountIds) {
        const samples = profile.balanceSamples.filter((sample) => sample.accountId === accountId);
        if (samples.length === 0) {
          add(profile.id, {
            code: 'MISSING_BALANCE_HISTORY',
            severity: 'warning',
            message: `Linked account ${accountId} has no balance evidence`,
            profileId: profile.id,
            accountId,
          });
          confidence = 'incomplete';
        }
      }
      for (const sample of profile.balanceSamples) {
        if (sample.currency !== programVersion.currency) {
          add(profile.id, {
            code: 'UNSUPPORTED_CURRENCY',
            severity: 'error',
            message: `Account ${sample.accountId} uses ${sample.currency}; ${programVersion.id} requires ${programVersion.currency}`,
            profileId: profile.id,
            accountId: sample.accountId,
          });
          confidence = 'incomplete';
        }
        if (!programVersion.qualifyingAccountKinds.includes(sample.accountKind)) {
          add(profile.id, {
            code: 'UNSUPPORTED_ACCOUNT_KIND',
            severity: 'error',
            message: `Account ${sample.accountId} kind ${sample.accountKind} does not qualify for ${programVersion.id}`,
            profileId: profile.id,
            accountId: sample.accountId,
          });
          confidence = 'incomplete';
        }
      }
    }

    const newestEvidenceDate = evidenceDate(profile);
    if (
      newestEvidenceDate &&
      options.maxEvidenceAgeDays !== undefined &&
      daysBetween(newestEvidenceDate, options.asOf) > options.maxEvidenceAgeDays
    ) {
      add(profile.id, {
        code: 'STALE_EVIDENCE',
        severity: 'warning',
        message: `Newest relationship evidence for ${profile.id} is older than ${options.maxEvidenceAgeDays} days`,
        profileId: profile.id,
      });
      confidence = 'incomplete';
    }

    const profileIssues = issuesByProfile.get(profile.id) ?? [];
    return {
      profile,
      programVersion,
      lifecycle,
      status: recordStatus(profileIssues),
      confidence,
      issues: profileIssues,
    };
  });

  const activeProfiles = normalized.filter((profile) => profile.lifecycle === 'active');
  const programIds = new Set(parsedProfiles.map((profile) => profile.programId));
  for (const programId of programIds) {
    if (!activeProfiles.some((item) => item.profile.programId === programId))
      globalIssues.push({
        code: 'NO_ACTIVE_PROFILE',
        severity: 'warning',
        message: `No relationship profile for ${programId} is active on ${options.asOf}`,
      });
  }

  return {
    profiles: normalized,
    activeProfiles,
    status: overallStatus(globalIssues),
    issues: globalIssues,
  };
}
