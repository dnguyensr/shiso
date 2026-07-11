import { describe, expect, it } from 'vitest';
import { resolveDateRange, monthBounds, shiftMonth, previousRange } from './dateRange.js';

// A fixed "today" mid-month in a leap year to exercise boundary math.
const TODAY = '2024-02-15';

describe('resolveDateRange', () => {
  it('all time is open-ended', () => {
    expect(resolveDateRange('all', { today: TODAY })).toEqual({});
  });

  it('this month spans first to last calendar day (leap Feb)', () => {
    expect(resolveDateRange('thisMonth', { today: TODAY })).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    });
  });

  it('this month uses 28 days for a non-leap February', () => {
    expect(resolveDateRange('thisMonth', { today: '2023-02-10' })).toEqual({
      from: '2023-02-01',
      to: '2023-02-28',
    });
  });

  it('last 30 days is inclusive of today (29 days back)', () => {
    expect(resolveDateRange('last30', { today: TODAY })).toEqual({
      from: '2024-01-17',
      to: '2024-02-15',
    });
  });

  it('last 90 days crosses a year boundary correctly', () => {
    expect(resolveDateRange('last90', { today: '2024-01-15' })).toEqual({
      from: '2023-10-18',
      to: '2024-01-15',
    });
  });

  it('year to date starts on Jan 1', () => {
    expect(resolveDateRange('ytd', { today: TODAY })).toEqual({
      from: '2024-01-01',
      to: '2024-02-15',
    });
  });

  it('last 12 months starts 11 months back at the first of the month', () => {
    expect(resolveDateRange('last12mo', { today: TODAY })).toEqual({
      from: '2023-03-01',
      to: '2024-02-29',
    });
  });

  it('custom passes through the given bounds', () => {
    expect(resolveDateRange('custom', { from: '2024-01-05', to: '2024-01-20' })).toEqual({
      from: '2024-01-05',
      to: '2024-01-20',
    });
  });

  it('custom with missing bounds yields open ends', () => {
    expect(resolveDateRange('custom', { from: '2024-01-05' })).toEqual({
      from: '2024-01-05',
      to: undefined,
    });
  });
});

describe('monthBounds', () => {
  it('spans the whole month with a leap-aware last day', () => {
    expect(monthBounds('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(monthBounds('2023-02')).toEqual({ from: '2023-02-01', to: '2023-02-28' });
    expect(monthBounds('2024-12')).toEqual({ from: '2024-12-01', to: '2024-12-31' });
  });
});

describe('shiftMonth', () => {
  it('moves within a year', () => {
    expect(shiftMonth('2024-06', 1)).toBe('2024-07');
    expect(shiftMonth('2024-06', -1)).toBe('2024-05');
  });

  it('rolls over year boundaries in both directions', () => {
    expect(shiftMonth('2024-12', 1)).toBe('2025-01');
    expect(shiftMonth('2024-01', -1)).toBe('2023-12');
    expect(shiftMonth('2024-03', -14)).toBe('2023-01');
  });
});

describe('previousRange', () => {
  it('returns the equal-length window immediately before (month vs month)', () => {
    // February 2024 is 29 days -> the 29 days ending Jan 31 (Jan 3 – Jan 31).
    expect(previousRange({ from: '2024-02-01', to: '2024-02-29' })).toEqual({
      from: '2024-01-03',
      to: '2024-01-31',
    });
  });

  it('handles a full-year window (equal length, so a leap year dips into the prior year)', () => {
    // 2024 is 366 days; the equal-length window ends Dec 31 2023 and spans 366 days.
    expect(previousRange({ from: '2024-01-01', to: '2024-12-31' })).toEqual({
      from: '2022-12-31',
      to: '2023-12-31',
    });
  });

  it('is null for an open-ended range', () => {
    expect(previousRange({})).toBeNull();
    expect(previousRange({ from: '2024-01-01' })).toBeNull();
  });
});
