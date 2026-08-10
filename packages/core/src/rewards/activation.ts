import type {
  RewardCategoryElection,
  RewardProductVersion,
  RewardSelectionRequirement,
  RewardActivationCadence,
} from './types.js';

function parseIsoDate(value: string): number {
  return Date.parse(`${value}T00:00:00Z`);
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(parseIsoDate(value));
}

function formatDate(value: number): string {
  return new Date(value).toISOString().slice(0, 10);
}

function startOfMonth(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

function endOfMonth(value: string): string {
  const date = new Date(`${value.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return formatDate(date.valueOf());
}

function startOfQuarter(value: string): string {
  const month = Number(value.slice(5, 7));
  const quarterMonth = Math.floor((month - 1) / 3) * 3 + 1;
  return `${value.slice(0, 4)}-${String(quarterMonth).padStart(2, '0')}-01`;
}

function endOfQuarter(value: string): string {
  const start = startOfQuarter(value);
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 3, 0);
  return formatDate(date.valueOf());
}

function startOfYear(value: string): string {
  return `${value.slice(0, 4)}-01-01`;
}

function endOfYear(value: string): string {
  return `${value.slice(0, 4)}-12-31`;
}

function nextWindowStart(cadence: RewardActivationCadence, value: string): string {
  const start =
    cadence === 'monthly'
      ? startOfMonth(value)
      : cadence === 'quarterly'
        ? startOfQuarter(value)
        : startOfYear(value);
  const date = new Date(`${start}T00:00:00Z`);
  if (cadence === 'monthly') date.setUTCMonth(date.getUTCMonth() + 1);
  else if (cadence === 'quarterly') date.setUTCMonth(date.getUTCMonth() + 3);
  else date.setUTCFullYear(date.getUTCFullYear() + 1);
  return formatDate(date.valueOf());
}

function activationWindow(
  cadence: RewardActivationCadence,
  value: string,
): { effectiveFrom: string; effectiveTo: string } {
  if (cadence === 'monthly')
    return { effectiveFrom: startOfMonth(value), effectiveTo: endOfMonth(value) };
  if (cadence === 'quarterly')
    return { effectiveFrom: startOfQuarter(value), effectiveTo: endOfQuarter(value) };
  return { effectiveFrom: startOfYear(value), effectiveTo: endOfYear(value) };
}

function windowsFor(
  cadence: RewardActivationCadence,
  from: string,
  to: string,
): readonly { effectiveFrom: string; effectiveTo: string }[] {
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) return [];
  const windows: { effectiveFrom: string; effectiveTo: string }[] = [];
  let cursor = activationWindow(cadence, from).effectiveFrom;
  while (cursor <= to) {
    const window = activationWindow(cadence, cursor);
    if (window.effectiveTo >= from) windows.push(window);
    cursor = nextWindowStart(cadence, cursor);
  }
  return windows;
}

function versionPeriod(
  version: RewardProductVersion,
  period: { from: string; to: string },
): { from: string; to: string } | null {
  const from = version.effectiveFrom > period.from ? version.effectiveFrom : period.from;
  const to =
    version.effectiveTo && version.effectiveTo < period.to ? version.effectiveTo : period.to;
  return from <= to ? { from, to } : null;
}

function selectionForWindow(
  elections: readonly RewardCategoryElection[],
  key: string,
  window: { effectiveFrom: string; effectiveTo: string },
): RewardCategoryElection | undefined {
  return elections
    .filter(
      (election) =>
        election.key === key &&
        election.effectiveFrom <= window.effectiveFrom &&
        (!election.effectiveTo || election.effectiveTo >= window.effectiveFrom),
    )
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
}

/**
 * Expand issuer activation metadata into deterministic per-period selection
 * states. This is shared by optimizer snapshots and Alerts so both surfaces
 * agree about whether a saved election covers a period.
 */
export function buildRewardSelectionRequirements(
  version: RewardProductVersion,
  elections: readonly RewardCategoryElection[],
  period: { from: string; to: string },
  today: string,
): readonly RewardSelectionRequirement[] {
  const effectivePeriod = versionPeriod(version, period);
  if (!effectivePeriod || !isIsoDate(today)) return [];
  const requirements: RewardSelectionRequirement[] = [];
  for (const workflow of version.activationWorkflows ?? []) {
    for (const key of workflow.electionKeys) {
      for (const window of windowsFor(workflow.cadence, effectivePeriod.from, effectivePeriod.to)) {
        const selection = selectionForWindow(elections, key, window);
        const status: RewardSelectionRequirement['status'] = selection
          ? today < selection.effectiveFrom
            ? 'upcoming'
            : selection.effectiveTo && today > selection.effectiveTo
              ? 'expired'
              : 'active'
          : today < window.effectiveFrom
            ? 'upcoming'
            : today <= window.effectiveTo
              ? 'missing'
              : 'expired';
        requirements.push({
          productId: version.productId,
          productVersionId: version.id,
          productName: version.displayName,
          workflowId: workflow.id,
          workflowLabel: workflow.label,
          electionKey: key,
          cadence: workflow.cadence,
          activationWindowDays: workflow.activationWindowDays,
          effectiveFrom: window.effectiveFrom,
          effectiveTo: window.effectiveTo,
          status,
          ...(selection ? { selectedCategoryIds: selection.categoryIds } : {}),
          ...(workflow.helpUrl ? { helpUrl: workflow.helpUrl } : {}),
        });
      }
    }
  }
  return requirements;
}
