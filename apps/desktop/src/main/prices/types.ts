/**
 * Price-provider abstraction for BYOK (bring-your-own-key) live prices. Mirrors
 * the CSV-adapter pattern: the backend depends only on this interface, and the
 * concrete provider (Twelve Data first) is injected — so unit tests use a fake
 * and never hit the network. Free API tiers get re-tiered or discontinued
 * regularly, so this seam lets a user swap providers with their own key.
 */

/** A latest per-share mark for one symbol. `price` is in minor units (cents). */
export interface Quote {
  symbol: string;
  price: number;
  /** ISO timestamp the provider reports for the quote. */
  asOf: string;
}

export interface PriceProvider {
  readonly id: string;
  /**
   * Fetch latest quotes for a batch of symbols. Returns a map keyed by the
   * requested symbol; a `null` value means the provider could not resolve that
   * symbol (foreign exchange, delisted, unsupported fund).
   */
  getQuotes(symbols: string[]): Promise<Map<string, Quote | null>>;
}

/** Builds a provider from the stored config (provider id + the user's API key). */
export type PriceProviderFactory = (providerId: string, apiKey: string) => PriceProvider;
