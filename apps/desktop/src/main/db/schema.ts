import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text, uniqueIndex, index } from 'drizzle-orm/sqlite-core';

/**
 * Drizzle schema — the source of truth for typed queries. The matching SQL that
 * actually creates these tables lives in ./migrations. Amounts are stored as
 * integer minor units (cents). Dates are ISO 'YYYY-MM-DD' strings.
 */

export const accounts = sqliteTable('accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  institution: text('institution').notNull().default(''),
  type: text('type', {
    enum: ['checking', 'savings', 'credit_card', 'cash', 'investment', 'loan', 'other'],
  })
    .notNull()
    .default('checking'),
  currency: text('currency').notNull().default('USD'),
  startingBalance: integer('starting_balance').notNull().default(0),
  startingBalanceDate: text('starting_balance_date'),
  adapterId: text('adapter_id'),
  // Cost-basis method used by the investments engine for this account's sales.
  costBasisMethod: text('cost_basis_method', { enum: ['fifo', 'lifo', 'average'] })
    .notNull()
    .default('fifo'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const adapters = sqliteTable('adapters', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  builtin: integer('builtin', { mode: 'boolean' }).notNull().default(false),
  config: text('config', { mode: 'json' }).notNull(),
});

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  parentId: integer('parent_id'),
  kind: text('kind', { enum: ['income', 'expense', 'transfer'] })
    .notNull()
    .default('expense'),
});

export const importBatches = sqliteTable('import_batches', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  accountId: integer('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  adapterId: text('adapter_id'),
  filename: text('filename').notNull().default(''),
  importedAt: text('imported_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  rowCount: integer('row_count').notNull().default(0),
});

export const transactions = sqliteTable(
  'transactions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    postedDate: text('posted_date').notNull(),
    amount: integer('amount').notNull(),
    description: text('description').notNull().default(''),
    normalizedDescription: text('normalized_description').notNull().default(''),
    // Cleaned display name derived from the description (deriveMerchant).
    merchant: text('merchant').notNull().default(''),
    balance: integer('balance'),
    externalId: text('external_id'),
    contentHash: text('content_hash').notNull(),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    isTransfer: integer('is_transfer', { mode: 'boolean' }).notNull().default(false),
    needsReview: integer('needs_review', { mode: 'boolean' }).notNull().default(false),
    importBatchId: integer('import_batch_id').references(() => importBatches.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    // 'manual' rows salt their content hash (duplicates allowed, opt out of dedup).
    source: text('source', { enum: ['import', 'manual'] })
      .notNull()
      .default('import'),
  },
  (t) => ({
    byAccountDate: index('idx_txn_account_date').on(t.accountId, t.postedDate),
    byMerchant: index('idx_txn_merchant').on(t.merchant),
    uniqExternal: uniqueIndex('uniq_txn_account_external').on(t.accountId, t.externalId),
    uniqHash: uniqueIndex('uniq_txn_account_hash').on(t.accountId, t.contentHash),
  }),
);

/**
 * Immutable identities of CSV rows represented by a transaction. This is a
 * separate many-to-one table because merging a review duplicate into an
 * established row must preserve both source fingerprints. `accountId` is the
 * immutable account the source row was imported into, not necessarily the
 * transaction's current account after an edit.
 */
export const transactionImportIdentities = sqliteTable(
  'transaction_import_identities',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    transactionId: integer('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    accountId: integer('account_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    externalId: text('external_id'),
  },
  (t) => ({
    uniqFingerprint: uniqueIndex('uniq_txn_import_fingerprint').on(t.accountId, t.fingerprint),
    uniqExternal: uniqueIndex('uniq_txn_import_external').on(t.accountId, t.externalId),
    byTransaction: index('idx_txn_import_identity_transaction').on(t.transactionId),
  }),
);

export const rules = sqliteTable('rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  priority: integer('priority').notNull().default(100),
  matcher: text('matcher', { mode: 'json' }).notNull(),
  categoryId: integer('category_id')
    .notNull()
    .references(() => categories.id, { onDelete: 'cascade' }),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
});

export const budgets = sqliteTable(
  'budgets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    month: text('month').notNull(), // 'YYYY-MM'
    amount: integer('amount').notNull(),
    // When true, unspent/overspent balance carries into later months.
    rollover: integer('rollover', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => ({
    uniqCatMonth: uniqueIndex('uniq_budget_cat_month').on(t.categoryId, t.month),
  }),
);

/**
 * Split lines overlaying a transaction: each line reallocates part of the parent's
 * amount to a category. When a transaction has any splits, its own category_id is
 * ignored by analytics and the split lines are used instead. Lines sum to the
 * parent amount (enforced in the backend), so net worth is unaffected.
 */
export const transactionSplits = sqliteTable(
  'transaction_splits',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    transactionId: integer('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    amount: integer('amount').notNull(),
    notes: text('notes').notNull().default(''),
  },
  (t) => ({
    byTxn: index('idx_split_txn').on(t.transactionId),
  }),
);

/**
 * Savings / debt-payoff goals tracked against the combined balance of linked
 * accounts. `accountIds` is a JSON array rather than a join table — a goal
 * simply ignores ids whose account has since been deleted. `baselineAmount` is
 * the combined balance captured when the goal started; progress runs from
 * there toward `targetAmount` (a debt goal climbs from a negative baseline
 * toward zero, so both kinds share the same number line).
 */
export const goals = sqliteTable('goals', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['savings', 'debt'] })
    .notNull()
    .default('savings'),
  accountIds: text('account_ids', { mode: 'json' }).$type<number[]>().notNull().default(sql`'[]'`),
  targetAmount: integer('target_amount').notNull(),
  targetDate: text('target_date'),
  baselineAmount: integer('baseline_amount').notNull().default(0),
  baselineDate: text('baseline_date').notNull(),
  notes: text('notes').notNull().default(''),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/**
 * Bills & reminders: an expected charge on a cadence anchored to a due date.
 * `merchant` (when set) auto-matches transactions to report paid/overdue via
 * core's billStatus; `amount` is the expected charge (positive minor units),
 * informational only — matching is by merchant, not amount.
 */
export const bills = sqliteTable('bills', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  merchant: text('merchant').notNull().default(''),
  amount: integer('amount').notNull().default(0),
  cadence: text('cadence', { enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'once'] })
    .notNull()
    .default('monthly'),
  anchorDate: text('anchor_date').notNull(),
  autopay: integer('autopay', { mode: 'boolean' }).notNull().default(false),
  notes: text('notes').notNull().default(''),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/**
 * Attachments: receipts/invoices attached to a transaction. The file bytes live
 * base64-encoded in `data` (receipts are small, and this keeps everything in the
 * one SQLite file — backup, export, and portability come for free). `size` is the
 * original decoded byte count; `mimeType` drives inline preview vs. download.
 */
export const attachments = sqliteTable(
  'attachments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    transactionId: integer('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull().default(''),
    size: integer('size').notNull().default(0),
    data: text('data').notNull(), // base64
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    byTxn: index('idx_attachment_txn').on(t.transactionId),
  }),
);

export const tags = sqliteTable('tags', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
});

export const transactionTags = sqliteTable(
  'transaction_tags',
  {
    transactionId: integer('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => ({
    pk: uniqueIndex('uniq_txn_tag').on(t.transactionId, t.tagId),
  }),
);

/**
 * Securities: reference data for tradable instruments, keyed by ticker symbol
 * (uppercased). `name` is best-effort/optional — authoritative names arrive with
 * the positions importer. Orphaned securities (no referencing rows) are harmless,
 * like unused categories.
 */
export const securities = sqliteTable('securities', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  symbol: text('symbol').notNull().unique(),
  name: text('name').notNull().default(''),
  // Cached latest per-share mark from the BYOK price provider (minor units), when
  // it was fetched (ISO), and whether the provider could not resolve the symbol.
  lastPrice: integer('last_price'),
  lastPriceAt: text('last_price_at'),
  unresolved: integer('unresolved', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/** One imported point-in-time brokerage positions statement. */
export const holdingSnapshots = sqliteTable(
  'holding_snapshots',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    adapterId: text('adapter_id').notNull(),
    filename: text('filename').notNull().default(''),
    effectiveDate: text('effective_date').notNull(),
    importedAt: text('imported_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    cashValue: integer('cash_value'),
    accountTotal: integer('account_total'),
    completeness: text('completeness', { enum: ['complete', 'securities_only'] })
      .notNull()
      .default('securities_only'),
  },
  (t) => ({
    byAccountDate: index('idx_holding_snapshots_account_date').on(t.accountId, t.effectiveDate),
  }),
);

/** Security rows belonging to a positions snapshot. */
export const holdingSnapshotItems = sqliteTable(
  'holding_snapshot_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    snapshotId: integer('snapshot_id')
      .notNull()
      .references(() => holdingSnapshots.id, { onDelete: 'cascade' }),
    securityId: integer('security_id')
      .notNull()
      .references(() => securities.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
    price: integer('price'),
    marketValue: integer('market_value'),
    costBasisTotal: integer('cost_basis_total'),
  },
  (t) => ({
    uniqueSecurity: uniqueIndex('uniq_holding_snapshot_security').on(t.snapshotId, t.securityId),
    bySecurity: index('idx_holding_snapshot_items_security').on(t.securityId),
  }),
);

/**
 * Device-local key-value settings (the BYOK market-data API key + toggle). Kept
 * out of the export bundle so a shared backup never carries the user's API key.
 */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/**
 * Investment leg of a brokerage transaction: hangs off the cash-leg `transactions`
 * row 1:1 (unique transactionId, cascades on delete). The cash impact lives on the
 * transaction; this row carries the normalized action, security, share quantity
 * (integer micro-shares — QUANTITY_SCALE in core), per-share price and fees (minor
 * units). quantity/price/fees are null for cash-only rows (deposits, transfers).
 */
export const investmentTransactions = sqliteTable(
  'investment_transactions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    transactionId: integer('transaction_id')
      .notNull()
      .unique()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    securityId: integer('security_id').references(() => securities.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    rawAction: text('raw_action').notNull().default(''),
    quantity: integer('quantity'),
    price: integer('price'),
    fees: integer('fees'),
  },
  (t) => ({
    bySecurity: index('idx_invtxn_security').on(t.securityId),
  }),
);

export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;
export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;
export type Category = typeof categories.$inferSelect;
export type AdapterRow = typeof adapters.$inferSelect;
export type TransactionSplit = typeof transactionSplits.$inferSelect;
export type NewTransactionSplit = typeof transactionSplits.$inferInsert;
export type Attachment = typeof attachments.$inferSelect;
export type NewAttachment = typeof attachments.$inferInsert;
export type Security = typeof securities.$inferSelect;
export type NewSecurity = typeof securities.$inferInsert;
export type HoldingSnapshot = typeof holdingSnapshots.$inferSelect;
export type NewHoldingSnapshot = typeof holdingSnapshots.$inferInsert;
export type HoldingSnapshotItem = typeof holdingSnapshotItems.$inferSelect;
export type NewHoldingSnapshotItem = typeof holdingSnapshotItems.$inferInsert;
export type InvestmentTransaction = typeof investmentTransactions.$inferSelect;
export type NewInvestmentTransaction = typeof investmentTransactions.$inferInsert;
export type SettingRow = typeof settings.$inferSelect;
