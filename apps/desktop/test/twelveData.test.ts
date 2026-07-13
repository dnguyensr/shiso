import { describe, it, expect } from 'vitest';
import { parseQuoteEntry, parseQuotesResponse } from '../src/main/prices/twelveData.js';

describe('Twelve Data response parsing', () => {
  it('parses a single-symbol (flat) response into minor units', () => {
    const body = { symbol: 'AAPL', name: 'Apple', close: '187.45', datetime: '2024-04-01' };
    const quotes = parseQuotesResponse(['AAPL'], body);
    expect(quotes.get('AAPL')).toEqual({ symbol: 'AAPL', price: 18745, asOf: '2024-04-01' });
  });

  it('parses a multi-symbol (keyed) response', () => {
    const body = {
      AAPL: { symbol: 'AAPL', close: '187.45', datetime: '2024-04-01' },
      MSFT: { symbol: 'MSFT', close: '420.00', datetime: '2024-04-01' },
    };
    const quotes = parseQuotesResponse(['AAPL', 'MSFT'], body);
    expect(quotes.get('AAPL')?.price).toBe(18745);
    expect(quotes.get('MSFT')?.price).toBe(42000);
  });

  it('maps unresolved / error entries to null', () => {
    expect(parseQuoteEntry('NOPE', { code: 400, status: 'error', message: 'symbol not found' })).toBeNull();
    expect(parseQuoteEntry('NOPE', undefined)).toBeNull();
    expect(parseQuoteEntry('NOPE', { close: 'not-a-number' })).toBeNull();
    // A single-symbol error response yields a null entry for that symbol.
    expect(parseQuotesResponse(['NOPE'], { code: 404, status: 'error' }).get('NOPE')).toBeNull();
  });

  it('falls back to the price field and a unix timestamp when datetime is absent', () => {
    const q = parseQuoteEntry('X', { price: '10', timestamp: 1711999999 });
    expect(q?.price).toBe(1000);
    expect(q?.asOf).toBe(new Date(1711999999 * 1000).toISOString());
  });
});
