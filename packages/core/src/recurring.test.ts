import { describe, expect, it } from 'vitest';
import { detectRecurring, type RecurringTxn } from './recurring.js';

const t = (merchant: string, postedDate: string, amount: number): RecurringTxn => ({ merchant, postedDate, amount });

describe('detectRecurring', () => {
  it('detects a fixed monthly subscription and predicts the next date', () => {
    const series = detectRecurring([
      t('Netflix.com', '2024-01-10', -1549),
      t('Netflix.com', '2024-02-10', -1549),
      t('Netflix.com', '2024-03-10', -1549),
      t('Netflix.com', '2024-04-10', -1549),
    ]);
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({
      merchant: 'Netflix.com',
      cadence: 'monthly',
      occurrences: 4,
      typicalAmount: -1549,
      amountVaries: false,
    });
    // Last occurrence + ~30 days lands in May.
    expect(series[0]!.nextDate.startsWith('2024-05')).toBe(true);
    expect(series[0]!.priceChange).toBeUndefined();
  });

  it('detects biweekly income', () => {
    const series = detectRecurring([
      t('Acme Payroll', '2024-01-05', 250000),
      t('Acme Payroll', '2024-01-19', 250000),
      t('Acme Payroll', '2024-02-02', 250000),
      t('Acme Payroll', '2024-02-16', 250000),
    ]);
    expect(series[0]).toMatchObject({ cadence: 'biweekly', typicalAmount: 250000 });
  });

  it('flags a price change when the latest amount steps off a stable price', () => {
    const series = detectRecurring([
      t('Spotify', '2024-01-03', -999),
      t('Spotify', '2024-02-03', -999),
      t('Spotify', '2024-03-03', -999),
      t('Spotify', '2024-04-03', -1199),
    ]);
    expect(series[0]!.priceChange).toEqual({ from: -999, to: -1199 });
  });

  it('marks variable bills as amountVaries', () => {
    const series = detectRecurring([
      t('City Power', '2024-01-15', -8000),
      t('City Power', '2024-02-15', -11000),
      t('City Power', '2024-03-15', -9500),
    ]);
    expect(series[0]).toMatchObject({ cadence: 'monthly', amountVaries: true });
  });

  it('ignores irregular merchants (no dominant cadence)', () => {
    const series = detectRecurring([
      t('Safeway', '2024-01-05', -8420),
      t('Safeway', '2024-01-15', -5175),
      t('Safeway', '2024-02-06', -7340),
      t('Safeway', '2024-02-09', -2000),
    ]);
    expect(series).toHaveLength(0);
  });

  it('needs at least three occurrences', () => {
    const series = detectRecurring([t('Gym', '2024-01-01', -3000), t('Gym', '2024-02-01', -3000)]);
    expect(series).toHaveLength(0);
  });
});
