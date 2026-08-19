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

/**
 * Card optimizer foundation. Catalog identities and terms are deliberately
 * append-only at the application layer; old versions remain available so an
 * optimizer run can pin the exact facts it used. User mappings/profiles and
 * saved request/result snapshots live beside the catalog, not in renderer
 * storage, so they survive UI resets and portable backup.
 */
const CARD_OPTIMIZER = /* sql */ `
CREATE TABLE payment_products (
  id TEXT PRIMARY KEY,
  issuer TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  product_kind TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'builtin',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE payment_product_versions (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES payment_products(id) ON DELETE RESTRICT,
  variant_id TEXT,
  display_name TEXT NOT NULL,
  product_kind TEXT NOT NULL,
  status TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  recorded_at TEXT NOT NULL,
  supersedes_version_id TEXT,
  base_rule_id TEXT NOT NULL,
  calculation TEXT NOT NULL DEFAULT '{}',
  data_quality TEXT NOT NULL DEFAULT 'verified',
  content_hash TEXT NOT NULL
);
CREATE INDEX idx_payment_product_versions_product_date
  ON payment_product_versions(product_id, effective_from);
CREATE UNIQUE INDEX uniq_payment_product_version_hash
  ON payment_product_versions(product_id, content_hash);

CREATE TABLE reward_currencies (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE reward_caps (
  id TEXT PRIMARY KEY,
  product_version_id TEXT NOT NULL REFERENCES payment_product_versions(id) ON DELETE RESTRICT,
  metric TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  period TEXT NOT NULL,
  anchor_date TEXT,
  shared_pool_id TEXT,
  split_transactions INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_reward_caps_version ON reward_caps(product_version_id);

CREATE TABLE reward_rules (
  id TEXT PRIMARY KEY,
  product_version_id TEXT NOT NULL REFERENCES payment_product_versions(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL,
  earn_rate_numerator INTEGER NOT NULL,
  earn_rate_denominator INTEGER NOT NULL,
  reward_currency_id TEXT NOT NULL REFERENCES reward_currencies(id) ON DELETE RESTRICT,
  redemption_numerator INTEGER NOT NULL,
  redemption_denominator INTEGER NOT NULL,
  cap_id TEXT REFERENCES reward_caps(id) ON DELETE RESTRICT,
  requirements TEXT NOT NULL DEFAULT '[]',
  fallback_rule_id TEXT
);
CREATE INDEX idx_reward_rules_version ON reward_rules(product_version_id);

CREATE TABLE product_costs (
  id TEXT PRIMARY KEY,
  product_version_id TEXT NOT NULL REFERENCES payment_product_versions(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  cadence TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  label TEXT NOT NULL,
  required INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_product_costs_version ON product_costs(product_version_id);

CREATE TABLE catalog_sources (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  notes TEXT
);

CREATE TABLE product_version_sources (
  product_version_id TEXT NOT NULL REFERENCES payment_product_versions(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES catalog_sources(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uniq_product_version_source
  ON product_version_sources(product_version_id, source_id);

CREATE TABLE account_product_links (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES payment_products(id) ON DELETE RESTRICT,
  variant_id TEXT,
  pinned_version_id TEXT REFERENCES payment_product_versions(id) ON DELETE RESTRICT,
  opened_date TEXT,
  label TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE account_reward_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  facts TEXT NOT NULL DEFAULT '{}',
  valuations TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_account_reward_profiles_account_date
  ON account_reward_profiles(account_id, valid_from);

CREATE TABLE optimizer_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal TEXT NOT NULL,
  observation_from TEXT NOT NULL,
  observation_to TEXT NOT NULL,
  projection_from TEXT NOT NULL,
  projection_to TEXT NOT NULL,
  terms_as_of TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  catalog_hash TEXT NOT NULL,
  request TEXT NOT NULL,
  result TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_optimizer_runs_created ON optimizer_runs(created_at);
`;

const REWARD_CATEGORY_MAPPING = /* sql */ `
CREATE TABLE reward_category_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  match_value TEXT NOT NULL,
  reward_category_id TEXT NOT NULL,
  confidence_bps INTEGER NOT NULL DEFAULT 10000,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX uniq_reward_category_override_scope_value
  ON reward_category_overrides(scope, match_value);
`;

const REWARD_CATEGORY_ELECTIONS = /* sql */ `
CREATE TABLE reward_category_elections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  election_key TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  category_ids TEXT NOT NULL,
  max_selections INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX uniq_reward_category_election_key_date
  ON reward_category_elections(election_key, effective_from);
CREATE INDEX idx_reward_category_election_effective
  ON reward_category_elections(election_key, effective_from);
`;

const ACQUISITION_ECONOMICS = /* sql */ `
ALTER TABLE payment_product_versions
  ADD COLUMN acquisition_offers TEXT NOT NULL DEFAULT '[]';

CREATE TABLE account_acquisition_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES payment_products(id) ON DELETE RESTRICT,
  offer_id TEXT,
  application_status TEXT NOT NULL DEFAULT 'unknown',
  ownership_status TEXT NOT NULL DEFAULT 'unknown',
  application_date TEXT,
  decision_date TEXT,
  account_opened_date TEXT,
  issuer_facts TEXT NOT NULL DEFAULT '{}',
  bonus_status TEXT NOT NULL DEFAULT 'unknown',
  bonus_received_date TEXT,
  hard_inquiry_accepted INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_account_acquisition_profiles_account
  ON account_acquisition_profiles(account_id);
CREATE INDEX idx_account_acquisition_profiles_product
  ON account_acquisition_profiles(product_id);
`;

const RELATIONSHIP_REWARDS_WORKFLOW = /* sql */ `
CREATE TABLE reward_relationship_program_versions (
  id TEXT PRIMARY KEY,
  program_id TEXT NOT NULL,
  terms TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reward_relationship_program_versions_program
  ON reward_relationship_program_versions(program_id);

CREATE TABLE reward_relationship_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_key TEXT NOT NULL UNIQUE,
  program_id TEXT NOT NULL,
  program_version_id TEXT,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  ownership_scope TEXT NOT NULL,
  evidence_mode TEXT NOT NULL,
  balance_minor INTEGER,
  currency TEXT,
  measurement_date TEXT,
  issuer_tier_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reward_relationship_profiles_program
  ON reward_relationship_profiles(program_id, effective_from);

CREATE TABLE reward_relationship_profile_accounts (
  profile_id INTEGER NOT NULL REFERENCES reward_relationship_profiles(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, account_id)
);

CREATE TABLE reward_relationship_balance_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES reward_relationship_profiles(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  account_kind TEXT NOT NULL,
  currency TEXT NOT NULL,
  sample_date TEXT NOT NULL,
  balance_minor INTEGER NOT NULL,
  UNIQUE (profile_id, account_id, sample_date)
);
CREATE INDEX idx_reward_relationship_samples_profile_date
  ON reward_relationship_balance_samples(profile_id, sample_date);

CREATE TABLE reward_account_terms_records (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES payment_products(id) ON DELETE RESTRICT,
  variant_id TEXT,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  observed_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  provenance TEXT NOT NULL,
  source TEXT,
  account_opened_date TEXT,
  cardmember_year_anchor_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  overrides TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_reward_account_terms_account_date
  ON reward_account_terms_records(account_id, product_id, effective_from);

CREATE TABLE reward_account_offers (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES payment_products(id) ON DELETE RESTRICT,
  terms TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reward_account_offers_account
  ON reward_account_offers(account_id, product_id);

CREATE TABLE reward_account_offer_states (
  offer_id TEXT PRIMARY KEY REFERENCES reward_account_offers(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  received TEXT NOT NULL DEFAULT 'unknown',
  accepted TEXT NOT NULL DEFAULT 'unknown',
  accepted_at TEXT,
  activated TEXT NOT NULL DEFAULT 'unknown',
  activated_at TEXT,
  payout_status TEXT NOT NULL DEFAULT 'unknown',
  payout_received_date TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reward_account_offer_states_account
  ON reward_account_offer_states(account_id);
`;

const FOREIGN_SPEND_REWARDS_WORKFLOW = /* sql */ `
CREATE TABLE reward_foreign_transaction_evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  provenance TEXT NOT NULL,
  original_amount_minor INTEGER,
  original_currency TEXT,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reward_foreign_transaction_evidence_transaction
  ON reward_foreign_transaction_evidence(transaction_id);

CREATE TABLE reward_fx_rate_assumptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assumption_id TEXT NOT NULL UNIQUE,
  source_currency TEXT NOT NULL,
  target_currency TEXT NOT NULL,
  rate_numerator INTEGER NOT NULL,
  rate_denominator INTEGER NOT NULL,
  rounding TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  observed_at TEXT NOT NULL,
  provenance TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reward_fx_rate_assumptions_pair_date
  ON reward_fx_rate_assumptions(source_currency, target_currency, effective_from);
`;

const REWARD_STATEMENT_RECONCILIATION = /* sql */ `
CREATE TABLE reward_statement_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_key TEXT NOT NULL UNIQUE,
  issuer TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  product_id TEXT,
  product_version_id TEXT,
  source_name TEXT NOT NULL DEFAULT '',
  raw_rows TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reward_statement_imports_account
  ON reward_statement_imports(account_id);

CREATE TABLE reward_statement_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_id INTEGER NOT NULL REFERENCES reward_statement_imports(id) ON DELETE CASCADE,
  period_key TEXT NOT NULL,
  issuer TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  product_id TEXT,
  product_version_id TEXT,
  period_from TEXT NOT NULL,
  period_to TEXT NOT NULL,
  statement_date TEXT NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  totals TEXT,
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE (import_id, period_key)
);
CREATE INDEX idx_reward_statement_periods_account_date
  ON reward_statement_periods(account_id, period_from, period_to);

CREATE TABLE reward_statement_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_id INTEGER NOT NULL REFERENCES reward_statement_imports(id) ON DELETE CASCADE,
  period_id INTEGER NOT NULL REFERENCES reward_statement_periods(id) ON DELETE CASCADE,
  line_id TEXT NOT NULL,
  source_row_hash TEXT NOT NULL,
  posted_date TEXT NOT NULL,
  kind TEXT NOT NULL,
  reward_currency_id TEXT,
  units_numerator INTEGER,
  units_denominator INTEGER,
  value_minor INTEGER,
  description TEXT NOT NULL DEFAULT '',
  mapping_status TEXT NOT NULL,
  raw TEXT,
  UNIQUE (import_id, source_row_hash),
  UNIQUE (import_id, line_id)
);
CREATE INDEX idx_reward_statement_lines_period
  ON reward_statement_lines(period_id);

CREATE TABLE reward_statement_reconciliations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL REFERENCES reward_statement_periods(id) ON DELETE CASCADE,
  optimizer_run_id INTEGER REFERENCES optimizer_runs(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (period_id, optimizer_run_id)
);
CREATE INDEX idx_reward_statement_reconciliations_period
  ON reward_statement_reconciliations(period_id);
`;

const RENEWAL_DECISION_ANALYSIS = /* sql */ `
CREATE TABLE reward_renewal_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  input TEXT NOT NULL,
  result TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reward_renewal_plans_account
  ON reward_renewal_plans(account_id);
CREATE INDEX idx_reward_renewal_plans_created
  ON reward_renewal_plans(created_at);
`;

const REWARD_READINESS_ALERTS = /* sql */ `
CREATE TABLE alert_dismissals (
  alert_id TEXT PRIMARY KEY,
  dismissed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

const IMPORT_FILE_IDENTITY = /* sql */ `
ALTER TABLE import_batches ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE holding_snapshots ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';
CREATE INDEX idx_import_batches_content_hash ON import_batches(content_hash);
CREATE INDEX idx_holding_snapshots_content_hash ON holding_snapshots(content_hash);
`;

/**
 * Balance assertions: a dated "this account really held $X" record, from a
 * statement, the CSV's own balance column, or a physical count. Append-only —
 * a correction is a new row, never an update — so the audit trail of what was
 * asserted when survives. `adjustment_txn_id` points at the transaction the
 * reconcile generated to close a gap, when the user asked for one.
 */
const BALANCE_ASSERTIONS = /* sql */ `
CREATE TABLE balance_assertions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  as_of_date TEXT NOT NULL,
  asserted_balance INTEGER NOT NULL,
  computed_balance INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  adjustment_txn_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_balance_assertions_account_date
  ON balance_assertions(account_id, as_of_date);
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
  { version: 13, name: 'card-optimizer', sql: CARD_OPTIMIZER },
  { version: 14, name: 'reward-category-mapping', sql: REWARD_CATEGORY_MAPPING },
  { version: 15, name: 'reward-category-elections', sql: REWARD_CATEGORY_ELECTIONS },
  { version: 16, name: 'acquisition-economics', sql: ACQUISITION_ECONOMICS },
  { version: 17, name: 'relationship-rewards-workflow', sql: RELATIONSHIP_REWARDS_WORKFLOW },
  { version: 18, name: 'foreign-spend-rewards-workflow', sql: FOREIGN_SPEND_REWARDS_WORKFLOW },
  { version: 19, name: 'reward-statement-reconciliation', sql: REWARD_STATEMENT_RECONCILIATION },
  { version: 20, name: 'renewal-decision-analysis', sql: RENEWAL_DECISION_ANALYSIS },
  { version: 21, name: 'reward-readiness-alerts', sql: REWARD_READINESS_ALERTS },
  { version: 22, name: 'import-file-identity', sql: IMPORT_FILE_IDENTITY },
  { version: 23, name: 'balance-assertions', sql: BALANCE_ASSERTIONS },
];
