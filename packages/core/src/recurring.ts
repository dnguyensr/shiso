/**
 * Detect recurring transactions (subscriptions, bills, paychecks) from local
 * history alone — no sync. Group by merchant, look for a regular cadence in the
 * day-gaps between occurrences, and report the typical amount plus a predicted
 * next date. Pure and unit-tested; the backend feeds it non-transfer rows that
 * carry a derived merchant. Both spending and income recur (a paycheck is as
 * recurring as Netflix), so nothing here is sign-restricted.
 */

export interface RecurringTxn {
  merchant: string;
  postedDate: string; // 'YYYY-MM-DD'
  amount: number; // signed minor units
}

export type Cadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

export interface RecurringSeries {
  merchant: string;
  cadence: Cadence;
  intervalDays: number; // median gap between occurrences
  occurrences: number;
  typicalAmount: number; // median amount (signed minor units)
  amountVaries: boolean; // true for variable bills (utilities), false for fixed subscriptions
  lastDate: string; // most recent occurrence
  nextDate: string; // predicted next occurrence
  lastAmount: number; // most recent amount
  /** Set when the latest amount stepped away from a previously stable price. */
  priceChange?: { from: number; to: number };
}

/** Accepted day-gap window for each cadence, widest-apart last. */
const CADENCES: { name: Cadence; min: number; max: number }[] = [
  { name: 'weekly', min: 5, max: 9 },
  { name: 'biweekly', min: 12, max: 16 },
  { name: 'monthly', min: 26, max: 35 },
  { name: 'quarterly', min: 84, max: 98 },
  { name: 'yearly', min: 350, max: 380 },
];

const DAY = 86400000;
const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / DAY);
const addDays = (d: string, n: number) => new Date(toUTC(d) + n * DAY).toISOString().slice(0, 10);

function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** True when a set of (absolute) amounts is within 5% spread — i.e. a fixed price. */
function isStable(absAmounts: number[]): boolean {
  const max = Math.max(...absAmounts);
  const min = Math.min(...absAmounts);
  return max === 0 || max - min <= max * 0.05;
}

export function detectRecurring(
  txns: readonly RecurringTxn[],
  opts: { minOccurrences?: number } = {},
): RecurringSeries[] {
  const minOccurrences = opts.minOccurrences ?? 3;

  const byMerchant = new Map<string, RecurringTxn[]>();
  for (const t of txns) {
    if (!t.merchant) continue;
    const arr = byMerchant.get(t.merchant);
    if (arr) arr.push(t);
    else byMerchant.set(t.merchant, [t]);
  }

  const out: RecurringSeries[] = [];
  for (const [merchant, group] of byMerchant) {
    if (group.length < minOccurrences) continue;
    const sorted = [...group].sort((a, b) => a.postedDate.localeCompare(b.postedDate));

    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) gaps.push(daysBetween(sorted[i - 1]!.postedDate, sorted[i]!.postedDate));

    const med = median(gaps);
    const cadence = CADENCES.find((c) => med >= c.min && med <= c.max);
    if (!cadence) continue;
    // Require the cadence to be dominant, not a coincidence of noisy gaps.
    const inBucket = gaps.filter((g) => g >= cadence.min && g <= cadence.max).length;
    if (inBucket / gaps.length < 0.6) continue;

    const amounts = sorted.map((t) => t.amount);
    const absAmounts = amounts.map(Math.abs);
    const last = sorted[sorted.length - 1]!;

    let priceChange: { from: number; to: number } | undefined;
    const earlier = amounts.slice(0, -1);
    if (earlier.length >= 2 && isStable(earlier.map(Math.abs))) {
      const earlierMed = median(earlier);
      if (Math.abs(Math.abs(last.amount) - Math.abs(earlierMed)) > Math.abs(earlierMed) * 0.05) {
        priceChange = { from: earlierMed, to: last.amount };
      }
    }

    out.push({
      merchant,
      cadence: cadence.name,
      intervalDays: Math.round(med),
      occurrences: sorted.length,
      typicalAmount: median(amounts),
      amountVaries: !isStable(absAmounts),
      lastDate: last.postedDate,
      nextDate: addDays(last.postedDate, Math.round(med)),
      lastAmount: last.amount,
      priceChange,
    });
  }

  // Soonest predicted occurrence first — the "upcoming" ordering.
  return out.sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}
