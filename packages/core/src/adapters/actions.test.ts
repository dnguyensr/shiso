import { describe, it, expect } from 'vitest';
import { resolveAction } from './actions.js';

describe('resolveAction', () => {
  it('classifies common Fidelity action strings', () => {
    expect(resolveAction('YOU BOUGHT')).toBe('buy');
    expect(resolveAction('YOU SOLD')).toBe('sell');
    expect(resolveAction('DIVIDEND RECEIVED')).toBe('dividend');
    expect(resolveAction('REINVESTMENT')).toBe('reinvest');
    expect(resolveAction('INTEREST EARNED')).toBe('interest');
    expect(resolveAction('DIRECT DEPOSIT')).toBe('transfer');
  });

  it('classifies common Schwab action strings', () => {
    expect(resolveAction('Buy')).toBe('buy');
    expect(resolveAction('Sell')).toBe('sell');
    expect(resolveAction('Cash Dividend')).toBe('dividend');
    expect(resolveAction('Bank Interest')).toBe('interest');
    expect(resolveAction('MoneyLink Transfer')).toBe('transfer');
    expect(resolveAction('Journal')).toBe('transfer');
  });

  it('prefers reinvest over dividend for reinvested dividends (order matters)', () => {
    expect(resolveAction('Reinvest Dividend')).toBe('reinvest');
    expect(resolveAction('Reinvest Shares')).toBe('reinvest');
  });

  it('classifies splits before the buy/sell verbs', () => {
    expect(resolveAction('Stock Split')).toBe('split');
  });

  it('is case-insensitive and trims', () => {
    expect(resolveAction('  you bought  ')).toBe('buy');
  });

  it('falls back to other for empty/unknown actions', () => {
    expect(resolveAction('')).toBe('other');
    expect(resolveAction(undefined)).toBe('other');
    expect(resolveAction('SOME UNKNOWN CORPORATE ACTION')).toBe('other');
  });

  it('honors adapter overrides ahead of the default rules', () => {
    // Without an override, "Buy to Cover" would classify as buy; override it.
    expect(resolveAction('Buy to Cover', [{ contains: 'to cover', action: 'other' }])).toBe('other');
    // Override matching is also case-insensitive.
    expect(resolveAction('SPECIAL DISTRIBUTION', [{ contains: 'special', action: 'dividend' }])).toBe('dividend');
  });
});
