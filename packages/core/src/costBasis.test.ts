import { describe, it, expect } from 'vitest';
import { computeCostBasis, investmentIncome, type InvestmentTxn } from './costBasis.js';
import { QUANTITY_SCALE } from './money.js';

/** micro-shares from a plain share count */
const sh = (n: number) => Math.round(n * QUANTITY_SCALE);

const buy = (date: string, symbol: string, shares: number, cost: number): InvestmentTxn => ({
  date,
  action: 'buy',
  symbol,
  quantity: sh(shares),
  amount: -cost,
});
const sell = (date: string, symbol: string, shares: number, proceeds: number): InvestmentTxn => ({
  date,
  action: 'sell',
  symbol,
  quantity: sh(shares),
  amount: proceeds,
});

describe('computeCostBasis — FIFO', () => {
  it('consumes oldest lots first and reports remaining holding', () => {
    const txns = [
      buy('2024-01-01', 'XYZ', 10, 50000),
      buy('2024-02-01', 'XYZ', 10, 60000),
      sell('2024-03-01', 'XYZ', 15, 105000),
    ];
    const { realized, holdings, warnings } = computeCostBasis(txns, 'fifo');
    expect(warnings).toHaveLength(0);
    expect(realized).toHaveLength(2);

    expect(realized[0]).toMatchObject({
      acquiredDate: '2024-01-01',
      quantity: sh(10),
      basis: 50000,
      proceeds: 70000,
      gain: 20000,
      term: 'short',
    });
    expect(realized[1]).toMatchObject({
      acquiredDate: '2024-02-01',
      quantity: sh(5),
      basis: 30000,
      proceeds: 35000,
      gain: 5000,
    });
    expect(holdings).toEqual([{ symbol: 'XYZ', quantity: sh(5), basis: 30000 }]);
    // Total realized gain is method-independent-ish here: proceeds - basis consumed.
    expect(realized.reduce((s, r) => s + r.gain, 0)).toBe(25000);
  });
});

describe('computeCostBasis — LIFO', () => {
  it('consumes newest lots first', () => {
    const txns = [
      buy('2024-01-01', 'XYZ', 10, 50000),
      buy('2024-02-01', 'XYZ', 10, 60000),
      sell('2024-03-01', 'XYZ', 15, 105000),
    ];
    const { realized, holdings } = computeCostBasis(txns, 'lifo');
    expect(realized[0]).toMatchObject({ acquiredDate: '2024-02-01', quantity: sh(10), basis: 60000 });
    expect(realized[1]).toMatchObject({ acquiredDate: '2024-01-01', quantity: sh(5), basis: 25000 });
    expect(holdings).toEqual([{ symbol: 'XYZ', quantity: sh(5), basis: 25000 }]);
    expect(realized.reduce((s, r) => s + r.gain, 0)).toBe(20000);
  });
});

describe('computeCostBasis — average', () => {
  it('pools basis but dates holding period FIFO', () => {
    const txns = [
      buy('2024-01-01', 'XYZ', 10, 50000),
      buy('2024-02-01', 'XYZ', 10, 60000),
      sell('2024-03-01', 'XYZ', 15, 105000),
    ];
    const { realized, holdings } = computeCostBasis(txns, 'average');
    // Pooled avg = 110000 / 20 shares = 5500/share.
    expect(realized[0]).toMatchObject({ acquiredDate: '2024-01-01', quantity: sh(10), basis: 55000 });
    expect(realized[1]).toMatchObject({ acquiredDate: '2024-02-01', quantity: sh(5), basis: 27500 });
    expect(holdings).toEqual([{ symbol: 'XYZ', quantity: sh(5), basis: 27500 }]);
    expect(realized.reduce((s, r) => s + r.gain, 0)).toBe(22500);
  });
});

describe('computeCostBasis — holding term and losses', () => {
  it('marks a >1yr hold long-term and reports losses as negative gain', () => {
    const long = computeCostBasis([buy('2023-01-01', 'A', 10, 10000), sell('2024-06-01', 'A', 10, 12000)], 'fifo');
    expect(long.realized[0]).toMatchObject({ term: 'long', gain: 2000 });

    const short = computeCostBasis([buy('2024-01-01', 'B', 10, 10000), sell('2024-06-01', 'B', 10, 9000)], 'fifo');
    expect(short.realized[0]).toMatchObject({ term: 'short', gain: -1000 });
  });
});

describe('computeCostBasis — edge cases', () => {
  it('handles overselling with an unknown-basis slice and a warning', () => {
    const { realized, holdings, warnings } = computeCostBasis(
      [buy('2024-01-01', 'X', 5, 25000), sell('2024-02-01', 'X', 10, 60000)],
      'fifo',
    );
    expect(realized).toHaveLength(2);
    expect(realized[0]).toMatchObject({ basis: 25000, basisKnown: true, quantity: sh(5) });
    expect(realized[1]).toMatchObject({ basis: 0, basisKnown: false, quantity: sh(5), acquiredDate: '2024-02-01' });
    expect(holdings).toHaveLength(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/more shares than held/);
  });

  it('treats reinvested dividends as lot-opening buys, including fractional shares', () => {
    const { holdings, realized } = computeCostBasis(
      [
        buy('2024-01-01', 'F', 10, 50000),
        { date: '2024-02-01', action: 'reinvest', symbol: 'F', quantity: sh(0.5), amount: -2500 },
      ],
      'fifo',
    );
    expect(realized).toHaveLength(0);
    expect(holdings).toEqual([{ symbol: 'F', quantity: sh(10.5), basis: 52500 }]);
  });

  it('flags (but does not apply) share-carrying transfers/splits', () => {
    const { holdings, realized, warnings } = computeCostBasis(
      [{ date: '2024-01-01', action: 'transfer', symbol: 'T', quantity: sh(5), amount: 0 }],
      'fifo',
    );
    expect(realized).toHaveLength(0);
    expect(holdings).toHaveLength(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/not applied to lots/);
  });

  it('processes each security independently', () => {
    const { realized, holdings } = computeCostBasis(
      [buy('2024-01-01', 'A', 10, 10000), buy('2024-01-01', 'B', 10, 20000), sell('2024-02-01', 'A', 10, 15000)],
      'fifo',
    );
    expect(realized.map((r) => r.symbol)).toEqual(['A']);
    expect(holdings).toEqual([{ symbol: 'B', quantity: sh(10), basis: 20000 }]);
  });

  it('ignores rows without a symbol', () => {
    const { holdings } = computeCostBasis(
      [{ date: '2024-01-01', action: 'dividend', symbol: '', quantity: null, amount: 1234 }],
      'fifo',
    );
    expect(holdings).toHaveLength(0);
  });

  it('sorts opens before sells on the same day', () => {
    // Same-day buy then sell should net out without an oversell warning.
    const { realized, holdings, warnings } = computeCostBasis(
      [sell('2024-01-01', 'S', 10, 12000), buy('2024-01-01', 'S', 10, 10000)],
      'fifo',
    );
    expect(warnings).toHaveLength(0);
    expect(realized[0]).toMatchObject({ basis: 10000, gain: 2000, basisKnown: true });
    expect(holdings).toHaveLength(0);
  });
});

describe('investmentIncome', () => {
  it('sums dividends, interest, and fees by action', () => {
    const income = investmentIncome([
      { date: '2024-01-01', action: 'dividend', symbol: 'A', quantity: null, amount: 1234 },
      { date: '2024-01-02', action: 'interest', symbol: '', quantity: null, amount: 50 },
      { date: '2024-01-03', action: 'fee', symbol: '', quantity: null, amount: -300 },
      buy('2024-01-04', 'A', 10, 50000),
    ]);
    expect(income).toEqual({ dividends: 1234, interest: 50, fees: 300 });
  });
});
