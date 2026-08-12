import { rewardAccountTermsRecordSchema } from './types.js';
import type {
  RewardAccountTermApplication,
  RewardAccountTermOverride,
  RewardAccountTermsIssue,
  RewardAccountTermsRecord,
  RewardAccountTermsResolution,
  RewardProductTimeline,
  RewardProductVersion,
} from './types.js';

const PRECEDENCE = [
  'saved_version_pin_or_scheduled_catalog',
  'mapped_variant',
  'account_overrides',
  'relationship_modifiers',
] as const;

function active(from: string, to: string | undefined, date: string): boolean {
  return from <= date && (to === undefined || date <= to);
}

function periodsOverlap(
  left: Pick<RewardAccountTermsRecord, 'effectiveFrom' | 'effectiveTo'>,
  right: Pick<RewardAccountTermsRecord, 'effectiveFrom' | 'effectiveTo'>,
): boolean {
  return (
    (left.effectiveTo === undefined || right.effectiveFrom <= left.effectiveTo) &&
    (right.effectiveTo === undefined || left.effectiveFrom <= right.effectiveTo)
  );
}

/** Validate immutable records as a collection, including cross-record overlap rules. */
export function validateRewardAccountTermsRecords(
  records: readonly RewardAccountTermsRecord[],
): RewardAccountTermsIssue[] {
  const issues: RewardAccountTermsIssue[] = [];
  const valid: RewardAccountTermsRecord[] = [];
  for (const record of records) {
    const parsed = rewardAccountTermsRecordSchema.safeParse(record);
    if (!parsed.success) {
      for (const detail of parsed.error.issues)
        issues.push({
          code: 'INVALID_RECORD',
          severity: 'error',
          recordId: record.id,
          message: detail.message,
        });
    } else valid.push(parsed.data);
  }

  const byId = new Map<string, number>();
  for (const record of valid) byId.set(record.id, (byId.get(record.id) ?? 0) + 1);
  for (const [recordId, count] of byId)
    if (count > 1)
      issues.push({
        code: 'DUPLICATE_RECORD_ID',
        severity: 'error',
        recordId,
        message: `Account terms record ID ${recordId} is duplicated`,
      });

  const ordered = [...valid].sort((left, right) =>
    `${left.accountId}|${left.productId}|${left.effectiveFrom}|${left.id}`.localeCompare(
      `${right.accountId}|${right.productId}|${right.effectiveFrom}|${right.id}`,
    ),
  );
  for (let index = 0; index < ordered.length; index += 1) {
    const left = ordered[index];
    if (!left) continue;
    for (let next = index + 1; next < ordered.length; next += 1) {
      const right = ordered[next];
      if (!right || right.accountId !== left.accountId || right.productId !== left.productId) break;
      if (periodsOverlap(left, right))
        issues.push({
          code: 'OVERLAPPING_RECORDS',
          severity: 'error',
          recordId: right.id,
          message: `Account terms records ${left.id} and ${right.id} overlap`,
        });
    }
  }
  return issues;
}

function scheduledVersion(
  timeline: RewardProductTimeline,
  record: RewardAccountTermsRecord | undefined,
  date: string,
): RewardProductVersion | undefined {
  if (timeline.pinnedVersionId)
    return timeline.versions.find((version) => version.id === timeline.pinnedVersionId);
  const variantVersions = record?.variantId
    ? timeline.versions.filter((version) => version.variantId === record.variantId)
    : timeline.versions.filter((version) => version.variantId === undefined);
  const candidates =
    variantVersions.length > 0 ? variantVersions : record?.variantId ? [] : timeline.versions;
  return [...candidates]
    .filter((version) => active(version.effectiveFrom, version.effectiveTo, date))
    .sort(
      (left, right) =>
        right.effectiveFrom.localeCompare(left.effectiveFrom) || right.id.localeCompare(left.id),
    )[0];
}

function overrideTarget(override: RewardAccountTermOverride): string {
  return override.kind === 'cost_amount' ? override.costId : override.ruleId;
}

/**
 * Resolve account terms without mutating catalog versions. The returned product
 * can be passed to the normal evaluator, which applies relationship modifiers
 * after these account-specific base terms.
 */
export function resolveRewardAccountTerms(
  timeline: RewardProductTimeline,
  records: readonly RewardAccountTermsRecord[],
  accountId: number,
  date: string,
): RewardAccountTermsResolution {
  const collectionIssues = validateRewardAccountTermsRecords(records);
  const relevantIssues = collectionIssues.filter((issue) => {
    if (!issue.recordId) return true;
    const record = records.find((candidate) => candidate.id === issue.recordId);
    return !record || (record.accountId === accountId && record.productId === timeline.productId);
  });
  const activeRecords = records.filter(
    (record) =>
      record.accountId === accountId &&
      record.productId === timeline.productId &&
      active(record.effectiveFrom, record.effectiveTo, date),
  );
  if (activeRecords.length > 1 || relevantIssues.some((issue) => issue.severity === 'error'))
    return {
      accountId,
      productId: timeline.productId,
      date,
      status: 'unavailable',
      applications: [],
      precedence: PRECEDENCE,
      issues: relevantIssues,
    };

  const record = activeRecords[0];
  const issues = [...relevantIssues];
  if (timeline.versions.some((version) => version.productId !== timeline.productId))
    issues.push({
      code: 'PRODUCT_MISMATCH',
      severity: 'error',
      message: `Timeline ${timeline.productId} contains a version for another product`,
    });
  const base = scheduledVersion(timeline, record, date);
  if (!base) {
    issues.push({
      code: record?.variantId ? 'VARIANT_UNAVAILABLE' : 'VERSION_UNAVAILABLE',
      severity: 'error',
      ...(record ? { recordId: record.id } : {}),
      message: record?.variantId
        ? `Variant ${record.variantId} has no effective catalog version on ${date}`
        : `Product ${timeline.productId} has no effective catalog version on ${date}`,
    });
    return {
      accountId,
      productId: timeline.productId,
      date,
      status: 'unavailable',
      ...(record ? { recordId: record.id } : {}),
      applications: [],
      precedence: PRECEDENCE,
      issues,
    };
  }
  if (record?.variantId && base.variantId !== record.variantId) {
    issues.push({
      code: 'VARIANT_UNAVAILABLE',
      severity: 'error',
      recordId: record.id,
      message: `Pinned version ${base.id} does not match mapped variant ${record.variantId}`,
    });
  }

  const applications: RewardAccountTermApplication[] = [];
  if (record?.variantId)
    applications.push({
      kind: 'mapped_variant',
      targetId: record.variantId,
      provenance: record.provenance,
    });
  const anchor = record?.cardmemberYearAnchorDate ?? record?.accountOpenedDate;
  let rules = base.rules.map((rule) => ({
    ...rule,
    ...(rule.cap?.period === 'cardmember_year' && anchor
      ? { cap: { ...rule.cap, anchorDate: anchor } }
      : {}),
  }));
  if (anchor && rules.some((rule) => rule.cap?.period === 'cardmember_year'))
    applications.push({
      kind: 'cardmember_year_anchor',
      targetId: anchor,
      provenance: record?.provenance ?? 'user_supplied',
    });
  let costs = base.costs?.map((cost) => ({ ...cost }));
  const activeOverrides = (record?.overrides ?? [])
    .filter((override) => active(override.effectiveFrom, override.effectiveTo, date))
    .sort((left, right) => left.id.localeCompare(right.id));
  const targets = new Set<string>();
  for (const override of activeOverrides) {
    const target = `${override.kind}|${overrideTarget(override)}`;
    if (targets.has(target)) {
      issues.push({
        code: 'INVALID_RECORD',
        severity: 'error',
        recordId: record?.id,
        overrideId: override.id,
        message: `Multiple active overrides target ${target}`,
      });
      continue;
    }
    targets.add(target);
    if (override.kind === 'cost_amount') {
      if (!costs?.some((cost) => cost.id === override.costId)) {
        issues.push({
          code: 'OVERRIDE_TARGET_UNAVAILABLE',
          severity: 'error',
          recordId: record?.id,
          overrideId: override.id,
          message: `Cost ${override.costId} does not exist in ${base.id}`,
        });
        continue;
      }
      costs = costs.map((cost) =>
        cost.id === override.costId ? { ...cost, amountMinor: override.amountMinor } : cost,
      );
    } else {
      if (!rules.some((rule) => rule.id === override.ruleId)) {
        issues.push({
          code: 'OVERRIDE_TARGET_UNAVAILABLE',
          severity: 'error',
          recordId: record?.id,
          overrideId: override.id,
          message: `Rule ${override.ruleId} does not exist in ${base.id}`,
        });
        continue;
      }
      rules = rules.map((rule) => {
        if (rule.id !== override.ruleId) return rule;
        if (override.kind === 'rule_earn_rate') return { ...rule, earnRate: override.earnRate };
        const cap =
          override.cap.period === 'cardmember_year' && !override.cap.anchorDate && anchor
            ? { ...override.cap, anchorDate: anchor }
            : override.cap;
        return { ...rule, cap };
      });
    }
    applications.push({
      overrideId: override.id,
      kind: override.kind,
      targetId: overrideTarget(override),
      provenance: override.provenance,
    });
  }

  const hasError = issues.some((issue) => issue.severity === 'error');
  const provisional =
    record?.provenance === 'user_supplied' ||
    activeOverrides.some((override) => override.provenance === 'user_supplied');
  const effective: RewardProductVersion = {
    ...base,
    rules,
    ...(costs ? { costs } : {}),
  };
  return {
    accountId,
    productId: timeline.productId,
    date,
    status: hasError ? 'unavailable' : provisional ? 'provisional' : 'resolved',
    ...(record ? { recordId: record.id } : {}),
    baseProductVersion: base,
    ...(hasError ? {} : { effectiveProductVersion: effective }),
    applications,
    precedence: PRECEDENCE,
    issues,
  };
}
