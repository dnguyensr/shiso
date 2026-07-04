import type { CategoryKind } from './types.js';

/** A seed category used to populate a fresh database. `parent` refers to another seed's `name`. */
export interface SeedCategory {
  name: string;
  kind: CategoryKind;
  parent?: string;
}

/**
 * Default category tree seeded on first run. Users can rename, add, remove, and
 * re-parent freely afterwards. Kept intentionally compact — Mint-ish top-level
 * buckets with a few common subcategories.
 */
export const DEFAULT_CATEGORIES: SeedCategory[] = [
  { name: 'Income', kind: 'income' },
  { name: 'Paycheck', kind: 'income', parent: 'Income' },
  { name: 'Interest', kind: 'income', parent: 'Income' },
  { name: 'Refunds', kind: 'income', parent: 'Income' },

  { name: 'Transfer', kind: 'transfer' },

  { name: 'Food & Dining', kind: 'expense' },
  { name: 'Groceries', kind: 'expense', parent: 'Food & Dining' },
  { name: 'Restaurants', kind: 'expense', parent: 'Food & Dining' },
  { name: 'Coffee Shops', kind: 'expense', parent: 'Food & Dining' },

  { name: 'Housing', kind: 'expense' },
  { name: 'Rent / Mortgage', kind: 'expense', parent: 'Housing' },
  { name: 'Utilities', kind: 'expense', parent: 'Housing' },
  { name: 'Home Improvement', kind: 'expense', parent: 'Housing' },

  { name: 'Transportation', kind: 'expense' },
  { name: 'Gas & Fuel', kind: 'expense', parent: 'Transportation' },
  { name: 'Public Transit', kind: 'expense', parent: 'Transportation' },
  { name: 'Parking', kind: 'expense', parent: 'Transportation' },

  { name: 'Shopping', kind: 'expense' },
  { name: 'Clothing', kind: 'expense', parent: 'Shopping' },
  { name: 'Electronics', kind: 'expense', parent: 'Shopping' },

  { name: 'Bills & Subscriptions', kind: 'expense' },
  { name: 'Phone', kind: 'expense', parent: 'Bills & Subscriptions' },
  { name: 'Internet', kind: 'expense', parent: 'Bills & Subscriptions' },
  { name: 'Streaming', kind: 'expense', parent: 'Bills & Subscriptions' },

  { name: 'Health & Fitness', kind: 'expense' },
  { name: 'Entertainment', kind: 'expense' },
  { name: 'Travel', kind: 'expense' },
  { name: 'Fees & Charges', kind: 'expense' },
  { name: 'Uncategorized', kind: 'expense' },
];
