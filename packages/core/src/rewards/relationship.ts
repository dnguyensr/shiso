import { rewardRelationshipProfileSchema } from './types.js';
import type {
  RewardRelationshipEvidenceConfidence,
  RewardRelationshipProfile,
  RewardRelationshipProgramVersion,
  RewardRelationshipResolutionWarning,
  RewardRelationshipTier,
  RewardRelationshipTierResolution,
} from './types.js';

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
  | 'MISSING_REQUIRED_ACCOUNT_KIND'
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

export interface RewardRelationshipTierResolverInput {
  programVersions: readonly RewardRelationshipProgramVersion[];
  profile: RewardRelationshipProfile;
  dates: readonly string[];
  maxSampleAgeDays?: number;
}

export interface RewardRelationshipTierResolverResult {
  status: 'resolved' | 'provisional' | 'unavailable';
  points: readonly RewardRelationshipTierResolution[];
  warnings: readonly RewardRelationshipResolutionWarning[];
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

type BigFraction = { numerator: bigint; denominator: bigint };

function gcd(left: bigint, right: bigint): bigint {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) [a, b] = [b, a % b];
  return a === 0n ? 1n : a;
}

function fraction(numerator: bigint, denominator: bigint): BigFraction {
  if (denominator <= 0n) throw new Error('Relationship balance denominator must be positive');
  const divisor = gcd(numerator, denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}

function addFractions(left: BigFraction, right: BigFraction): BigFraction {
  return fraction(
    left.numerator * right.denominator + right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

function toSafeNumber(value: bigint, label: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${label} exceeds safe integer range`);
  return number;
}

function publicFraction(value: BigFraction): { numerator: number; denominator: number } {
  return {
    numerator: toSafeNumber(value.numerator, 'Relationship balance numerator'),
    denominator: toSafeNumber(value.denominator, 'Relationship balance denominator'),
  };
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function shiftMonthStart(date: string, months: number): string {
  const parsed = new Date(`${monthStart(date)}T00:00:00Z`);
  parsed.setUTCMonth(parsed.getUTCMonth() + months);
  return parsed.toISOString().slice(0, 10);
}

function dateRange(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

function warningKey(value: RewardRelationshipResolutionWarning): string {
  return `${value.code}:${value.accountId ?? ''}:${value.message}`;
}

function uniqueWarnings(
  warnings: readonly RewardRelationshipResolutionWarning[],
): RewardRelationshipResolutionWarning[] {
  const seen = new Set<string>();
  return warnings.filter((item) => {
    const key = warningKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function resolutionStatus(
  warnings: readonly RewardRelationshipResolutionWarning[],
): RewardRelationshipTierResolution['status'] {
  if (warnings.some((item) => item.severity === 'error')) return 'unavailable';
  if (warnings.length > 0) return 'provisional';
  return 'resolved';
}

function overallResolutionStatus(
  points: readonly RewardRelationshipTierResolution[],
): RewardRelationshipTierResolverResult['status'] {
  if (points.some((point) => point.status === 'unavailable')) return 'unavailable';
  if (points.some((point) => point.status === 'provisional')) return 'provisional';
  return 'resolved';
}

function selectProgramVersion(
  input: RewardRelationshipTierResolverInput,
  date: string,
): { version?: RewardRelationshipProgramVersion; warnings: RewardRelationshipResolutionWarning[] } {
  const warnings: RewardRelationshipResolutionWarning[] = [];
  const { profile } = input;
  if (profile.programVersionId) {
    const pinned = input.programVersions.find((version) => version.id === profile.programVersionId);
    if (!pinned || pinned.programId !== profile.programId)
      warnings.push({
        code: 'PROGRAM_VERSION_MISMATCH',
        severity: 'error',
        message: `Pinned relationship version ${profile.programVersionId} does not belong to ${profile.programId}`,
      });
    return { version: pinned?.programId === profile.programId ? pinned : undefined, warnings };
  }
  const version = [...input.programVersions]
    .filter(
      (candidate) =>
        candidate.programId === profile.programId &&
        candidate.effectiveFrom <= date &&
        (candidate.effectiveTo === undefined || candidate.effectiveTo >= date),
    )
    .sort(
      (left, right) =>
        right.effectiveFrom.localeCompare(left.effectiveFrom) || left.id.localeCompare(right.id),
    )[0];
  if (!version)
    warnings.push({
      code: 'PROGRAM_VERSION_UNAVAILABLE',
      severity: 'error',
      message: `No ${profile.programId} relationship version covers ${date}`,
    });
  return { version, warnings };
}

function tierFields(
  version: RewardRelationshipProgramVersion,
  balance: BigFraction,
): Pick<
  RewardRelationshipTierResolution,
  | 'tierId'
  | 'tierLabel'
  | 'nextTierId'
  | 'nextTierLabel'
  | 'nextTierMinimumBalanceMinor'
  | 'shortfallMinor'
> {
  const tiers = [...version.tiers].sort(
    (left, right) =>
      left.minimumBalanceMinor - right.minimumBalanceMinor || left.id.localeCompare(right.id),
  );
  let selected: RewardRelationshipTier | undefined;
  for (const tier of tiers)
    if (balance.numerator >= BigInt(tier.minimumBalanceMinor) * balance.denominator)
      selected = tier;
  const next = tiers.find(
    (tier) => balance.numerator < BigInt(tier.minimumBalanceMinor) * balance.denominator,
  );
  const shortfall = next
    ? (BigInt(next.minimumBalanceMinor) * balance.denominator -
        balance.numerator +
        balance.denominator -
        1n) /
      balance.denominator
    : undefined;
  return {
    ...(selected ? { tierId: selected.id, tierLabel: selected.label } : {}),
    ...(next
      ? {
          nextTierId: next.id,
          nextTierLabel: next.label,
          nextTierMinimumBalanceMinor: next.minimumBalanceMinor,
          shortfallMinor: toSafeNumber(shortfall!, 'Relationship tier shortfall'),
        }
      : {}),
  };
}

function latestSampleOnOrBefore<T extends { date: string }>(
  samples: readonly T[],
  date: string,
): T | undefined {
  return [...samples]
    .filter((sample) => sample.date <= date)
    .sort((left, right) => right.date.localeCompare(left.date))[0];
}

function linkedBalanceForDates(
  profile: Extract<RewardRelationshipProfile, { evidenceMode: 'linked_accounts' }>,
  version: RewardRelationshipProgramVersion,
  dates: readonly string[],
  evidenceDate: string,
  maxSampleAgeDays?: number,
): {
  balance?: BigFraction;
  warnings: RewardRelationshipResolutionWarning[];
} {
  const warnings: RewardRelationshipResolutionWarning[] = [];
  let total = 0n;
  for (const accountId of profile.accountIds) {
    const samples = profile.balanceSamples.filter(
      (sample) => sample.accountId === accountId && sample.date <= evidenceDate,
    );
    if (samples.length === 0) {
      warnings.push({
        code: 'MISSING_BALANCE_HISTORY',
        severity: 'warning',
        accountId,
        message: `Linked account ${accountId} has no relationship balance history`,
      });
      continue;
    }
    if (samples.some((sample) => sample.currency !== version.currency))
      warnings.push({
        code: 'UNSUPPORTED_CURRENCY',
        severity: 'error',
        accountId,
        message: `Linked account ${accountId} does not use ${version.currency}`,
      });
    if (samples.some((sample) => !version.qualifyingAccountKinds.includes(sample.accountKind)))
      warnings.push({
        code: 'UNSUPPORTED_ACCOUNT_KIND',
        severity: 'error',
        accountId,
        message: `Linked account ${accountId} is not a qualifying account kind`,
      });
    for (const date of dates) {
      const sample = latestSampleOnOrBefore(samples, date);
      if (!sample) {
        warnings.push({
          code: 'INCOMPLETE_MEASUREMENT_WINDOW',
          severity: 'warning',
          accountId,
          message: `Linked account ${accountId} does not cover the complete measurement window`,
        });
        continue;
      }
      if (
        maxSampleAgeDays !== undefined &&
        date === evidenceDate &&
        daysBetween(sample.date, date) > maxSampleAgeDays
      )
        warnings.push({
          code: 'STALE_BALANCE_EVIDENCE',
          severity: 'warning',
          accountId,
          message: `Linked account ${accountId} balance is older than ${maxSampleAgeDays} days on ${date}`,
        });
      if (sample.balanceMinor < 0)
        warnings.push({
          code: 'NEGATIVE_BALANCE_IGNORED',
          severity: 'warning',
          accountId,
          message: `Negative balance for linked account ${accountId} is excluded from relationship qualification`,
        });
      total += BigInt(Math.max(0, sample.balanceMinor));
    }
  }
  if (
    warnings.some(
      (item) =>
        item.severity === 'error' ||
        item.code === 'MISSING_BALANCE_HISTORY' ||
        item.code === 'INCOMPLETE_MEASUREMENT_WINDOW',
    ) ||
    dates.length === 0
  )
    return { warnings: uniqueWarnings(warnings) };
  return {
    balance: fraction(total, BigInt(dates.length)),
    warnings: uniqueWarnings(warnings),
  };
}

function resolvePoint(
  input: RewardRelationshipTierResolverInput,
  date: string,
): RewardRelationshipTierResolution {
  const warnings: RewardRelationshipResolutionWarning[] = [];
  const { profile } = input;
  if (
    profile.effectiveFrom > date ||
    (profile.effectiveTo !== undefined && profile.effectiveTo < date)
  )
    warnings.push({
      code: 'PROFILE_NOT_EFFECTIVE',
      severity: 'error',
      message: `Relationship profile ${profile.id} is not effective on ${date}`,
    });
  const selected = selectProgramVersion(input, date);
  warnings.push(...selected.warnings);
  const version = selected.version;
  if (!version)
    return {
      date,
      status: 'unavailable',
      confidence: 'incomplete',
      warnings: uniqueWarnings(warnings),
    };
  if (version.ownershipScope !== profile.ownershipScope)
    warnings.push({
      code: 'OWNERSHIP_SCOPE_MISMATCH',
      severity: 'error',
      message: `Profile ownership ${profile.ownershipScope} does not match ${version.ownershipScope}`,
    });

  const missingRequiredKinds = (version.requiredAccountKinds ?? []).filter(
    (kind) =>
      profile.evidenceMode === 'manual_balance' ||
      (profile.evidenceMode === 'linked_accounts' &&
        !profile.balanceSamples.some(
          (sample) => profile.accountIds.includes(sample.accountId) && sample.accountKind === kind,
        )),
  );
  for (const kind of missingRequiredKinds)
    warnings.push({
      code: 'MISSING_REQUIRED_ACCOUNT_KIND',
      severity: profile.evidenceMode === 'linked_accounts' ? 'error' : 'warning',
      message:
        profile.evidenceMode === 'linked_accounts'
          ? `${version.id} requires a linked ${kind} account`
          : `${version.id} requires a ${kind} account that this ${profile.evidenceMode.replace('_', ' ')} profile cannot verify`,
    });

  if (profile.evidenceMode === 'issuer_reported_tier') {
    const tier = version.tiers.find((candidate) => candidate.id === profile.tierId);
    if (!tier)
      warnings.push({
        code: 'UNKNOWN_ISSUER_TIER',
        severity: 'error',
        message: `Tier ${profile.tierId} is not defined by ${version.id}`,
      });
    if (profile.measurementDate > date)
      warnings.push({
        code: 'FUTURE_BALANCE_EVIDENCE',
        severity: 'warning',
        message: `Issuer-reported tier was measured after ${date}`,
      });
    if (
      input.maxSampleAgeDays !== undefined &&
      daysBetween(profile.measurementDate, date) > input.maxSampleAgeDays
    )
      warnings.push({
        code: 'STALE_BALANCE_EVIDENCE',
        severity: 'warning',
        message: `Issuer-reported tier is older than ${input.maxSampleAgeDays} days on ${date}`,
      });
    const status = resolutionStatus(warnings);
    return {
      date,
      status,
      programVersionId: version.id,
      ...(tier ? { tierId: tier.id, tierLabel: tier.label } : {}),
      confidence: status === 'resolved' ? 'issuer_confirmed' : 'incomplete',
      warnings: uniqueWarnings(warnings),
    };
  }

  if (version.measurementPolicy.method === 'issuer_reported_tier')
    warnings.push({
      code: 'EVIDENCE_MODE_MISMATCH',
      severity: 'error',
      message: `${version.id} requires an issuer-reported tier`,
    });

  let balance: BigFraction | undefined;
  let balanceWindow: { from: string; to: string } | undefined;
  if (profile.evidenceMode === 'manual_balance') {
    if (profile.currency !== version.currency)
      warnings.push({
        code: 'UNSUPPORTED_CURRENCY',
        severity: 'error',
        message: `Manual balance uses ${profile.currency}; ${version.id} requires ${version.currency}`,
      });
    if (profile.measurementDate > date)
      warnings.push({
        code: 'FUTURE_BALANCE_EVIDENCE',
        severity: 'warning',
        message: `Manual relationship balance was measured after ${date}`,
      });
    if (
      input.maxSampleAgeDays !== undefined &&
      daysBetween(profile.measurementDate, date) > input.maxSampleAgeDays
    )
      warnings.push({
        code: 'STALE_BALANCE_EVIDENCE',
        severity: 'warning',
        message: `Manual relationship balance is older than ${input.maxSampleAgeDays} days on ${date}`,
      });
    if (profile.balanceMinor < 0)
      warnings.push({
        code: 'NEGATIVE_BALANCE_IGNORED',
        severity: 'warning',
        message: 'A negative manual relationship balance is treated as zero',
      });
    balance = fraction(BigInt(Math.max(0, profile.balanceMinor)), 1n);
    balanceWindow = { from: profile.measurementDate, to: profile.measurementDate };
  } else {
    if (input.maxSampleAgeDays !== undefined) {
      for (const accountId of profile.accountIds) {
        const latest = latestSampleOnOrBefore(
          profile.balanceSamples.filter((sample) => sample.accountId === accountId),
          date,
        );
        if (latest && daysBetween(latest.date, date) > input.maxSampleAgeDays)
          warnings.push({
            code: 'STALE_BALANCE_EVIDENCE',
            severity: 'warning',
            accountId,
            message: `Linked account ${accountId} balance is older than ${input.maxSampleAgeDays} days on ${date}`,
          });
      }
    }
    let dates: string[];
    if (version.measurementPolicy.method === 'current_balance') {
      dates = [date];
      balanceWindow = { from: date, to: date };
    } else if (version.measurementPolicy.method === 'daily_average') {
      const from = addDays(date, 1 - version.measurementPolicy.lookbackDays);
      dates = dateRange(from, date);
      balanceWindow = { from, to: date };
    } else if (version.measurementPolicy.method === 'monthly_average') {
      const to = addDays(monthStart(date), -1);
      const from = shiftMonthStart(date, -version.measurementPolicy.lookbackMonths);
      balanceWindow = { from, to };
      const monthAverages: BigFraction[] = [];
      for (let month = from; month <= to; month = shiftMonthStart(month, 1)) {
        const monthEnd = addDays(shiftMonthStart(month, 1), -1);
        const resolved = linkedBalanceForDates(
          profile,
          version,
          dateRange(month, monthEnd),
          date,
          input.maxSampleAgeDays,
        );
        warnings.push(...resolved.warnings);
        if (resolved.balance) monthAverages.push(resolved.balance);
      }
      if (monthAverages.length === version.measurementPolicy.lookbackMonths) {
        const sum = monthAverages.reduce(
          (total, item) => addFractions(total, item),
          fraction(0n, 1n),
        );
        balance = fraction(
          sum.numerator,
          sum.denominator * BigInt(version.measurementPolicy.lookbackMonths),
        );
      }
      dates = [];
    } else dates = [];
    if (dates.length > 0) {
      const resolved = linkedBalanceForDates(profile, version, dates, date, input.maxSampleAgeDays);
      warnings.push(...resolved.warnings);
      balance = resolved.balance;
    }
  }

  const dedupedWarnings = uniqueWarnings(warnings);
  const status = resolutionStatus(dedupedWarnings);
  const tiers = balance ? tierFields(version, balance) : {};
  return {
    date,
    status,
    programVersionId: version.id,
    ...(balanceWindow ? { balanceWindow } : {}),
    ...(balance ? { balanceBasis: publicFraction(balance), ...tiers } : {}),
    confidence: status === 'resolved' ? 'estimated' : 'incomplete',
    warnings: dedupedWarnings,
  };
}

/** Resolve exact tier evidence at every economically relevant date supplied by the caller. */
export function resolveRewardRelationshipTiers(
  input: RewardRelationshipTierResolverInput,
): RewardRelationshipTierResolverResult {
  if (
    input.maxSampleAgeDays !== undefined &&
    (!Number.isInteger(input.maxSampleAgeDays) || input.maxSampleAgeDays < 0)
  )
    throw new Error('maxSampleAgeDays must be a non-negative integer');
  const dates = [...new Set(input.dates)].sort();
  if (dates.length === 0) throw new Error('At least one relationship resolution date is required');
  for (const date of dates)
    if (!isIsoDate(date)) throw new Error(`Relationship resolution date is not ISO: ${date}`);
  const points = dates.map((date) => resolvePoint(input, date));
  const warnings = uniqueWarnings(points.flatMap((point) => point.warnings));
  return { status: overallResolutionStatus(points), points, warnings };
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
      for (const kind of programVersion.requiredAccountKinds ?? []) {
        if (
          !profile.balanceSamples.some(
            (sample) =>
              profile.accountIds.includes(sample.accountId) && sample.accountKind === kind,
          )
        ) {
          add(profile.id, {
            code: 'MISSING_REQUIRED_ACCOUNT_KIND',
            severity: 'error',
            message: `${programVersion.id} requires a linked ${kind} account`,
            profileId: profile.id,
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
