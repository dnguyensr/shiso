/**
 * Explicit, local-only future-spend planning for reward evaluations.
 *
 * Historical ledger rows never enter this module. A caller supplies selected
 * budget months and detected recurring sources; this module expands them into
 * dated, signed spend items with stable source links. Unknown category evidence
 * remains `ambiguous` so downstream reward evaluations can stay provisional.
 */

import type { Cadence } from '../recurring.js';
import type { RewardCategoryId } from './categories.js';
import type { RewardSpendEligibility } from './types.js';

export interface RewardBudgetProjectionSource {
  id: string;
  month: string; // YYYY-MM
  amountMinor: number; // positive expense target
  categoryId?: number;
  categoryName?: string;
  accountId?: number;
  currency?: string;
  rewardCategoryId?: RewardCategoryId;
  rewardCategoryConfidenceBps?: number;
}

export interface RewardRecurringProjectionSource {
  id: string;
  label: string;
  cadence: Cadence;
  /** Preserved for provenance; cadence expansion uses calendar-normalized steps. */
  intervalDays: number;
  amountMinor: number; // signed: expenses positive, credits/refunds negative
  nextDate: string;
  endDate?: string;
  accountId?: number;
  currency?: string;
  eligibility?: RewardSpendEligibility;
  rewardCategoryId?: RewardCategoryId;
  rewardCategoryConfidenceBps?: number;
  inflationBps?: number;
}

export interface RewardProjectionInput {
  from: string;
  to: string;
  budgets?: readonly RewardBudgetProjectionSource[];
  recurring?: readonly RewardRecurringProjectionSource[];
  inflationBps?: number;
}

export type RewardProjectionSourceKind = 'budget' | 'recurring';

export interface RewardProjectionItem {
  id: string;
  sourceKind: RewardProjectionSourceKind;
  sourceId: string;
  sourceLabel: string;
  date: string;
  amountMinor: number;
  currency: string;
  accountId?: number;
  eligibility: RewardSpendEligibility;
  rewardCategoryId?: RewardCategoryId;
  rewardCategoryConfidenceBps?: number;
  assumptions: readonly string[];
}

export interface RewardProjectionWarning {
  code: 'unknown-category' | 'invalid-source' | 'empty-source';
  message: string;
  sourceId?: string;
}

export interface RewardProjectionSourceTotal {
  sourceKind: RewardProjectionSourceKind;
  sourceId: string;
  sourceLabel: string;
  occurrences: number;
  totalMinor: number;
}

export interface RewardProjectionResult {
  from: string;
  to: string;
  items: readonly RewardProjectionItem[];
  totalMinor: number;
  expenseMinor: number;
  creditMinor: number;
  sourceTotals: readonly RewardProjectionSourceTotal[];
  warnings: readonly RewardProjectionWarning[];
}

const DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function utcDate(value: string): number {
  return Date.parse(`${value}T00:00:00Z`);
}

function validDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = utcDate(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function addDays(value: string, days: number): string {
  return new Date(utcDate(value) + days * DAY).toISOString().slice(0, 10);
}

function addMonths(value: string, months: number): string {
  const source = new Date(utcDate(value));
  const day = source.getUTCDate();
  const targetMonth = source.getUTCMonth() + months;
  const target = new Date(Date.UTC(source.getUTCFullYear(), targetMonth, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

function cadenceStep(value: string, cadence: Cadence): string {
  switch (cadence) {
    case 'weekly':
      return addDays(value, 7);
    case 'biweekly':
      return addDays(value, 14);
    case 'monthly':
      return addMonths(value, 1);
    case 'quarterly':
      return addMonths(value, 3);
    case 'yearly':
      return addMonths(value, 12);
  }
}

function validateBps(value: number | undefined, label: string): number {
  const bps = value ?? 0;
  if (!Number.isSafeInteger(bps) || bps < -10_000 || bps > 1_000_000)
    throw new Error(`${label} must be an integer from -10000 to 1000000 basis points`);
  return bps;
}

function inflate(amountMinor: number, inflationBps: number): number {
  if (!Number.isSafeInteger(amountMinor))
    throw new Error('Projection amounts must be safe integers');
  if (inflationBps === 0) return amountMinor;
  const sign = amountMinor < 0 ? -1 : 1;
  const absolute = Math.abs(amountMinor);
  return sign * Math.floor((absolute * (10_000 + inflationBps) + 5_000) / 10_000);
}

function monthParts(value: string): { year: number; month: number } | undefined {
  if (!/^\d{4}-\d{2}$/.test(value)) return undefined;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12 ? { year, month } : undefined;
}

function categoryState(
  rewardCategoryId: RewardCategoryId | undefined,
  confidenceBps: number | undefined,
  explicit: RewardSpendEligibility | undefined,
): { eligibility: RewardSpendEligibility; warning: boolean } {
  if (explicit === 'excluded') return { eligibility: 'excluded', warning: false };
  if (explicit === 'eligible' && rewardCategoryId && (confidenceBps ?? 0) >= 7_000)
    return { eligibility: 'eligible', warning: false };
  if (rewardCategoryId && (confidenceBps ?? 0) >= 7_000)
    return { eligibility: 'eligible', warning: false };
  return { eligibility: 'ambiguous', warning: true };
}

function sourceLabel(source: RewardBudgetProjectionSource): string {
  return (
    source.categoryName?.trim() ||
    (source.categoryId ? `Budget category ${source.categoryId}` : 'Budget')
  );
}

function buildItem(
  sourceKind: RewardProjectionSourceKind,
  sourceId: string,
  label: string,
  date: string,
  amountMinor: number,
  currency: string,
  accountId: number | undefined,
  rewardCategoryId: RewardCategoryId | undefined,
  rewardCategoryConfidenceBps: number | undefined,
  explicitEligibility: RewardSpendEligibility | undefined,
  inflationBps: number,
): { item: RewardProjectionItem; categoryWarning: boolean } {
  const category = categoryState(
    rewardCategoryId,
    rewardCategoryConfidenceBps,
    explicitEligibility,
  );
  const assumptions = [
    `source ${sourceKind}:${sourceId}`,
    ...(inflationBps === 0 ? [] : [`inflation override ${inflationBps} bps`]),
    ...(category.warning ? ['reward category is uncertain'] : []),
  ];
  return {
    item: {
      id: `projection:${sourceKind}:${sourceId}:${date}`,
      sourceKind,
      sourceId,
      sourceLabel: label,
      date,
      amountMinor: inflate(amountMinor, inflationBps),
      currency: currency || 'USD',
      ...(accountId === undefined ? {} : { accountId }),
      eligibility: category.eligibility,
      ...(rewardCategoryId ? { rewardCategoryId } : {}),
      ...(rewardCategoryConfidenceBps === undefined ? {} : { rewardCategoryConfidenceBps }),
      assumptions,
    },
    categoryWarning: category.warning,
  };
}

/** Expand selected budgets and recurring sources into deterministic future spend. */
export function projectRewardSpend(input: RewardProjectionInput): RewardProjectionResult {
  if (!validDate(input.from) || !validDate(input.to) || input.from > input.to)
    throw new Error('Projection range must contain valid ordered ISO dates');
  const globalInflationBps = validateBps(input.inflationBps, 'Projection inflation');
  const items: RewardProjectionItem[] = [];
  const warnings: RewardProjectionWarning[] = [];
  const warnOnce = new Set<string>();
  const warn = (warning: RewardProjectionWarning) => {
    const key = `${warning.code}:${warning.sourceId ?? ''}`;
    if (!warnOnce.has(key)) {
      warnOnce.add(key);
      warnings.push(warning);
    }
  };

  for (const source of input.budgets ?? []) {
    if (
      !monthParts(source.month) ||
      !Number.isSafeInteger(source.amountMinor) ||
      source.amountMinor <= 0
    ) {
      warn({
        code: 'invalid-source',
        sourceId: source.id,
        message: `Budget source ${source.id} has an invalid month or positive amount`,
      });
      continue;
    }
    const monthStart = `${source.month}-01`;
    const nextMonth = addMonths(monthStart, 1);
    const monthEnd = addDays(nextMonth, -1);
    if (monthEnd < input.from || monthStart > input.to) continue;
    const date = monthStart < input.from ? input.from : monthStart;
    const built = buildItem(
      'budget',
      source.id,
      sourceLabel(source),
      date,
      source.amountMinor,
      source.currency ?? 'USD',
      source.accountId,
      source.rewardCategoryId,
      source.rewardCategoryConfidenceBps,
      undefined,
      globalInflationBps,
    );
    items.push(built.item);
    if (built.categoryWarning)
      warn({
        code: 'unknown-category',
        sourceId: source.id,
        message: `Budget source ${source.id} has no high-confidence reward category mapping`,
      });
  }

  for (const source of input.recurring ?? []) {
    const sourceInflationBps = validateBps(
      source.inflationBps ?? globalInflationBps,
      `Inflation for ${source.id}`,
    );
    if (
      !validDate(source.nextDate) ||
      (source.endDate !== undefined && !validDate(source.endDate)) ||
      (source.endDate !== undefined && source.endDate < source.nextDate) ||
      !Number.isSafeInteger(source.amountMinor) ||
      !Number.isSafeInteger(source.intervalDays) ||
      source.intervalDays <= 0
    ) {
      warn({
        code: 'invalid-source',
        sourceId: source.id,
        message: `Recurring source ${source.id} has an invalid date, cadence, or amount`,
      });
      continue;
    }
    let date = source.nextDate;
    let guard = 0;
    while (date < input.from && guard++ < 10_000) date = cadenceStep(date, source.cadence);
    if (guard >= 10_000 || date > input.to || (source.endDate && date > source.endDate)) continue;
    let count = 0;
    while (date <= input.to && (!source.endDate || date <= source.endDate)) {
      const built = buildItem(
        'recurring',
        source.id,
        source.label,
        date,
        source.amountMinor,
        source.currency ?? 'USD',
        source.accountId,
        source.rewardCategoryId,
        source.rewardCategoryConfidenceBps,
        source.eligibility,
        sourceInflationBps,
      );
      items.push(built.item);
      count++;
      if (built.categoryWarning)
        warn({
          code: 'unknown-category',
          sourceId: source.id,
          message: `Recurring source ${source.id} has no high-confidence reward category mapping`,
        });
      const next = cadenceStep(date, source.cadence);
      if (next <= date) break;
      date = next;
    }
    if (count === 0)
      warn({
        code: 'empty-source',
        sourceId: source.id,
        message: `Recurring source ${source.id} has no occurrences in the projection range`,
      });
  }

  items.sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      left.sourceKind.localeCompare(right.sourceKind) ||
      left.sourceId.localeCompare(right.sourceId) ||
      left.id.localeCompare(right.id),
  );
  const sourceTotals = new Map<string, RewardProjectionSourceTotal>();
  for (const item of items) {
    const key = `${item.sourceKind}:${item.sourceId}`;
    const current = sourceTotals.get(key);
    if (current) {
      current.occurrences++;
      current.totalMinor += item.amountMinor;
    } else {
      sourceTotals.set(key, {
        sourceKind: item.sourceKind,
        sourceId: item.sourceId,
        sourceLabel: item.sourceLabel,
        occurrences: 1,
        totalMinor: item.amountMinor,
      });
    }
  }
  const totalMinor = items.reduce((sum, item) => sum + item.amountMinor, 0);
  return {
    from: input.from,
    to: input.to,
    items,
    totalMinor,
    expenseMinor: items
      .filter((item) => item.amountMinor > 0)
      .reduce((sum, item) => sum + item.amountMinor, 0),
    creditMinor: items
      .filter((item) => item.amountMinor < 0)
      .reduce((sum, item) => sum + Math.abs(item.amountMinor), 0),
    sourceTotals: [...sourceTotals.values()].sort(
      (left, right) =>
        left.sourceKind.localeCompare(right.sourceKind) ||
        left.sourceId.localeCompare(right.sourceId),
    ),
    warnings,
  };
}
