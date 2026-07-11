import { describe, it, expect } from 'vitest';
import { parseAmountToMinor, formatMinor, formatMoney } from './money.js';

describe('parseAmountToMinor', () => {
  it('parses plain decimals', () => {
    expect(parseAmountToMinor('1234.56')).toBe(123456);
    expect(parseAmountToMinor('0.05')).toBe(5);
    expect(parseAmountToMinor('10')).toBe(1000);
  });

  it('handles currency symbols and thousands separators', () => {
    expect(parseAmountToMinor('$1,234.56')).toBe(123456);
    expect(parseAmountToMinor('-$1,234.56')).toBe(-123456);
  });

  it('handles parenthesized negatives', () => {
    expect(parseAmountToMinor('(1,234.56)')).toBe(-123456);
    expect(parseAmountToMinor('(0.99)')).toBe(-99);
  });

  it('supports european separators', () => {
    expect(parseAmountToMinor('1.234,56', { decimalSeparator: ',', thousandsSeparator: '.' })).toBe(123456);
  });

  it('supports zero-decimal currencies (JPY)', () => {
    expect(parseAmountToMinor('1,250', { minorUnitsPerMajor: 1 })).toBe(1250);
  });

  it('returns null on non-numeric or empty input', () => {
    expect(parseAmountToMinor('')).toBeNull();
    expect(parseAmountToMinor('   ')).toBeNull();
    expect(parseAmountToMinor('N/A')).toBeNull();
    expect(parseAmountToMinor('1.2.3')).toBeNull();
  });

  it('round-trips through formatMinor', () => {
    expect(formatMinor(123456)).toBe('1234.56');
    expect(formatMinor(-99)).toBe('-0.99');
    expect(formatMinor(1250, 1)).toBe('1250');
  });
});

describe('formatMoney', () => {
  it('formats two-decimal currencies (USD/EUR)', () => {
    expect(formatMoney(123456, 'USD', 'en-US')).toBe('$1,234.56');
    expect(formatMoney(-123456, 'USD', 'en-US')).toBe('-$1,234.56');
    expect(formatMoney(100000, 'EUR', 'en-US')).toBe('€1,000.00');
  });

  it('formats zero-decimal currencies without a fractional part (JPY)', () => {
    // 1250 minor units at 0-decimal scaling = ¥1,250.
    expect(formatMoney(1250, 'JPY', 'en-US')).toBe('¥1,250');
  });

  it('falls back to USD formatting for a malformed currency code', () => {
    expect(formatMoney(1000, 'US', 'en-US')).toBe('$10.00');
  });
});
