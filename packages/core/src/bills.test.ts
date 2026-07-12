import { describe, expect, it } from 'vitest';
import { billStatus, nextDueDate } from './bills.js';

describe('nextDueDate', () => {
  it('returns the anchor itself when it has not arrived yet', () => {
    expect(nextDueDate({ anchorDate: '2026-08-01', cadence: 'monthly' }, '2026-07-10')).toBe('2026-08-01');
  });

  it('steps monthly from the anchor, keeping its day-of-month', () => {
    expect(nextDueDate({ anchorDate: '2026-01-15', cadence: 'monthly' }, '2026-07-10')).toBe('2026-07-15');
    expect(nextDueDate({ anchorDate: '2026-01-15', cadence: 'monthly' }, '2026-07-16')).toBe('2026-08-15');
  });

  it('clamps a day-31 anchor to short months without drifting', () => {
    const s = { anchorDate: '2026-01-31', cadence: 'monthly' as const };
    expect(nextDueDate(s, '2026-02-01')).toBe('2026-02-28');
    // March recovers the 31st — the schedule steps from the anchor, not the clamp.
    expect(nextDueDate(s, '2026-03-01')).toBe('2026-03-31');
  });

  it('handles weekly, quarterly, and yearly cadences', () => {
    expect(nextDueDate({ anchorDate: '2026-07-06', cadence: 'weekly' }, '2026-07-10')).toBe('2026-07-13');
    expect(nextDueDate({ anchorDate: '2026-01-01', cadence: 'quarterly' }, '2026-07-10')).toBe('2026-10-01');
    expect(nextDueDate({ anchorDate: '2025-11-20', cadence: 'yearly' }, '2026-07-10')).toBe('2026-11-20');
  });

  it("returns a one-time bill's anchor even after it has passed", () => {
    expect(nextDueDate({ anchorDate: '2026-05-01', cadence: 'once' }, '2026-07-10')).toBe('2026-05-01');
  });
});

describe('billStatus', () => {
  const monthly = { anchorDate: '2026-01-10', cadence: 'monthly' as const };

  it('shows the upcoming due date as unpaid when no payment has landed', () => {
    const s = billStatus(monthly, [], '2026-07-01');
    expect(s).toEqual({ dueDate: '2026-07-10', paid: false, paidDate: null, overdue: false });
  });

  it('marks the current due date paid when a payment lands near it', () => {
    const s = billStatus(monthly, ['2026-06-11', '2026-07-09'], '2026-07-01');
    expect(s).toEqual({ dueDate: '2026-07-10', paid: true, paidDate: '2026-07-09', overdue: false });
  });

  it('keeps a just-missed due date current and flags it overdue', () => {
    // Due the 10th, unpaid, today the 20th — still inside the half-interval grace.
    const s = billStatus(monthly, ['2026-06-09'], '2026-07-20');
    expect(s).toEqual({ dueDate: '2026-07-10', paid: false, paidDate: null, overdue: true });
  });

  it('gives up on an old unpaid due date once past the grace window', () => {
    // Due the 10th, unpaid, today the 28th (> 15 days after) — look forward instead.
    const s = billStatus(monthly, [], '2026-07-28');
    expect(s).toEqual({ dueDate: '2026-08-10', paid: false, paidDate: null, overdue: false });
  });

  it('rolls to the next due date after the current one is paid', () => {
    const s = billStatus(monthly, ['2026-07-10'], '2026-07-20');
    expect(s.dueDate).toBe('2026-08-10');
    expect(s.paid).toBe(false);
    expect(s.overdue).toBe(false);
  });

  it('does not let a payment for last month count for this month', () => {
    // June 11 payment is 29 days from the July 10 due — outside the ±15 window.
    const s = billStatus(monthly, ['2026-06-11'], '2026-07-08');
    expect(s.dueDate).toBe('2026-07-10');
    expect(s.paid).toBe(false);
  });

  it('tracks a one-time bill through unpaid, overdue, and paid', () => {
    const once = { anchorDate: '2026-07-15', cadence: 'once' as const };
    expect(billStatus(once, [], '2026-07-01')).toMatchObject({ dueDate: '2026-07-15', paid: false, overdue: false });
    expect(billStatus(once, [], '2026-07-20')).toMatchObject({ paid: false, overdue: true });
    expect(billStatus(once, ['2026-07-18'], '2026-07-20')).toMatchObject({ paid: true, paidDate: '2026-07-18', overdue: false });
  });
});
