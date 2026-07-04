import { describe, it, expect } from 'vitest';
import { parseDate } from './dates.js';

describe('parseDate', () => {
  it('parses US slash dates', () => {
    expect(parseDate('03/09/2024', 'MM/DD/YYYY')).toBe('2024-03-09');
    expect(parseDate('3/9/2024', 'M/D/YYYY')).toBe('2024-03-09');
  });

  it('parses ISO dates', () => {
    expect(parseDate('2024-03-09', 'YYYY-MM-DD')).toBe('2024-03-09');
  });

  it('parses day-month-year and month names', () => {
    expect(parseDate('09/03/2024', 'DD/MM/YYYY')).toBe('2024-03-09');
    expect(parseDate('09-Mar-2024', 'DD-MMM-YYYY')).toBe('2024-03-09');
    expect(parseDate('09-March-2024', 'DD-MMMM-YYYY')).toBe('2024-03-09');
  });

  it('parses two-digit years', () => {
    expect(parseDate('03/09/24', 'MM/DD/YY')).toBe('2024-03-09');
  });

  it('rejects invalid calendar dates and mismatches', () => {
    expect(parseDate('02/30/2024', 'MM/DD/YYYY')).toBeNull();
    expect(parseDate('not a date', 'MM/DD/YYYY')).toBeNull();
    expect(parseDate('2024/03/09', 'MM/DD/YYYY')).toBeNull();
  });
});
