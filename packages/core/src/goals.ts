/**
 * Goal progress math for savings and debt-payoff goals. A goal tracks the
 * combined balance of its linked accounts from a fixed baseline (captured when
 * the goal was created) toward a target balance. Both kinds share one number
 * line: a savings goal climbs from a positive-ish baseline to a higher target,
 * a debt goal climbs from a negative baseline toward zero — so the same
 * formulas cover both and `kind` only changes presentation. Pure and
 * unit-tested; the backend supplies the current balance from the ledger.
 */

export type GoalKind = 'savings' | 'debt';

export interface GoalSpec {
  /** Combined linked-account balance when the goal started (signed minor units). */
  baselineAmount: number;
  baselineDate: string; // 'YYYY-MM-DD'
  /** Balance to reach — above the baseline for both kinds (a debt goal usually targets 0). */
  targetAmount: number;
  targetDate: string | null;
}

export interface GoalProgress {
  currentAmount: number;
  /** Fraction of the baseline→target span covered, clamped to [0, 1]. */
  progress: number;
  /** target − current, floored at 0. */
  amountRemaining: number;
  complete: boolean;
  /** Per-month pace needed from today to hit `targetDate`; null when complete,
   * dateless, or the target date has already passed. */
  monthlyNeeded: number | null;
  /** Completion date extrapolated from the average pace since the baseline;
   * null when complete, moving the wrong way, or under a week of history. */
  projectedDate: string | null;
  /** Whether the projection lands on or before the target date; null when
   * either date is unavailable (always true once complete). */
  onTrack: boolean | null;
}

const DAY = 86400000;
const AVG_MONTH_DAYS = 30.44;
const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / DAY);
const addDays = (d: string, n: number) => new Date(toUTC(d) + n * DAY).toISOString().slice(0, 10);

export function goalProgress(spec: GoalSpec, currentAmount: number, today: string): GoalProgress {
  const span = spec.targetAmount - spec.baselineAmount;
  const complete = currentAmount >= spec.targetAmount;
  const amountRemaining = Math.max(0, spec.targetAmount - currentAmount);
  // A degenerate span (target at/below baseline) is either done or not started.
  const progress = complete
    ? 1
    : span <= 0
      ? 0
      : Math.min(1, Math.max(0, (currentAmount - spec.baselineAmount) / span));

  let monthlyNeeded: number | null = null;
  if (!complete && spec.targetDate) {
    const daysLeft = daysBetween(today, spec.targetDate);
    if (daysLeft > 0) monthlyNeeded = Math.ceil(amountRemaining / (daysLeft / AVG_MONTH_DAYS));
  }

  let projectedDate: string | null = null;
  if (!complete) {
    const elapsed = daysBetween(spec.baselineDate, today);
    const gained = currentAmount - spec.baselineAmount;
    if (elapsed >= 7 && gained > 0) {
      projectedDate = addDays(today, Math.ceil(amountRemaining / (gained / elapsed)));
    }
  }

  const onTrack = complete
    ? true
    : spec.targetDate && projectedDate
      ? projectedDate <= spec.targetDate
      : null;

  return { currentAmount, progress, amountRemaining, complete, monthlyNeeded, projectedDate, onTrack };
}
