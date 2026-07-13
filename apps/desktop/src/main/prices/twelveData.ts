import type { PriceProvider, Quote } from './types.js';

/**
 * Twelve Data price provider. Uses the batch `/quote` endpoint (~120 symbols per
 * call, 800 calls/day on the free tier), so a whole portfolio refreshes in one or
 * two calls. Free equity data is ~15-min delayed, which is fine for Shiso's
 * end-of-day / on-demand model. Docs: https://twelvedata.com/docs#quote
 */
const BASE_URL = 'https://api.twelvedata.com/quote';
const BATCH_SIZE = 100;

/** Parse one symbol's quote object from a Twelve Data response into a Quote, or
 * null when the entry is an error / missing / has no usable price. Exported for
 * unit testing without the network. */
export function parseQuoteEntry(symbol: string, entry: unknown): Quote | null {
  if (!entry || typeof entry !== 'object') return null;
  const obj = entry as Record<string, unknown>;
  // Twelve Data flags per-symbol failures with status/code rather than HTTP errors.
  if (obj['status'] === 'error' || obj['code'] != null) return null;
  const closeRaw = obj['close'] ?? obj['price'];
  const close = typeof closeRaw === 'string' ? Number.parseFloat(closeRaw) : Number(closeRaw);
  if (!Number.isFinite(close)) return null;
  const price = Math.round(close * 100);
  const datetime = typeof obj['datetime'] === 'string' ? (obj['datetime'] as string) : undefined;
  const ts = obj['timestamp'];
  const asOf = datetime ?? (typeof ts === 'number' ? new Date(ts * 1000).toISOString() : new Date().toISOString());
  return { symbol, price, asOf };
}

/**
 * Split a raw `/quote` response into per-symbol Quotes. A single-symbol request
 * returns a flat object; a multi-symbol request returns a map keyed by symbol.
 */
export function parseQuotesResponse(symbols: string[], body: unknown): Map<string, Quote | null> {
  const out = new Map<string, Quote | null>();
  const obj = (body ?? {}) as Record<string, unknown>;
  const flat = symbols.length === 1 && ('close' in obj || 'price' in obj || obj['status'] === 'error');
  for (const symbol of symbols) {
    const entry = flat ? obj : obj[symbol];
    out.set(symbol, parseQuoteEntry(symbol, entry));
  }
  return out;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export function createTwelveDataProvider(apiKey: string): PriceProvider {
  return {
    id: 'twelvedata',
    async getQuotes(symbols: string[]): Promise<Map<string, Quote | null>> {
      const result = new Map<string, Quote | null>();
      for (const batch of chunk(symbols, BATCH_SIZE)) {
        const url = `${BASE_URL}?symbol=${encodeURIComponent(batch.join(','))}&apikey=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Twelve Data request failed (${res.status})`);
        const body = await res.json();
        // A malformed key / rate limit comes back as a top-level error object.
        if (body && typeof body === 'object' && (body as Record<string, unknown>)['status'] === 'error' && batch.length > 1) {
          throw new Error(String((body as Record<string, unknown>)['message'] ?? 'Twelve Data error'));
        }
        for (const [symbol, quote] of parseQuotesResponse(batch, body)) result.set(symbol, quote);
      }
      return result;
    },
  };
}
