/**
 * Bill schedules and payment status — the manual-tracking side of bills &
 * reminders (no sync). A bill is an expected charge on a cadence anchored to a
 * user-chosen due date; occurrences step from the anchor (month-based cadences
 * keep the anchor's day-of-month, clamping short months, so "the 31st" lands on
 * Feb 28). Payment detection is pure: the backend passes the dates of
 * transactions matching the bill's merchant and this module decides which due
 * date is current and whether it's covered. Unit-tested; no I/O.
 */

export type BillCadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | 'once';

export interface BillSchedule {
  /** The first (or only) due date; every occurrence steps from here. */
  anchorDate: string; // 'YYYY-MM-DD'
  cadence: BillCadence;
}

export interface BillStatus {
  /** The due date the bill is currently on: an unpaid recent one, else the next upcoming. */
  dueDate: string;
  /** Whether a matching payment covers `dueDate`. */
  paid: boolean;
  paidDate: string | null;
  /** True when `dueDate` has passed unpaid (within the grace window for its cadence). */
  overdue: boolean;
}

const DAY = 86400000;
const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / DAY);
const addDays = (d: string, n: number) => new Date(toUTC(d) + n * DAY).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, '0');

/** Add `n` months keeping the day-of-month, clamped to the target month's length. */
function addMonthsClamped(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12; // 0-based
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${pad(nm + 1)}-${pad(Math.min(d, lastDay))}`;
}

/** How many days a payment may land from a due date and still count for it —
 * half the gap to the neighboring occurrences, so windows never overlap. */
const HALF_WINDOW: Record<BillCadence, number> = {
  weekly: 3,
  biweekly: 7,
  monthly: 15,
  quarterly: 45,
  yearly: 182,
  once: 30,
};

/** The k-th occurrence (k = 0 is the anchor itself). */
function occurrence(anchor: string, cadence: BillCadence, k: number): string {
  switch (cadence) {
    case 'once':
      return anchor;
    case 'weekly':
      return addDays(anchor, 7 * k);
    case 'biweekly':
      return addDays(anchor, 14 * k);
    case 'monthly':
      return addMonthsClamped(anchor, k);
    case 'quarterly':
      return addMonthsClamped(anchor, 3 * k);
    case 'yearly':
      return addMonthsClamped(anchor, 12 * k);
  }
}

/** Smallest k whose occurrence lands on/after `from` (0 when the anchor is ahead). */
function nextIndex(anchor: string, cadence: BillCadence, from: string): number {
  if (toUTC(anchor) >= toUTC(from)) return 0;
  // Jump close with an average-length estimate, then settle by stepping.
  const approxStep = { weekly: 7, biweekly: 14, monthly: 30.44, quarterly: 91.3, yearly: 365.25, once: Infinity }[cadence];
  let k = Math.max(0, Math.floor(daysBetween(anchor, from) / approxStep) - 1);
  while (toUTC(occurrence(anchor, cadence, k)) < toUTC(from)) k++;
  return k;
}

/** First due date on/after `from` (for 'once', the anchor regardless of `from`). */
export function nextDueDate(schedule: BillSchedule, from: string): string {
  if (schedule.cadence === 'once') return schedule.anchorDate;
  return occurrence(schedule.anchorDate, schedule.cadence, nextIndex(schedule.anchorDate, schedule.cadence, from));
}

/**
 * Resolve which due date the bill is on and whether it's covered by a payment.
 * `paymentDates` are the posted dates of transactions already matched to this
 * bill (by merchant, expense side); order doesn't matter.
 */
export function billStatus(schedule: BillSchedule, paymentDates: readonly string[], today: string): BillStatus {
  const half = HALF_WINDOW[schedule.cadence];
  const paidFor = (due: string): string | null => {
    let best: string | null = null;
    for (const p of paymentDates) {
      if (Math.abs(daysBetween(due, p)) <= half && (best === null || p > best)) best = p;
    }
    return best;
  };

  if (schedule.cadence === 'once') {
    const paidDate = paidFor(schedule.anchorDate);
    return {
      dueDate: schedule.anchorDate,
      paid: paidDate !== null,
      paidDate,
      overdue: paidDate === null && schedule.anchorDate < today,
    };
  }

  // A just-passed due date stays current (and reports overdue) until half the
  // interval has gone by unpaid; after that we give up on it and look forward.
  const k = nextIndex(schedule.anchorDate, schedule.cadence, today);
  if (k > 0) {
    const prev = occurrence(schedule.anchorDate, schedule.cadence, k - 1);
    if (daysBetween(prev, today) <= half && paidFor(prev) === null) {
      return { dueDate: prev, paid: false, paidDate: null, overdue: true };
    }
  }

  const due = occurrence(schedule.anchorDate, schedule.cadence, k);
  const paidDate = paidFor(due);
  return { dueDate: due, paid: paidDate !== null, paidDate, overdue: false };
}
