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

/**
 * Goals: savings and debt-payoff targets tracked against the combined balance of
 * linked accounts. `account_ids` is a JSON array (a goal spans accounts; accounts
 * outlive goals, so no FK). The baseline captures the combined balance when the
 * goal started — progress is measured from there toward `target_amount`.
 */
const GOALS = /* sql */ `
CREATE TABLE goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'savings',
  account_ids TEXT NOT NULL DEFAULT '[]',
  target_amount INTEGER NOT NULL,
  target_date TEXT,
  baseline_amount INTEGER NOT NULL DEFAULT 0,
  baseline_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/**
 * Bills & reminders (manual tracking, no sync): an expected charge on a cadence
 * anchored to a due date. `merchant` (optional) links a bill to transactions so
 * paid/overdue status is detected automatically; `amount` is the expected charge
 * in positive minor units, informational only.
 */
const BILLS = /* sql */ `
CREATE TABLE bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  merchant TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  cadence TEXT NOT NULL DEFAULT 'monthly',
  anchor_date TEXT NOT NULL,
  autopay INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/**
 * Attachments: receipts/invoices attached to a transaction. Bytes are stored
 * base64-encoded in `data` so the whole dataset stays in one SQLite file (no
 * loose files to lose or back up separately). Cascades away with its transaction.
 */
const ATTACHMENTS = /* sql */ `
CREATE TABLE attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_attachment_txn ON attachments(transaction_id);
`;

/**
 * Investments (brokerage phase, step 2): the persisted side of an investment
 * import. `securities` is reference data keyed by ticker symbol. Each brokerage
 * row's cash impact stays in `transactions` (so cash-flow analytics are
 * unchanged); `investment_transactions` hangs the investment detail (normalized
 * action, share quantity in micro-shares, per-share price, fees) off that cash
 * leg 1:1 via a UNIQUE transaction_id, cascading away with it. `lots`,
 * `realized_gains` (cost-basis engine outputs) and `holdings_snapshots`
 * (positions import) arrive in later slices, each with its own writer.
 */
const INVESTMENTS = /* sql */ `
CREATE TABLE securities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE investment_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  security_id INTEGER REFERENCES securities(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  raw_action TEXT NOT NULL DEFAULT '',
  quantity INTEGER,
  price INTEGER,
  fees INTEGER
);
CREATE INDEX idx_invtxn_security ON investment_transactions(security_id);
`;

/**
 * Per-account cost-basis method for the investments phase (FIFO default, LIFO,
 * average). Drives how the offline engine consumes tax lots on sale; existing
 * accounts default to FIFO.
 */
const ACCOUNT_COST_BASIS = /* sql */ `
ALTER TABLE accounts ADD COLUMN cost_basis_method TEXT NOT NULL DEFAULT 'fifo';
`;

/**
 * BYOK live prices (opt-in, brokerage phase). `settings` is a device-local
 * key-value store (kept OUT of the export bundle — it holds the user's own market-
 * data API key alongside the SQLite file, never in a shareable backup). The
 * `securities` price columns cache the latest per-share mark fetched from the
 * provider (minor units), when it was fetched, and whether the provider could not
 * resolve the symbol (foreign/ delisted/ fund). Everything stays offline until the
 * user supplies a key and opts in; these columns simply stay null.
 */
const PRICE_CACHE = /* sql */ `
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

ALTER TABLE securities ADD COLUMN last_price INTEGER;
ALTER TABLE securities ADD COLUMN last_price_at TEXT;
ALTER TABLE securities ADD COLUMN unresolved INTEGER NOT NULL DEFAULT 0;
`;

/** Point-in-time brokerage holdings snapshots and their security rows. */
const HOLDING_SNAPSHOTS = /* sql */ `
CREATE TABLE holding_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  adapter_id TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT '',
  effective_date TEXT NOT NULL,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  cash_value INTEGER,
  account_total INTEGER,
  completeness TEXT NOT NULL DEFAULT 'securities_only'
);
CREATE INDEX idx_holding_snapshots_account_date ON holding_snapshots(account_id, effective_date);

CREATE TABLE holding_snapshot_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  snapshot_id INTEGER NOT NULL REFERENCES holding_snapshots(id) ON DELETE CASCADE,
  security_id INTEGER NOT NULL REFERENCES securities(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL,
  price INTEGER,
  market_value INTEGER,
  cost_basis_total INTEGER,
  UNIQUE(snapshot_id, security_id)
);
CREATE INDEX idx_holding_snapshot_items_security ON holding_snapshot_items(security_id);
`;

/**
 * Preserve the original import identity when editable fields (or account) change.
 * Existing imported rows can only be backfilled from their current content hash;
 * new imports persist the pristine parser fingerprint before any edits occur.
 */
const IMMUTABLE_IMPORT_IDENTITY = /* sql */ `
CREATE TABLE transaction_import_identities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL,
  fingerprint TEXT NOT NULL,
  external_id TEXT
);

CREATE UNIQUE INDEX uniq_txn_import_fingerprint
ON transaction_import_identities(account_id, fingerprint);
CREATE UNIQUE INDEX uniq_txn_import_external
ON transaction_import_identities(account_id, external_id);
CREATE INDEX idx_txn_import_identity_transaction
ON transaction_import_identities(transaction_id);

INSERT INTO transaction_import_identities (transaction_id, account_id, fingerprint, external_id)
SELECT id, account_id, content_hash, external_id
FROM transactions
WHERE source = 'import';
`;

export const MIGRATIONS: Migration[] = [
  { version: 1, name: 'init', sql: INIT },
  { version: 2, name: 'editable-ledger', sql: EDITABLE_LEDGER },
  { version: 3, name: 'merchants', sql: MERCHANTS },
  { version: 4, name: 'budget-rollover', sql: BUDGET_ROLLOVER },
  { version: 5, name: 'goals', sql: GOALS },
  { version: 6, name: 'bills', sql: BILLS },
  { version: 7, name: 'attachments', sql: ATTACHMENTS },
  { version: 8, name: 'investments', sql: INVESTMENTS },
  { version: 9, name: 'account-cost-basis', sql: ACCOUNT_COST_BASIS },
  { version: 10, name: 'price-cache', sql: PRICE_CACHE },
  { version: 11, name: 'holding-snapshots', sql: HOLDING_SNAPSHOTS },
  { version: 12, name: 'immutable-import-identity', sql: IMMUTABLE_IMPORT_IDENTITY },
];
