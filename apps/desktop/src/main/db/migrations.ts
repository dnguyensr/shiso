/**
 * Ordered schema migrations. Kept as embedded SQL strings (not .sql files) so
 * they bundle into the Electron main process without runtime path resolution.
 * The runner in ./client.ts applies any migration whose version is greater than
 * the DB's current `user_version` pragma, inside a transaction.
 */
export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const INIT = /* sql */ `
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  institution TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'checking',
  currency TEXT NOT NULL DEFAULT 'USD',
  starting_balance INTEGER NOT NULL DEFAULT 0,
  starting_balance_date TEXT,
  adapter_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE adapters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  builtin INTEGER NOT NULL DEFAULT 0,
  config TEXT NOT NULL
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'expense'
);

CREATE TABLE import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  adapter_id TEXT,
  filename TEXT NOT NULL DEFAULT '',
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  row_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  posted_date TEXT NOT NULL,
  amount INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  normalized_description TEXT NOT NULL DEFAULT '',
  balance INTEGER,
  external_id TEXT,
  content_hash TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  is_transfer INTEGER NOT NULL DEFAULT 0,
  needs_review INTEGER NOT NULL DEFAULT 0,
  import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE INDEX idx_txn_account_date ON transactions(account_id, posted_date);
CREATE UNIQUE INDEX uniq_txn_account_external ON transactions(account_id, external_id);
CREATE UNIQUE INDEX uniq_txn_account_hash ON transactions(account_id, content_hash);

CREATE TABLE rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  priority INTEGER NOT NULL DEFAULT 100,
  matcher TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  amount INTEGER NOT NULL
);
CREATE UNIQUE INDEX uniq_budget_cat_month ON budgets(category_id, month);

CREATE TABLE tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE transaction_tags (
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX uniq_txn_tag ON transaction_tags(transaction_id, tag_id);
`;

/**
 * Editable ledger: hand-entered transactions and splits. `source` distinguishes
 * manual rows (which salt their content hash, so duplicates are allowed and they
 * opt out of import dedup) from imported ones. `transaction_splits` is an overlay
 * that reallocates a transaction's amount across categories — the parent row keeps
 * its bank-line invariants; splits sum to the parent amount.
 */
const EDITABLE_LEDGER = /* sql */ `
ALTER TABLE transactions ADD COLUMN source TEXT NOT NULL DEFAULT 'import';

CREATE TABLE transaction_splits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  amount INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_split_txn ON transaction_splits(transaction_id);
`;

/**
 * Merchant normalization: a cleaned display name derived from each description,
 * so transactions can be grouped/reported by who you paid. Populated by the
 * backend (deriveMerchant) on import + manual entry, and backfilled for existing
 * rows on startup.
 */
const MERCHANTS = /* sql */ `
ALTER TABLE transactions ADD COLUMN merchant TEXT NOT NULL DEFAULT '';
CREATE INDEX idx_txn_merchant ON transactions(merchant);
`;

/**
 * Rollover budgets: when set, a category's unspent (or overspent) balance carries
 * into the next month, so the effective target compounds. Off by default keeps
 * existing budgets behaving exactly as before.
 */
const BUDGET_ROLLOVER = /* sql */ `
ALTER TABLE budgets ADD COLUMN rollover INTEGER NOT NULL DEFAULT 0;
`;

export const MIGRATIONS: Migration[] = [
  { version: 1, name: 'init', sql: INIT },
  { version: 2, name: 'editable-ledger', sql: EDITABLE_LEDGER },
  { version: 3, name: 'merchants', sql: MERCHANTS },
  { version: 4, name: 'budget-rollover', sql: BUDGET_ROLLOVER },
];
