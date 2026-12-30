/**
 * Alerts derive the "things worth your attention right now" from signals Shiso
 * already computes elsewhere — bill due/overdue status, budget over-spend, goal
 * pace, account balances — and turns them into a single ranked feed. This module
 * owns only the *policy*: which signals cross a threshold, how severe they are,
 * and the order they surface in. It is pure and unit-tested; the backend gathers
 * the inputs from the ledger and the renderer formats each alert for display
 * (so no currency/locale formatting leaks in here). No I/O.
 */

import type { RewardCapUsage, RewardSelectionRequirement } from './rewards/types.js';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface AlertDismissal {
  alertId: string;
  dismissedAt: string;
}

export interface AlertPreferences {
  rewardElectionDueDays: number;
  rewardCapNearFraction: number;
}

export type AlertKind =
  | 'bill-overdue'
  | 'bill-due-soon'
  | 'budget-over'
  | 'budget-near'
  | 'goal-off-track'
  | 'low-balance'
  | 'balance-drift'
  | 'reward-election-due'
  | 'reward-selection-missing'
  | 'reward-cap-near'
  | 'reward-cap-reached';

/**
 * One actionable notice. `amount`'s meaning depends on `kind` (documented per
 * rule below) and is always minor units; `date`/`days` are the relevant due /
 * target date and its distance from today (negative = past).
 */
export interface Alert {
  /** Stable across recomputes for the same underlying thing, e.g. 'bill-overdue:12'.
   * Used as a React key and to remember which alerts have already been notified. */
  id: string;
  kind: AlertKind;
  severity: AlertSeverity;
  /** Name of the entity the alert is about (bill / category / goal / account). */
  title: string;
  amount: number;
  date: string | null;
  days: number | null;
  /** Why this alert fired; kept structured so the UI can explain the input boundary. */
  reason?: string;
  /** Date through which local evidence was evaluated, when applicable. */
  evidenceDate?: string | null;
}

export interface AlertBillInput {
  id: number;
  name: string;
  /** Positive expected charge (0 when unknown). */
  amount: number;
  dueDate: string;
  overdue: boolean;
  /** true = covered, false = due/unpaid, null = no merchant so can't tell. */
  paid: boolean | null;
}

export interface AlertBudgetInput {
  categoryId: number;
  categoryName: string;
  /** Effective target for the month (positive minor units). */
  budget: number;
  /** Spend so far this month (positive minor units). */
  actual: number;
  over: boolean;
}

export interface AlertGoalInput {
  id: number;
  name: string;
  targetDate: string | null;
  amountRemaining: number;
  onTrack: boolean | null;
  complete: boolean;
  archived: boolean;
}

export interface AlertAccountInput {
  id: number;
  name: string;
  type: string;
  /** Current balance, signed minor units. */
  balance: number;
}

/**
 * The most recent balance assertion for an account — what an authority said the
 * balance was, versus what the ledger computed. Only unresolved, non-zero gaps
 * become alerts.
 */
export interface AlertBalanceDriftInput {
  accountId: number;
  accountName: string;
  asOfDate: string;
  /** `asserted - computed`; positive means the ledger is short. */
  delta: number;
  /** True once an adjustment transaction closed the gap. */
  resolved: boolean;
}

export interface AlertRewardElectionInput {
  id: number;
  key: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export type AlertRewardSelectionInput = RewardSelectionRequirement;

export interface AlertRewardCapInput extends RewardCapUsage {
  accountId: number;
  accountName: string;
  productId: string;
  productVersionId: string;
  productName: string;
  /** False means the evaluator could not establish a complete cap state. */
  complete: boolean;
  /** Last local transaction date included in the cap calculation. */
  evidenceDate: string;
}

export interface AlertInputs {
  bills: AlertBillInput[];
  budgets: AlertBudgetInput[];
  goals: AlertGoalInput[];
  accounts: AlertAccountInput[];
  balanceDrift?: AlertBalanceDriftInput[];
  rewardElections?: AlertRewardElectionInput[];
  rewardSelections?: AlertRewardSelectionInput[];
  rewardCaps?: AlertRewardCapInput[];
}

export interface AlertOptions {
  today: string; // 'YYYY-MM-DD'
  /** An unpaid bill this many days out (or fewer) is a warning. Default 7. */
  billDueSoonDays?: number;
  /** A budget consumed to at least this fraction (but not yet over) is an info alert. Default 0.9. */
  budgetNearFraction?: number;
  /** A spendable account strictly below this balance warns. Default 0. */
  lowBalanceThreshold?: number;
  /** A reward-category election starting or ending within this window warns. Default 14. */
  rewardElectionDueDays?: number;
  /** A cap consumed to at least this fraction (but not yet reached) is an info alert. */
  rewardCapNearFraction?: number;
}

/** Account types where a negative balance is normal (you owe), so it never warns. */
const NO_LOW_BALANCE = new Set(['credit_card', 'loan']);

const SEVERITY_RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

const DAY = 86400000;
const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / DAY);

/**
 * Build the ranked alert feed. Deterministic: same inputs → same order (severity,
 * then soonest/most-overdue date, dateless last, then name).
 */
export function buildAlerts(inputs: AlertInputs, options: AlertOptions): Alert[] {
  const { today } = options;
  const dueSoonDays = options.billDueSoonDays ?? 7;
  const nearFraction = options.budgetNearFraction ?? 0.9;
  const lowBalance = options.lowBalanceThreshold ?? 0;
  const rewardElectionDueDays = options.rewardElectionDueDays ?? 14;
  const rewardCapNearFraction = options.rewardCapNearFraction ?? 0.9;

  const alerts: Alert[] = [];

  for (const b of inputs.bills) {
    const days = daysBetween(today, b.dueDate);
    if (b.overdue) {
      // amount = the expected charge that's now late.
      alerts.push({
        id: `bill-overdue:${b.id}`,
        kind: 'bill-overdue',
        severity: 'critical',
        title: b.name,
        amount: b.amount,
        date: b.dueDate,
        days,
      });
    } else if (b.paid !== true && days >= 0 && days <= dueSoonDays) {
      // Not yet due but close and not covered (paid false or unknown).
      alerts.push({
        id: `bill-due-soon:${b.id}`,
        kind: 'bill-due-soon',
        severity: 'warning',
        title: b.name,
        amount: b.amount,
        date: b.dueDate,
        days,
      });
    }
  }

  for (const g of inputs.budgets) {
    if (g.over) {
      // amount = how far over (positive).
      alerts.push({
        id: `budget-over:${g.categoryId}`,
        kind: 'budget-over',
        severity: 'warning',
        title: g.categoryName,
        amount: g.actual - g.budget,
        date: null,
        days: null,
      });
    } else if (g.budget > 0 && g.actual / g.budget >= nearFraction) {
      // amount = remaining before the cap (positive).
      alerts.push({
        id: `budget-near:${g.categoryId}`,
        kind: 'budget-near',
        severity: 'info',
        title: g.categoryName,
        amount: g.budget - g.actual,
        date: null,
        days: null,
      });
    }
  }

  for (const g of inputs.goals) {
    if (!g.archived && !g.complete && g.onTrack === false) {
      // amount = still needed to hit the target.
      alerts.push({
        id: `goal-off-track:${g.id}`,
        kind: 'goal-off-track',
        severity: 'warning',
        title: g.name,
        amount: g.amountRemaining,
        date: g.targetDate,
        days: g.targetDate ? daysBetween(today, g.targetDate) : null,
      });
    }
  }

  for (const a of inputs.accounts) {
    if (!NO_LOW_BALANCE.has(a.type) && a.balance < lowBalance) {
      // amount = the (negative) balance itself.
      alerts.push({
        id: `low-balance:${a.id}`,
        kind: 'low-balance',
        severity: 'warning',
        title: a.name,
        amount: a.balance,
        date: null,
        days: null,
      });
    }
  }

  for (const drift of inputs.balanceDrift ?? []) {
    if (drift.resolved || drift.delta === 0) continue;
    // amount = the gap; positive means the ledger is short of reality.
    alerts.push({
      id: `balance-drift:${drift.accountId}:${drift.asOfDate}`,
      kind: 'balance-drift',
      severity: 'warning',
      title: drift.accountName,
      amount: drift.delta,
      date: drift.asOfDate,
      days: daysBetween(today, drift.asOfDate),
      reason:
        'The most recent balance record for this account disagrees with the ledger; review the imported history or reconcile the account.',
      evidenceDate: drift.asOfDate,
    });
  }

  for (const election of inputs.rewardElections ?? []) {
    const startsIn = daysBetween(today, election.effectiveFrom);
    if (startsIn >= 0 && startsIn <= rewardElectionDueDays) {
      alerts.push({
        id: `reward-election-start:${election.id}`,
        kind: 'reward-election-due',
        severity: 'warning',
        title: `Activate reward categories (${election.key})`,
        amount: 0,
        date: election.effectiveFrom,
        days: startsIn,
        reason: 'Review the saved reward-category election before it becomes active.',
        evidenceDate: election.effectiveFrom,
      });
    } else if (election.effectiveFrom <= today && election.effectiveTo) {
      const expiresIn = daysBetween(today, election.effectiveTo);
      if (expiresIn >= 0 && expiresIn <= rewardElectionDueDays) {
        alerts.push({
          id: `reward-election-expiry:${election.id}`,
          kind: 'reward-election-due',
          severity: 'warning',
          title: `Renew reward categories (${election.key})`,
          amount: 0,
          date: election.effectiveTo,
          days: expiresIn,
          reason: 'Review the saved reward-category election before its active period ends.',
          evidenceDate: election.effectiveTo,
        });
      }
    }
  }

  const surfacedSelections = new Set<string>();
  for (const selection of inputs.rewardSelections ?? []) {
    const startsIn = daysBetween(today, selection.effectiveFrom);
    const hasSelection = selection.selectedCategoryIds !== undefined;
    const missingNow = selection.status === 'missing' && !hasSelection;
    const missingSoon =
      selection.status === 'upcoming' &&
      !hasSelection &&
      startsIn >= 0 &&
      startsIn <= selection.activationWindowDays;
    if (!missingNow && !missingSoon) continue;
    const id = `reward-selection-missing:${selection.productId}:${selection.productVersionId}:${selection.workflowId}:${selection.effectiveFrom}`;
    if (surfacedSelections.has(id)) continue;
    surfacedSelections.add(id);
    alerts.push({
      id,
      kind: 'reward-selection-missing',
      severity: 'warning',
      title: `${selection.productName}: ${selection.workflowLabel}`,
      amount: 0,
      date: selection.effectiveFrom,
      days: startsIn,
      reason:
        'The evaluator has no saved category choice for this upcoming reward period; review the election input.',
      evidenceDate: selection.effectiveFrom,
    });
  }

  const capCandidates = new Map<string, AlertRewardCapInput>();
  for (const cap of inputs.rewardCaps ?? []) {
    if (!cap.complete || !Number.isSafeInteger(cap.limitMinor) || cap.limitMinor <= 0) continue;
    if (!Number.isSafeInteger(cap.usedMinor) || cap.usedMinor < 0) continue;
    const key = `${cap.accountId}:${cap.poolId}:${cap.periodKey}`;
    const existing = capCandidates.get(key);
    if (!existing || cap.remainingMinor < existing.remainingMinor) capCandidates.set(key, cap);
  }
  for (const cap of capCandidates.values()) {
    const reached = cap.usedMinor >= cap.limitMinor;
    const near = cap.usedMinor / cap.limitMinor >= rewardCapNearFraction;
    if (!reached && !near) continue;
    const kind: AlertKind = reached ? 'reward-cap-reached' : 'reward-cap-near';
    alerts.push({
      id: `${kind}:${cap.accountId}:${cap.poolId}:${cap.periodKey}`,
      kind,
      severity: reached ? 'warning' : 'info',
      title: `${cap.accountName}: ${cap.productName} reward cap`,
      amount: reached ? 0 : cap.remainingMinor,
      date: cap.evidenceDate,
      days: null,
      reason: reached
        ? `The evaluator recorded ${cap.usedMinor} of ${cap.limitMinor} minor units for ${cap.periodKey}; review the cap and eligible-spend inputs.`
        : `The evaluator recorded ${cap.usedMinor} of ${cap.limitMinor} minor units for ${cap.periodKey}; review cap and eligible-spend inputs before the remaining ${cap.remainingMinor} minor units are used.`,
      evidenceDate: cap.evidenceDate,
    });
  }

  return alerts.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      (a.date ?? '9999-99-99').localeCompare(b.date ?? '9999-99-99') ||
      a.title.localeCompare(b.title),
  );
}
