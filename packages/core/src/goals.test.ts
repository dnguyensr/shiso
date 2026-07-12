import { describe, expect, it } from 'vitest';
import { goalProgress } from './goals.js';

describe('goalProgress', () => {
  const savings = {
    baselineAmount: 200_000, // $2,000 saved when the goal started
    baselineDate: '2026-01-01',
    targetAmount: 1_000_000, // save up to $10,000
    targetDate: '2026-12-31' as string | null,
  };

  it('reports fractional progress along the baseline→target span', () => {
    const p = goalProgress(savings, 400_000, '2026-03-01');
    expect(p.progress).toBeCloseTo(0.25); // gained 2k of the 8k span
    expect(p.amountRemaining).toBe(600_000);
    expect(p.complete).toBe(false);
  });

  it('clamps progress when the balance dips below the baseline', () => {
    const p = goalProgress(savings, 150_000, '2026-03-01');
    expect(p.progress).toBe(0);
    expect(p.projectedDate).toBeNull(); // moving the wrong way — no projection
    expect(p.onTrack).toBeNull();
  });

  it('marks completion at or past the target', () => {
    const p = goalProgress(savings, 1_000_000, '2026-06-01');
    expect(p.complete).toBe(true);
    expect(p.progress).toBe(1);
    expect(p.amountRemaining).toBe(0);
    expect(p.monthlyNeeded).toBeNull();
    expect(p.onTrack).toBe(true);
  });

  it('handles a debt-payoff goal (negative baseline toward zero)', () => {
    const debt = { baselineAmount: -500_000, baselineDate: '2026-01-01', targetAmount: 0, targetDate: null };
    const p = goalProgress(debt, -300_000, '2026-03-01');
    expect(p.progress).toBeCloseTo(0.4); // paid off 2k of 5k
    expect(p.amountRemaining).toBe(300_000);
    expect(p.complete).toBe(false);
    expect(p.monthlyNeeded).toBeNull(); // no target date
  });

  it('computes the monthly pace needed to hit the target date', () => {
    // 2026-07-01 -> 2026-12-31 is 183 days ≈ 6.01 months; $6,000 remaining.
    const p = goalProgress(savings, 400_000, '2026-07-01');
    expect(p.monthlyNeeded).toBe(Math.ceil(600_000 / (183 / 30.44)));
  });

  it('drops monthlyNeeded once the target date has passed', () => {
    const p = goalProgress(savings, 400_000, '2027-01-15');
    expect(p.monthlyNeeded).toBeNull();
  });

  it('projects a completion date from the historical pace and flags on/off track', () => {
    // 60 days elapsed, gained $2,000 -> $6,000 remaining needs 180 more days.
    const onPace = goalProgress(savings, 400_000, '2026-03-02');
    expect(onPace.projectedDate).toBe('2026-08-29');
    expect(onPace.onTrack).toBe(true);

    // Same gain but 300 days elapsed -> projection lands past the target date.
    const behind = goalProgress(savings, 400_000, '2026-10-28');
    expect(behind.projectedDate! > '2026-12-31').toBe(true);
    expect(behind.onTrack).toBe(false);
  });

  it('withholds the projection with under a week of history', () => {
    const p = goalProgress(savings, 400_000, '2026-01-04');
    expect(p.projectedDate).toBeNull();
    expect(p.onTrack).toBeNull();
  });

  it('treats a target at or below the baseline as all-or-nothing', () => {
    const degenerate = { baselineAmount: 500_000, baselineDate: '2026-01-01', targetAmount: 500_000, targetDate: null };
    expect(goalProgress(degenerate, 400_000, '2026-02-01').progress).toBe(0);
    expect(goalProgress(degenerate, 500_000, '2026-02-01').complete).toBe(true);
  });
});
