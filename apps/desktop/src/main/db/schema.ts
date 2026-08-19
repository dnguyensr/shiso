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
    enum: [
      'checking',
      'savings',
      'credit_card',
      'debit_card',
      'cash',
      'investment',
      'loan',
      'other',
    ],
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

export const importBatches = sqliteTable(
  'import_batches',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    adapterId: text('adapter_id'),
    filename: text('filename').notNull().default(''),
    // Hash of the file's *contents* (see fileContentHash). The filename can't
    // identify a re-import — institutions hand out `activity (1).csv` for the
    // same export — so this is what spots a file already imported here or,
    // more usefully, onto the wrong account. Empty for pre-migration-22 rows.
    contentHash: text('content_hash').notNull().default(''),
    importedAt: text('imported_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    rowCount: integer('row_count').notNull().default(0),
  },
  (t) => ({
    byContentHash: index('idx_import_batches_content_hash').on(t.contentHash),
  }),
);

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
    importBatchId: integer('import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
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
  accountIds: text('account_ids', { mode: 'json' })
    .$type<number[]>()
    .notNull()
    .default(sql`'[]'`),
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
  cadence: text('cadence', {
    enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'once'],
  })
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
    // See the note on importBatches.contentHash. Snapshots need this more than
    // transactions do: they have no row-level dedup behind them, so without it
    // a renamed re-import silently creates a twin for the same statement date.
    contentHash: text('content_hash').notNull().default(''),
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
    byContentHash: index('idx_holding_snapshots_content_hash').on(t.contentHash),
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

/** Device-local alert dismissals. Alert IDs include the relevant period/state, so
 * a new election or cap period naturally creates a new notice. */
export const alertDismissals = sqliteTable('alert_dismissals', {
  alertId: text('alert_id').primaryKey(),
  dismissedAt: text('dismissed_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/** Stable identity for a credit/debit payment product. Economic terms live in
 * immutable paymentProductVersions rows so a later issuer change cannot alter
 * a saved optimizer run. */
export const paymentProducts = sqliteTable('payment_products', {
  id: text('id').primaryKey(),
  issuer: text('issuer').notNull(),
  slug: text('slug').notNull().unique(),
  productKind: text('product_kind', { enum: ['credit_card', 'debit_card'] }).notNull(),
  origin: text('origin', { enum: ['builtin', 'user_custom'] })
    .notNull()
    .default('builtin'),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/** An append-only/effective-dated set of terms for one product variant. */
export const paymentProductVersions = sqliteTable(
  'payment_product_versions',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => paymentProducts.id, { onDelete: 'restrict' }),
    variantId: text('variant_id'),
    displayName: text('display_name').notNull(),
    productKind: text('product_kind', { enum: ['credit_card', 'debit_card'] }).notNull(),
    status: text('status', {
      enum: ['active', 'discontinued', 'invite_only', 'unknown'],
    }).notNull(),
    currency: text('currency').notNull().default('USD'),
    effectiveFrom: text('effective_from').notNull(),
    effectiveTo: text('effective_to'),
    recordedAt: text('recorded_at').notNull(),
    supersedesVersionId: text('supersedes_version_id'),
    baseRuleId: text('base_rule_id').notNull(),
    calculation: text('calculation', { mode: 'json' }).notNull().default('{}'),
    acquisitionOffers: text('acquisition_offers', { mode: 'json' }).notNull().default('[]'),
    dataQuality: text('data_quality', { enum: ['verified', 'partial', 'user_supplied'] })
      .notNull()
      .default('verified'),
    contentHash: text('content_hash').notNull(),
  },
  (t) => ({
    byProductDate: index('idx_payment_product_versions_product_date').on(
      t.productId,
      t.effectiveFrom,
    ),
    uniqProductHash: uniqueIndex('uniq_payment_product_version_hash').on(
      t.productId,
      t.contentHash,
    ),
  }),
);

export const rewardCurrencies = sqliteTable('reward_currencies', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['cashback', 'points', 'miles'] }).notNull(),
  name: text('name').notNull(),
});

export const rewardCaps = sqliteTable(
  'reward_caps',
  {
    id: text('id').primaryKey(),
    productVersionId: text('product_version_id')
      .notNull()
      .references(() => paymentProductVersions.id, { onDelete: 'restrict' }),
    metric: text('metric', { enum: ['eligible_spend'] }).notNull(),
    amountMinor: integer('amount_minor').notNull(),
    period: text('period', {
      enum: ['none', 'calendar_month', 'calendar_quarter', 'calendar_year', 'cardmember_year'],
    }).notNull(),
    anchorDate: text('anchor_date'),
    sharedPoolId: text('shared_pool_id'),
    splitTransactions: integer('split_transactions', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => ({ byVersion: index('idx_reward_caps_version').on(t.productVersionId) }),
);

export const rewardRules = sqliteTable(
  'reward_rules',
  {
    id: text('id').primaryKey(),
    productVersionId: text('product_version_id')
      .notNull()
      .references(() => paymentProductVersions.id, { onDelete: 'restrict' }),
    kind: text('kind', { enum: ['base', 'fallback', 'bonus', 'adjustment'] }).notNull(),
    scope: text('scope').notNull(),
    earnRateNumerator: integer('earn_rate_numerator').notNull(),
    earnRateDenominator: integer('earn_rate_denominator').notNull(),
    rewardCurrencyId: text('reward_currency_id')
      .notNull()
      .references(() => rewardCurrencies.id, { onDelete: 'restrict' }),
    redemptionNumerator: integer('redemption_numerator').notNull(),
    redemptionDenominator: integer('redemption_denominator').notNull(),
    capId: text('cap_id').references(() => rewardCaps.id, { onDelete: 'restrict' }),
    requirements: text('requirements', { mode: 'json' }).notNull().default('[]'),
    fallbackRuleId: text('fallback_rule_id'),
  },
  (t) => ({ byVersion: index('idx_reward_rules_version').on(t.productVersionId) }),
);

export const productCosts = sqliteTable(
  'product_costs',
  {
    id: text('id').primaryKey(),
    productVersionId: text('product_version_id')
      .notNull()
      .references(() => paymentProductVersions.id, { onDelete: 'restrict' }),
    kind: text('kind', { enum: ['annual_fee', 'membership', 'other'] }).notNull(),
    cadence: text('cadence', { enum: ['annual', 'monthly', 'one_time'] }).notNull(),
    amountMinor: integer('amount_minor').notNull(),
    label: text('label').notNull(),
    required: integer('required', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => ({ byVersion: index('idx_product_costs_version').on(t.productVersionId) }),
);

export const catalogSources = sqliteTable('catalog_sources', {
  id: text('id').primaryKey(),
  url: text('url').notNull(),
  title: text('title').notNull(),
  retrievedAt: text('retrieved_at').notNull(),
  reviewedAt: text('reviewed_at').notNull(),
  notes: text('notes'),
});

export const productVersionSources = sqliteTable(
  'product_version_sources',
  {
    productVersionId: text('product_version_id')
      .notNull()
      .references(() => paymentProductVersions.id, { onDelete: 'cascade' }),
    sourceId: text('source_id')
      .notNull()
      .references(() => catalogSources.id, { onDelete: 'restrict' }),
  },
  (t) => ({ pk: uniqueIndex('uniq_product_version_source').on(t.productVersionId, t.sourceId) }),
);

export const accountProductLinks = sqliteTable('account_product_links', {
  accountId: integer('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  productId: text('product_id')
    .notNull()
    .references(() => paymentProducts.id, { onDelete: 'restrict' }),
  variantId: text('variant_id'),
  pinnedVersionId: text('pinned_version_id').references(() => paymentProductVersions.id, {
    onDelete: 'restrict',
  }),
  openedDate: text('opened_date'),
  label: text('label').notNull().default(''),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const accountRewardProfiles = sqliteTable(
  'account_reward_profiles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    validFrom: text('valid_from').notNull(),
    validTo: text('valid_to'),
    facts: text('facts', { mode: 'json' }).notNull().default('{}'),
    valuations: text('valuations', { mode: 'json' }).notNull().default('{}'),
  },
  (t) => ({
    byAccountDate: index('idx_account_reward_profiles_account_date').on(t.accountId, t.validFrom),
  }),
);

/** User-entered application and issuer-eligibility facts for acquisition offers. */
export const accountAcquisitionProfiles = sqliteTable(
  'account_acquisition_profiles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id').references(() => accounts.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => paymentProducts.id, { onDelete: 'restrict' }),
    offerId: text('offer_id'),
    applicationStatus: text('application_status', {
      enum: ['unknown', 'not_applied', 'planned', 'applied', 'approved', 'declined'],
    })
      .notNull()
      .default('unknown'),
    ownershipStatus: text('ownership_status', {
      enum: ['unknown', 'not_owned', 'owned', 'closed'],
    })
      .notNull()
      .default('unknown'),
    applicationDate: text('application_date'),
    decisionDate: text('decision_date'),
    accountOpenedDate: text('account_opened_date'),
    issuerFacts: text('issuer_facts', { mode: 'json' }).notNull().default('{}'),
    bonusStatus: text('bonus_status', {
      enum: ['unknown', 'not_received', 'received'],
    })
      .notNull()
      .default('unknown'),
    bonusReceivedDate: text('bonus_received_date'),
    hardInquiryAccepted: integer('hard_inquiry_accepted', { mode: 'boolean' }),
    notes: text('notes').notNull().default(''),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    byAccount: index('idx_account_acquisition_profiles_account').on(t.accountId),
    byProduct: index('idx_account_acquisition_profiles_product').on(t.productId),
  }),
);

export const rewardRelationshipProgramVersions = sqliteTable(
  'reward_relationship_program_versions',
  {
    id: text('id').primaryKey(),
    programId: text('program_id').notNull(),
    terms: text('terms', { mode: 'json' }).notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({ byProgram: index('idx_reward_relationship_program_versions_program').on(t.programId) }),
);

export const rewardRelationshipProfiles = sqliteTable(
  'reward_relationship_profiles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    profileKey: text('profile_key').notNull().unique(),
    programId: text('program_id').notNull(),
    programVersionId: text('program_version_id'),
    effectiveFrom: text('effective_from').notNull(),
    effectiveTo: text('effective_to'),
    ownershipScope: text('ownership_scope', { enum: ['individual', 'household'] }).notNull(),
    evidenceMode: text('evidence_mode', {
      enum: ['linked_accounts', 'manual_balance', 'issuer_reported_tier'],
    }).notNull(),
    balanceMinor: integer('balance_minor'),
    currency: text('currency'),
    measurementDate: text('measurement_date'),
    issuerTierId: text('issuer_tier_id'),
    notes: text('notes').notNull().default(''),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    byProgram: index('idx_reward_relationship_profiles_program').on(t.programId, t.effectiveFrom),
  }),
);

export const rewardRelationshipProfileAccounts = sqliteTable(
  'reward_relationship_profile_accounts',
  {
    profileId: integer('profile_id')
      .notNull()
      .references(() => rewardRelationshipProfiles.id, { onDelete: 'cascade' }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
  },
  (t) => ({
    pk: uniqueIndex('uniq_reward_relationship_profile_account').on(t.profileId, t.accountId),
  }),
);

export const rewardRelationshipBalanceSamples = sqliteTable(
  'reward_relationship_balance_samples',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    profileId: integer('profile_id')
      .notNull()
      .references(() => rewardRelationshipProfiles.id, { onDelete: 'cascade' }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    accountKind: text('account_kind').notNull(),
    currency: text('currency').notNull(),
    date: text('sample_date').notNull(),
    balanceMinor: integer('balance_minor').notNull(),
  },
  (t) => ({
    uniqueSample: uniqueIndex('uniq_reward_relationship_sample').on(
      t.profileId,
      t.accountId,
      t.date,
    ),
    byProfileDate: index('idx_reward_relationship_samples_profile_date').on(t.profileId, t.date),
  }),
);

export const rewardAccountTermsRecords = sqliteTable(
  'reward_account_terms_records',
  {
    id: text('id').primaryKey(),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => paymentProducts.id, { onDelete: 'restrict' }),
    variantId: text('variant_id'),
    effectiveFrom: text('effective_from').notNull(),
    effectiveTo: text('effective_to'),
    observedAt: text('observed_at').notNull(),
    recordedAt: text('recorded_at').notNull(),
    provenance: text('provenance', { enum: ['issuer_document', 'user_supplied'] }).notNull(),
    source: text('source', { mode: 'json' }),
    accountOpenedDate: text('account_opened_date'),
    cardmemberYearAnchorDate: text('cardmember_year_anchor_date'),
    notes: text('notes').notNull().default(''),
    overrides: text('overrides', { mode: 'json' }).notNull().default('[]'),
  },
  (t) => ({
    byAccountDate: index('idx_reward_account_terms_account_date').on(
      t.accountId,
      t.productId,
      t.effectiveFrom,
    ),
  }),
);

export const rewardAccountOffers = sqliteTable(
  'reward_account_offers',
  {
    id: text('id').primaryKey(),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => paymentProducts.id, { onDelete: 'restrict' }),
    terms: text('terms', { mode: 'json' }).notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({ byAccount: index('idx_reward_account_offers_account').on(t.accountId, t.productId) }),
);

export const rewardAccountOfferStates = sqliteTable(
  'reward_account_offer_states',
  {
    offerId: text('offer_id')
      .primaryKey()
      .references(() => rewardAccountOffers.id, { onDelete: 'cascade' }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    received: text('received', { enum: ['unknown', 'no', 'yes'] })
      .notNull()
      .default('unknown'),
    accepted: text('accepted', { enum: ['unknown', 'no', 'yes'] })
      .notNull()
      .default('unknown'),
    acceptedAt: text('accepted_at'),
    activated: text('activated', { enum: ['unknown', 'no', 'yes'] })
      .notNull()
      .default('unknown'),
    activatedAt: text('activated_at'),
    payoutStatus: text('payout_status', {
      enum: ['unknown', 'not_received', 'received'],
    })
      .notNull()
      .default('unknown'),
    payoutReceivedDate: text('payout_received_date'),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({ byAccount: index('idx_reward_account_offer_states_account').on(t.accountId) }),
);

export const rewardForeignTransactionEvidence = sqliteTable(
  'reward_foreign_transaction_evidence',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    transactionId: integer('transaction_id')
      .notNull()
      .unique()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['domestic', 'foreign', 'unknown'] }).notNull(),
    provenance: text('provenance', {
      enum: ['issuer_settlement', 'imported', 'user_supplied'],
    }).notNull(),
    originalAmountMinor: integer('original_amount_minor'),
    originalCurrency: text('original_currency'),
    notes: text('notes').notNull().default(''),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    byTransaction: index('idx_reward_foreign_transaction_evidence_transaction').on(t.transactionId),
  }),
);

export const rewardFxRateAssumptions = sqliteTable(
  'reward_fx_rate_assumptions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    assumptionId: text('assumption_id').notNull().unique(),
    sourceCurrency: text('source_currency').notNull(),
    targetCurrency: text('target_currency').notNull(),
    rateNumerator: integer('rate_numerator').notNull(),
    rateDenominator: integer('rate_denominator').notNull(),
    rounding: text('rounding', { enum: ['floor', 'nearest', 'ceil'] }).notNull(),
    effectiveFrom: text('effective_from').notNull(),
    effectiveTo: text('effective_to'),
    observedAt: text('observed_at').notNull(),
    provenance: text('provenance', { enum: ['issuer_settlement', 'user_supplied'] }).notNull(),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    byPairDate: index('idx_reward_fx_rate_assumptions_pair_date').on(
      t.sourceCurrency,
      t.targetCurrency,
      t.effectiveFrom,
    ),
  }),
);

/** Raw issuer statement imports are immutable, local-only audit records. */
export const rewardStatementImports = sqliteTable(
  'reward_statement_imports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    importKey: text('import_key').notNull().unique(),
    issuer: text('issuer').notNull(),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    productId: text('product_id'),
    productVersionId: text('product_version_id'),
    sourceName: text('source_name').notNull().default(''),
    rawRows: text('raw_rows', { mode: 'json' }).notNull(),
    rowCount: integer('row_count').notNull().default(0),
    importedAt: text('imported_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({ byAccount: index('idx_reward_statement_imports_account').on(t.accountId) }),
);

export const rewardStatementPeriods = sqliteTable(
  'reward_statement_periods',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    importId: integer('import_id')
      .notNull()
      .references(() => rewardStatementImports.id, { onDelete: 'cascade' }),
    periodKey: text('period_key').notNull(),
    issuer: text('issuer').notNull(),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    productId: text('product_id'),
    productVersionId: text('product_version_id'),
    periodFrom: text('period_from').notNull(),
    periodTo: text('period_to').notNull(),
    statementDate: text('statement_date').notNull(),
    currency: text('currency').notNull(),
    status: text('status', { enum: ['complete', 'partial', 'unknown'] }).notNull(),
    totals: text('totals', { mode: 'json' }),
    notes: text('notes').notNull().default(''),
  },
  (t) => ({
    uniqueImportPeriod: uniqueIndex('uniq_reward_statement_period_import_key').on(
      t.importId,
      t.periodKey,
    ),
    byAccountDate: index('idx_reward_statement_periods_account_date').on(
      t.accountId,
      t.periodFrom,
      t.periodTo,
    ),
  }),
);

export const rewardStatementLines = sqliteTable(
  'reward_statement_lines',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    importId: integer('import_id')
      .notNull()
      .references(() => rewardStatementImports.id, { onDelete: 'cascade' }),
    periodId: integer('period_id')
      .notNull()
      .references(() => rewardStatementPeriods.id, { onDelete: 'cascade' }),
    lineId: text('line_id').notNull(),
    sourceRowHash: text('source_row_hash').notNull(),
    postedDate: text('posted_date').notNull(),
    kind: text('kind', {
      enum: ['earned', 'redemption', 'adjustment', 'reversal', 'fee', 'unknown'],
    }).notNull(),
    rewardCurrencyId: text('reward_currency_id'),
    unitsNumerator: integer('units_numerator'),
    unitsDenominator: integer('units_denominator'),
    valueMinor: integer('value_minor'),
    description: text('description').notNull().default(''),
    mappingStatus: text('mapping_status', {
      enum: ['mapped', 'unmapped', 'ambiguous', 'excluded'],
    }).notNull(),
    raw: text('raw', { mode: 'json' }),
  },
  (t) => ({
    uniqueImportHash: uniqueIndex('uniq_reward_statement_line_import_hash').on(
      t.importId,
      t.sourceRowHash,
    ),
    uniqueImportLine: uniqueIndex('uniq_reward_statement_line_import_line').on(
      t.importId,
      t.lineId,
    ),
    byPeriod: index('idx_reward_statement_lines_period').on(t.periodId),
  }),
);

export const optimizerRuns = sqliteTable(
  'optimizer_runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    goal: text('goal', { enum: ['current_cards', 'one_other_card', 'acquisition'] }).notNull(),
    observationFrom: text('observation_from').notNull(),
    observationTo: text('observation_to').notNull(),
    projectionFrom: text('projection_from').notNull(),
    projectionTo: text('projection_to').notNull(),
    termsAsOf: text('terms_as_of').notNull(),
    engineVersion: text('engine_version').notNull(),
    catalogHash: text('catalog_hash').notNull(),
    request: text('request', { mode: 'json' }).notNull(),
    result: text('result', { mode: 'json' }).notNull(),
    label: text('label').notNull().default(''),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({ byCreated: index('idx_optimizer_runs_created').on(t.createdAt) }),
);

export const rewardStatementReconciliations = sqliteTable(
  'reward_statement_reconciliations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    periodId: integer('period_id')
      .notNull()
      .references(() => rewardStatementPeriods.id, { onDelete: 'cascade' }),
    optimizerRunId: integer('optimizer_run_id').references(() => optimizerRuns.id, {
      onDelete: 'set null',
    }),
    status: text('status', { enum: ['matched', 'unmatched', 'excluded', 'ambiguous'] }).notNull(),
    result: text('result', { mode: 'json' }).notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    uniquePeriodRun: uniqueIndex('uniq_reward_statement_reconciliation_period_run').on(
      t.periodId,
      t.optimizerRunId,
    ),
    byPeriod: index('idx_reward_statement_reconciliations_period').on(t.periodId),
  }),
);

/** Immutable renewal-cycle decision analyses, including exact input snapshots. */
export const rewardRenewalPlans = sqliteTable(
  'reward_renewal_plans',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    input: text('input', { mode: 'json' }).notNull(),
    result: text('result', { mode: 'json' }).notNull(),
    label: text('label').notNull().default(''),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    byAccount: index('idx_reward_renewal_plans_account').on(t.accountId),
    byCreated: index('idx_reward_renewal_plans_created').on(t.createdAt),
  }),
);

/** User-owned reward-category mappings, kept separate from budgeting categories. */
export const rewardCategoryOverrides = sqliteTable(
  'reward_category_overrides',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    scope: text('scope', { enum: ['merchant', 'description', 'budget_category', 'mcc'] }).notNull(),
    matchValue: text('match_value').notNull(),
    rewardCategoryId: text('reward_category_id').notNull(),
    confidenceBps: integer('confidence_bps').notNull().default(10_000),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    uniqueScopeValue: uniqueIndex('uniq_reward_category_override_scope_value').on(
      t.scope,
      t.matchValue,
    ),
  }),
);

/** User-entered effective-dated category elections for selectable reward rules. */
export const rewardCategoryElections = sqliteTable(
  'reward_category_elections',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    electionKey: text('election_key').notNull(),
    effectiveFrom: text('effective_from').notNull(),
    effectiveTo: text('effective_to'),
    categoryIds: text('category_ids', { mode: 'json' }).notNull(),
    maxSelections: integer('max_selections'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    uniqueKeyDate: uniqueIndex('uniq_reward_category_election_key_date').on(
      t.electionKey,
      t.effectiveFrom,
    ),
    byEffectiveDate: index('idx_reward_category_election_effective').on(
      t.electionKey,
      t.effectiveFrom,
    ),
  }),
);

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

/**
 * A dated "this account really held $X" record — from a statement, the balance
 * column of an imported CSV, or physically counting cash. Append-only: a
 * correction is a new row rather than an update, so what was asserted when stays
 * auditable. `computedBalance` freezes what the ledger said at the time, which is
 * what makes a later drift visible.
 */
export const balanceAssertions = sqliteTable(
  'balance_assertions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    asOfDate: text('as_of_date').notNull(),
    assertedBalance: integer('asserted_balance').notNull(),
    computedBalance: integer('computed_balance').notNull(),
    source: text('source', { enum: ['statement', 'csv_balance_column', 'manual'] })
      .notNull()
      .default('manual'),
    adjustmentTxnId: integer('adjustment_txn_id').references(() => transactions.id, {
      onDelete: 'set null',
    }),
    notes: text('notes').notNull().default(''),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => ({
    byAccountDate: index('idx_balance_assertions_account_date').on(t.accountId, t.asOfDate),
  }),
);

export type Account = typeof accounts.$inferSelect;
export type BalanceAssertion = typeof balanceAssertions.$inferSelect;
export type NewBalanceAssertion = typeof balanceAssertions.$inferInsert;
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
export type AlertDismissalRow = typeof alertDismissals.$inferSelect;
export type PaymentProduct = typeof paymentProducts.$inferSelect;
export type NewPaymentProduct = typeof paymentProducts.$inferInsert;
export type PaymentProductVersion = typeof paymentProductVersions.$inferSelect;
export type NewPaymentProductVersion = typeof paymentProductVersions.$inferInsert;
export type RewardCurrency = typeof rewardCurrencies.$inferSelect;
export type RewardCap = typeof rewardCaps.$inferSelect;
export type RewardRule = typeof rewardRules.$inferSelect;
export type ProductCost = typeof productCosts.$inferSelect;
export type CatalogSource = typeof catalogSources.$inferSelect;
export type AccountProductLink = typeof accountProductLinks.$inferSelect;
export type AccountRewardProfile = typeof accountRewardProfiles.$inferSelect;
export type OptimizerRun = typeof optimizerRuns.$inferSelect;
export type RewardRelationshipProfileRow = typeof rewardRelationshipProfiles.$inferSelect;
export type RewardRelationshipProgramVersionRow =
  typeof rewardRelationshipProgramVersions.$inferSelect;
export type RewardRelationshipBalanceSampleRow =
  typeof rewardRelationshipBalanceSamples.$inferSelect;
export type RewardAccountTermsRecordRow = typeof rewardAccountTermsRecords.$inferSelect;
export type RewardAccountOfferRow = typeof rewardAccountOffers.$inferSelect;
export type RewardAccountOfferStateRow = typeof rewardAccountOfferStates.$inferSelect;
export type RewardForeignTransactionEvidenceRow =
  typeof rewardForeignTransactionEvidence.$inferSelect;
export type RewardFxRateAssumptionRow = typeof rewardFxRateAssumptions.$inferSelect;
export type RewardStatementImportRow = typeof rewardStatementImports.$inferSelect;
export type RewardStatementPeriodRow = typeof rewardStatementPeriods.$inferSelect;
export type RewardStatementLineRow = typeof rewardStatementLines.$inferSelect;
export type RewardStatementReconciliationRow = typeof rewardStatementReconciliations.$inferSelect;
export type RewardRenewalPlanRow = typeof rewardRenewalPlans.$inferSelect;
