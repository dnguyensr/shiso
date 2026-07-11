/**
 * Date-range presets for the dashboard filter bar. Pure and dependency-free:
 * every preset resolves to a concrete `{ from, to }` (inclusive ISO dates) that
 * flows straight into the `AnalyticsFilter` the backend already understands.
 * Month/year boundaries are the correctness-sensitive part, so this lives in
 * core with unit tests rather than in a React component. All math is in UTC to
 * avoid the local-timezone off-by-one at month edges.
 */

import type { DateRange } from './analytics/analytics.js';

export type DateRangePreset =
  | 'all'
  | 'thisMonth'
  | 'last30'
  | 'last90'
  | 'ytd'
  | 'last12mo'
  | 'custom';

export const DATE_RANGE_PRESETS: { value: DateRangePreset; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'last90', label: 'Last 90 days' },
  { value: 'ytd', label: 'Year to date' },
  { value: 'last12mo', label: 'Last 12 months' },
  { value: 'custom', label: 'Custom…' },
];

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** UTC date at midnight for the given Y/M/D (month is 1-based). */
function utc(year: number, month1: number, day: number): Date {
  return new Date(Date.UTC(year, month1 - 1, day));
}

/** Last calendar day of the given (1-based) month, honoring leap years. */
function endOfMonth(year: number, month1: number): Date {
  // Day 0 of the next month is the last day of this month.
  return new Date(Date.UTC(year, month1, 0));
}

/** The current month as 'YYYY-MM' in UTC. */
export function currentMonth(today = new Date()): string {
  return today.toISOString().slice(0, 7);
}

/** Shift a 'YYYY-MM' month by `delta` months (negative = back), handling year rollover. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map((n) => Number.parseInt(n, 10)) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Inclusive `{ from, to }` bounds for a single 'YYYY-MM' month, with `to` on the
 * real last calendar day (28–31). Shared by month-scoped views (drill-down,
 * budgets) so month-edge math lives in exactly one tested place.
 */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map((n) => Number.parseInt(n, 10)) as [number, number];
  return { from: iso(utc(y, m, 1)), to: iso(endOfMonth(y, m)) };
}

/**
 * The equal-length window immediately before `range`, for period-over-period
 * comparison (this month vs last, this year vs last, etc.). Returns null when the
 * range is open-ended (no meaningful "previous" for "all time"). Inclusive dates,
 * UTC math.
 */
export function previousRange(range: DateRange): { from: string; to: string } | null {
  if (!range.from || !range.to) return null;
  const DAY = 86400000;
  const from = Date.parse(`${range.from}T00:00:00Z`);
  const to = Date.parse(`${range.to}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return null;
  const lengthDays = Math.round((to - from) / DAY) + 1; // inclusive
  const prevTo = from - DAY;
  const prevFrom = prevTo - (lengthDays - 1) * DAY;
  return { from: iso(new Date(prevFrom)), to: iso(new Date(prevTo)) };
}

/**
 * Resolve a preset to a concrete inclusive date range. `today` (ISO
 * 'YYYY-MM-DD') is injected for testability and defaults to the real today.
 * For `custom`, the caller's `from`/`to` are passed through unchanged.
 */
export function resolveDateRange(
  preset: DateRangePreset,
  opts: { today?: string; from?: string; to?: string } = {},
): DateRange {
  if (preset === 'custom') {
    return { from: opts.from, to: opts.to };
  }
  if (preset === 'all') {
    return {};
  }

  const todayIso = opts.today ?? iso(new Date());
  const [y, m, d] = todayIso.split('-').map((n) => Number.parseInt(n, 10)) as [number, number, number];
  const today = utc(y, m, d);
  const to = todayIso;

  switch (preset) {
    case 'thisMonth':
      return { from: iso(utc(y, m, 1)), to: iso(endOfMonth(y, m)) };
    case 'last30': {
      const from = new Date(today);
      from.setUTCDate(from.getUTCDate() - 29); // inclusive of today = 30 days
      return { from: iso(from), to };
    }
    case 'last90': {
      const from = new Date(today);
      from.setUTCDate(from.getUTCDate() - 89);
      return { from: iso(from), to };
    }
    case 'ytd':
      return { from: iso(utc(y, 1, 1)), to };
    case 'last12mo': {
      // First day of the month, 11 months back → through the end of this month.
      const from = new Date(Date.UTC(y, m - 1 - 11, 1));
      return { from: iso(from), to: iso(endOfMonth(y, m)) };
    }
  }
}
