import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  sql,
} from 'drizzle-orm';
import {
  parseCsv,
  parsePositions,
  BUILTIN_POSITIONS_ADAPTERS,
  parseAdapterConfig,
  accountClass as classOfAccount,
  liquidityTier as tierOfAccount,
  balanceSummary as calcBalanceSummary,
  dailyBalances as calcDailyBalances,
  reconcile as calcReconcile,
  classifyTransactions,
  createDedupContext,
  categorize,
  normalizeDescription,
  deriveMerchant,
  detectRecurring,
  saltedContentHash,
  fileContentHash,
  wouldCreateCycle,
  findCategoryConflict,
  ruleMatcherSchema,
  spendingByCategory as calcSpending,
  incomeByCategory as calcIncome,
  cashFlowByMonth,
  netWorthOverTime,
  monthBounds,
  currentMonth,
  budgetProgress as calcBudgetProgress,
  goalProgress as calcGoalProgress,
  billStatus as calcBillStatus,
  nextDueDate,
  buildAlerts,
  rewardCapPeriodKey,
  buildRewardSelectionRequirements,
  projectRewardSpend,
  computeCostBasis,
  investmentIncome,
  QUANTITY_SCALE,
  BUILTIN_REWARD_CATALOG,
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  REWARD_CATEGORIES,
  optimizeCatchAllPortfolioTimeline,
  optimizeRewardAcquisition,
  parseRewardCategoryElection,
  parseRewardAcquisitionProfile,
  parseRewardAcquisitionOffer,
  parseRewardAccountOffer,
  parseRewardAccountOfferState,
  parseRewardAccountTermsRecord,
  parseRewardFxRateAssumption,
  parseRewardSpendItem,
  parseRewardRelationshipProfile,
  parseRewardRelationshipProgramVersion,
  parseRewardValuationProfile,
  parseRewardStatementImport,
  parseRewardProductVersion,
  parseRewardRenewalScenario,
  reconcileRewardStatement as reconcileRewardStatementCore,
  resolveRewardCategory,
  resolveRewardAccountTerms,
  validateRewardAccountTermsRecords,
  evaluateRewardAccountOffers,
  evaluateRewardProduct,
  evaluateRewardRenewal,
  fnv1a64,
  type Rule,
  type RuleMatcher,
  type AnalyticsTxn,
  type CategoryKind,
  type RecurringSeries,
  type CostBasisMethod,
  type InvestmentTxn,
  type NormalizedAction,
  type RewardCatalogProduct,
  type RewardProductVersion,
  type RewardProductTimeline,
  type RewardSpendItem,
  type RewardCategoryId,
  type RewardCategoryElection,
  type RewardCategoryMappingInput,
  type RewardSelectionRequirement,
  type RewardRatio,
  type RewardValuationProfile,
  type RewardValuationApplication,
  type RewardAcquisitionCandidate,
  type RewardAcquisitionProfile,
  type RewardAccountTermsResolution,
  type RewardRelationshipProfile,
  type RewardRelationshipProgramVersion,
  type RewardFxRateAssumption,
  type RewardStatementLine,
  type RewardStatementPeriod,
  type RewardRenewalAnalysis,
  type RewardRenewalScenario,
  type AlertPreferences,
  type AlertRewardCapInput,
} from '@shiso/core';
import type { DB } from './db/client.js';
import {
  accounts,
  accountProductLinks,
  accountRewardProfiles,
  accountAcquisitionProfiles,
  rewardRelationshipProfiles,
  rewardRelationshipProgramVersions,
  rewardRelationshipProfileAccounts,
  rewardRelationshipBalanceSamples,
  rewardAccountTermsRecords,
  rewardAccountOffers,
  rewardAccountOfferStates,
  rewardForeignTransactionEvidence,
  rewardFxRateAssumptions,
  rewardStatementImports,
  rewardStatementPeriods,
  rewardStatementLines,
  rewardStatementReconciliations,
  rewardRenewalPlans,
  alertDismissals,
  adapters,
  attachments,
  bills,
  budgets,
  catalogSources,
  balanceAssertions,
  categories,
  goals,
  holdingSnapshotItems,
  holdingSnapshots,
  importBatches,
  investmentTransactions,
  optimizerRuns,
  paymentProducts,
  paymentProductVersions,
  productCosts,
  productVersionSources,
  rewardCaps,
  rewardCurrencies,
  rewardCategoryOverrides,
  rewardCategoryElections,
  rewardRules,
  rules,
  securities,
  settings,
  tags,
  transactionSplits,
  transactionImportIdentities,
  transactionTags,
  transactions,
} from './db/schema.js';
import type { PriceProviderFactory } from './prices/types.js';
import { EXPORT_VERSION, validateExportBundle } from './backup.js';
import type {
  AccountDTO,
  BalanceSummaryDTO,
  BalancePointDTO,
  BalanceAssertionDTO,
  ReconcileAccountInput,
  ReconcileResultDTO,
  AddAttachmentInput,
  AdapterDTO,
  AlertDTO,
  AnalyticsFilter,
  AttachmentDTO,
  AttachmentData,
  BudgetDTO,
  BudgetProgressDTO,
  BulkTxnPatch,
  CategoryDTO,
  CreateAccountInput,
  CreateCategoryInput,
  BillDTO,
  CreateBillInput,
  CreateGoalInput,
  CreateRuleInput,
  CreateTxnInput,
  ExportBundle,
  GoalDTO,
  HoldingSnapshotDTO,
  ImportBatchDTO,
  ImportFileMatch,
  ImportPreview,
  ImportRequest,
  ImportResult,
  InvestmentReportDTO,
  MerchantTotal,
  NamedCategoryTotal,
  PriceConfigDTO,
  PriceRefreshResult,
  PositionsImportPreview,
  PositionsImportRequest,
  PositionsImportResult,
  ReviewItemDTO,
  RuleDTO,
  ShisoApi,
  SnapshotHoldingDTO,
  SplitDTO,
  SplitInput,
  TagDTO,
  TagWithCount,
  TransactionDTO,
  TxnPage,
  TxnQuery,
  UpdateBillInput,
  UpdateCategoryInput,
  UpdateGoalInput,
  UpdateRuleInput,
  UpdateTxnInput,
  AccountProductLinkDTO,
  CreateCustomRewardProductInput,
  CustomRewardProductVersionInput,
  RewardOptimizerRunDTO,
  RewardOptimizerRunInput,
  RewardOptimizerRunResult,
  RewardRelationshipProfileDTO,
  SaveRewardRelationshipProfileInput,
  RewardAccountTermsRecordDTO,
  CreateRewardAccountTermsRecordInput,
  RewardAccountOfferDTO,
  CreateRewardAccountOfferInput,
  SaveRewardAccountOfferStateInput,
  RewardCategoryOverrideDTO,
  RewardCategoryOverrideScope,
  RewardCategoryElectionDTO,
  SaveRewardCategoryElectionInput,
  SaveRewardCategoryOverrideInput,
  UpdateRewardOptimizerRunInput,
  RewardProductDTO,
  RewardSpendPreviewDTO,
  RewardSpendPreviewItemDTO,
  RewardSpendPreviewRequest,
  RewardProjectionDTO,
  RewardProjectionRequest,
  RewardProjectionSensitivity,
  SetAccountProductLinkInput,
  RewardValuationProfileDTO,
  SaveRewardValuationProfileInput,
  RewardAcquisitionProfileDTO,
  RewardAcquisitionRunResult,
  SaveRewardAcquisitionProfileInput,
  RewardForeignSpendEvidenceDTO,
  SaveRewardForeignSpendEvidenceInput,
  RewardFxRateAssumptionDTO,
  SaveRewardFxRateAssumptionInput,
  ImportRewardStatementInput,
  RewardStatementImportDTO,
  RewardStatementPeriodDTO,
  RewardStatementLineDTO,
  RewardStatementReconciliationDTO,
  ReconcileRewardStatementInput,
  RewardRenewalPlanDTO,
  RewardRenewalRunInput,
  RewardRenewalScenarioInput,
  UpdateRewardRenewalPlanInput,
  AlertDismissalDTO,
  AlertPreferencesDTO,
} from '../shared/api.js';

/**
 * The concrete backend: implements the ShisoApi contract over the SQLite/Drizzle
 * database and the pure @shiso/core logic. Deliberately free of any Electron
 * imports so it can be exercised headlessly (see scripts/smoke.ts) and unit
 * tested. The IPC layer (./ipc.ts) is the only thing that knows about Electron.
 */
type AcctType = (typeof accounts.$inferSelect)['type'];

/** Injected, side-effecting dependencies. Kept optional so headless tests can run
 * without them and inject fakes (e.g. a price provider that returns canned quotes
 * instead of hitting the network). */
export interface BackendDeps {
  priceProviderFactory?: PriceProviderFactory;
}

const PRICE_CONFIG_KEY = 'priceProvider';
const DEFAULT_PRICE_CONFIG: PriceConfigDTO = { enabled: false, provider: 'twelvedata', apiKey: '' };
const ALERT_PREFERENCES_KEY = 'rewardAlertPreferences';
const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  rewardElectionDueDays: 14,
  rewardCapNearFraction: 0.9,
};

export function createBackend(db: DB, deps: BackendDeps = {}): ShisoApi {
  // ---- helpers -------------------------------------------------------------

  const loadRules = (): Rule[] =>
    db
      .select()
      .from(rules)
      .all()
      .map((r) => ({
        id: r.id,
        priority: r.priority,
        matcher: r.matcher as Rule['matcher'],
        categoryId: r.categoryId,
        enabled: r.enabled,
      }));

  const toAnalyticsTxns = (rows: (typeof transactions.$inferSelect)[]): AnalyticsTxn[] => {
    const kinds = categoryKinds();
    const kindOf = (categoryId: number | null) =>
      categoryId != null ? (kinds.get(categoryId) ?? null) : null;
    // Split lines override a transaction's own category for spending/cash-flow.
    // The splits table only holds rows for explicitly-split transactions, so it's
    // small — load it whole rather than risk SQLite's bound-variable limit.
    const splitsByTxn = new Map<number, (typeof transactionSplits.$inferSelect)[]>();
    for (const s of db.select().from(transactionSplits).all()) {
      const arr = splitsByTxn.get(s.transactionId);
      if (arr) arr.push(s);
      else splitsByTxn.set(s.transactionId, [s]);
    }
    const out: AnalyticsTxn[] = [];
    for (const t of rows) {
      const splits = splitsByTxn.get(t.id);
      if (splits && splits.length > 0) {
        // Expand into one row per split line. Lines sum to the parent amount, so
        // net worth is unchanged while spending is attributed per split category.
        for (const s of splits) {
          out.push({
            postedDate: t.postedDate,
            amount: s.amount,
            accountId: t.accountId,
            categoryId: s.categoryId,
            isTransfer: t.isTransfer,
            kind: kindOf(s.categoryId),
          });
        }
      } else {
        out.push({
          postedDate: t.postedDate,
          amount: t.amount,
          accountId: t.accountId,
          categoryId: t.categoryId,
          isTransfer: t.isTransfer,
          // Kind drives income-vs-expense so refunds net correctly; null = uncategorized.
          kind: kindOf(t.categoryId),
        });
      }
    }
    return out;
  };

  const analyticsRows = (filter: AnalyticsFilter): (typeof transactions.$inferSelect)[] => {
    const conds = [];
    if (filter.accountIds?.length) conds.push(inArray(transactions.accountId, filter.accountIds));
    if (filter.from) conds.push(gte(transactions.postedDate, filter.from));
    if (filter.to) conds.push(lte(transactions.postedDate, filter.to));
    return db
      .select()
      .from(transactions)
      .where(conds.length ? and(...conds) : undefined)
      .all();
  };

  const categoryNames = (): Map<number, string> => {
    const map = new Map<number, string>();
    for (const c of db.select().from(categories).all()) map.set(c.id, c.name);
    return map;
  };

  const categoryKinds = (): Map<number, CategoryKind> => {
    const map = new Map<number, CategoryKind>();
    for (const c of db.select().from(categories).all()) map.set(c.id, c.kind);
    return map;
  };

  /** Map each category to all of its descendant ids (for group/parent budgets). */
  const buildDescendants = (): Map<number, number[]> => {
    const cats = db
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories)
      .all();
    const childrenOf = new Map<number, number[]>();
    for (const c of cats) {
      if (c.parentId != null) {
        const arr = childrenOf.get(c.parentId);
        if (arr) arr.push(c.id);
        else childrenOf.set(c.parentId, [c.id]);
      }
    }
    const descOf = new Map<number, number[]>();
    const collect = (id: number): number[] => {
      const cached = descOf.get(id);
      if (cached) return cached;
      const out: number[] = [];
      for (const child of childrenOf.get(id) ?? []) out.push(child, ...collect(child));
      descOf.set(id, out);
      return out;
    };
    for (const c of cats) collect(c.id);
    return descOf;
  };

  // One-time backfill: fill `merchant` for rows that predate the column (a SQL
  // migration can't run deriveMerchant). Idempotent — only touches empty
  // merchants that have a description, so it no-ops on every start after the first.
  const backfillMerchants = () => {
    const rows = db
      .select({ id: transactions.id, description: transactions.description })
      .from(transactions)
      .where(and(eq(transactions.merchant, ''), ne(transactions.description, '')))
      .all();
    if (rows.length === 0) return;
    db.transaction(() => {
      for (const r of rows) {
        const m = deriveMerchant(r.description);
        if (m) db.update(transactions).set({ merchant: m }).where(eq(transactions.id, r.id)).run();
      }
    });
  };
  backfillMerchants();

  // ---- accounts ------------------------------------------------------------

  /**
   * Attach the derived fields the UI needs — current balance, activity, and the
   * class/liquidity classification — to raw account rows. The balance map and
   * activity map are gathered once for the whole set, so this stays a single
   * query regardless of how many accounts there are.
   */
  const toAccountDTOs = (rows: (typeof accounts.$inferSelect)[]): AccountDTO[] => {
    const asOf = todayISO();
    const balances = allAccountBalances(asOf);
    const activity = new Map(
      db
        .select({
          accountId: transactions.accountId,
          lastDate: sql<string | null>`max(${transactions.postedDate})`,
          count: sql<number>`count(*)`,
        })
        .from(transactions)
        .groupBy(transactions.accountId)
        .all()
        .map((row) => [row.accountId, row]),
    );

    return rows.map((row) => ({
      ...row,
      balance: balances.get(row.id) ?? row.startingBalance,
      balanceAsOf: asOf,
      lastTransactionDate: activity.get(row.id)?.lastDate ?? null,
      transactionCount: activity.get(row.id)?.count ?? 0,
      // No stored override yet — Phase 6 adds the column; until then every tier
      // is derived from the account type.
      liquidityTier: tierOfAccount({ type: row.type }),
      accountClass: classOfAccount(row.type),
    }));
  };

  const toAccountDTO = (row: typeof accounts.$inferSelect): AccountDTO => toAccountDTOs([row])[0]!;

  const listAccounts = async (): Promise<AccountDTO[]> =>
    toAccountDTOs(db.select().from(accounts).orderBy(asc(accounts.name)).all());

  const balanceSummary = async (): Promise<BalanceSummaryDTO> =>
    calcBalanceSummary(
      (await listAccounts()).map((a) => ({
        type: a.type,
        currency: a.currency,
        balance: a.balance,
      })),
    );

  const accountBalanceHistory = async (
    accountId: number,
    range: { from?: string; to?: string } = {},
  ): Promise<BalancePointDTO[]> => {
    const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
    if (!account) throw new Error(`Unknown account: ${accountId}`);
    const rows = db
      .select({ postedDate: transactions.postedDate, amount: transactions.amount })
      .from(transactions)
      .where(eq(transactions.accountId, accountId))
      .all();
    return calcDailyBalances(rows, {
      startingBalance: account.startingBalance,
      startingBalanceDate: account.startingBalanceDate,
      from: range.from,
      // Default the tail to today so the series does not stop at the last
      // transaction — a dormant account still has a balance now.
      to: range.to ?? todayISO(),
    });
  };

  // ---- balance assertions / reconciliation ---------------------------------

  /**
   * Resolve a category by name and kind, creating it when absent.
   *
   * The reconcile flows need categories that no existing database has, and
   * `seedCategories` only runs on an empty table — so appending to
   * DEFAULT_CATEGORIES would reach new databases only. Matching on **name and
   * kind together** matters: a user who already has an *expense* category called
   * "Adjustment" must not have transfer-kind balance corrections filed into it,
   * and `categories` has no unique index on name, so a same-named pair of
   * different kinds is legal and correct.
   */
  const findOrCreateCategory = (name: string, kind: 'income' | 'expense' | 'transfer'): number => {
    const existing = db
      .select({ id: categories.id })
      .from(categories)
      .where(and(sql`lower(${categories.name}) = lower(${name})`, eq(categories.kind, kind)))
      .get();
    if (existing) return existing.id;
    const [row] = db
      .insert(categories)
      .values({ name, kind, parentId: null })
      .returning({ id: categories.id })
      .all();
    return row!.id;
  };

  const toAssertionDTO = (row: typeof balanceAssertions.$inferSelect): BalanceAssertionDTO => ({
    ...row,
    delta: row.assertedBalance - row.computedBalance,
    status:
      row.assertedBalance === row.computedBalance
        ? 'balanced'
        : row.assertedBalance > row.computedBalance
          ? 'short'
          : 'over',
  });

  const listBalanceAssertions = async (accountId: number): Promise<BalanceAssertionDTO[]> =>
    db
      .select()
      .from(balanceAssertions)
      .where(eq(balanceAssertions.accountId, accountId))
      .orderBy(desc(balanceAssertions.asOfDate), desc(balanceAssertions.id))
      .all()
      .map(toAssertionDTO);

  /**
   * Record what an account really held on a date, and optionally post an
   * adjustment to make the ledger agree.
   *
   * The *meaning* of a discrepancy depends on the account, so the correction
   * does too. For a bank account a gap means the ledger is wrong — a missed
   * import — so the fix is a transfer-kind "Adjustment" that must not distort
   * spending. For a wallet it means the ledger is incomplete: cash really was
   * spent or received without being recorded, so the fix is a **real expense or
   * income**. One mechanism, two semantics, chosen by account type.
   */
  const reconcileAccount = async (input: ReconcileAccountInput): Promise<ReconcileResultDTO> => {
    const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
    if (!account) throw new Error(`Unknown account: ${input.accountId}`);

    const asOfDate = input.asOfDate;
    const computed = combinedBalance([account.id], asOfDate);
    const result = calcReconcile(computed, input.assertedBalance);

    const assertionId = db.transaction((): number => {
      let adjustmentTxnId: number | null = null;

      if (input.createAdjustment && result.delta !== 0) {
        // A wallet's drift is real unrecorded activity; a bank's is a ledger error.
        const isWallet = account.type === 'cash';
        const categoryId =
          input.categoryId ??
          (isWallet
            ? result.delta < 0
              ? findOrCreateCategory('Cash spending', 'expense')
              : findOrCreateCategory('Cash income', 'income')
            : findOrCreateCategory('Adjustment', 'transfer'));

        const description = isWallet
          ? result.delta < 0
            ? 'Unrecorded cash spending'
            : 'Unrecorded cash received'
          : 'Balance adjustment';

        const [txn] = db
          .insert(transactions)
          .values({
            accountId: account.id,
            postedDate: asOfDate,
            amount: result.delta,
            description,
            normalizedDescription: normalizeDescription(description),
            merchant: '',
            // Salted so an adjustment can never collide with a real row, and so
            // two reconciles of the same gap remain distinct rows.
            contentHash: saltedContentHash(asOfDate, result.delta, description, randomUUID()),
            categoryId,
            isTransfer: !isWallet,
            source: 'manual',
            notes: 'Created by reconciliation',
          })
          .returning({ id: transactions.id })
          .all();
        adjustmentTxnId = txn!.id;
      }

      const [row] = db
        .insert(balanceAssertions)
        .values({
          accountId: account.id,
          asOfDate,
          assertedBalance: input.assertedBalance,
          computedBalance: computed,
          source: input.source ?? 'manual',
          adjustmentTxnId,
          notes: input.notes ?? '',
        })
        .returning({ id: balanceAssertions.id })
        .all();
      return row!.id;
    });

    const saved = db
      .select()
      .from(balanceAssertions)
      .where(eq(balanceAssertions.id, assertionId))
      .get()!;
    return { assertion: toAssertionDTO(saved), ...result };
  };

  /**
   * Turn an imported CSV's own balance column into a balance assertion — free
   * reconciliation on every import, with no extra work from the user.
   *
   * The institution's running balance on its newest row *is* an authoritative
   * statement of what the account held that day. Rows sharing that date with
   * disagreeing balances are ambiguous (the file's row order is not reliable
   * enough to pick the true last one), so nothing is asserted rather than
   * guessing. Never creates an adjustment: this is evidence, and what to do
   * about a gap is the user's call.
   */
  const deriveAssertionsFromImport = async (
    batchId: number,
  ): Promise<BalanceAssertionDTO | null> => {
    const batch = db.select().from(importBatches).where(eq(importBatches.id, batchId)).get();
    if (!batch) return null;

    const withBalance = db
      .select({ postedDate: transactions.postedDate, balance: transactions.balance })
      .from(transactions)
      .where(and(eq(transactions.importBatchId, batchId), isNotNull(transactions.balance)))
      .all();
    if (withBalance.length === 0) return null;

    const latestDate = withBalance.reduce(
      (max, row) => (row.postedDate > max ? row.postedDate : max),
      withBalance[0]!.postedDate,
    );
    const onLatest = withBalance.filter((r) => r.postedDate === latestDate);
    const distinct = new Set(onLatest.map((r) => r.balance));
    if (distinct.size !== 1) return null; // ambiguous — say nothing

    const asserted = onLatest[0]!.balance!;

    // Idempotent: re-importing the same file must not stack identical evidence.
    const duplicate = db
      .select({ id: balanceAssertions.id })
      .from(balanceAssertions)
      .where(
        and(
          eq(balanceAssertions.accountId, batch.accountId),
          eq(balanceAssertions.asOfDate, latestDate),
          eq(balanceAssertions.source, 'csv_balance_column'),
          eq(balanceAssertions.assertedBalance, asserted),
        ),
      )
      .get();
    if (duplicate) return null;

    const { assertion } = await reconcileAccount({
      accountId: batch.accountId,
      asOfDate: latestDate,
      assertedBalance: asserted,
      source: 'csv_balance_column',
      createAdjustment: false,
      notes: `From ${batch.filename || 'imported file'}`,
    });
    return assertion;
  };

  const createAccount = async (input: CreateAccountInput): Promise<AccountDTO> => {
    const [row] = db
      .insert(accounts)
      .values({
        name: input.name,
        institution: input.institution ?? '',
        type: (input.type ?? 'checking') as AcctType,
        currency: input.currency ?? 'USD',
        startingBalance: input.startingBalance ?? 0,
        startingBalanceDate: input.startingBalanceDate ?? null,
        adapterId: input.adapterId ?? null,
        costBasisMethod: input.costBasisMethod ?? 'fifo',
      })
      .returning()
      .all();
    return toAccountDTO(row!);
  };

  const updateAccount = async (
    id: number,
    patch: Partial<CreateAccountInput>,
  ): Promise<AccountDTO> => {
    const [row] = db
      .update(accounts)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.institution !== undefined ? { institution: patch.institution } : {}),
        ...(patch.type !== undefined ? { type: patch.type as AcctType } : {}),
        ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
        ...(patch.startingBalance !== undefined ? { startingBalance: patch.startingBalance } : {}),
        ...(patch.startingBalanceDate !== undefined
          ? { startingBalanceDate: patch.startingBalanceDate }
          : {}),
        ...(patch.adapterId !== undefined ? { adapterId: patch.adapterId } : {}),
        ...(patch.costBasisMethod !== undefined ? { costBasisMethod: patch.costBasisMethod } : {}),
      })
      .where(eq(accounts.id, id))
      .returning()
      .all();
    return toAccountDTO(row!);
  };

  const deleteAccount = async (id: number): Promise<void> => {
    db.delete(accounts).where(eq(accounts.id, id)).run();
  };

  // ---- credit-card rewards optimizer --------------------------------------

  const rewardCatalog = new Map<string, RewardCatalogProduct>(
    BUILTIN_REWARD_CATALOG.map((product) => [product.id, product]),
  );

  /** Hydrate user-created products from the normalized catalog tables. Built-ins
   * stay in the source catalog so an app release can add immutable versions
   * without rewriting user data. */
  const hydratePersistedRewardProduct = (productId: string): RewardCatalogProduct | null => {
    const row = db.select().from(paymentProducts).where(eq(paymentProducts.id, productId)).get();
    if (!row) return null;
    const versions = db
      .select()
      .from(paymentProductVersions)
      .where(eq(paymentProductVersions.productId, productId))
      .all()
      .map((version) => {
        const caps = db
          .select()
          .from(rewardCaps)
          .where(eq(rewardCaps.productVersionId, version.id))
          .all();
        const capById = new Map(caps.map((cap) => [cap.id, cap]));
        const rules = db
          .select()
          .from(rewardRules)
          .where(eq(rewardRules.productVersionId, version.id))
          .all()
          .map((rule) => ({
            id: rule.id,
            kind: rule.kind,
            scope: rule.scope as RewardProductVersion['rules'][number]['scope'],
            earnRate: {
              numerator: rule.earnRateNumerator,
              denominator: rule.earnRateDenominator,
            },
            rewardCurrencyId: rule.rewardCurrencyId,
            redemptionValue: {
              numerator: rule.redemptionNumerator,
              denominator: rule.redemptionDenominator,
            },
            cap: rule.capId
              ? (() => {
                  const cap = capById.get(rule.capId);
                  return cap
                    ? {
                        id: cap.id,
                        metric: cap.metric,
                        amountMinor: cap.amountMinor,
                        period: cap.period,
                        anchorDate: cap.anchorDate ?? undefined,
                        sharedPoolId: cap.sharedPoolId ?? undefined,
                        splitTransactions: cap.splitTransactions,
                      }
                    : undefined;
                })()
              : undefined,
            requirements: (rule.requirements ??
              undefined) as RewardProductVersion['rules'][number]['requirements'],
            fallbackRuleId: rule.fallbackRuleId ?? undefined,
          }));
        const costs = db
          .select()
          .from(productCosts)
          .where(eq(productCosts.productVersionId, version.id))
          .all();
        return {
          id: version.id,
          productId: version.productId,
          variantId: version.variantId ?? undefined,
          displayName: version.displayName,
          productKind: version.productKind,
          status: version.status,
          currency: version.currency,
          effectiveFrom: version.effectiveFrom,
          effectiveTo: version.effectiveTo ?? undefined,
          recordedAt: version.recordedAt,
          supersedesVersionId: version.supersedesVersionId ?? undefined,
          baseRuleId: version.baseRuleId,
          calculation: version.calculation as RewardProductVersion['calculation'],
          dataQuality: version.dataQuality,
          rules,
          acquisitionOffers: Array.isArray(version.acquisitionOffers)
            ? version.acquisitionOffers.map((offer) => parseRewardAcquisitionOffer(offer))
            : undefined,
          costs: costs.length > 0 ? costs : undefined,
        } as RewardProductVersion;
      });
    return {
      id: row.id,
      issuer: row.issuer,
      slug: row.slug,
      productKind: row.productKind,
      versions,
    };
  };

  const loadRewardProduct = (productId: string): RewardCatalogProduct | null =>
    rewardCatalog.get(productId) ?? hydratePersistedRewardProduct(productId);

  const rewardProductDTO = (product: RewardCatalogProduct): RewardProductDTO => {
    const row = db
      .select({
        archived: paymentProducts.archived,
        origin: paymentProducts.origin,
        productKind: paymentProducts.productKind,
      })
      .from(paymentProducts)
      .where(eq(paymentProducts.id, product.id))
      .get();
    return {
      id: product.id,
      issuer: product.issuer,
      slug: product.slug,
      productKind: row?.productKind ?? product.productKind,
      origin: row?.origin ?? 'builtin',
      archived: row?.archived ?? false,
      versions: product.versions.map((version) => ({
        ...version,
        rules: version.rules.map((rule) => ({
          ...rule,
          requirements: rule.requirements ? [...rule.requirements] : undefined,
        })),
        costs: version.costs ? [...version.costs] : undefined,
        sources: version.sources ? [...version.sources] : undefined,
      })),
    };
  };

  const listRewardProducts = async (search = ''): Promise<RewardProductDTO[]> => {
    const query = search.trim().toLowerCase();
    const customProducts = db
      .select({ id: paymentProducts.id })
      .from(paymentProducts)
      .where(eq(paymentProducts.origin, 'user_custom'))
      .all()
      .map((row) => hydratePersistedRewardProduct(row.id))
      .filter((product): product is RewardCatalogProduct => Boolean(product));
    return [...rewardCatalog.values(), ...customProducts]
      .filter(
        (product, index, all) =>
          all.findIndex((candidate) => candidate.id === product.id) === index,
      )
      .filter(
        (product) =>
          !query ||
          `${product.issuer} ${product.slug} ${product.versions.map((v) => v.displayName).join(' ')}`
            .toLowerCase()
            .includes(query),
      )
      .sort((a, b) => a.issuer.localeCompare(b.issuer) || a.slug.localeCompare(b.slug))
      .map(rewardProductDTO);
  };

  const accountProductLinkDTO = (
    row: typeof accountProductLinks.$inferSelect,
  ): AccountProductLinkDTO => ({
    accountId: row.accountId,
    productId: row.productId,
    variantId: row.variantId,
    pinnedVersionId: row.pinnedVersionId,
    openedDate: row.openedDate,
    label: row.label,
    product: rewardCatalog.has(row.productId)
      ? rewardProductDTO(rewardCatalog.get(row.productId)!)
      : loadRewardProduct(row.productId)
        ? rewardProductDTO(loadRewardProduct(row.productId)!)
        : null,
  });

  const getAccountProductLink = async (
    accountId: number,
  ): Promise<AccountProductLinkDTO | null> => {
    const row = db
      .select()
      .from(accountProductLinks)
      .where(eq(accountProductLinks.accountId, accountId))
      .get();
    return row ? accountProductLinkDTO(row) : null;
  };

  const setAccountProductLink = async (
    accountId: number,
    input: SetAccountProductLinkInput,
  ): Promise<AccountProductLinkDTO> => {
    const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
    if (!account) throw new Error(`Unknown account: ${accountId}`);
    const product = loadRewardProduct(input.productId);
    if (!product) throw new Error(`Unknown reward product: ${input.productId}`);
    if (account.type !== product.productKind)
      throw new Error(
        `${product.productKind === 'debit_card' ? 'Debit-card' : 'Credit-card'} reward products can only be mapped to matching card accounts`,
      );
    const pinnedVersionId = input.pinnedVersionId ?? null;
    const variantId = input.variantId ?? null;
    if (pinnedVersionId && !product.versions.some((version) => version.id === pinnedVersionId))
      throw new Error(`Version ${pinnedVersionId} does not belong to ${input.productId}`);
    if (variantId && !product.versions.some((version) => version.variantId === variantId))
      throw new Error(`Variant ${variantId} does not belong to ${input.productId}`);
    db.insert(accountProductLinks)
      .values({
        accountId,
        productId: product.id,
        variantId,
        pinnedVersionId,
        openedDate: input.openedDate ?? null,
        label: input.label?.trim() ?? '',
        updatedAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: accountProductLinks.accountId,
        set: {
          productId: product.id,
          variantId,
          pinnedVersionId,
          openedDate: input.openedDate ?? null,
          label: input.label?.trim() ?? '',
          updatedAt: new Date().toISOString(),
        },
      })
      .run();
    const row = db
      .select()
      .from(accountProductLinks)
      .where(eq(accountProductLinks.accountId, accountId))
      .get();
    if (!row) throw new Error('Failed to save reward product mapping');
    return accountProductLinkDTO(row);
  };

  const deleteAccountProductLink = async (accountId: number): Promise<void> => {
    db.delete(accountProductLinks).where(eq(accountProductLinks.accountId, accountId)).run();
  };

  const assertDateRange = (from: string, to: string, label: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))
      throw new Error(`${label} dates must use YYYY-MM-DD`);
    if (from > to) throw new Error(`${label} start date must not be after its end date`);
  };

  const validateCustomRewardVersion = (input: CustomRewardProductVersionInput) => {
    if (!input.displayName.trim()) throw new Error('Custom product name is required');
    assertDateRange(input.effectiveFrom, input.effectiveTo ?? input.effectiveFrom, 'Effective');
    if (
      !Number.isInteger(input.baselineRateBps) ||
      input.baselineRateBps < 0 ||
      input.baselineRateBps > 10_000
    )
      throw new Error('Baseline rate must be an integer from 0 to 10,000 basis points');
    if (
      input.annualFeeMinor != null &&
      (!Number.isInteger(input.annualFeeMinor) || input.annualFeeMinor < 0)
    )
      throw new Error('Annual fee must be a non-negative integer in minor currency units');
    if (
      input.capAmountMinor != null &&
      (!Number.isInteger(input.capAmountMinor) || input.capAmountMinor <= 0)
    )
      throw new Error('A reward cap must be a positive integer in minor currency units');
    if (input.capAmountMinor != null && !input.capPeriod)
      throw new Error('A cap period is required when a cap amount is provided');
    if (input.capPeriod === 'cardmember_year' && !input.capAnchorDate)
      throw new Error('Cardmember-year caps require an anchor date');
    if (input.capAnchorDate)
      assertDateRange(input.capAnchorDate, input.capAnchorDate, 'Cap anchor');
    const offerIds = new Set<string>();
    for (const offer of input.acquisitionOffers ?? []) {
      const parsed = parseRewardAcquisitionOffer(offer);
      if (offerIds.has(parsed.id)) throw new Error(`Duplicate acquisition offer: ${parsed.id}`);
      offerIds.add(parsed.id);
    }
  };

  const customVersionRows = (
    productId: string,
    input: CustomRewardProductVersionInput,
    productKind: RewardProductVersion['productKind'],
  ): {
    version: typeof paymentProductVersions.$inferInsert;
    cap: typeof rewardCaps.$inferInsert | null;
    rule: typeof rewardRules.$inferInsert;
    cost: typeof productCosts.$inferInsert | null;
  } => {
    validateCustomRewardVersion(input);
    const versionId = `${productId}-v${input.effectiveFrom}-${randomUUID().slice(0, 8)}`;
    const baseRuleId = `${versionId}-base`;
    const capId = input.capAmountMinor != null ? `${versionId}-cap` : null;
    return {
      version: {
        id: versionId,
        productId,
        variantId: null,
        displayName: input.displayName.trim(),
        productKind,
        status: input.status ?? 'active',
        currency: 'USD',
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo ?? null,
        recordedAt: new Date().toISOString(),
        supersedesVersionId: null,
        baseRuleId,
        calculation: { granularity: 'per_transaction', rounding: 'nearest' },
        acquisitionOffers: input.acquisitionOffers ?? [],
        dataQuality: 'user_supplied',
        contentHash: fnv1a64(JSON.stringify(input)),
      },
      cap: capId
        ? {
            id: capId,
            productVersionId: versionId,
            metric: 'eligible_spend',
            amountMinor: input.capAmountMinor!,
            period: input.capPeriod!,
            anchorDate: input.capAnchorDate ?? null,
            sharedPoolId: null,
            splitTransactions: true,
          }
        : null,
      rule: {
        id: baseRuleId,
        productVersionId: versionId,
        kind: 'base',
        scope: 'all_eligible_purchases',
        earnRateNumerator: input.baselineRateBps,
        earnRateDenominator: 10_000,
        rewardCurrencyId: 'cash-usd',
        redemptionNumerator: 1,
        redemptionDenominator: 1,
        capId,
        requirements: [],
        fallbackRuleId: null,
      },
      cost:
        input.annualFeeMinor && input.annualFeeMinor > 0
          ? {
              id: `${versionId}-annual-fee`,
              productVersionId: versionId,
              kind: 'annual_fee',
              cadence: 'annual',
              amountMinor: input.annualFeeMinor,
              label: 'User-entered annual fee',
              required: true,
            }
          : null,
    };
  };

  const insertCustomRewardVersion = (
    productId: string,
    input: CustomRewardProductVersionInput,
    productKind: RewardProductVersion['productKind'],
    supersedesVersionId: string | null = null,
  ) => {
    const rows = customVersionRows(productId, input, productKind);
    rows.version.supersedesVersionId = supersedesVersionId;
    db.insert(paymentProductVersions).values(rows.version).run();
    if (rows.cap) db.insert(rewardCaps).values(rows.cap).run();
    db.insert(rewardRules).values(rows.rule).run();
    if (rows.cost) db.insert(productCosts).values(rows.cost).run();
  };

  const createCustomRewardProduct = async (
    input: CreateCustomRewardProductInput,
  ): Promise<RewardProductDTO> => {
    const issuer = input.issuer.trim();
    if (!issuer) throw new Error('Issuer is required');
    const productKind = input.productKind ?? 'credit_card';
    const productId = `custom-${randomUUID()}`;
    const slugBase = `${issuer}-${input.displayName}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64);
    const slug = `${slugBase || 'card'}-${productId.slice(-8)}`;
    db.transaction(() => {
      db.insert(paymentProducts)
        .values({
          id: productId,
          issuer,
          slug,
          productKind,
          origin: 'user_custom',
          archived: false,
        })
        .run();
      insertCustomRewardVersion(productId, input, productKind);
    });
    const product = loadRewardProduct(productId);
    if (!product) throw new Error('Failed to create custom reward product');
    return rewardProductDTO(product);
  };

  const createCustomRewardProductVersion = async (
    productId: string,
    input: CustomRewardProductVersionInput,
  ): Promise<RewardProductDTO> => {
    const product = db
      .select()
      .from(paymentProducts)
      .where(eq(paymentProducts.id, productId))
      .get();
    if (!product) throw new Error(`Unknown reward product: ${productId}`);
    if (product.origin !== 'user_custom')
      throw new Error('Built-in catalog products are immutable');
    validateCustomRewardVersion(input);
    const candidateTo = input.effectiveTo ?? '9999-12-31';
    const existingVersions = db
      .select({
        id: paymentProductVersions.id,
        effectiveFrom: paymentProductVersions.effectiveFrom,
        effectiveTo: paymentProductVersions.effectiveTo,
      })
      .from(paymentProductVersions)
      .where(eq(paymentProductVersions.productId, productId))
      .all();
    const overlaps = existingVersions.some((version) => {
      const existingTo = version.effectiveTo ?? '9999-12-31';
      const openPrevious =
        version.effectiveTo == null && version.effectiveFrom < input.effectiveFrom;
      return (
        !openPrevious && input.effectiveFrom <= existingTo && version.effectiveFrom <= candidateTo
      );
    });
    if (overlaps) throw new Error('The new terms date range overlaps an existing product version');
    const previous = db
      .select({ id: paymentProductVersions.id })
      .from(paymentProductVersions)
      .where(eq(paymentProductVersions.productId, productId))
      .orderBy(desc(paymentProductVersions.effectiveFrom))
      .get();
    const openPrevious = existingVersions
      .filter(
        (version) => version.effectiveTo == null && version.effectiveFrom < input.effectiveFrom,
      )
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
    db.transaction(() => {
      if (openPrevious) {
        const priorDate = new Date(Date.parse(`${input.effectiveFrom}T00:00:00Z`) - 86_400_000)
          .toISOString()
          .slice(0, 10);
        db.update(paymentProductVersions)
          .set({ effectiveTo: priorDate })
          .where(eq(paymentProductVersions.id, openPrevious.id))
          .run();
      }
      insertCustomRewardVersion(productId, input, product.productKind, previous?.id ?? null);
    });
    const updated = loadRewardProduct(productId);
    if (!updated) throw new Error('Failed to create custom reward product version');
    return rewardProductDTO(updated);
  };

  const classifyRewardTransaction = (
    transaction: typeof transactions.$inferSelect,
    kinds: Map<number, CategoryKind>,
  ): RewardSpendPreviewItemDTO => {
    const amountMinor = -transaction.amount;
    const description = transaction.description.toLowerCase();
    let eligibility: RewardSpendPreviewItemDTO['eligibility'] = 'eligible';
    let reason: string | null = null;
    if (transaction.isTransfer || kinds.get(transaction.categoryId ?? -1) === 'transfer') {
      eligibility = 'excluded';
      reason = 'Transfer transaction';
    } else if (kinds.get(transaction.categoryId ?? -1) === 'income') {
      eligibility = 'excluded';
      reason = 'Income transaction';
    } else if (
      /\b(payment|paydown|autopay|interest|cash advance|balance transfer|annual fee)\b/.test(
        description,
      )
    ) {
      eligibility = 'excluded';
      reason = 'Likely account payment, fee, or interest';
    } else if (transaction.needsReview) {
      eligibility = 'ambiguous';
      reason = 'Transaction is awaiting review';
    } else if (transaction.amount === 0) {
      eligibility = 'ambiguous';
      reason = 'Zero-value transaction';
    } else if (transaction.amount > 0) {
      eligibility = 'ambiguous';
      reason = 'Positive ledger amount may be a refund or credit';
    }
    return {
      id: String(transaction.id),
      accountId: transaction.accountId,
      date: transaction.postedDate,
      description: transaction.description,
      amountMinor,
      currency: 'USD',
      eligibility,
      reason,
    };
  };

  const normalizeRewardCategoryMatch = (
    scope: RewardCategoryOverrideScope,
    value: string,
  ): string =>
    scope === 'mcc'
      ? value.replace(/\D/g, '').slice(0, 4)
      : value
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9+]+/g, ' ')
          .trim();

  const rewardCategoryIds = new Set(REWARD_CATEGORIES.map((category) => category.id));
  const rewardCategoryOverrideScopes = new Set<RewardCategoryOverrideScope>([
    'merchant',
    'description',
    'budget_category',
    'mcc',
  ]);

  const toRewardCategoryOverrideDTO = (
    row: typeof rewardCategoryOverrides.$inferSelect,
  ): RewardCategoryOverrideDTO => ({
    id: row.id,
    scope: row.scope as RewardCategoryOverrideScope,
    matchValue: row.matchValue,
    rewardCategoryId: row.rewardCategoryId as RewardCategoryId,
    confidenceBps: row.confidenceBps,
    enabled: row.enabled,
    createdAt: row.createdAt,
  });

  const listRewardCategoryOverrides = async (): Promise<RewardCategoryOverrideDTO[]> =>
    db
      .select()
      .from(rewardCategoryOverrides)
      .orderBy(asc(rewardCategoryOverrides.scope), asc(rewardCategoryOverrides.matchValue))
      .all()
      .map(toRewardCategoryOverrideDTO);

  const saveRewardCategoryOverride = async (
    input: SaveRewardCategoryOverrideInput,
  ): Promise<RewardCategoryOverrideDTO> => {
    if (!rewardCategoryOverrideScopes.has(input.scope))
      throw new Error(`Unknown reward category override scope: ${input.scope}`);
    if (!rewardCategoryIds.has(input.rewardCategoryId))
      throw new Error(`Unknown reward category: ${input.rewardCategoryId}`);
    const matchValue = normalizeRewardCategoryMatch(input.scope, input.matchValue);
    if (!matchValue) throw new Error('A category override match value is required');
    const confidenceBps = input.confidenceBps ?? 10_000;
    if (!Number.isInteger(confidenceBps) || confidenceBps < 0 || confidenceBps > 10_000)
      throw new Error('Category override confidence must be an integer from 0 to 10000');
    const existing = db
      .select()
      .from(rewardCategoryOverrides)
      .where(
        and(
          eq(rewardCategoryOverrides.scope, input.scope),
          eq(rewardCategoryOverrides.matchValue, matchValue),
        ),
      )
      .get();
    const row = existing
      ? db
          .update(rewardCategoryOverrides)
          .set({
            rewardCategoryId: input.rewardCategoryId,
            confidenceBps,
            enabled: input.enabled ?? true,
          })
          .where(eq(rewardCategoryOverrides.id, existing.id))
          .returning()
          .get()
      : db
          .insert(rewardCategoryOverrides)
          .values({
            scope: input.scope,
            matchValue,
            rewardCategoryId: input.rewardCategoryId,
            confidenceBps,
            enabled: input.enabled ?? true,
          })
          .returning()
          .get();
    if (!row) throw new Error('Failed to save reward category override');
    return toRewardCategoryOverrideDTO(row);
  };

  const deleteRewardCategoryOverride = async (id: number): Promise<void> => {
    const result = db
      .delete(rewardCategoryOverrides)
      .where(eq(rewardCategoryOverrides.id, id))
      .run();
    if (result.changes === 0) throw new Error(`Reward category override not found: ${id}`);
  };

  const resolveRewardCategoryWithOverrides = (
    input: RewardCategoryMappingInput,
    activeOverrides: readonly (typeof rewardCategoryOverrides.$inferSelect)[],
  ) => {
    if (input.override) return resolveRewardCategory(input);
    const fields: [RewardCategoryOverrideScope, string | undefined][] = [
      ['mcc', input.mcc],
      ['merchant', input.merchant],
      ['description', input.description],
      ['budget_category', input.categoryName],
    ];
    for (const [scope, value] of fields) {
      const normalizedValue = value ? normalizeRewardCategoryMatch(scope, value) : '';
      const override = activeOverrides.find(
        (candidate) => candidate.scope === scope && candidate.matchValue === normalizedValue,
      );
      if (override)
        return resolveRewardCategory({
          ...input,
          override: override.rewardCategoryId as RewardCategoryId,
        });
    }
    return resolveRewardCategory(input);
  };

  const resolveRewardCategoryForTransaction = async (input: RewardCategoryMappingInput) =>
    resolveRewardCategoryWithOverrides(
      input,
      db
        .select()
        .from(rewardCategoryOverrides)
        .where(eq(rewardCategoryOverrides.enabled, true))
        .all(),
    );

  const toRewardCategoryElectionDTO = (
    row: typeof rewardCategoryElections.$inferSelect,
  ): RewardCategoryElectionDTO => {
    const election = parseRewardCategoryElection({
      key: row.electionKey,
      effectiveFrom: row.effectiveFrom,
      ...(row.effectiveTo ? { effectiveTo: row.effectiveTo } : {}),
      categoryIds: row.categoryIds,
      ...(row.maxSelections == null ? {} : { maxSelections: row.maxSelections }),
    });
    return { ...election, id: row.id, createdAt: row.createdAt };
  };

  const listRewardCategoryElections = async (): Promise<RewardCategoryElectionDTO[]> =>
    db
      .select()
      .from(rewardCategoryElections)
      .orderBy(asc(rewardCategoryElections.electionKey), asc(rewardCategoryElections.effectiveFrom))
      .all()
      .map(toRewardCategoryElectionDTO);

  const electionRangesOverlap = (
    left: { effectiveFrom: string; effectiveTo?: string | null },
    right: { effectiveFrom: string; effectiveTo?: string | null },
  ): boolean =>
    left.effectiveFrom <= (right.effectiveTo ?? '9999-12-31') &&
    right.effectiveFrom <= (left.effectiveTo ?? '9999-12-31');

  const saveRewardCategoryElection = async (
    input: SaveRewardCategoryElectionInput,
  ): Promise<RewardCategoryElectionDTO> => {
    const election = parseRewardCategoryElection(input);
    const existing = db
      .select()
      .from(rewardCategoryElections)
      .where(
        and(
          eq(rewardCategoryElections.electionKey, election.key),
          eq(rewardCategoryElections.effectiveFrom, election.effectiveFrom),
        ),
      )
      .get();
    const sameKey = db
      .select()
      .from(rewardCategoryElections)
      .where(eq(rewardCategoryElections.electionKey, election.key))
      .all();
    if (
      sameKey.some(
        (candidate) =>
          candidate.id !== existing?.id &&
          electionRangesOverlap(candidate, {
            effectiveFrom: election.effectiveFrom,
            effectiveTo: election.effectiveTo,
          }),
      )
    )
      throw new Error(`Category election ${election.key} overlaps an existing effective date`);
    const values = {
      electionKey: election.key,
      effectiveFrom: election.effectiveFrom,
      effectiveTo: election.effectiveTo ?? null,
      categoryIds: election.categoryIds,
      maxSelections: election.maxSelections ?? null,
    };
    const row = existing
      ? db
          .update(rewardCategoryElections)
          .set(values)
          .where(eq(rewardCategoryElections.id, existing.id))
          .returning()
          .get()
      : db.insert(rewardCategoryElections).values(values).returning().get();
    if (!row) throw new Error('Failed to save reward category election');
    return toRewardCategoryElectionDTO(row);
  };

  const deleteRewardCategoryElection = async (id: number): Promise<void> => {
    const result = db
      .delete(rewardCategoryElections)
      .where(eq(rewardCategoryElections.id, id))
      .run();
    if (result.changes === 0) throw new Error(`Reward category election not found: ${id}`);
  };

  const storedValuationProfile = (
    value: unknown,
  ): { valuations: unknown; allowedRedemptionOptionIds?: string[] } => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { valuations: {} };
    const record = value as Record<string, unknown>;
    if (record.schemaVersion === 2 && record.values && typeof record.values === 'object')
      return {
        valuations: record.values,
        ...(Array.isArray(record.allowedRedemptionOptionIds)
          ? { allowedRedemptionOptionIds: record.allowedRedemptionOptionIds as string[] }
          : {}),
      };
    return {
      valuations: value,
      ...(Array.isArray(record.allowedRedemptionOptionIds)
        ? { allowedRedemptionOptionIds: record.allowedRedemptionOptionIds as string[] }
        : {}),
    };
  };

  const toRewardValuationProfileDTO = (
    row: typeof accountRewardProfiles.$inferSelect,
  ): RewardValuationProfileDTO => {
    const stored = storedValuationProfile(row.valuations);
    const profile = parseRewardValuationProfile({
      id: `account-profile-${row.id}`,
      label: `Account ${row.accountId} valuation`,
      valuations: stored.valuations,
      ...(stored.allowedRedemptionOptionIds
        ? { allowedRedemptionOptionIds: stored.allowedRedemptionOptionIds }
        : {}),
    });
    const facts = (row.facts ?? {}) as Record<string, boolean | string | number | undefined>;
    return {
      id: row.id,
      accountId: row.accountId,
      validFrom: row.validFrom,
      validTo: row.validTo ?? null,
      facts,
      valuations: { ...profile.valuations },
      ...(profile.allowedRedemptionOptionIds
        ? { allowedRedemptionOptionIds: [...profile.allowedRedemptionOptionIds] }
        : {}),
    };
  };

  const listRewardValuationProfiles = async (
    accountId?: number,
  ): Promise<RewardValuationProfileDTO[]> => {
    const rows = accountId
      ? db
          .select()
          .from(accountRewardProfiles)
          .where(eq(accountRewardProfiles.accountId, accountId))
          .orderBy(asc(accountRewardProfiles.validFrom), asc(accountRewardProfiles.id))
          .all()
      : db
          .select()
          .from(accountRewardProfiles)
          .orderBy(asc(accountRewardProfiles.accountId), asc(accountRewardProfiles.validFrom))
          .all();
    return rows.map(toRewardValuationProfileDTO);
  };

  const saveRewardValuationProfile = async (
    input: SaveRewardValuationProfileInput,
  ): Promise<RewardValuationProfileDTO> => {
    const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
    if (!account) throw new Error(`Account not found: ${input.accountId}`);
    if (account.type !== 'credit_card' && account.type !== 'debit_card')
      throw new Error('Reward valuation profiles require a credit-card or debit-card account');
    assertDateRange(input.validFrom, input.validTo ?? input.validFrom, 'Valuation profile');
    const parsed = parseRewardValuationProfile({
      id: `input-${input.accountId}-${input.validFrom}`,
      label: 'User valuation',
      valuations: input.valuations,
      ...(input.allowedRedemptionOptionIds
        ? { allowedRedemptionOptionIds: input.allowedRedemptionOptionIds }
        : {}),
    });
    const existing = input.id
      ? db.select().from(accountRewardProfiles).where(eq(accountRewardProfiles.id, input.id)).get()
      : db
          .select()
          .from(accountRewardProfiles)
          .where(
            and(
              eq(accountRewardProfiles.accountId, input.accountId),
              eq(accountRewardProfiles.validFrom, input.validFrom),
            ),
          )
          .get();
    if (existing && existing.accountId !== input.accountId)
      throw new Error('Valuation profile does not belong to the selected account');
    const sameAccount = db
      .select()
      .from(accountRewardProfiles)
      .where(eq(accountRewardProfiles.accountId, input.accountId))
      .all();
    if (
      sameAccount.some(
        (candidate) =>
          candidate.id !== existing?.id &&
          electionRangesOverlap(
            { effectiveFrom: candidate.validFrom, effectiveTo: candidate.validTo },
            { effectiveFrom: input.validFrom, effectiveTo: input.validTo },
          ),
      )
    )
      throw new Error('Valuation profile overlaps an existing effective date for this account');
    const values = {
      accountId: input.accountId,
      validFrom: input.validFrom,
      validTo: input.validTo ?? null,
      facts: input.facts ?? {},
      valuations: {
        schemaVersion: 2,
        values: { ...parsed.valuations },
        ...(parsed.allowedRedemptionOptionIds
          ? { allowedRedemptionOptionIds: [...parsed.allowedRedemptionOptionIds] }
          : {}),
      },
    };
    const row = existing
      ? db
          .update(accountRewardProfiles)
          .set(values)
          .where(eq(accountRewardProfiles.id, existing.id))
          .returning()
          .get()
      : db.insert(accountRewardProfiles).values(values).returning().get();
    if (!row) throw new Error('Failed to save reward valuation profile');
    return toRewardValuationProfileDTO(row);
  };

  const deleteRewardValuationProfile = async (id: number): Promise<void> => {
    const result = db.delete(accountRewardProfiles).where(eq(accountRewardProfiles.id, id)).run();
    if (result.changes === 0) throw new Error(`Reward valuation profile not found: ${id}`);
  };

  const toRewardAcquisitionProfileDTO = (
    row: typeof accountAcquisitionProfiles.$inferSelect,
  ): RewardAcquisitionProfileDTO => {
    const profile = parseRewardAcquisitionProfile({
      productId: row.productId,
      ...(row.offerId ? { offerId: row.offerId } : {}),
      applicationStatus: row.applicationStatus,
      ownershipStatus: row.ownershipStatus,
      ...(row.applicationDate ? { applicationDate: row.applicationDate } : {}),
      ...(row.decisionDate ? { decisionDate: row.decisionDate } : {}),
      ...(row.accountOpenedDate ? { accountOpenedDate: row.accountOpenedDate } : {}),
      issuerFacts: (row.issuerFacts ?? {}) as Record<string, boolean | string | number | undefined>,
      bonusStatus: row.bonusStatus,
      ...(row.bonusReceivedDate ? { bonusReceivedDate: row.bonusReceivedDate } : {}),
      ...(row.hardInquiryAccepted === null ? {} : { hardInquiryAccepted: row.hardInquiryAccepted }),
      notes: row.notes,
    });
    const product = loadRewardProduct(row.productId);
    return {
      id: row.id,
      accountId: row.accountId,
      productId: profile.productId,
      offerId: profile.offerId ?? null,
      applicationStatus: profile.applicationStatus,
      ownershipStatus: profile.ownershipStatus,
      applicationDate: profile.applicationDate ?? null,
      decisionDate: profile.decisionDate ?? null,
      accountOpenedDate: profile.accountOpenedDate ?? null,
      issuerFacts: { ...profile.issuerFacts },
      bonusStatus: profile.bonusStatus,
      bonusReceivedDate: profile.bonusReceivedDate ?? null,
      hardInquiryAccepted:
        profile.hardInquiryAccepted === undefined ? null : profile.hardInquiryAccepted,
      notes: profile.notes ?? '',
      updatedAt: row.updatedAt,
      product: product ? rewardProductDTO(product) : null,
    };
  };

  const listRewardAcquisitionProfiles = async (
    accountId?: number,
  ): Promise<RewardAcquisitionProfileDTO[]> => {
    const rows =
      accountId !== undefined
        ? db
            .select()
            .from(accountAcquisitionProfiles)
            .where(eq(accountAcquisitionProfiles.accountId, accountId))
            .orderBy(asc(accountAcquisitionProfiles.productId), asc(accountAcquisitionProfiles.id))
            .all()
        : db
            .select()
            .from(accountAcquisitionProfiles)
            .orderBy(asc(accountAcquisitionProfiles.productId), asc(accountAcquisitionProfiles.id))
            .all();
    return rows.map(toRewardAcquisitionProfileDTO);
  };

  const saveRewardAcquisitionProfile = async (
    input: SaveRewardAcquisitionProfileInput,
  ): Promise<RewardAcquisitionProfileDTO> => {
    const product = loadRewardProduct(input.productId);
    if (!product) throw new Error(`Unknown reward product: ${input.productId}`);
    if (input.accountId !== undefined && input.accountId !== null) {
      const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
      if (!account) throw new Error(`Account not found: ${input.accountId}`);
      if (account.type !== 'credit_card' && account.type !== 'debit_card')
        throw new Error('Acquisition profiles require a credit-card or debit-card account');
    }
    if (input.offerId) {
      const offerExists = product.versions.some((version) =>
        (version.acquisitionOffers ?? []).some((offer) => offer.id === input.offerId),
      );
      if (!offerExists)
        throw new Error(`Acquisition offer ${input.offerId} does not belong to ${input.productId}`);
    }
    const parsed = parseRewardAcquisitionProfile({
      productId: input.productId,
      ...(input.offerId ? { offerId: input.offerId } : {}),
      applicationStatus: input.applicationStatus ?? 'unknown',
      ownershipStatus: input.ownershipStatus ?? 'unknown',
      ...(input.applicationDate ? { applicationDate: input.applicationDate } : {}),
      ...(input.decisionDate ? { decisionDate: input.decisionDate } : {}),
      ...(input.accountOpenedDate ? { accountOpenedDate: input.accountOpenedDate } : {}),
      issuerFacts: input.issuerFacts ?? {},
      bonusStatus: input.bonusStatus ?? 'unknown',
      ...(input.bonusReceivedDate ? { bonusReceivedDate: input.bonusReceivedDate } : {}),
      ...(input.hardInquiryAccepted === undefined || input.hardInquiryAccepted === null
        ? {}
        : { hardInquiryAccepted: input.hardInquiryAccepted }),
      notes: input.notes?.trim() ?? '',
    });
    const existing = input.id
      ? db
          .select()
          .from(accountAcquisitionProfiles)
          .where(eq(accountAcquisitionProfiles.id, input.id))
          .get()
      : undefined;
    if (existing && existing.productId !== input.productId)
      throw new Error('Acquisition profile does not belong to the selected product');
    const values = {
      accountId: input.accountId ?? null,
      productId: parsed.productId,
      offerId: parsed.offerId ?? null,
      applicationStatus: parsed.applicationStatus,
      ownershipStatus: parsed.ownershipStatus,
      applicationDate: parsed.applicationDate ?? null,
      decisionDate: parsed.decisionDate ?? null,
      accountOpenedDate: parsed.accountOpenedDate ?? null,
      issuerFacts: { ...parsed.issuerFacts },
      bonusStatus: parsed.bonusStatus,
      bonusReceivedDate: parsed.bonusReceivedDate ?? null,
      hardInquiryAccepted: parsed.hardInquiryAccepted ?? null,
      notes: parsed.notes ?? '',
      updatedAt: new Date().toISOString(),
    };
    const row = existing
      ? db
          .update(accountAcquisitionProfiles)
          .set(values)
          .where(eq(accountAcquisitionProfiles.id, existing.id))
          .returning()
          .get()
      : db.insert(accountAcquisitionProfiles).values(values).returning().get();
    if (!row) throw new Error('Failed to save acquisition profile');
    return toRewardAcquisitionProfileDTO(row);
  };

  const deleteRewardAcquisitionProfile = async (id: number): Promise<void> => {
    const result = db
      .delete(accountAcquisitionProfiles)
      .where(eq(accountAcquisitionProfiles.id, id))
      .run();
    if (result.changes === 0) throw new Error(`Acquisition profile not found: ${id}`);
  };

  const relationshipProgramVersions = (): RewardRelationshipProgramVersion[] =>
    [
      ...BUILTIN_REWARD_RELATIONSHIP_PROGRAMS.flatMap((program) => program.versions),
      ...db
        .select({ terms: rewardRelationshipProgramVersions.terms })
        .from(rewardRelationshipProgramVersions)
        .all()
        .map((row) => parseRewardRelationshipProgramVersion(row.terms)),
    ].map((version) => ({
      ...version,
      tiers: version.tiers.map((tier) => ({
        ...tier,
        benefits: tier.benefits.map((benefit) => ({ ...benefit })),
      })),
    }));

  const toRewardRelationshipProfileDTO = (
    row: typeof rewardRelationshipProfiles.$inferSelect,
  ): RewardRelationshipProfileDTO => {
    const accountIds = db
      .select({ accountId: rewardRelationshipProfileAccounts.accountId })
      .from(rewardRelationshipProfileAccounts)
      .where(eq(rewardRelationshipProfileAccounts.profileId, row.id))
      .orderBy(asc(rewardRelationshipProfileAccounts.accountId))
      .all()
      .map((item) => item.accountId);
    const samples = db
      .select()
      .from(rewardRelationshipBalanceSamples)
      .where(eq(rewardRelationshipBalanceSamples.profileId, row.id))
      .orderBy(
        asc(rewardRelationshipBalanceSamples.date),
        asc(rewardRelationshipBalanceSamples.accountId),
      )
      .all();
    const common = {
      id: row.profileKey,
      programId: row.programId,
      ...(row.programVersionId ? { programVersionId: row.programVersionId } : {}),
      effectiveFrom: row.effectiveFrom,
      ...(row.effectiveTo ? { effectiveTo: row.effectiveTo } : {}),
      ownershipScope: row.ownershipScope,
      ...(row.notes ? { notes: row.notes } : {}),
    } as const;
    const profile = parseRewardRelationshipProfile(
      row.evidenceMode === 'linked_accounts'
        ? {
            ...common,
            evidenceMode: 'linked_accounts',
            accountIds,
            balanceSamples: samples.map((sample) => ({
              accountId: sample.accountId,
              accountKind: sample.accountKind,
              currency: sample.currency,
              date: sample.date,
              balanceMinor: sample.balanceMinor,
            })),
          }
        : row.evidenceMode === 'manual_balance'
          ? {
              ...common,
              evidenceMode: 'manual_balance',
              balanceMinor: row.balanceMinor,
              currency: row.currency,
              measurementDate: row.measurementDate,
            }
          : {
              ...common,
              evidenceMode: 'issuer_reported_tier',
              tierId: row.issuerTierId,
              measurementDate: row.measurementDate,
            },
    );
    return { id: row.id, profile, updatedAt: row.updatedAt };
  };

  const listRewardRelationshipPrograms = async (): Promise<RewardRelationshipProgramVersion[]> =>
    relationshipProgramVersions();

  const createRewardRelationshipProgramVersion = async (
    input: RewardRelationshipProgramVersion,
  ): Promise<RewardRelationshipProgramVersion> => {
    const version = parseRewardRelationshipProgramVersion(input);
    const prior = relationshipProgramVersions().filter(
      (candidate) => candidate.programId === version.programId,
    );
    if (
      prior.some(
        (candidate) =>
          (candidate.effectiveTo === undefined || version.effectiveFrom <= candidate.effectiveTo) &&
          (version.effectiveTo === undefined || candidate.effectiveFrom <= version.effectiveTo),
      )
    )
      throw new Error(`Relationship program ${version.programId} has overlapping terms`);
    db.insert(rewardRelationshipProgramVersions)
      .values({ id: version.id, programId: version.programId, terms: version })
      .run();
    return version;
  };

  const listRewardRelationshipProfiles = async (): Promise<RewardRelationshipProfileDTO[]> =>
    db
      .select()
      .from(rewardRelationshipProfiles)
      .orderBy(asc(rewardRelationshipProfiles.programId), asc(rewardRelationshipProfiles.id))
      .all()
      .map(toRewardRelationshipProfileDTO);

  const saveRewardRelationshipProfile = async (
    input: SaveRewardRelationshipProfileInput,
  ): Promise<RewardRelationshipProfileDTO> => {
    const profile = parseRewardRelationshipProfile(input.profile);
    const versions = relationshipProgramVersions().filter(
      (version) => version.programId === profile.programId,
    );
    if (versions.length === 0)
      throw new Error(`Unknown relationship program: ${profile.programId}`);
    if (
      profile.programVersionId &&
      !versions.some((version) => version.id === profile.programVersionId)
    )
      throw new Error(`Unknown relationship program version: ${profile.programVersionId}`);
    if (profile.evidenceMode === 'linked_accounts') {
      const existingAccounts = db
        .select({ id: accounts.id })
        .from(accounts)
        .where(inArray(accounts.id, [...profile.accountIds]))
        .all();
      if (existingAccounts.length !== profile.accountIds.length)
        throw new Error('One or more linked relationship accounts do not exist');
    }
    const values = {
      profileKey: profile.id,
      programId: profile.programId,
      programVersionId: profile.programVersionId ?? null,
      effectiveFrom: profile.effectiveFrom,
      effectiveTo: profile.effectiveTo ?? null,
      ownershipScope: profile.ownershipScope,
      evidenceMode: profile.evidenceMode,
      balanceMinor: profile.evidenceMode === 'manual_balance' ? profile.balanceMinor : null,
      currency: profile.evidenceMode === 'manual_balance' ? profile.currency : null,
      measurementDate: profile.evidenceMode === 'linked_accounts' ? null : profile.measurementDate,
      issuerTierId: profile.evidenceMode === 'issuer_reported_tier' ? profile.tierId : null,
      notes: profile.notes ?? '',
      updatedAt: new Date().toISOString(),
    };
    const saved = db.transaction(() => {
      const existing = input.id
        ? db
            .select()
            .from(rewardRelationshipProfiles)
            .where(eq(rewardRelationshipProfiles.id, input.id))
            .get()
        : undefined;
      const row = existing
        ? db
            .update(rewardRelationshipProfiles)
            .set(values)
            .where(eq(rewardRelationshipProfiles.id, existing.id))
            .returning()
            .get()
        : db.insert(rewardRelationshipProfiles).values(values).returning().get();
      if (!row) throw new Error('Failed to save relationship profile');
      db.delete(rewardRelationshipBalanceSamples)
        .where(eq(rewardRelationshipBalanceSamples.profileId, row.id))
        .run();
      db.delete(rewardRelationshipProfileAccounts)
        .where(eq(rewardRelationshipProfileAccounts.profileId, row.id))
        .run();
      if (profile.evidenceMode === 'linked_accounts') {
        for (const accountId of profile.accountIds)
          db.insert(rewardRelationshipProfileAccounts)
            .values({ profileId: row.id, accountId })
            .run();
        for (const sample of profile.balanceSamples)
          db.insert(rewardRelationshipBalanceSamples)
            .values({ profileId: row.id, ...sample })
            .run();
      }
      return row;
    });
    return toRewardRelationshipProfileDTO(saved);
  };

  const deleteRewardRelationshipProfile = async (id: number): Promise<void> => {
    const result = db
      .delete(rewardRelationshipProfiles)
      .where(eq(rewardRelationshipProfiles.id, id))
      .run();
    if (result.changes === 0) throw new Error(`Relationship profile not found: ${id}`);
  };

  const toRewardForeignSpendEvidenceDTO = (
    row: typeof rewardForeignTransactionEvidence.$inferSelect,
  ): RewardForeignSpendEvidenceDTO => ({
    id: row.id,
    transactionId: row.transactionId,
    details: {
      status: row.status,
      provenance: row.provenance,
      ...(row.originalAmountMinor === null ? {} : { originalAmountMinor: row.originalAmountMinor }),
      ...(row.originalCurrency === null ? {} : { originalCurrency: row.originalCurrency }),
    },
    notes: row.notes,
    updatedAt: row.updatedAt,
  });

  const listRewardForeignSpendEvidence = async (
    accountId?: number,
  ): Promise<RewardForeignSpendEvidenceDTO[]> => {
    const rows = db
      .select()
      .from(rewardForeignTransactionEvidence)
      .orderBy(asc(rewardForeignTransactionEvidence.transactionId))
      .all();
    if (accountId === undefined) return rows.map(toRewardForeignSpendEvidenceDTO);
    const transactionIds = db
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.accountId, accountId),
          inArray(
            transactions.id,
            rows.map((row) => row.transactionId),
          ),
        ),
      )
      .all()
      .map((row) => row.id);
    const selected = new Set(transactionIds);
    return rows
      .filter((row) => selected.has(row.transactionId))
      .map(toRewardForeignSpendEvidenceDTO);
  };

  const saveRewardForeignSpendEvidence = async (
    input: SaveRewardForeignSpendEvidenceInput,
  ): Promise<RewardForeignSpendEvidenceDTO> => {
    if (!Number.isInteger(input.transactionId) || input.transactionId <= 0)
      throw new Error('A positive transaction ID is required');
    const transaction = db
      .select({
        id: transactions.id,
        accountId: transactions.accountId,
        amount: transactions.amount,
      })
      .from(transactions)
      .where(eq(transactions.id, input.transactionId))
      .get();
    if (!transaction) throw new Error(`Transaction not found: ${input.transactionId}`);
    const account = db
      .select({ type: accounts.type, currency: accounts.currency })
      .from(accounts)
      .where(eq(accounts.id, transaction.accountId))
      .get();
    if (!account) throw new Error(`Account not found: ${transaction.accountId}`);
    if (account.type !== 'credit_card' && account.type !== 'debit_card')
      throw new Error('Foreign-spend evidence requires a credit-card or debit-card transaction');
    if (transaction.amount === 0)
      throw new Error('Foreign-spend evidence cannot be attached to a zero-value transaction');
    const parsed = parseRewardSpendItem({
      id: String(transaction.id),
      date: '2000-01-01',
      amountMinor: -transaction.amount,
      currency: account.currency,
      foreignTransaction: input.details,
    }).foreignTransaction;
    if (!parsed) throw new Error('Foreign transaction details are required');
    const values = {
      transactionId: transaction.id,
      status: parsed.status,
      provenance: parsed.provenance,
      originalAmountMinor: parsed.originalAmountMinor ?? null,
      originalCurrency: parsed.originalCurrency ?? null,
      notes: input.notes?.trim() ?? '',
      updatedAt: new Date().toISOString(),
    };
    const row = db
      .insert(rewardForeignTransactionEvidence)
      .values(values)
      .onConflictDoUpdate({
        target: rewardForeignTransactionEvidence.transactionId,
        set: {
          status: values.status,
          provenance: values.provenance,
          originalAmountMinor: values.originalAmountMinor,
          originalCurrency: values.originalCurrency,
          notes: values.notes,
          updatedAt: values.updatedAt,
        },
      })
      .returning()
      .get();
    if (!row) throw new Error('Failed to save foreign-spend evidence');
    return toRewardForeignSpendEvidenceDTO(row);
  };

  const deleteRewardForeignSpendEvidence = async (transactionId: number): Promise<void> => {
    const result = db
      .delete(rewardForeignTransactionEvidence)
      .where(eq(rewardForeignTransactionEvidence.transactionId, transactionId))
      .run();
    if (result.changes === 0) throw new Error(`Foreign-spend evidence not found: ${transactionId}`);
  };

  const toRewardFxRateAssumptionDTO = (
    row: typeof rewardFxRateAssumptions.$inferSelect,
  ): RewardFxRateAssumptionDTO => ({
    recordId: row.id,
    assumption: parseRewardFxRateAssumption({
      id: row.assumptionId,
      sourceCurrency: row.sourceCurrency,
      targetCurrency: row.targetCurrency,
      rate: { numerator: row.rateNumerator, denominator: row.rateDenominator },
      rounding: row.rounding,
      effectiveFrom: row.effectiveFrom,
      ...(row.effectiveTo ? { effectiveTo: row.effectiveTo } : {}),
      observedAt: row.observedAt,
      provenance: row.provenance,
    }),
    updatedAt: row.updatedAt,
  });

  const listRewardFxRateAssumptions = async (): Promise<RewardFxRateAssumptionDTO[]> =>
    db
      .select()
      .from(rewardFxRateAssumptions)
      .orderBy(
        asc(rewardFxRateAssumptions.sourceCurrency),
        asc(rewardFxRateAssumptions.targetCurrency),
        asc(rewardFxRateAssumptions.effectiveFrom),
        asc(rewardFxRateAssumptions.id),
      )
      .all()
      .map(toRewardFxRateAssumptionDTO);

  const saveRewardFxRateAssumption = async (
    input: SaveRewardFxRateAssumptionInput,
  ): Promise<RewardFxRateAssumptionDTO> => {
    const assumption = parseRewardFxRateAssumption(input.assumption);
    const values = {
      assumptionId: assumption.id,
      sourceCurrency: assumption.sourceCurrency,
      targetCurrency: assumption.targetCurrency,
      rateNumerator: assumption.rate.numerator,
      rateDenominator: assumption.rate.denominator,
      rounding: assumption.rounding,
      effectiveFrom: assumption.effectiveFrom,
      effectiveTo: assumption.effectiveTo ?? null,
      observedAt: assumption.observedAt,
      provenance: assumption.provenance,
      updatedAt: new Date().toISOString(),
    };
    const row = db
      .insert(rewardFxRateAssumptions)
      .values(values)
      .onConflictDoUpdate({
        target: rewardFxRateAssumptions.assumptionId,
        set: {
          sourceCurrency: values.sourceCurrency,
          targetCurrency: values.targetCurrency,
          rateNumerator: values.rateNumerator,
          rateDenominator: values.rateDenominator,
          rounding: values.rounding,
          effectiveFrom: values.effectiveFrom,
          effectiveTo: values.effectiveTo,
          observedAt: values.observedAt,
          provenance: values.provenance,
          updatedAt: values.updatedAt,
        },
      })
      .returning()
      .get();
    if (!row) throw new Error('Failed to save FX rate assumption');
    return toRewardFxRateAssumptionDTO(row);
  };

  const deleteRewardFxRateAssumption = async (recordId: number): Promise<void> => {
    const result = db
      .delete(rewardFxRateAssumptions)
      .where(eq(rewardFxRateAssumptions.id, recordId))
      .run();
    if (result.changes === 0) throw new Error(`FX rate assumption not found: ${recordId}`);
  };

  const periodDTO = (
    row: typeof rewardStatementPeriods.$inferSelect,
  ): RewardStatementPeriodDTO => ({
    id: row.id,
    importId: row.importId,
    periodKey: row.periodKey,
    issuer: row.issuer,
    accountId: row.accountId,
    productId: row.productId,
    productVersionId: row.productVersionId,
    periodFrom: row.periodFrom,
    periodTo: row.periodTo,
    statementDate: row.statementDate,
    currency: row.currency,
    status: row.status,
    totals: (row.totals as RewardStatementPeriodDTO['totals']) ?? null,
    notes: row.notes,
  });

  const lineDTO = (row: typeof rewardStatementLines.$inferSelect): RewardStatementLineDTO => ({
    id: row.id,
    importId: row.importId,
    periodId: row.periodId,
    lineId: row.lineId,
    sourceRowHash: row.sourceRowHash,
    postedDate: row.postedDate,
    kind: row.kind,
    rewardCurrencyId: row.rewardCurrencyId,
    units:
      row.unitsNumerator === null || row.unitsDenominator === null
        ? null
        : { numerator: row.unitsNumerator, denominator: row.unitsDenominator },
    valueMinor: row.valueMinor,
    description: row.description,
    mappingStatus: row.mappingStatus,
    raw: row.raw ?? null,
  });

  const toRewardStatementImportDTO = (
    row: typeof rewardStatementImports.$inferSelect,
  ): RewardStatementImportDTO => {
    const periods = db
      .select()
      .from(rewardStatementPeriods)
      .where(eq(rewardStatementPeriods.importId, row.id))
      .orderBy(asc(rewardStatementPeriods.periodFrom), asc(rewardStatementPeriods.id))
      .all();
    const lines = db
      .select()
      .from(rewardStatementLines)
      .where(eq(rewardStatementLines.importId, row.id))
      .orderBy(asc(rewardStatementLines.postedDate), asc(rewardStatementLines.id))
      .all();
    return {
      id: row.id,
      importKey: row.importKey,
      issuer: row.issuer,
      accountId: row.accountId,
      productId: row.productId,
      productVersionId: row.productVersionId,
      sourceName: row.sourceName,
      importedAt: row.importedAt,
      rawRows: (row.rawRows as unknown[]) ?? [],
      rowCount: row.rowCount,
      periods: periods.map(periodDTO),
      lines: lines.map(lineDTO),
    };
  };

  const listRewardStatementImports = async (
    accountId?: number,
  ): Promise<RewardStatementImportDTO[]> => {
    const query = db.select().from(rewardStatementImports).orderBy(desc(rewardStatementImports.id));
    const rows =
      accountId === undefined
        ? query.all()
        : db
            .select()
            .from(rewardStatementImports)
            .where(eq(rewardStatementImports.accountId, accountId))
            .orderBy(desc(rewardStatementImports.id))
            .all();
    return rows.map(toRewardStatementImportDTO);
  };

  const importRewardStatement = async (
    input: ImportRewardStatementInput,
  ): Promise<RewardStatementImportDTO> => {
    const account = db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, input.accountId))
      .get();
    if (!account) throw new Error(`Account not found: ${input.accountId}`);
    const statement = parseRewardStatementImport({
      ...input,
      sourceName: input.sourceName ?? '',
      importedAt: new Date().toISOString(),
    });
    const knownCurrencies = new Set(
      db
        .select({ id: rewardCurrencies.id })
        .from(rewardCurrencies)
        .all()
        .map((row) => row.id),
    );
    for (const line of statement.lines) {
      if (
        line.mappingStatus === 'mapped' &&
        (!line.rewardCurrencyId || !knownCurrencies.has(line.rewardCurrencyId))
      )
        throw new Error(
          `Mapped statement line ${line.lineId} requires a known reward currency; mark it unmapped or add an explicit mapping first`,
        );
    }
    const existing = db
      .select()
      .from(rewardStatementImports)
      .where(eq(rewardStatementImports.importKey, statement.importKey))
      .get();
    if (existing) return toRewardStatementImportDTO(existing);

    let importId = 0;
    db.transaction(() => {
      const inserted = db
        .insert(rewardStatementImports)
        .values({
          importKey: statement.importKey,
          issuer: statement.issuer,
          accountId: statement.accountId,
          productId: statement.productId ?? null,
          productVersionId: statement.productVersionId ?? null,
          sourceName: statement.sourceName ?? '',
          rawRows: statement.rawRows,
          rowCount: statement.rawRows.length,
          importedAt: statement.importedAt ?? new Date().toISOString(),
        })
        .returning()
        .get();
      if (!inserted) throw new Error('Failed to save reward statement import');
      importId = inserted.id;
      const periodIds = new Map<string, number>();
      for (const period of statement.periods) {
        const insertedPeriod = db
          .insert(rewardStatementPeriods)
          .values({
            importId,
            periodKey: period.periodKey,
            issuer: period.issuer,
            accountId: period.accountId,
            productId: period.productId ?? null,
            productVersionId: period.productVersionId ?? null,
            periodFrom: period.periodFrom,
            periodTo: period.periodTo,
            statementDate: period.statementDate,
            currency: period.currency,
            status: period.status,
            totals: period.totals ?? null,
            notes: period.notes ?? '',
          })
          .returning()
          .get();
        if (!insertedPeriod) throw new Error(`Failed to save statement period ${period.periodKey}`);
        periodIds.set(period.periodKey, insertedPeriod.id);
      }
      for (const line of statement.lines) {
        const periodId = periodIds.get(line.periodKey);
        if (!periodId)
          throw new Error(`Statement line ${line.lineId} references an unknown period`);
        db.insert(rewardStatementLines)
          .values({
            importId,
            periodId,
            lineId: line.lineId,
            sourceRowHash: line.sourceRowHash,
            postedDate: line.postedDate,
            kind: line.kind,
            rewardCurrencyId: line.rewardCurrencyId ?? null,
            unitsNumerator: line.units?.numerator ?? null,
            unitsDenominator: line.units?.denominator ?? null,
            valueMinor: line.valueMinor ?? null,
            description: line.description ?? '',
            mappingStatus: line.mappingStatus,
            raw: line.raw ?? null,
          })
          .run();
      }
    });
    const saved = db
      .select()
      .from(rewardStatementImports)
      .where(eq(rewardStatementImports.id, importId))
      .get();
    if (!saved) throw new Error('Failed to read saved reward statement import');
    return toRewardStatementImportDTO(saved);
  };

  const deleteRewardStatementImport = async (id: number): Promise<void> => {
    const result = db.delete(rewardStatementImports).where(eq(rewardStatementImports.id, id)).run();
    if (result.changes === 0) throw new Error(`Reward statement import not found: ${id}`);
  };

  const listRewardStatementPeriods = async (
    accountId?: number,
  ): Promise<RewardStatementPeriodDTO[]> => {
    const rows =
      accountId === undefined
        ? db.select().from(rewardStatementPeriods).orderBy(desc(rewardStatementPeriods.id)).all()
        : db
            .select()
            .from(rewardStatementPeriods)
            .where(eq(rewardStatementPeriods.accountId, accountId))
            .orderBy(desc(rewardStatementPeriods.id))
            .all();
    return rows.map(periodDTO);
  };

  const reconciliationDTO = (
    row: typeof rewardStatementReconciliations.$inferSelect,
  ): RewardStatementReconciliationDTO => ({
    id: row.id,
    periodId: row.periodId,
    optimizerRunId: row.optimizerRunId,
    status: row.status,
    result: row.result as RewardStatementReconciliationDTO['result'],
    createdAt: row.createdAt,
  });

  const reconcileRewardStatement = async (
    input: ReconcileRewardStatementInput,
  ): Promise<RewardStatementReconciliationDTO> => {
    const periodRow = db
      .select()
      .from(rewardStatementPeriods)
      .where(eq(rewardStatementPeriods.id, input.periodId))
      .get();
    if (!periodRow) throw new Error(`Reward statement period not found: ${input.periodId}`);
    const lines = db
      .select()
      .from(rewardStatementLines)
      .where(eq(rewardStatementLines.periodId, input.periodId))
      .orderBy(asc(rewardStatementLines.postedDate), asc(rewardStatementLines.id))
      .all();
    const period: RewardStatementPeriod = {
      issuer: periodRow.issuer,
      accountId: periodRow.accountId,
      ...(periodRow.productId ? { productId: periodRow.productId } : {}),
      ...(periodRow.productVersionId ? { productVersionId: periodRow.productVersionId } : {}),
      periodKey: periodRow.periodKey,
      periodFrom: periodRow.periodFrom,
      periodTo: periodRow.periodTo,
      statementDate: periodRow.statementDate,
      currency: periodRow.currency,
      status: periodRow.status,
      ...(periodRow.totals ? { totals: periodRow.totals as RewardStatementPeriod['totals'] } : {}),
      ...(periodRow.notes ? { notes: periodRow.notes } : {}),
    };
    const normalizedLines: RewardStatementLine[] = lines.map((line) => ({
      lineId: line.lineId,
      periodKey: periodRow.periodKey,
      postedDate: line.postedDate,
      kind: line.kind,
      ...(line.rewardCurrencyId ? { rewardCurrencyId: line.rewardCurrencyId } : {}),
      ...(line.unitsNumerator === null || line.unitsDenominator === null
        ? {}
        : { units: { numerator: line.unitsNumerator, denominator: line.unitsDenominator } }),
      ...(line.valueMinor === null ? {} : { valueMinor: line.valueMinor }),
      ...(line.description ? { description: line.description } : {}),
      sourceRowHash: line.sourceRowHash,
      mappingStatus: line.mappingStatus,
      ...(line.raw === null ? {} : { raw: line.raw }),
    }));
    let estimate: import('@shiso/core').RewardStatementEstimate | undefined;
    if (input.optimizerRunId !== undefined) {
      const run = db
        .select()
        .from(optimizerRuns)
        .where(eq(optimizerRuns.id, input.optimizerRunId))
        .get();
      if (!run) throw new Error(`Optimizer run not found: ${input.optimizerRunId}`);
      const request = run.request as RewardOptimizerRunInput;
      if (request.accountIds && !request.accountIds.includes(periodRow.accountId))
        throw new Error('Optimizer run does not include the statement account');
      const warningCodes = (run.result as RewardOptimizerRunResult).portfolio.warnings.map(
        (warning) => warning.code,
      );
      const valueKnown =
        input.valueKnown ??
        !warningCodes.some(
          (code) =>
            code === 'UNKNOWN_REWARD_CURRENCY' ||
            code === 'UNKNOWN_REDEMPTION_OPTION' ||
            code === 'MISSING_FX_RATE',
        );
      estimate = {
        periodFrom: run.observationFrom,
        periodTo: run.observationTo,
        ...(input.estimatedUnits ? { estimatedUnits: input.estimatedUnits } : {}),
        estimatedValueMinor:
          input.estimatedValueMinor ??
          (valueKnown
            ? (run.result as RewardOptimizerRunResult).portfolio.grossRewardMinor
            : undefined),
        valueKnown,
      };
    } else if (
      input.estimatedUnits ||
      input.estimatedValueMinor !== undefined ||
      input.valueKnown !== undefined
    ) {
      estimate = {
        periodFrom: periodRow.periodFrom,
        periodTo: periodRow.periodTo,
        ...(input.estimatedUnits ? { estimatedUnits: input.estimatedUnits } : {}),
        ...(input.estimatedValueMinor === undefined
          ? {}
          : { estimatedValueMinor: input.estimatedValueMinor }),
        valueKnown: input.valueKnown,
      };
    }
    const result = reconcileRewardStatementCore(period, normalizedLines, estimate);
    const existing =
      input.optimizerRunId === undefined
        ? db
            .select()
            .from(rewardStatementReconciliations)
            .where(
              and(
                eq(rewardStatementReconciliations.periodId, input.periodId),
                isNull(rewardStatementReconciliations.optimizerRunId),
              ),
            )
            .get()
        : db
            .select()
            .from(rewardStatementReconciliations)
            .where(
              and(
                eq(rewardStatementReconciliations.periodId, input.periodId),
                eq(rewardStatementReconciliations.optimizerRunId, input.optimizerRunId),
              ),
            )
            .get();
    const saved = existing
      ? db
          .update(rewardStatementReconciliations)
          .set({ status: result.status, result, createdAt: new Date().toISOString() })
          .where(eq(rewardStatementReconciliations.id, existing.id))
          .returning()
          .get()
      : db
          .insert(rewardStatementReconciliations)
          .values({
            periodId: input.periodId,
            optimizerRunId: input.optimizerRunId ?? null,
            status: result.status,
            result,
          })
          .returning()
          .get();
    if (!saved) throw new Error('Failed to save statement reconciliation');
    return reconciliationDTO(saved);
  };

  const listRewardStatementReconciliations = async (
    periodId?: number,
  ): Promise<RewardStatementReconciliationDTO[]> => {
    const rows =
      periodId === undefined
        ? db
            .select()
            .from(rewardStatementReconciliations)
            .orderBy(desc(rewardStatementReconciliations.id))
            .all()
        : db
            .select()
            .from(rewardStatementReconciliations)
            .where(eq(rewardStatementReconciliations.periodId, periodId))
            .orderBy(desc(rewardStatementReconciliations.id))
            .all();
    return rows.map(reconciliationDTO);
  };

  const foreignContextForRun = (
    input: RewardOptimizerRunInput,
  ): { evidence: RewardForeignSpendEvidenceDTO[]; fxRates: RewardFxRateAssumption[] } => {
    const selectedAccounts = new Set(input.accountIds);
    const evidence = input.foreignSpendEvidenceSnapshot
      ? input.foreignSpendEvidenceSnapshot.map((row) => ({
          ...row,
          details: { ...row.details },
        }))
      : db
          .select()
          .from(rewardForeignTransactionEvidence)
          .orderBy(asc(rewardForeignTransactionEvidence.transactionId))
          .all()
          .map(toRewardForeignSpendEvidenceDTO)
          .filter((row) => {
            const transaction = db
              .select({ accountId: transactions.accountId })
              .from(transactions)
              .where(eq(transactions.id, row.transactionId))
              .get();
            return transaction !== undefined && selectedAccounts.has(transaction.accountId);
          });
    const evidenceTransactionRows = evidence.length
      ? db
          .select({ id: transactions.id, accountId: transactions.accountId })
          .from(transactions)
          .where(
            inArray(
              transactions.id,
              evidence.map((row) => row.transactionId),
            ),
          )
          .all()
      : [];
    const accountByTransaction = new Map(
      evidenceTransactionRows.map((row) => [row.id, row.accountId]),
    );
    for (const row of evidence) {
      const accountId = accountByTransaction.get(row.transactionId);
      if (accountId === undefined) throw new Error(`Transaction not found: ${row.transactionId}`);
      if (!selectedAccounts.has(accountId))
        throw new Error('Foreign-spend evidence must belong to an account included in the run');
      const transaction = db
        .select({ amount: transactions.amount })
        .from(transactions)
        .where(eq(transactions.id, row.transactionId))
        .get();
      const account = db
        .select({ currency: accounts.currency })
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .get();
      if (!transaction || !account) throw new Error(`Transaction not found: ${row.transactionId}`);
      if (transaction.amount === 0)
        throw new Error(
          `Foreign-spend evidence cannot use zero-value transaction ${row.transactionId}`,
        );
      parseRewardSpendItem({
        id: String(row.transactionId),
        date: '2000-01-01',
        amountMinor: -transaction.amount,
        currency: account.currency,
        foreignTransaction: row.details,
      });
    }
    const fxRates = input.fxRateAssumptionsSnapshot
      ? input.fxRateAssumptionsSnapshot.map((rate) => parseRewardFxRateAssumption(rate))
      : db
          .select()
          .from(rewardFxRateAssumptions)
          .orderBy(
            asc(rewardFxRateAssumptions.sourceCurrency),
            asc(rewardFxRateAssumptions.targetCurrency),
            asc(rewardFxRateAssumptions.effectiveFrom),
            asc(rewardFxRateAssumptions.id),
          )
          .all()
          .map((row) => toRewardFxRateAssumptionDTO(row).assumption);
    return { evidence, fxRates };
  };

  const toRewardAccountTermsRecordDTO = (
    row: typeof rewardAccountTermsRecords.$inferSelect,
  ): RewardAccountTermsRecordDTO =>
    parseRewardAccountTermsRecord({
      id: row.id,
      accountId: row.accountId,
      productId: row.productId,
      ...(row.variantId ? { variantId: row.variantId } : {}),
      effectiveFrom: row.effectiveFrom,
      ...(row.effectiveTo ? { effectiveTo: row.effectiveTo } : {}),
      observedAt: row.observedAt,
      recordedAt: row.recordedAt,
      provenance: row.provenance,
      ...(row.source ? { source: row.source } : {}),
      ...(row.accountOpenedDate ? { accountOpenedDate: row.accountOpenedDate } : {}),
      ...(row.cardmemberYearAnchorDate
        ? { cardmemberYearAnchorDate: row.cardmemberYearAnchorDate }
        : {}),
      ...(row.notes ? { notes: row.notes } : {}),
      overrides: row.overrides,
    });

  const listRewardAccountTerms = async (
    accountId?: number,
  ): Promise<RewardAccountTermsRecordDTO[]> => {
    const rows = accountId
      ? db
          .select()
          .from(rewardAccountTermsRecords)
          .where(eq(rewardAccountTermsRecords.accountId, accountId))
          .all()
      : db.select().from(rewardAccountTermsRecords).all();
    return rows
      .map(toRewardAccountTermsRecordDTO)
      .sort((left, right) =>
        `${left.accountId}|${left.productId}|${left.effectiveFrom}|${left.id}`.localeCompare(
          `${right.accountId}|${right.productId}|${right.effectiveFrom}|${right.id}`,
        ),
      );
  };

  const createRewardAccountTerms = async (
    input: CreateRewardAccountTermsRecordInput,
  ): Promise<RewardAccountTermsRecordDTO> => {
    const parsed = parseRewardAccountTermsRecord(input);
    const link = db
      .select()
      .from(accountProductLinks)
      .where(eq(accountProductLinks.accountId, parsed.accountId))
      .get();
    if (!link || link.productId !== parsed.productId)
      throw new Error('Account terms must match the account product mapping');
    const existing = await listRewardAccountTerms(parsed.accountId);
    const issues = validateRewardAccountTermsRecords([...existing, parsed]);
    if (issues.some((issue) => issue.severity === 'error'))
      throw new Error(issues.map((issue) => issue.message).join('; '));
    db.insert(rewardAccountTermsRecords)
      .values({
        id: parsed.id,
        accountId: parsed.accountId,
        productId: parsed.productId,
        variantId: parsed.variantId ?? null,
        effectiveFrom: parsed.effectiveFrom,
        effectiveTo: parsed.effectiveTo ?? null,
        observedAt: parsed.observedAt,
        recordedAt: parsed.recordedAt,
        provenance: parsed.provenance,
        source: parsed.source ?? null,
        accountOpenedDate: parsed.accountOpenedDate ?? null,
        cardmemberYearAnchorDate: parsed.cardmemberYearAnchorDate ?? null,
        notes: parsed.notes ?? '',
        overrides: [...parsed.overrides],
      })
      .run();
    const row = db
      .select()
      .from(rewardAccountTermsRecords)
      .where(eq(rewardAccountTermsRecords.id, parsed.id))
      .get();
    if (!row) throw new Error('Failed to create account terms');
    return toRewardAccountTermsRecordDTO(row);
  };

  const toRewardAccountOfferDTO = (
    row: typeof rewardAccountOffers.$inferSelect,
  ): RewardAccountOfferDTO => {
    const offer = parseRewardAccountOffer(row.terms);
    const stateRow = db
      .select()
      .from(rewardAccountOfferStates)
      .where(eq(rewardAccountOfferStates.offerId, row.id))
      .get();
    const state = stateRow
      ? parseRewardAccountOfferState({
          offerId: stateRow.offerId,
          accountId: stateRow.accountId,
          received: stateRow.received,
          accepted: stateRow.accepted,
          ...(stateRow.acceptedAt ? { acceptedAt: stateRow.acceptedAt } : {}),
          activated: stateRow.activated,
          ...(stateRow.activatedAt ? { activatedAt: stateRow.activatedAt } : {}),
          payoutStatus: stateRow.payoutStatus,
          ...(stateRow.payoutReceivedDate
            ? { payoutReceivedDate: stateRow.payoutReceivedDate }
            : {}),
        })
      : null;
    return {
      offer,
      state,
      createdAt: row.createdAt,
      updatedAt: stateRow?.updatedAt ?? null,
    };
  };

  const listRewardAccountOffers = async (accountId?: number): Promise<RewardAccountOfferDTO[]> => {
    const rows = accountId
      ? db
          .select()
          .from(rewardAccountOffers)
          .where(eq(rewardAccountOffers.accountId, accountId))
          .all()
      : db.select().from(rewardAccountOffers).all();
    return rows
      .map(toRewardAccountOfferDTO)
      .sort((left, right) =>
        `${left.offer.accountId}|${left.offer.priority}|${left.offer.id}`.localeCompare(
          `${right.offer.accountId}|${right.offer.priority}|${right.offer.id}`,
        ),
      );
  };

  const createRewardAccountOffer = async (
    input: CreateRewardAccountOfferInput,
  ): Promise<RewardAccountOfferDTO> => {
    const offer = parseRewardAccountOffer(input);
    const link = db
      .select()
      .from(accountProductLinks)
      .where(eq(accountProductLinks.accountId, offer.accountId))
      .get();
    if (!link || link.productId !== offer.productId)
      throw new Error('Account offer must match the account product mapping');
    db.insert(rewardAccountOffers)
      .values({
        id: offer.id,
        accountId: offer.accountId,
        productId: offer.productId,
        terms: offer,
      })
      .run();
    const row = db
      .select()
      .from(rewardAccountOffers)
      .where(eq(rewardAccountOffers.id, offer.id))
      .get();
    if (!row) throw new Error('Failed to create account offer');
    return toRewardAccountOfferDTO(row);
  };

  const saveRewardAccountOfferState = async (
    input: SaveRewardAccountOfferStateInput,
  ): Promise<RewardAccountOfferDTO> => {
    const state = parseRewardAccountOfferState(input);
    const offerRow = db
      .select()
      .from(rewardAccountOffers)
      .where(eq(rewardAccountOffers.id, state.offerId))
      .get();
    if (!offerRow) throw new Error(`Account offer not found: ${state.offerId}`);
    if (offerRow.accountId !== state.accountId)
      throw new Error('Offer state does not belong to the offer account');
    db.insert(rewardAccountOfferStates)
      .values({
        ...state,
        acceptedAt: state.acceptedAt ?? null,
        activatedAt: state.activatedAt ?? null,
        payoutReceivedDate: state.payoutReceivedDate ?? null,
        updatedAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: rewardAccountOfferStates.offerId,
        set: {
          received: state.received,
          accepted: state.accepted,
          acceptedAt: state.acceptedAt ?? null,
          activated: state.activated,
          activatedAt: state.activatedAt ?? null,
          payoutStatus: state.payoutStatus,
          payoutReceivedDate: state.payoutReceivedDate ?? null,
          updatedAt: new Date().toISOString(),
        },
      })
      .run();
    return toRewardAccountOfferDTO(offerRow);
  };

  const categoryElectionsForRun = (input: RewardOptimizerRunInput): RewardCategoryElection[] => {
    const source =
      input.categoryElections ??
      db
        .select()
        .from(rewardCategoryElections)
        .orderBy(
          asc(rewardCategoryElections.electionKey),
          asc(rewardCategoryElections.effectiveFrom),
        )
        .all()
        .map((row) => toRewardCategoryElectionDTO(row));
    const parsed = source.map((election) => parseRewardCategoryElection(election));
    for (let index = 0; index < parsed.length; index++) {
      const election = parsed[index]!;
      if (
        parsed.some(
          (other, otherIndex) =>
            otherIndex !== index &&
            other.key === election.key &&
            electionRangesOverlap(other, election),
        )
      )
        throw new Error(`Category election ${election.key} has overlapping effective dates`);
    }
    return parsed;
  };

  const previewRewardSpend = async (
    request: RewardSpendPreviewRequest,
  ): Promise<RewardSpendPreviewDTO> => {
    assertDateRange(request.from, request.to, 'Observation');
    const selectedAccountIds =
      request.accountIds ??
      db
        .select({ id: accounts.id })
        .from(accounts)
        .where(inArray(accounts.type, ['credit_card', 'debit_card']))
        .all()
        .map((row) => row.id);
    if (selectedAccountIds.length === 0)
      return {
        from: request.from,
        to: request.to,
        items: [],
        totalEligibleMinor: 0,
        excludedMinor: 0,
        ambiguousMinor: 0,
      };
    const accountRows = db
      .select({ id: accounts.id, currency: accounts.currency, type: accounts.type })
      .from(accounts)
      .where(inArray(accounts.id, selectedAccountIds))
      .all();
    if (accountRows.length !== selectedAccountIds.length)
      throw new Error('One or more selected accounts do not exist');
    if (accountRows.some((row) => row.type !== 'credit_card' && row.type !== 'debit_card'))
      throw new Error(
        'Baseline rewards preview currently supports credit-card and debit-card accounts only',
      );
    const accountCurrency = new Map(accountRows.map((row) => [row.id, row.currency]));
    const categoryRows = db
      .select({ id: categories.id, name: categories.name, parentId: categories.parentId })
      .from(categories)
      .all();
    const categoryById = new Map(categoryRows.map((category) => [category.id, category]));
    const activeCategoryOverrides = db
      .select()
      .from(rewardCategoryOverrides)
      .where(eq(rewardCategoryOverrides.enabled, true))
      .all();
    const foreignEvidenceByTransaction = new Map(
      db
        .select()
        .from(rewardForeignTransactionEvidence)
        .all()
        .map((row) => [row.transactionId, toRewardForeignSpendEvidenceDTO(row)]),
    );
    const conditions = [
      gte(transactions.postedDate, request.from),
      lte(transactions.postedDate, request.to),
      inArray(transactions.accountId, selectedAccountIds),
    ];
    const kinds = categoryKinds();
    const classifiedItems = await Promise.all(
      db
        .select()
        .from(transactions)
        .where(and(...conditions))
        .all()
        .map(async (transaction) => {
          const budgetCategory = categoryById.get(transaction.categoryId ?? -1);
          const parentCategory = budgetCategory?.parentId
            ? categoryById.get(budgetCategory.parentId)
            : undefined;
          return {
            ...classifyRewardTransaction(transaction, kinds),
            currency: accountCurrency.get(transaction.accountId) ?? 'USD',
            ...(foreignEvidenceByTransaction.get(transaction.id)
              ? { foreignTransaction: foreignEvidenceByTransaction.get(transaction.id)!.details }
              : {}),
            rewardCategory: resolveRewardCategoryWithOverrides(
              {
                categoryName: budgetCategory?.name,
                parentCategoryName: parentCategory?.name,
                merchant: transaction.merchant,
                description: transaction.description,
              },
              activeCategoryOverrides,
            ),
          };
        }),
    );
    const items = classifiedItems
      .map((item) => {
        const override = request.eligibilityOverrides?.[item.id];
        return override
          ? {
              ...item,
              eligibility: override,
              reason: `Manually marked ${override}`,
            }
          : item;
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const totalEligibleMinor = items
      .filter((item) => item.eligibility === 'eligible' && item.amountMinor > 0)
      .reduce((sum, item) => sum + item.amountMinor, 0);
    const excludedMinor = items
      .filter((item) => item.eligibility === 'excluded')
      .reduce((sum, item) => sum + Math.max(0, item.amountMinor), 0);
    const ambiguousMinor = items
      .filter((item) => item.eligibility === 'ambiguous')
      .reduce((sum, item) => sum + Math.abs(item.amountMinor), 0);
    return {
      from: request.from,
      to: request.to,
      items,
      totalEligibleMinor,
      excludedMinor,
      ambiguousMinor,
    };
  };

  const previewRewardProjection = async (
    input: RewardProjectionRequest,
  ): Promise<RewardProjectionDTO> => {
    const enriched: RewardProjectionRequest = {
      ...input,
      budgets: input.budgets?.map((source) => {
        if (source.rewardCategoryId) return source;
        const mapping = resolveRewardCategory({ categoryName: source.categoryName });
        return {
          ...source,
          rewardCategoryId: mapping.categoryId,
          rewardCategoryConfidenceBps: mapping.confidenceBps,
        };
      }),
      recurring: input.recurring?.map((source) => {
        if (source.rewardCategoryId) return source;
        const mapping = resolveRewardCategory({ merchant: source.label });
        return {
          ...source,
          rewardCategoryId: mapping.categoryId,
          rewardCategoryConfidenceBps: mapping.confidenceBps,
        };
      }),
    };
    return projectRewardSpend(enriched);
  };

  const projectionFromSnapshot = (
    input: RewardOptimizerRunInput,
  ): RewardProjectionDTO | undefined => {
    if (input.spendMode !== 'prospective' && input.projectionSnapshot !== undefined)
      throw new Error('A projection snapshot requires prospective spend mode');
    if (input.spendMode === 'prospective' && !input.projectionSnapshot)
      throw new Error('Prospective spend mode requires a projection snapshot');
    if (!input.projectionSnapshot) return undefined;
    const items = input.projectionSnapshot.map((item) => ({ ...item }));
    const seen = new Set<string>();
    for (const item of items) {
      if (typeof item.id !== 'string' || !item.id || seen.has(item.id))
        throw new Error('Projection item IDs must be unique strings');
      seen.add(item.id);
      const parsedDate = Date.parse(`${item.date}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(item.date) ||
        !Number.isFinite(parsedDate) ||
        new Date(parsedDate).toISOString().slice(0, 10) !== item.date
      )
        throw new Error(`Projection item ${item.id} has an invalid date`);
      if (item.date < input.projectionFrom || item.date > input.projectionTo)
        throw new Error(`Projection item ${item.id} falls outside the projection range`);
      if (!Number.isSafeInteger(item.amountMinor))
        throw new Error(`Projection item ${item.id} has an invalid amount`);
      if (
        typeof item.currency !== 'string' ||
        typeof item.sourceId !== 'string' ||
        typeof item.sourceLabel !== 'string' ||
        !item.currency.trim() ||
        !item.sourceId.trim() ||
        !item.sourceLabel.trim()
      )
        throw new Error(`Projection item ${item.id} is missing source identity`);
      if (!['budget', 'recurring'].includes(item.sourceKind))
        throw new Error(`Projection item ${item.id} has an invalid source kind`);
      if (!['eligible', 'excluded', 'ambiguous'].includes(item.eligibility))
        throw new Error(`Projection item ${item.id} has an invalid eligibility state`);
      if (
        !Array.isArray(item.assumptions) ||
        item.assumptions.some((assumption) => typeof assumption !== 'string')
      )
        throw new Error(`Projection item ${item.id} has invalid assumptions`);
      if (item.accountId !== undefined && !input.accountIds.includes(item.accountId))
        throw new Error('Projection items must belong to an account included in the run');
    }
    const sourceTotals = new Map<string, RewardProjectionDTO['sourceTotals'][number]>();
    for (const item of items) {
      const key = `${item.sourceKind}:${item.sourceId}`;
      const existing = sourceTotals.get(key);
      if (existing) {
        existing.occurrences++;
        existing.totalMinor += item.amountMinor;
      } else {
        sourceTotals.set(key, {
          sourceKind: item.sourceKind,
          sourceId: item.sourceId,
          sourceLabel: item.sourceLabel,
          occurrences: 1,
          totalMinor: item.amountMinor,
        });
      }
    }
    const totalMinor = items.reduce((sum, item) => sum + item.amountMinor, 0);
    const warnings = input.projectionWarningsSnapshot ?? [];
    for (const warning of warnings) {
      if (
        !['unknown-category', 'invalid-source', 'empty-source'].includes(warning.code) ||
        typeof warning.message !== 'string' ||
        (warning.sourceId !== undefined && typeof warning.sourceId !== 'string')
      )
        throw new Error('Projection warnings have an invalid shape');
    }
    return {
      from: input.projectionFrom,
      to: input.projectionTo,
      items,
      totalMinor,
      expenseMinor: items
        .filter((item) => item.amountMinor > 0)
        .reduce((sum, item) => sum + item.amountMinor, 0),
      creditMinor: items
        .filter((item) => item.amountMinor < 0)
        .reduce((sum, item) => sum + Math.abs(item.amountMinor), 0),
      sourceTotals: [...sourceTotals.values()].sort(
        (left, right) =>
          left.sourceKind.localeCompare(right.sourceKind) ||
          left.sourceId.localeCompare(right.sourceId),
      ),
      warnings: warnings.map((warning) => ({ ...warning })),
    };
  };

  const projectionPreview = (
    projection: RewardProjectionDTO,
    accountIds: readonly number[],
  ): RewardSpendPreviewDTO => {
    const fallbackAccountId = accountIds[0];
    if (fallbackAccountId === undefined) throw new Error('At least one account is required');
    const items: RewardSpendPreviewItemDTO[] = projection.items.map((item) => ({
      id: item.id,
      accountId: item.accountId ?? fallbackAccountId,
      date: item.date,
      description: `Projected: ${item.sourceLabel}`,
      amountMinor: item.amountMinor,
      currency: item.currency,
      eligibility: item.eligibility,
      reason: item.assumptions.join('; ') || null,
      ...(item.rewardCategoryId
        ? {
            rewardCategory: {
              ...resolveRewardCategory({ override: item.rewardCategoryId }),
              confidenceBps: item.rewardCategoryConfidenceBps ?? 0,
              ambiguous: item.eligibility === 'ambiguous',
            },
          }
        : {}),
    }));
    return {
      from: projection.from,
      to: projection.to,
      items,
      totalEligibleMinor: items
        .filter((item) => item.eligibility === 'eligible' && item.amountMinor > 0)
        .reduce((sum, item) => sum + item.amountMinor, 0),
      excludedMinor: items
        .filter((item) => item.eligibility === 'excluded' && item.amountMinor > 0)
        .reduce((sum, item) => sum + item.amountMinor, 0),
      ambiguousMinor: items
        .filter((item) => item.eligibility === 'ambiguous')
        .reduce((sum, item) => sum + Math.abs(item.amountMinor), 0),
    };
  };

  const versionsKnownAsOf = (
    product: RewardCatalogProduct,
    termsAsOf: string,
  ): RewardProductVersion[] => {
    const known = product.versions.filter(
      (version) => version.recordedAt.slice(0, 10) <= termsAsOf,
    );
    if (known.length === 0)
      throw new Error(`No catalog version for ${product.id} as of ${termsAsOf}`);
    return known.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  };

  const selectionRequirementsForTimelines = (
    timelines: readonly RewardProductTimeline[],
    elections: readonly RewardCategoryElection[],
    period: { from: string; to: string },
    today: string,
  ): RewardSelectionRequirement[] => {
    const seen = new Set<string>();
    return timelines
      .flatMap((timeline) =>
        timeline.versions.flatMap((version) =>
          buildRewardSelectionRequirements(version, elections, period, today),
        ),
      )
      .filter((requirement) => {
        const key = `${requirement.productVersionId}:${requirement.workflowId}:${requirement.electionKey}:${requirement.effectiveFrom}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  };

  const valuationProfilesForRun = (
    input: RewardOptimizerRunInput,
  ): { rows: (typeof accountRewardProfiles.$inferSelect)[]; profile?: RewardValuationProfile } => {
    const ids = [...new Set(input.valuationProfileIds ?? [])];
    if (ids.length === 0) return { rows: [] };
    if (ids.some((id) => !Number.isInteger(id) || id <= 0))
      throw new Error('Valuation profile IDs must be positive integers');
    const rows = db
      .select()
      .from(accountRewardProfiles)
      .where(inArray(accountRewardProfiles.id, ids))
      .all()
      .sort((left, right) => ids.indexOf(left.id) - ids.indexOf(right.id));
    if (rows.length !== ids.length)
      throw new Error('One or more selected valuation profiles no longer exist');
    const selectedAccounts = new Set(input.accountIds);
    for (const row of rows) {
      if (!selectedAccounts.has(row.accountId))
        throw new Error('Valuation profiles must belong to an account included in the run');
      if (
        row.validFrom > input.projectionFrom ||
        (row.validTo !== null && row.validTo < input.projectionTo)
      )
        throw new Error(`Valuation profile ${row.id} does not cover the projection period`);
    }
    const valuations: Record<string, RewardRatio> = {};
    let allowedRedemptionOptionIds: Set<string> | undefined;
    for (const row of rows) {
      const dto = toRewardValuationProfileDTO(row);
      for (const [key, value] of Object.entries(dto.valuations)) valuations[key] = value;
      if (dto.allowedRedemptionOptionIds) {
        const current = new Set(dto.allowedRedemptionOptionIds);
        allowedRedemptionOptionIds = allowedRedemptionOptionIds
          ? new Set([...allowedRedemptionOptionIds].filter((id) => current.has(id)))
          : current;
      }
    }
    return {
      rows,
      profile: {
        id: `account-profiles:${ids.join(',')}`,
        label: 'Selected account valuation profiles',
        valuations,
        ...(allowedRedemptionOptionIds
          ? { allowedRedemptionOptionIds: [...allowedRedemptionOptionIds].sort() }
          : {}),
      },
    };
  };

  const acquisitionProfilesForRun = (
    input: RewardOptimizerRunInput,
  ): { rows: RewardAcquisitionProfileDTO[]; profiles: Map<string, RewardAcquisitionProfile> } => {
    const snapshot = input.acquisitionProfilesSnapshot;
    const rows = snapshot
      ? snapshot.map((profile) => ({ ...profile }))
      : (() => {
          const ids = [...new Set(input.acquisitionProfileIds ?? [])];
          if (ids.some((id) => !Number.isInteger(id) || id <= 0))
            throw new Error('Acquisition profile IDs must be positive integers');
          if (ids.length === 0) return [];
          const selectedAccounts = new Set(input.accountIds);
          const dbRows = db
            .select()
            .from(accountAcquisitionProfiles)
            .where(inArray(accountAcquisitionProfiles.id, ids))
            .all();
          if (dbRows.length !== ids.length)
            throw new Error('One or more selected acquisition profiles no longer exist');
          return dbRows
            .sort((left, right) => ids.indexOf(left.id) - ids.indexOf(right.id))
            .map(toRewardAcquisitionProfileDTO)
            .map((profile) => {
              if (profile.accountId !== null && !selectedAccounts.has(profile.accountId))
                throw new Error(
                  'Acquisition profiles must belong to an account included in the run',
                );
              return profile;
            });
        })();
    const profiles = new Map<string, RewardAcquisitionProfile>();
    for (const row of rows) {
      const parsed = parseRewardAcquisitionProfile({
        productId: row.productId,
        ...(row.offerId ? { offerId: row.offerId } : {}),
        applicationStatus: row.applicationStatus,
        ownershipStatus: row.ownershipStatus,
        ...(row.applicationDate ? { applicationDate: row.applicationDate } : {}),
        ...(row.decisionDate ? { decisionDate: row.decisionDate } : {}),
        ...(row.accountOpenedDate ? { accountOpenedDate: row.accountOpenedDate } : {}),
        issuerFacts: row.issuerFacts,
        bonusStatus: row.bonusStatus,
        ...(row.bonusReceivedDate ? { bonusReceivedDate: row.bonusReceivedDate } : {}),
        ...(row.hardInquiryAccepted === null
          ? {}
          : { hardInquiryAccepted: row.hardInquiryAccepted }),
        notes: row.notes,
      });
      const key = `${parsed.productId}:${parsed.offerId ?? ''}`;
      if (profiles.has(key)) throw new Error(`Duplicate acquisition profile for ${key}`);
      profiles.set(key, parsed);
    }
    return { rows, profiles };
  };

  const relationshipProfilesForRun = (
    input: RewardOptimizerRunInput,
  ): {
    rows: RewardRelationshipProfileDTO[];
    programVersions: RewardRelationshipProgramVersion[];
    profile?: RewardRelationshipProfile;
  } => {
    const rows = input.relationshipProfilesSnapshot
      ? input.relationshipProfilesSnapshot.map((row) => ({ ...row, profile: { ...row.profile } }))
      : (() => {
          const ids = [...new Set(input.relationshipProfileIds ?? [])];
          if (ids.length === 0) return [];
          if (ids.some((id) => !Number.isInteger(id) || id <= 0))
            throw new Error('Relationship profile IDs must be positive integers');
          const selected = db
            .select()
            .from(rewardRelationshipProfiles)
            .where(inArray(rewardRelationshipProfiles.id, ids))
            .all()
            .sort((left, right) => ids.indexOf(left.id) - ids.indexOf(right.id));
          if (selected.length !== ids.length)
            throw new Error('One or more selected relationship profiles no longer exist');
          return selected.map(toRewardRelationshipProfileDTO);
        })();
    if (rows.length > 1) throw new Error('One relationship profile may be applied per run');
    const profile = rows[0]?.profile;
    const programVersions = profile
      ? (input.relationshipProgramVersionsSnapshot ?? relationshipProgramVersions()).filter(
          (version) =>
            version.programId === profile.programId &&
            version.recordedAt.slice(0, 10) <= input.termsAsOf,
        )
      : [];
    if (profile && programVersions.length === 0)
      throw new Error(`No relationship program terms are known for ${profile.programId}`);
    return { rows, programVersions, profile };
  };

  const accountTermsForRun = async (
    input: RewardOptimizerRunInput,
  ): Promise<RewardAccountTermsRecordDTO[]> => {
    const rows = input.accountTermsSnapshot
      ? input.accountTermsSnapshot.map((record) => parseRewardAccountTermsRecord(record))
      : (
          await Promise.all(input.accountIds.map((accountId) => listRewardAccountTerms(accountId)))
        ).flat();
    const selectedAccounts = new Set(input.accountIds);
    if (rows.some((row) => !selectedAccounts.has(row.accountId)))
      throw new Error('Account terms must belong to an account included in the run');
    return rows;
  };

  const accountOffersForRun = async (
    input: RewardOptimizerRunInput,
  ): Promise<RewardAccountOfferDTO[]> => {
    if (input.accountOffersSnapshot)
      return input.accountOffersSnapshot.map((row) => ({
        ...row,
        offer: parseRewardAccountOffer(row.offer),
        state: row.state ? parseRewardAccountOfferState(row.state) : null,
      }));
    const ids = [...new Set(input.accountOfferIds ?? [])];
    if (ids.length === 0) return [];
    const all = await listRewardAccountOffers();
    const selected = ids.map((id) => all.find((row) => row.offer.id === id));
    if (selected.some((row) => !row))
      throw new Error('One or more selected account offers no longer exist');
    const selectedAccounts = new Set(input.accountIds);
    const rows = selected as RewardAccountOfferDTO[];
    if (rows.some((row) => !selectedAccounts.has(row.offer.accountId)))
      throw new Error('Account offers must belong to an account included in the run');
    return rows;
  };

  const cashFloorProfileForTimelines = (
    timelines: readonly RewardProductTimeline[],
  ): RewardValuationProfile | undefined => {
    const valuations: Record<string, RewardRatio> = {};
    for (const timeline of timelines)
      for (const version of timeline.versions)
        for (const option of version.redemptionOptions ?? [])
          if (option.cashFloor) valuations[option.id] = option.value;
    if (Object.keys(valuations).length === 0) return undefined;
    return {
      id: 'catalog-cash-floor',
      label: 'Conservative cash floor',
      valuations,
    };
  };

  const valuationApplicationsForPortfolio = (
    portfolio: RewardOptimizerRunResult['portfolio'],
  ): RewardValuationApplication[] => {
    const applications = new Map<string, RewardValuationApplication>();
    for (const evaluation of portfolio.perProduct)
      for (const application of evaluation.valuations) {
        const key = `${application.rewardCurrencyId}:${application.redemptionOptionId ?? ''}:${application.value.numerator}/${application.value.denominator}`;
        if (!applications.has(key)) applications.set(key, application);
      }
    return [...applications.values()];
  };

  const projectRewardDate = (date: string, observationFrom: string, projectionFrom: string) => {
    const offset = Math.round(
      (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${observationFrom}T00:00:00Z`)) / 86_400_000,
    );
    const projected = new Date(Date.parse(`${projectionFrom}T00:00:00Z`) + offset * 86_400_000);
    return projected.toISOString().slice(0, 10);
  };

  const toRewardRunDTO = (row: typeof optimizerRuns.$inferSelect): RewardOptimizerRunDTO => ({
    id: row.id,
    goal: row.goal,
    observationFrom: row.observationFrom,
    observationTo: row.observationTo,
    projectionFrom: row.projectionFrom,
    projectionTo: row.projectionTo,
    termsAsOf: row.termsAsOf,
    engineVersion: row.engineVersion,
    catalogHash: row.catalogHash,
    label: row.label,
    archived: row.archived,
    createdAt: row.createdAt,
    result: row.result as RewardOptimizerRunResult,
  });

  const toRewardRenewalPlanDTO = (
    row: typeof rewardRenewalPlans.$inferSelect,
  ): RewardRenewalPlanDTO => ({
    id: row.id,
    accountId: row.accountId,
    input: row.input as RewardRenewalRunInput,
    result: row.result as RewardRenewalAnalysis,
    label: row.label,
    archived: row.archived,
    createdAt: row.createdAt,
  });

  const renewalProductVersion = (
    productId: string | undefined,
    productVersionId: string | undefined,
    productSnapshot: RewardProductVersion | undefined,
    termsAsOf: string,
    effectiveDate: string,
    accountType: AcctType,
  ): RewardProductVersion | undefined => {
    if (productSnapshot) {
      const parsed = parseRewardProductVersion(productSnapshot);
      if (parsed.productKind !== accountType)
        throw new Error(`Renewal product ${parsed.productId} does not match the account type`);
      return parsed;
    }
    if (!productId) return undefined;
    const product = loadRewardProduct(productId);
    if (!product) throw new Error(`Unknown reward product: ${productId}`);
    const known = versionsKnownAsOf(product, termsAsOf);
    if (productVersionId) {
      const selected = known.find((version) => version.id === productVersionId);
      if (!selected)
        throw new Error(`Product version ${productVersionId} is not known as of ${termsAsOf}`);
      if (selected.productKind !== accountType)
        throw new Error(`Renewal product ${productId} does not match the account type`);
      return selected;
    }
    const active =
      known
        .filter(
          (version) =>
            version.effectiveFrom <= effectiveDate &&
            (!version.effectiveTo || version.effectiveTo >= effectiveDate),
        )
        .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0] ??
      known.at(-1);
    if (!active) throw new Error(`No product version is available for ${productId}`);
    if (active.productKind !== accountType)
      throw new Error(`Renewal product ${productId} does not match the account type`);
    return active;
  };

  const renewalValuationProfilesForRun = (
    input: RewardRenewalRunInput,
  ): { rows: RewardValuationProfileDTO[]; profile?: RewardValuationProfile } => {
    if (input.valuationProfilesSnapshot) {
      const rows = input.valuationProfilesSnapshot.map((row) => ({
        ...row,
        valuations: { ...row.valuations },
        facts: { ...row.facts },
        ...(row.allowedRedemptionOptionIds
          ? { allowedRedemptionOptionIds: [...row.allowedRedemptionOptionIds] }
          : {}),
      }));
      const selectedAccounts = new Set([input.accountId]);
      for (const row of rows) {
        if (!selectedAccounts.has(row.accountId))
          throw new Error('Valuation profiles must belong to the renewal account');
        if (
          row.validFrom > input.horizonFrom ||
          (row.validTo !== null && row.validTo < input.horizonTo)
        )
          throw new Error(`Valuation profile ${row.id} does not cover the renewal horizon`);
      }
      const valuations: Record<string, RewardRatio> = {};
      let allowedRedemptionOptionIds: Set<string> | undefined;
      for (const row of rows) {
        for (const [key, value] of Object.entries(row.valuations)) valuations[key] = value;
        if (row.allowedRedemptionOptionIds) {
          const current = new Set(row.allowedRedemptionOptionIds);
          allowedRedemptionOptionIds = allowedRedemptionOptionIds
            ? new Set([...allowedRedemptionOptionIds].filter((id) => current.has(id)))
            : current;
        }
      }
      return {
        rows,
        profile:
          rows.length > 0
            ? {
                id: `account-profiles:${rows.map((row) => row.id).join(',')}`,
                label: 'Selected account valuation profiles',
                valuations,
                ...(allowedRedemptionOptionIds
                  ? { allowedRedemptionOptionIds: [...allowedRedemptionOptionIds].sort() }
                  : {}),
              }
            : undefined,
      };
    }
    const helper = valuationProfilesForRun({
      goal: 'current_cards',
      observationFrom: input.horizonFrom,
      observationTo: input.horizonTo,
      projectionFrom: input.horizonFrom,
      projectionTo: input.horizonTo,
      termsAsOf: input.termsAsOf,
      accountIds: [input.accountId],
      valuationProfileIds: input.valuationProfileIds,
    });
    return { rows: helper.rows.map(toRewardValuationProfileDTO), profile: helper.profile };
  };

  const prepareRewardRenewal = async (
    input: RewardRenewalRunInput,
  ): Promise<{ normalizedInput: RewardRenewalRunInput; result: RewardRenewalAnalysis }> => {
    assertDateRange(input.horizonFrom, input.horizonTo, 'Renewal horizon');
    assertDateRange(input.termsAsOf, input.termsAsOf, 'Terms');
    assertDateRange(input.facts.anniversaryDate, input.facts.anniversaryDate, 'Anniversary');
    if (input.facts.nextFeeDate) {
      assertDateRange(input.facts.nextFeeDate, input.facts.nextFeeDate, 'Next fee');
      if (input.facts.nextFeeMinor === undefined)
        throw new Error('Next fee amount is required when a next fee date is supplied');
    }
    if (input.facts.nextFeeMinor !== undefined && !input.facts.nextFeeDate)
      throw new Error('Next fee date is required when a next fee amount is supplied');
    const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
    if (!account) throw new Error(`Account not found: ${input.accountId}`);
    if (account.type !== 'credit_card' && account.type !== 'debit_card')
      throw new Error('Renewal analysis requires a credit-card or debit-card account');
    if (input.scenarios.length === 0) throw new Error('At least one renewal scenario is required');
    const link = db
      .select()
      .from(accountProductLinks)
      .where(eq(accountProductLinks.accountId, input.accountId))
      .get();
    const categoryElections = categoryElectionsForRun({
      goal: 'current_cards',
      observationFrom: input.horizonFrom,
      observationTo: input.horizonTo,
      projectionFrom: input.horizonFrom,
      projectionTo: input.horizonTo,
      termsAsOf: input.termsAsOf,
      accountIds: [input.accountId],
      ...(input.categoryElections ? { categoryElections: input.categoryElections } : {}),
    });
    const renewalScenarios: RewardRenewalScenario[] = input.scenarios.map((raw) => {
      const scenario = { ...raw };
      if (scenario.kind === 'keep' && !scenario.productId && !scenario.productSnapshot) {
        if (!link) throw new Error('Map the account to a reward product before analyzing renewal');
        scenario.productId = link.productId;
        scenario.productVersionId = scenario.productVersionId ?? link.pinnedVersionId ?? undefined;
      }
      if (scenario.kind !== 'close' && !scenario.productId && !scenario.productSnapshot)
        throw new Error(`Scenario ${scenario.id} requires a reward product`);
      const product = renewalProductVersion(
        scenario.productId,
        scenario.productVersionId,
        scenario.productSnapshot,
        input.termsAsOf,
        scenario.switchDate ?? input.horizonFrom,
        account.type as AcctType,
      );
      const next: RewardRenewalScenarioInput = {
        ...scenario,
        ...(product
          ? { productId: product.productId, productVersionId: product.id, productSnapshot: product }
          : {}),
      };
      if (next.kind === 'keep') {
        if (
          next.feeStatus === 'unknown' &&
          input.facts.nextFeeDate &&
          input.facts.nextFeeMinor !== undefined
        ) {
          next.feeStatus = 'known';
          next.feeEvents = [
            {
              id: 'next-renewal-fee',
              date: input.facts.nextFeeDate,
              amountMinor: input.facts.nextFeeMinor,
              label: 'Next annual fee',
            },
          ];
        }
        if (next.creditStatus === 'unknown' && input.facts.retentionCreditStatus !== 'unknown') {
          next.creditStatus = input.facts.retentionCreditStatus;
          next.creditMinor = input.facts.retentionCreditMinor;
          next.creditDate = input.facts.retentionCreditDate;
        }
        if (next.forfeitureStatus === 'unknown' && input.facts.forfeitureStatus !== 'unknown') {
          next.forfeitureStatus = input.facts.forfeitureStatus;
          next.forfeitureMinor = input.facts.forfeitureMinor;
          next.forfeitureDate = input.facts.forfeitureDate;
        }
      }
      return parseRewardRenewalScenario({
        ...next,
        ...(product ? { product } : {}),
      });
    });
    const helperInput: RewardOptimizerRunInput = {
      goal: 'current_cards',
      observationFrom: input.horizonFrom,
      observationTo: input.horizonTo,
      projectionFrom: input.horizonFrom,
      projectionTo: input.horizonTo,
      termsAsOf: input.termsAsOf,
      accountIds: [input.accountId],
      ...(input.relationshipProfileIds
        ? { relationshipProfileIds: input.relationshipProfileIds }
        : {}),
      ...(input.relationshipProfilesSnapshot
        ? { relationshipProfilesSnapshot: input.relationshipProfilesSnapshot }
        : {}),
      ...(input.relationshipProgramVersionsSnapshot
        ? { relationshipProgramVersionsSnapshot: input.relationshipProgramVersionsSnapshot }
        : {}),
      ...(input.foreignSpendEvidenceSnapshot
        ? { foreignSpendEvidenceSnapshot: input.foreignSpendEvidenceSnapshot }
        : {}),
      ...(input.fxRateAssumptionsSnapshot
        ? { fxRateAssumptionsSnapshot: input.fxRateAssumptionsSnapshot }
        : {}),
    };
    const relationshipContext = relationshipProfilesForRun(helperInput);
    const foreignContext = foreignContextForRun(helperInput);
    const valuationContext = renewalValuationProfilesForRun(input);
    const classifiedPreview = input.spendSnapshot
      ? {
          from: input.horizonFrom,
          to: input.horizonTo,
          items: input.spendSnapshot.map((item) => ({ ...item })),
          totalEligibleMinor: input.spendSnapshot
            .filter((item) => item.eligibility === 'eligible' && item.amountMinor > 0)
            .reduce((sum, item) => sum + item.amountMinor, 0),
          excludedMinor: 0,
          ambiguousMinor: 0,
        }
      : await previewRewardSpend({
          from: input.horizonFrom,
          to: input.horizonTo,
          accountIds: [input.accountId],
        });
    const evidenceByTransaction = new Map(
      foreignContext.evidence.map((row) => [String(row.transactionId), row.details]),
    );
    const previewItems = classifiedPreview.items.map((item) => {
      const foreignTransaction = evidenceByTransaction.get(item.id);
      if (foreignTransaction) return { ...item, foreignTransaction };
      if (input.foreignSpendEvidenceSnapshot) {
        const withoutForeign = { ...item };
        delete withoutForeign.foreignTransaction;
        return withoutForeign;
      }
      return item;
    });
    const spend: RewardSpendItem[] = previewItems
      .filter((item) => item.eligibility === 'eligible' || item.eligibility === 'ambiguous')
      .filter((item) => item.amountMinor !== 0)
      .map((item) => ({
        id: item.id,
        date: item.date,
        originalDate: item.date,
        amountMinor: item.amountMinor,
        currency: item.currency,
        eligibility: item.eligibility,
        ...(item.foreignTransaction ? { foreignTransaction: item.foreignTransaction } : {}),
        rewardCategoryId: item.rewardCategory?.categoryId,
        rewardCategoryConfidenceBps: item.rewardCategory?.confidenceBps,
      }));
    const evaluationContext = {
      facts: {},
      categoryElections,
      ...(valuationContext.profile ? { valuationProfile: valuationContext.profile } : {}),
      ...(relationshipContext.profile
        ? {
            relationship: {
              profile: relationshipContext.profile,
              programVersions: relationshipContext.programVersions,
            },
          }
        : {}),
      ...(foreignContext.fxRates.length > 0 ? { fxRates: foreignContext.fxRates } : {}),
    };
    const result = evaluateRewardRenewal(
      { from: input.horizonFrom, to: input.horizonTo },
      spend,
      renewalScenarios,
      evaluationContext,
    );
    const normalizedInput: RewardRenewalRunInput = {
      ...input,
      scenarios: renewalScenarios.map(({ product, feeEvents, ...scenario }) => ({
        ...scenario,
        ...(feeEvents ? { feeEvents: [...feeEvents] } : {}),
        ...(product ? { productSnapshot: product } : {}),
      })),
      categoryElections,
      ...(valuationContext.rows.length > 0
        ? { valuationProfilesSnapshot: valuationContext.rows }
        : {}),
      ...(relationshipContext.rows.length > 0
        ? {
            relationshipProfilesSnapshot: relationshipContext.rows,
            relationshipProgramVersionsSnapshot: relationshipContext.programVersions,
          }
        : {}),
      foreignSpendEvidenceSnapshot: foreignContext.evidence,
      fxRateAssumptionsSnapshot: foreignContext.fxRates,
      spendSnapshot: previewItems,
    };
    return { normalizedInput, result };
  };

  const runRewardRenewal = async (input: RewardRenewalRunInput): Promise<RewardRenewalPlanDTO> => {
    const { normalizedInput, result } = await prepareRewardRenewal(input);
    const [row] = db
      .insert(rewardRenewalPlans)
      .values({
        accountId: normalizedInput.accountId,
        input: normalizedInput,
        result,
        label: normalizedInput.label?.trim() ?? '',
      })
      .returning()
      .all();
    if (!row) throw new Error('Failed to save renewal analysis');
    return toRewardRenewalPlanDTO(row);
  };

  const listRewardRenewalPlans = async (accountId?: number): Promise<RewardRenewalPlanDTO[]> => {
    const rows =
      accountId === undefined
        ? db.select().from(rewardRenewalPlans).orderBy(desc(rewardRenewalPlans.id)).all()
        : db
            .select()
            .from(rewardRenewalPlans)
            .where(eq(rewardRenewalPlans.accountId, accountId))
            .orderBy(desc(rewardRenewalPlans.id))
            .all();
    return rows.map(toRewardRenewalPlanDTO);
  };

  const getRewardRenewalPlan = async (id: number): Promise<RewardRenewalPlanDTO | null> => {
    const row = db.select().from(rewardRenewalPlans).where(eq(rewardRenewalPlans.id, id)).get();
    return row ? toRewardRenewalPlanDTO(row) : null;
  };

  const updateRewardRenewalPlan = async (
    id: number,
    patch: UpdateRewardRenewalPlanInput,
  ): Promise<RewardRenewalPlanDTO> => {
    if (patch.label === undefined && patch.archived === undefined)
      throw new Error('A plan label or archive state is required');
    const [updated] = db
      .update(rewardRenewalPlans)
      .set({
        ...(patch.label !== undefined ? { label: patch.label.trim() } : {}),
        ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
      })
      .where(eq(rewardRenewalPlans.id, id))
      .returning()
      .all();
    if (!updated) throw new Error(`Renewal analysis not found: ${id}`);
    return toRewardRenewalPlanDTO(updated);
  };

  const deleteRewardRenewalPlan = async (id: number): Promise<void> => {
    const result = db.delete(rewardRenewalPlans).where(eq(rewardRenewalPlans.id, id)).run();
    if (result.changes === 0) throw new Error(`Renewal analysis not found: ${id}`);
  };

  const rerunRewardRenewalPlan = async (id: number): Promise<RewardRenewalPlanDTO> => {
    const row = db.select().from(rewardRenewalPlans).where(eq(rewardRenewalPlans.id, id)).get();
    if (!row) throw new Error(`Renewal analysis not found: ${id}`);
    return runRewardRenewal(row.input as RewardRenewalRunInput);
  };

  const runRewardOptimizer = async (
    input: RewardOptimizerRunInput,
  ): Promise<RewardOptimizerRunDTO> => {
    assertDateRange(input.observationFrom, input.observationTo, 'Observation');
    assertDateRange(input.projectionFrom, input.projectionTo, 'Projection');
    assertDateRange(input.termsAsOf, input.termsAsOf, 'Terms');
    if (input.accountIds.length === 0) throw new Error('At least one account is required');
    const categoryElections = categoryElectionsForRun(input);
    const foreignContext = foreignContextForRun(input);
    const projection = projectionFromSnapshot(input);
    const classifiedPreview = projection
      ? projectionPreview(projection, input.accountIds)
      : await previewRewardSpend({
          from: input.observationFrom,
          to: input.observationTo,
          accountIds: input.accountIds,
          eligibilityOverrides: input.eligibilityOverrides,
        });
    const evidenceByTransaction = new Map(
      foreignContext.evidence.map((row) => [String(row.transactionId), row.details]),
    );
    const preview = {
      ...classifiedPreview,
      items: classifiedPreview.items.map((item) => {
        const foreignTransaction = evidenceByTransaction.get(item.id);
        if (foreignTransaction) return { ...item, foreignTransaction };
        if (input.foreignSpendEvidenceSnapshot) {
          const withoutForeign = { ...item };
          delete withoutForeign.foreignTransaction;
          return withoutForeign;
        }
        return item;
      }),
    } satisfies RewardOptimizerRunResult['preview'];
    let productIds: string[];
    const pinnedVersions = new Map<string, string>();
    const currentLinks = input.accountIds
      .map((accountId) =>
        db
          .select()
          .from(accountProductLinks)
          .where(eq(accountProductLinks.accountId, accountId))
          .get(),
      )
      .filter((link): link is typeof accountProductLinks.$inferSelect => Boolean(link));
    const accountTerms = await accountTermsForRun(input);
    const accountOffers = await accountOffersForRun(input);
    const relationshipContext = relationshipProfilesForRun(input);
    if (input.goal === 'one_other_card' || input.goal === 'acquisition') {
      productIds = [...new Set(input.candidateProductIds ?? [])];
      if (productIds.length === 0) throw new Error('Choose at least one candidate card');
      if (input.goal === 'one_other_card' && currentLinks.length === 0)
        throw new Error('Map at least one current card before comparing another card');
    } else {
      productIds = [...new Set(currentLinks.map((link) => link.productId))];
      if (productIds.length === 0) throw new Error('Map at least one account to a reward product');
      for (const link of currentLinks) {
        if (link.pinnedVersionId && !pinnedVersions.has(link.productId))
          pinnedVersions.set(link.productId, link.pinnedVersionId);
      }
    }
    const productRecords = productIds.map((productId) => {
      const product = loadRewardProduct(productId);
      if (!product) throw new Error(`Unknown reward product: ${productId}`);
      return product;
    });
    let productTimelines: RewardProductTimeline[] = productRecords.map((product) => {
      const pinnedVersionId = pinnedVersions.get(product.id);
      if (pinnedVersionId) {
        const pinned = product.versions.find((version) => version.id === pinnedVersionId);
        if (!pinned) throw new Error(`Pinned version ${pinnedVersionId} is not in the catalog`);
        return { productId: product.id, versions: [pinned], pinnedVersionId: pinned.id };
      }
      return { productId: product.id, versions: versionsKnownAsOf(product, input.termsAsOf) };
    });
    const currentPinnedVersions = new Map<string, string>();
    for (const link of currentLinks) {
      if (link.pinnedVersionId && !currentPinnedVersions.has(link.productId))
        currentPinnedVersions.set(link.productId, link.pinnedVersionId);
    }
    let currentProductTimelines: RewardProductTimeline[] =
      input.goal !== 'current_cards'
        ? [...new Set(currentLinks.map((link) => link.productId))].map((productId) => {
            const product = loadRewardProduct(productId);
            if (!product) throw new Error(`Unknown reward product: ${productId}`);
            const pinnedVersionId = currentPinnedVersions.get(productId);
            if (pinnedVersionId) {
              const pinned = product.versions.find((version) => version.id === pinnedVersionId);
              if (!pinned)
                throw new Error(`Pinned version ${pinnedVersionId} is not in the catalog`);
              return { productId: product.id, versions: [pinned], pinnedVersionId: pinned.id };
            }
            return { productId: product.id, versions: versionsKnownAsOf(product, input.termsAsOf) };
          })
        : [];
    const termResolutions: RewardAccountTermsResolution[] = [];
    const applyAccountTerms = (timelines: RewardProductTimeline[]): RewardProductTimeline[] =>
      timelines.map((timeline) => {
        const links = currentLinks.filter((link) => link.productId === timeline.productId);
        const records = accountTerms.filter((record) => record.productId === timeline.productId);
        if (records.length === 0 && !links.some((link) => link.variantId)) return timeline;
        if (links.length > 1 && records.length > 0)
          throw new Error(
            `Account-specific terms for ${timeline.productId} require selecting one mapped account`,
          );
        const link = links[0];
        if (!link) return timeline;
        const mappedTimeline = link.variantId
          ? {
              ...timeline,
              versions: timeline.versions.filter((version) => version.variantId === link.variantId),
            }
          : timeline;
        const resolution = resolveRewardAccountTerms(
          mappedTimeline,
          records,
          link.accountId,
          input.projectionFrom,
        );
        termResolutions.push(resolution);
        if (resolution.status === 'unavailable' || !resolution.effectiveProductVersion)
          throw new Error(
            resolution.issues.map((issue) => issue.message).join('; ') ||
              `Account terms are unavailable for ${timeline.productId}`,
          );
        return {
          productId: timeline.productId,
          versions: [resolution.effectiveProductVersion],
          pinnedVersionId: resolution.effectiveProductVersion.id,
        };
      });
    if (input.goal === 'current_cards') productTimelines = applyAccountTerms(productTimelines);
    else currentProductTimelines = applyAccountTerms(currentProductTimelines);
    const facts: Record<string, boolean | string | number> = {};
    for (const productId of [
      ...productTimelines.map((timeline) => timeline.productId),
      ...currentProductTimelines.map((timeline) => timeline.productId),
    ]) {
      for (const [key, value] of Object.entries(input.factsByProduct?.[productId] ?? {})) {
        if (value !== undefined) facts[key] = value;
      }
    }
    const spend: RewardSpendItem[] = preview.items
      .filter((item) => item.eligibility === 'eligible' || item.eligibility === 'ambiguous')
      .filter((item) => item.amountMinor !== 0)
      .map((item) => ({
        id: item.id,
        date: projection
          ? item.date
          : projectRewardDate(item.date, input.observationFrom, input.projectionFrom),
        ...(projection ? {} : { originalDate: item.date }),
        amountMinor: item.amountMinor,
        currency: item.currency,
        eligibility: item.eligibility,
        ...(evidenceByTransaction.get(item.id)
          ? { foreignTransaction: evidenceByTransaction.get(item.id) }
          : {}),
        rewardCategoryId: item.rewardCategory?.categoryId,
        rewardCategoryConfidenceBps: item.rewardCategory?.confidenceBps,
      }));
    const selectedValuationProfiles = valuationProfilesForRun(input);
    const allTimelines = [...productTimelines, ...currentProductTimelines];
    const cashFloorProfile = cashFloorProfileForTimelines(allTimelines);
    const evaluationContext = {
      period: { from: input.projectionFrom, to: input.projectionTo },
      facts,
      categoryElections,
      includeCosts: input.includeCosts ?? true,
      costTreatment: input.costTreatment ?? 'full',
      ...(selectedValuationProfiles.profile
        ? { valuationProfile: selectedValuationProfiles.profile }
        : {}),
      ...(input.maintainRelationship === true && relationshipContext.profile
        ? {
            relationship: {
              programVersions: relationshipContext.programVersions,
              profile: relationshipContext.profile,
            },
          }
        : {}),
      ...(foreignContext.fxRates.length > 0 ? { fxRates: foreignContext.fxRates } : {}),
    };
    const cashFloorContext = {
      ...evaluationContext,
      valuationProfile: cashFloorProfile,
    };
    const portfolio = optimizeCatchAllPortfolioTimeline(productTimelines, spend, evaluationContext);
    const baselinePortfolio =
      input.goal !== 'current_cards' && currentProductTimelines.length > 0
        ? optimizeCatchAllPortfolioTimeline(currentProductTimelines, spend, evaluationContext)
        : undefined;
    const cashFloorPortfolio = optimizeCatchAllPortfolioTimeline(
      productTimelines,
      spend,
      cashFloorContext,
    );
    const cashFloorBaselinePortfolio =
      input.goal !== 'current_cards' && currentProductTimelines.length > 0
        ? optimizeCatchAllPortfolioTimeline(currentProductTimelines, spend, cashFloorContext)
        : undefined;
    let projectionSensitivity: RewardProjectionSensitivity | undefined;
    if (projection) {
      const uncertain = spend.filter((item) => item.eligibility === 'ambiguous');
      if (uncertain.length > 0) {
        const conservativeSpend = spend.filter((item) => item.eligibility === 'eligible');
        const conservativePortfolio = optimizeCatchAllPortfolioTimeline(
          productTimelines,
          conservativeSpend,
          evaluationContext,
        );
        projectionSensitivity = {
          uncertainItemCount: uncertain.length,
          uncertainAmountMinor: uncertain.reduce(
            (sum, item) => sum + Math.abs(item.amountMinor),
            0,
          ),
          inclusiveNetRewardMinor: portfolio.netRewardMinor,
          eligibleOnlyNetRewardMinor: conservativePortfolio.netRewardMinor,
          explanation:
            'The inclusive side evaluates ambiguous projected items; the eligible-only side excludes them. The band is directional for signed credits and neither side is a guaranteed issuer outcome.',
        };
      }
    }
    let acquisition: RewardAcquisitionRunResult | undefined;
    if (input.goal === 'acquisition') {
      const acquisitionProfiles = acquisitionProfilesForRun(input);
      const candidateRows: RewardAcquisitionCandidate[] = [];
      const selectedOfferIds: Record<string, string> = {};
      for (const product of productRecords) {
        const timeline = productTimelines.find((candidate) => candidate.productId === product.id);
        if (!timeline) throw new Error(`Missing acquisition timeline for ${product.id}`);
        const requestedOfferId = input.acquisitionOfferIds?.[product.id];
        const version = requestedOfferId
          ? timeline.versions.find((candidate) =>
              (candidate.acquisitionOffers ?? []).some((offer) => offer.id === requestedOfferId),
            )
          : ([...timeline.versions]
              .filter(
                (candidate) =>
                  candidate.effectiveFrom <= input.projectionFrom &&
                  (!candidate.effectiveTo || candidate.effectiveTo >= input.projectionFrom),
              )
              .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0] ??
            timeline.versions.at(-1));
        const offer = version?.acquisitionOffers?.find(
          (candidate) =>
            candidate.id === requestedOfferId ||
            (!requestedOfferId && candidate.status !== 'expired'),
        );
        if (!version || !offer)
          throw new Error(
            requestedOfferId
              ? `Acquisition offer ${requestedOfferId} is not in the selected catalog snapshot`
              : `No acquisition offer is configured for ${product.id}`,
          );
        selectedOfferIds[product.id] = offer.id;
        const profile = acquisitionProfiles.profiles.get(`${product.id}:${offer.id}`);
        const downgradeProduct = offer.downgradeProductId
          ? loadRewardProduct(offer.downgradeProductId)?.versions.at(-1)
          : undefined;
        candidateRows.push({
          product: version,
          offer,
          ...(profile ? { profile } : {}),
          ...(downgradeProduct ? { downgradeProduct } : {}),
        });
      }
      const optimized = optimizeRewardAcquisition(candidateRows, spend, {
        goal: input.acquisitionGoal ?? 'maximize_first_year_value',
        firstYear: evaluationContext,
        ongoing: evaluationContext,
        baselineFirstYearValueMinor: baselinePortfolio?.netRewardMinor ?? 0,
        baselineOngoingValueMinor: baselinePortfolio?.netRewardMinor ?? 0,
        ...(input.acquisitionApplicationDate
          ? { applicationDate: input.acquisitionApplicationDate }
          : {}),
        ...(selectedValuationProfiles.profile
          ? { valuationProfile: selectedValuationProfiles.profile }
          : {}),
        ...(input.acquisitionMaxNewCards === undefined
          ? {}
          : { maxNewCards: input.acquisitionMaxNewCards }),
        ...(input.acquisitionMinimumMeaningfulGainMinor === undefined
          ? {}
          : { minimumMeaningfulGainMinor: input.acquisitionMinimumMeaningfulGainMinor }),
      });
      acquisition = {
        goal: optimized.goal,
        selected: optimized.selected.map((selection) => ({
          productId: selection.candidate.product.productId,
          productVersionId: selection.candidate.product.id,
          offerId: selection.candidate.offer.id,
          evaluation: selection.evaluation,
          allocatedSpendItemIds: [...selection.allocatedSpendItemIds],
        })),
        firstYearValueMinor: optimized.firstYearValueMinor,
        ongoingValueMinor: optimized.ongoingValueMinor,
        baselineFirstYearValueMinor: optimized.baselineFirstYearValueMinor,
        baselineOngoingValueMinor: optimized.baselineOngoingValueMinor,
        firstYearGainMinor: optimized.firstYearGainMinor,
        ongoingGainMinor: optimized.ongoingGainMinor,
        totalAnnualFeesMinor: optimized.totalAnnualFeesMinor,
        candidateProductIds: productRecords.map((product) => product.id),
        candidateOfferIds: selectedOfferIds,
        profiles: acquisitionProfiles.rows,
        warnings: optimized.warnings,
      };
    }
    const accountOfferEvaluations = accountOffers.flatMap((row) => {
      const resolution = termResolutions.find(
        (candidate) =>
          candidate.accountId === row.offer.accountId &&
          candidate.productId === row.offer.productId,
      );
      const timeline = [...productTimelines, ...currentProductTimelines].find(
        (candidate) => candidate.productId === row.offer.productId,
      );
      const offerProduct =
        resolution?.effectiveProductVersion ??
        timeline?.versions.find(
          (version) =>
            version.effectiveFrom <= input.projectionFrom &&
            (!version.effectiveTo || version.effectiveTo >= input.projectionFrom),
        ) ??
        timeline?.versions.at(-1);
      if (!offerProduct)
        throw new Error(`No product terms are available for offer ${row.offer.id}`);
      return evaluateRewardAccountOffers(
        offerProduct,
        spend,
        [row.offer],
        row.state ? [row.state] : [],
        {
          accountId: row.offer.accountId,
          period: { from: input.projectionFrom, to: input.projectionTo },
          ...(selectedValuationProfiles.profile
            ? { valuationProfile: selectedValuationProfiles.profile }
            : {}),
        },
      ).offers;
    });
    const result: RewardOptimizerRunResult = {
      preview,
      products: productRecords.map((product) => rewardProductDTO(product)),
      factsByProduct: input.factsByProduct,
      evaluatedVersionIds: portfolio.perProduct.map((evaluation) => evaluation.productVersionId),
      portfolio,
      baselinePortfolio,
      cashFloorPortfolio,
      cashFloorBaselinePortfolio,
      acquisition,
      relationship: {
        engineVersion: 'relationship-rewards-v1',
        maintained: input.maintainRelationship === true,
        profiles: relationshipContext.rows,
        programVersions: relationshipContext.programVersions,
        evaluations: [
          ...(portfolio.relationships ?? []),
          ...(baselinePortfolio?.relationships ?? []),
        ],
      },
      accountPrograms: {
        terms: accountTerms,
        termResolutions,
        offers: accountOffers,
        offerEvaluations: accountOfferEvaluations,
      },
      foreign: {
        evidence: foreignContext.evidence,
        fxRates: foreignContext.fxRates,
      },
      ...(projection ? { projection } : {}),
      ...(projectionSensitivity ? { projectionSensitivity } : {}),
      valuationApplications: valuationApplicationsForPortfolio(portfolio),
      valuationProfiles: selectedValuationProfiles.rows.map(toRewardValuationProfileDTO),
      selectionRequirements: selectionRequirementsForTimelines(
        allTimelines,
        categoryElections,
        { from: input.projectionFrom, to: input.projectionTo },
        todayISO(),
      ),
      incrementalNetRewardMinor: acquisition
        ? acquisition.firstYearGainMinor
        : baselinePortfolio
          ? portfolio.netRewardMinor - baselinePortfolio.netRewardMinor
          : undefined,
    };
    const [row] = db
      .insert(optimizerRuns)
      .values({
        goal: input.goal,
        observationFrom: input.observationFrom,
        observationTo: input.observationTo,
        projectionFrom: input.projectionFrom,
        projectionTo: input.projectionTo,
        termsAsOf: input.termsAsOf,
        engineVersion:
          relationshipContext.rows.length > 0 || accountTerms.length > 0 || accountOffers.length > 0
            ? 'relationship-rewards-v1'
            : input.goal === 'acquisition'
              ? 'rewards-acquisition-v1'
              : 'rewards-valuation-v1',
        catalogHash: fnv1a64(
          JSON.stringify({
            productTimelines,
            currentProductTimelines,
            acquisition,
            relationship: relationshipContext,
            accountTerms,
            accountOffers,
            foreign: foreignContext,
          }),
        ),
        // Persist the exact election context used by this immutable analysis.
        request: {
          ...input,
          ...(projection
            ? {
                spendMode: 'prospective' as const,
                projectionSnapshot: projection.items.map((item) => ({ ...item })),
                projectionWarningsSnapshot: projection.warnings.map((warning) => ({ ...warning })),
              }
            : {}),
          categoryElections,
          relationshipProfilesSnapshot: relationshipContext.rows,
          relationshipProgramVersionsSnapshot: relationshipContext.programVersions,
          accountTermsSnapshot: accountTerms,
          accountOffersSnapshot: accountOffers,
          foreignSpendEvidenceSnapshot: foreignContext.evidence,
          fxRateAssumptionsSnapshot: foreignContext.fxRates,
        },
        result,
        label: input.label?.trim() ?? '',
      })
      .returning()
      .all();
    if (!row) throw new Error('Failed to save optimizer run');
    return toRewardRunDTO(row);
  };

  const listRewardOptimizerRuns = async (): Promise<RewardOptimizerRunDTO[]> =>
    db.select().from(optimizerRuns).orderBy(desc(optimizerRuns.id)).all().map(toRewardRunDTO);

  const getRewardOptimizerRun = async (id: number): Promise<RewardOptimizerRunDTO | null> => {
    const row = db.select().from(optimizerRuns).where(eq(optimizerRuns.id, id)).get();
    return row ? toRewardRunDTO(row) : null;
  };

  const updateRewardOptimizerRun = async (
    id: number,
    patch: UpdateRewardOptimizerRunInput,
  ): Promise<RewardOptimizerRunDTO> => {
    if (patch.label === undefined && patch.archived === undefined)
      throw new Error('A run label or archive state is required');
    const existing = db.select().from(optimizerRuns).where(eq(optimizerRuns.id, id)).get();
    if (!existing) throw new Error(`Optimizer run not found: ${id}`);
    const [updated] = db
      .update(optimizerRuns)
      .set({
        ...(patch.label !== undefined ? { label: patch.label.trim() } : {}),
        ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
      })
      .where(eq(optimizerRuns.id, id))
      .returning()
      .all();
    if (!updated) throw new Error(`Optimizer run not found: ${id}`);
    return toRewardRunDTO(updated);
  };

  const deleteRewardOptimizerRun = async (id: number): Promise<void> => {
    const result = db.delete(optimizerRuns).where(eq(optimizerRuns.id, id)).run();
    if (result.changes === 0) throw new Error(`Optimizer run not found: ${id}`);
  };

  const rerunRewardOptimizerRun = async (
    id: number,
    termsAsOf = new Date().toISOString().slice(0, 10),
    useCurrentState = false,
  ): Promise<RewardOptimizerRunDTO> => {
    const existing = db.select().from(optimizerRuns).where(eq(optimizerRuns.id, id)).get();
    if (!existing) throw new Error(`Optimizer run not found: ${id}`);
    const request = existing.request as RewardOptimizerRunInput;
    const rerunRequest = { ...request };
    const priorResult = existing.result as RewardOptimizerRunResult;
    if (!useCurrentState && priorResult.acquisition?.profiles?.length) {
      rerunRequest.acquisitionProfilesSnapshot = priorResult.acquisition.profiles;
      delete rerunRequest.acquisitionProfileIds;
    } else if (useCurrentState) {
      delete rerunRequest.categoryElections;
      delete rerunRequest.acquisitionProfilesSnapshot;
      delete rerunRequest.relationshipProfilesSnapshot;
      delete rerunRequest.relationshipProgramVersionsSnapshot;
      delete rerunRequest.accountTermsSnapshot;
      delete rerunRequest.accountOffersSnapshot;
      delete rerunRequest.foreignSpendEvidenceSnapshot;
      delete rerunRequest.fxRateAssumptionsSnapshot;
    }
    return runRewardOptimizer({
      ...rerunRequest,
      termsAsOf,
      label: request.label ? `${request.label} (rerun)` : 'Rerun',
    });
  };

  // ---- adapters ------------------------------------------------------------

  const listAdapters = async (): Promise<AdapterDTO[]> =>
    db.select().from(adapters).orderBy(asc(adapters.name)).all() as AdapterDTO[];

  const saveAdapter = async (adapter: AdapterDTO): Promise<AdapterDTO> => {
    const config = parseAdapterConfig(adapter.config); // validate before persisting
    const [existing] = db.select().from(adapters).where(eq(adapters.id, adapter.id)).all();
    if (existing?.builtin) {
      // Built-ins are read-only defaults; editing one must be saved under a new id
      // (the editor's clone flow does this). Refuse to clobber it.
      throw new Error('Cannot overwrite a built-in adapter — save it as a new adapter');
    }
    db.insert(adapters)
      .values({ id: adapter.id, name: adapter.name, builtin: false, config })
      .onConflictDoUpdate({ target: adapters.id, set: { name: adapter.name, config } })
      .run();
    return { ...adapter, builtin: false, config };
  };

  const deleteAdapter = async (id: string): Promise<void> => {
    const [existing] = db.select().from(adapters).where(eq(adapters.id, id)).all();
    if (!existing) return;
    if (existing.builtin) throw new Error('Cannot delete a built-in adapter');
    db.delete(adapters).where(eq(adapters.id, id)).run();
  };

  // ---- categories ----------------------------------------------------------

  const listCategories = async (): Promise<CategoryDTO[]> =>
    db.select().from(categories).orderBy(asc(categories.name)).all() as CategoryDTO[];

  /** Validate that `parentId` (when set) refers to an existing category and that
   * pointing `id` at it would not create a cycle. `id` is undefined for creates. */
  const assertValidParent = (parentId: number, id?: number) => {
    const nodes = db
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories)
      .all();
    if (!nodes.some((n) => n.id === parentId))
      throw new Error(`Unknown parent category: ${parentId}`);
    if (id !== undefined && wouldCreateCycle(nodes, id, parentId))
      throw new Error('Re-parenting would create a cycle');
  };

  /** Enforce the hard rule: no two categories with the same name in the same
   * place. ("similar" is only a UI warning, so it's intentionally allowed here.) */
  const assertNoDuplicate = (name: string, parentId: number | null, id?: number) => {
    const nodes = db
      .select({ id: categories.id, name: categories.name, parentId: categories.parentId })
      .from(categories)
      .all();
    const conflict = findCategoryConflict(nodes, { name, parentId }, id);
    if (conflict?.type === 'duplicate')
      throw new Error(`A category named "${name.trim()}" already exists here`);
  };

  const createCategory = async (input: CreateCategoryInput): Promise<CategoryDTO> => {
    const name = input.name.trim();
    if (!name) throw new Error('Category name is required');
    const parentId = input.parentId ?? null;
    if (parentId != null) assertValidParent(parentId);
    assertNoDuplicate(name, parentId);
    const [row] = db
      .insert(categories)
      .values({ name, kind: input.kind ?? 'expense', parentId })
      .returning()
      .all();
    return row as CategoryDTO;
  };

  const updateCategory = async (id: number, patch: UpdateCategoryInput): Promise<CategoryDTO> => {
    if (patch.parentId != null) assertValidParent(patch.parentId, id);
    // A rename or re-parent must not collide with a sibling of the same name.
    if (patch.name !== undefined || patch.parentId !== undefined) {
      const [current] = db.select().from(categories).where(eq(categories.id, id)).all();
      if (current) {
        const name = (patch.name ?? current.name).trim();
        const parentId = patch.parentId !== undefined ? patch.parentId : current.parentId;
        assertNoDuplicate(name, parentId, id);
      }
    }
    const [row] = db
      .update(categories)
      .set({
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
        ...(patch.parentId !== undefined ? { parentId: patch.parentId } : {}),
      })
      .where(eq(categories.id, id))
      .returning()
      .all();
    if (!row) throw new Error(`Unknown category: ${id}`);
    return row as CategoryDTO;
  };

  const deleteCategory = async (id: number): Promise<void> => {
    db.transaction(() => {
      const [cat] = db.select().from(categories).where(eq(categories.id, id)).all();
      if (!cat) return;
      // Reassign this category's transactions and promote its children to its own
      // parent (null = Uncategorized), so nothing is orphaned or dangling. Budgets
      // and rules referencing it cascade away via their FKs.
      const heir = cat.parentId;
      db.update(transactions)
        .set({ categoryId: heir })
        .where(eq(transactions.categoryId, id))
        .run();
      db.update(categories).set({ parentId: heir }).where(eq(categories.parentId, id)).run();
      db.delete(categories).where(eq(categories.id, id)).run();
    });
  };

  // ---- import --------------------------------------------------------------

  const resolveAdapterConfig = (adapterId: string) => {
    const [row] = db.select().from(adapters).where(eq(adapters.id, adapterId)).all();
    if (!row) throw new Error(`Unknown adapter: ${adapterId}`);
    return parseAdapterConfig(row.config);
  };

  const buildDedupContext = (accountId: number) => {
    const existing = db
      .select({
        postedDate: transactions.postedDate,
        amount: transactions.amount,
        normalizedDescription: transactions.normalizedDescription,
      })
      .from(transactions)
      .where(eq(transactions.accountId, accountId))
      .all();
    const importIdentities = db
      .select({
        externalId: transactionImportIdentities.externalId,
        fingerprint: transactionImportIdentities.fingerprint,
      })
      .from(transactionImportIdentities)
      .where(eq(transactionImportIdentities.accountId, accountId))
      .all();
    return createDedupContext({
      externalIds: importIdentities
        .filter((identity) => identity.externalId)
        .map((identity) => identity.externalId as string),
      contentHashes: importIdentities.map((identity) => identity.fingerprint),
      dateAmountPairs: existing.map((e) => ({
        date: e.postedDate,
        amount: e.amount,
        normalizedDescription: e.normalizedDescription,
      })),
    });
  };

  /**
   * Find the most recent earlier import of this exact file, searching *every*
   * account. Scoping it to the selected account would miss the one failure mode
   * row-level dedup can't cover: the same export committed to the wrong
   * account, where every row looks new because dedup is per-account by design.
   */
  const findImportFileMatch = (
    hash: string,
    accountId: number,
    source: 'transactions' | 'positions',
  ): ImportFileMatch | null => {
    if (!hash) return null;
    const table = source === 'transactions' ? importBatches : holdingSnapshots;
    const row = db
      .select({
        accountId: table.accountId,
        accountName: accounts.name,
        filename: table.filename,
        importedAt: table.importedAt,
      })
      .from(table)
      .innerJoin(accounts, eq(table.accountId, accounts.id))
      .where(eq(table.contentHash, hash))
      // Same-account matches first: that is the one the user most likely means,
      // even when a cross-account misfile happened more recently.
      .orderBy(sql`${table.accountId} = ${accountId} desc`, desc(table.importedAt), desc(table.id))
      .get();
    if (!row) return null;
    return { ...row, sameAccount: row.accountId === accountId };
  };

  const previewImport = async (req: ImportRequest): Promise<ImportPreview> => {
    const config = resolveAdapterConfig(req.adapterId);
    const { transactions: parsed, errors, warnings } = parseCsv(req.csvText, config);
    const decisions = classifyTransactions(parsed, buildDedupContext(req.accountId));

    const counts = { new: 0, duplicate: 0, review: 0 };
    for (const d of decisions) counts[d.status]++;

    return {
      rows: decisions.map((d) => ({
        status: d.status,
        postedDate: d.transaction.postedDate,
        amount: d.transaction.amount,
        description: d.transaction.description,
        reason: d.reason,
      })),
      errors: errors.map((e) => ({ sourceLine: e.sourceLine, reason: e.reason })),
      warnings: warnings.map((warning) => ({
        sourceLine: warning.sourceLine,
        reason: warning.reason,
      })),
      counts,
      fileMatch: findImportFileMatch(
        fileContentHash(req.csvText),
        req.accountId,
        'transactions',
      ),
    };
  };

  /** Upsert a security by symbol, returning its id. Assumes an open transaction. */
  const getOrCreateSecurity = (symbol: string, name: string): number => {
    const sym = symbol.toUpperCase();
    const existing = db
      .select({ id: securities.id, name: securities.name })
      .from(securities)
      .where(eq(securities.symbol, sym))
      .get();
    if (existing) {
      if (name.trim() && name.trim() !== existing.name)
        db.update(securities)
          .set({ name: name.trim() })
          .where(eq(securities.id, existing.id))
          .run();
      return existing.id;
    }
    const [row] = db
      .insert(securities)
      .values({ symbol: sym, name })
      .returning({ id: securities.id })
      .all();
    return row!.id;
  };

  const commitImport = async (req: ImportRequest): Promise<ImportResult> => {
    const config = resolveAdapterConfig(req.adapterId);
    const { transactions: parsed, errors, warnings } = parseCsv(req.csvText, config);
    const decisions = classifyTransactions(parsed, buildDedupContext(req.accountId));
    const toInsert = decisions.filter((d) => d.status !== 'duplicate');

    if (toInsert.length === 0) {
      return {
        batchId: null,
        inserted: 0,
        duplicates: decisions.length,
        review: 0,
        errors: errors.length,
        warnings: warnings.length,
      };
    }

    const activeRules = loadRules();
    let inserted = 0;
    let review = 0;

    const batchId = db.transaction((): number => {
      const [batch] = db
        .insert(importBatches)
        .values({
          accountId: req.accountId,
          adapterId: req.adapterId,
          filename: req.filename,
          contentHash: fileContentHash(req.csvText),
          rowCount: toInsert.length,
        })
        .returning({ id: importBatches.id })
        .all();
      const batchId = batch!.id;

      for (const d of toInsert) {
        const t = d.transaction;
        const categoryId = categorize(
          {
            normalizedDescription: t.normalizedDescription,
            amount: t.amount,
            accountId: req.accountId,
          },
          activeRules,
        );
        const needsReview = d.status === 'review';
        const [txnRow] = db
          .insert(transactions)
          .values({
            accountId: req.accountId,
            postedDate: t.postedDate,
            amount: t.amount,
            description: t.description,
            normalizedDescription: t.normalizedDescription,
            merchant: deriveMerchant(t.description),
            balance: t.balance ?? null,
            externalId: t.externalId ?? null,
            contentHash: t.contentHash,
            categoryId,
            needsReview,
            importBatchId: batchId,
          })
          .onConflictDoNothing()
          .returning({ id: transactions.id })
          .all();
        // A conflict (onConflictDoNothing) yields no row -> skip counting/investment leg.
        if (!txnRow) continue;
        db.insert(transactionImportIdentities)
          .values({
            transactionId: txnRow.id,
            accountId: req.accountId,
            fingerprint: t.contentHash,
            externalId: t.externalId ?? null,
          })
          .run();
        inserted++;
        if (needsReview) review++;

        // Investment leg: present only when the adapter mapped an action column.
        if (t.action !== undefined) {
          const securityId = t.symbol ? getOrCreateSecurity(t.symbol, '') : null;
          db.insert(investmentTransactions)
            .values({
              transactionId: txnRow.id,
              securityId,
              action: t.action,
              rawAction: t.rawAction ?? '',
              quantity: t.quantity ?? null,
              price: t.price ?? null,
              fees: t.fees ?? null,
            })
            .run();
        }
      }
      return batchId;
    });

    // Free reconciliation: if the file carried the institution's own running
    // balance, record it as evidence and report whether the ledger agrees.
    const assertion = await deriveAssertionsFromImport(batchId);

    return {
      batchId,
      inserted,
      duplicates: decisions.length - toInsert.length,
      review,
      errors: errors.length,
      warnings: warnings.length,
      balanceCheck: assertion,
    };
  };

  const undoImport = async (batchId: number): Promise<void> => {
    db.transaction(() => {
      db.delete(transactions).where(eq(transactions.importBatchId, batchId)).run();
      db.delete(importBatches).where(eq(importBatches.id, batchId)).run();
    });
  };

  const listImportBatches = async (accountId: number): Promise<ImportBatchDTO[]> =>
    db
      .select()
      .from(importBatches)
      .where(eq(importBatches.accountId, accountId))
      .orderBy(desc(importBatches.id))
      .all() as ImportBatchDTO[];

  const listPositionsAdapters = async (): Promise<AdapterDTO[]> =>
    BUILTIN_POSITIONS_ADAPTERS.map((adapter) => ({ ...adapter }));

  // Shared by preview and commit; the file-identity lookup is layered on top by
  // the async preview, so parsing stays free of DB access.
  const resolvePositionsImport = (
    req: PositionsImportRequest,
  ): Omit<PositionsImportPreview, 'fileMatch'> => {
    const adapter = BUILTIN_POSITIONS_ADAPTERS.find((candidate) => candidate.id === req.adapterId);
    if (!adapter) throw new Error(`Unknown positions adapter: ${req.adapterId}`);
    const parsedDate = new Date(`${req.effectiveDate}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(req.effectiveDate) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== req.effectiveDate
    )
      throw new Error('A valid statement date is required');
    const parsed = parsePositions(req.csvText, adapter.config);
    return {
      ...parsed,
      cashValue: parsed.cashValue ?? null,
      accountTotal: parsed.accountTotal ?? null,
      completeness:
        parsed.accountTotal != null || parsed.cashValue != null ? 'complete' : 'securities_only',
    };
  };

  const previewPositionsImport = async (
    req: PositionsImportRequest,
  ): Promise<PositionsImportPreview> => ({
    ...resolvePositionsImport(req),
    fileMatch: findImportFileMatch(fileContentHash(req.csvText), req.accountId, 'positions'),
  });

  const commitPositionsImport = async (
    req: PositionsImportRequest,
  ): Promise<PositionsImportResult> => {
    const account = db.select().from(accounts).where(eq(accounts.id, req.accountId)).get();
    if (!account) throw new Error(`Unknown account: ${req.accountId}`);
    if (account.type !== 'investment')
      throw new Error('Positions snapshots can only be imported to investment accounts');
    const preview = resolvePositionsImport(req);
    if (preview.errors.length)
      throw new Error(`Fix ${preview.errors.length} positions import error(s) before saving`);
    if (!preview.holdings.length) throw new Error('No security positions were found in this file');
    const symbols = new Set<string>();
    for (const holding of preview.holdings) {
      if (symbols.has(holding.symbol)) throw new Error(`Duplicate position for ${holding.symbol}`);
      symbols.add(holding.symbol);
    }

    // Saving the same file twice — typically the same export re-downloaded under
    // a new name — must not create a second snapshot for the statement date.
    // Point the caller at what already exists instead of writing a twin, which
    // would shadow the original and make Undo look like it did nothing.
    const contentHash = fileContentHash(req.csvText);
    const existing = contentHash
      ? db
          .select({ id: holdingSnapshots.id })
          .from(holdingSnapshots)
          .where(
            and(
              eq(holdingSnapshots.accountId, req.accountId),
              eq(holdingSnapshots.contentHash, contentHash),
            ),
          )
          .get()
      : undefined;
    if (existing) return { snapshotId: existing.id, inserted: 0, duplicate: true };

    const snapshotId = db.transaction(() => {
      const [snapshot] = db
        .insert(holdingSnapshots)
        .values({
          accountId: req.accountId,
          adapterId: req.adapterId,
          filename: req.filename.trim(),
          contentHash,
          effectiveDate: req.effectiveDate,
          cashValue: preview.cashValue,
          accountTotal: preview.accountTotal,
          completeness: preview.completeness,
        })
        .returning({ id: holdingSnapshots.id })
        .all();
      for (const holding of preview.holdings) {
        const securityId = getOrCreateSecurity(holding.symbol, holding.name ?? '');
        db.insert(holdingSnapshotItems)
          .values({
            snapshotId: snapshot!.id,
            securityId,
            quantity: holding.quantity,
            price: holding.price ?? null,
            marketValue: holding.marketValue ?? null,
            costBasisTotal: holding.costBasisTotal ?? null,
          })
          .run();
      }
      return snapshot!.id;
    });
    return { snapshotId, inserted: preview.holdings.length, duplicate: false };
  };

  const listHoldingSnapshots = async (accountId?: number): Promise<HoldingSnapshotDTO[]> => {
    const base = db
      .select({ snapshot: holdingSnapshots, accountName: accounts.name })
      .from(holdingSnapshots)
      .innerJoin(accounts, eq(holdingSnapshots.accountId, accounts.id));
    const rows = (accountId != null ? base.where(eq(holdingSnapshots.accountId, accountId)) : base)
      .orderBy(desc(holdingSnapshots.effectiveDate), desc(holdingSnapshots.id))
      .all();
    return rows.map(({ snapshot, accountName }) => ({
      ...snapshot,
      accountName,
      holdingCount: db
        .select({ count: sql<number>`count(*)` })
        .from(holdingSnapshotItems)
        .where(eq(holdingSnapshotItems.snapshotId, snapshot.id))
        .get()!.count,
    }));
  };

  const listSnapshotHoldings = async (snapshotId: number): Promise<SnapshotHoldingDTO[]> =>
    db
      .select({
        id: holdingSnapshotItems.id,
        snapshotId: holdingSnapshotItems.snapshotId,
        securityId: holdingSnapshotItems.securityId,
        symbol: securities.symbol,
        name: securities.name,
        quantity: holdingSnapshotItems.quantity,
        price: holdingSnapshotItems.price,
        marketValue: holdingSnapshotItems.marketValue,
        costBasisTotal: holdingSnapshotItems.costBasisTotal,
      })
      .from(holdingSnapshotItems)
      .innerJoin(securities, eq(holdingSnapshotItems.securityId, securities.id))
      .where(eq(holdingSnapshotItems.snapshotId, snapshotId))
      .orderBy(asc(securities.symbol))
      .all();

  const undoHoldingSnapshot = async (snapshotId: number): Promise<void> => {
    db.delete(holdingSnapshots).where(eq(holdingSnapshots.id, snapshotId)).run();
  };

  // ---- transactions --------------------------------------------------------

  /**
   * Running balance after each row, for the classic register column.
   *
   * Returns `null` unless the query is scoped to exactly one account with no
   * row-excluding filter, because a running balance is only meaningful over a
   * complete series: with a category/tag/search filter the visible rows are a
   * subset, so a column of balances either would not reconcile with the amounts
   * beside it or would jump by amounts the user cannot see. A date range is fine
   * — the balances stay true, the window just starts partway through.
   *
   * Computed over the account's **whole** history (a window function), not the
   * page, so page 2 continues correctly from page 1.
   */
  const runningBalancesFor = (
    query: TxnQuery,
    rows: (typeof transactions.$inferSelect)[],
  ): Map<number, number> | null => {
    const accountId = query.accountIds?.length === 1 ? query.accountIds[0]! : null;
    if (accountId == null || rows.length === 0) return null;
    if (
      query.categoryId !== undefined ||
      query.tagId != null ||
      query.merchant !== undefined ||
      query.search ||
      query.needsReview
    ) {
      return null;
    }

    const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
    if (!account) return null;

    // A dated starting balance is the closing balance on that date, so rows on or
    // before it are already inside the seed and must not be re-applied.
    const seedDate = account.startingBalanceDate;
    const seedCond = seedDate ? sql`and posted_date > ${seedDate}` : sql``;
    const pageIds = rows.map((r) => r.id);

    const computed = db.all<{ id: number; running: number }>(sql`
      select id, ${account.startingBalance} + sum(amount) over (
        order by posted_date, id rows between unbounded preceding and current row
      ) as running
      from transactions
      where account_id = ${accountId} ${seedCond}
    `);

    const byId = new Map(computed.map((r) => [r.id, r.running]));
    // Only hand back the page's rows; a row inside the seed has no running
    // balance of its own and is simply absent.
    return new Map(pageIds.filter((id) => byId.has(id)).map((id) => [id, byId.get(id)!]));
  };

  const listTransactions = async (query: TxnQuery): Promise<TxnPage> => {
    const conds = [];
    if (query.accountIds?.length) conds.push(inArray(transactions.accountId, query.accountIds));
    if (query.from) conds.push(gte(transactions.postedDate, query.from));
    if (query.to) conds.push(lte(transactions.postedDate, query.to));
    // Distinguish "no category filter" (undefined) from "only uncategorized"
    // (null) so the dashboard's Uncategorized slice can drill in.
    if (query.categoryId !== undefined)
      conds.push(
        query.categoryId === null
          ? isNull(transactions.categoryId)
          : eq(transactions.categoryId, query.categoryId),
      );
    if (query.needsReview) conds.push(eq(transactions.needsReview, true));
    if (query.merchant !== undefined) conds.push(eq(transactions.merchant, query.merchant));
    if (query.search)
      conds.push(like(transactions.normalizedDescription, `%${query.search.toLowerCase()}%`));
    if (query.tagId != null) {
      conds.push(
        inArray(
          transactions.id,
          db
            .select({ id: transactionTags.transactionId })
            .from(transactionTags)
            .where(eq(transactionTags.tagId, query.tagId)),
        ),
      );
    }
    const where = conds.length ? and(...conds) : undefined;

    const total =
      db
        .select({ total: sql<number>`count(*)` })
        .from(transactions)
        .where(where)
        .get()?.total ?? 0;

    const rows = db
      .select()
      .from(transactions)
      .where(where)
      .orderBy(desc(transactions.postedDate), desc(transactions.id))
      .limit(query.limit ?? 100)
      .offset(query.offset ?? 0)
      .all();

    // Split counts + attachment counts + tags for just this page (grouped), so the
    // list can render all three without an extra query per row.
    const counts = new Map<number, number>();
    const attachmentCounts = new Map<number, number>();
    const tagsByTxn = new Map<number, TagDTO[]>();
    if (rows.length) {
      const pageIds = rows.map((r) => r.id);
      const grouped = db
        .select({ txnId: transactionSplits.transactionId, n: sql<number>`count(*)` })
        .from(transactionSplits)
        .where(inArray(transactionSplits.transactionId, pageIds))
        .groupBy(transactionSplits.transactionId)
        .all();
      for (const g of grouped) counts.set(g.txnId, g.n);

      const attachGrouped = db
        .select({ txnId: attachments.transactionId, n: sql<number>`count(*)` })
        .from(attachments)
        .where(inArray(attachments.transactionId, pageIds))
        .groupBy(attachments.transactionId)
        .all();
      for (const g of attachGrouped) attachmentCounts.set(g.txnId, g.n);

      const tagRows = db
        .select({ txnId: transactionTags.transactionId, id: tags.id, name: tags.name })
        .from(transactionTags)
        .innerJoin(tags, eq(tags.id, transactionTags.tagId))
        .where(inArray(transactionTags.transactionId, pageIds))
        .orderBy(asc(tags.name))
        .all();
      for (const tr of tagRows) {
        const arr = tagsByTxn.get(tr.txnId);
        if (arr) arr.push({ id: tr.id, name: tr.name });
        else tagsByTxn.set(tr.txnId, [{ id: tr.id, name: tr.name }]);
      }
    }

    const runningBalances = runningBalancesFor(query, rows);

    return {
      total,
      registerScoped: runningBalances !== null,
      rows: rows.map((r) =>
        toTransactionDTO(
          r,
          counts.get(r.id) ?? 0,
          tagsByTxn.get(r.id) ?? [],
          attachmentCounts.get(r.id) ?? 0,
          runningBalances?.get(r.id),
        ),
      ),
    };
  };

  const setTransactionCategory = async (
    id: number,
    categoryId: number | null,
    makeRule = false,
  ): Promise<void> => {
    const [row] = db.select().from(transactions).where(eq(transactions.id, id)).all();
    if (!row) return;
    db.update(transactions).set({ categoryId }).where(eq(transactions.id, id)).run();

    if (makeRule && categoryId !== null && row.normalizedDescription) {
      const maxPriority =
        (db
          .select({ m: sql<number>`coalesce(max(priority), 0)` })
          .from(rules)
          .all()[0]?.m ?? 0) + 10;
      db.insert(rules)
        .values({
          priority: maxPriority,
          matcher: { descriptionContains: row.normalizedDescription },
          categoryId,
          enabled: true,
        })
        .run();
    }
  };

  const setTransactionTransfer = async (id: number, isTransfer: boolean): Promise<void> => {
    db.update(transactions).set({ isTransfer }).where(eq(transactions.id, id)).run();
  };

  const createTransaction = async (input: CreateTxnInput): Promise<TransactionDTO> => {
    const acct = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
    if (!acct) throw new Error(`Unknown account: ${input.accountId}`);
    const description = input.description ?? '';
    const normalized = normalizeDescription(description);
    const merchant = input.merchant?.trim() || deriveMerchant(description);
    // Manual rows salt their hash so duplicates are allowed and they never trip
    // the (account, content_hash) dedup index.
    const contentHash = saltedContentHash(input.postedDate, input.amount, normalized, randomUUID());
    // Omitted category -> auto-apply rules, exactly as import does; explicit null stays uncategorized.
    const categoryId =
      input.categoryId !== undefined
        ? input.categoryId
        : categorize(
            { normalizedDescription: normalized, amount: input.amount, accountId: input.accountId },
            loadRules(),
          );
    const [row] = db
      .insert(transactions)
      .values({
        accountId: input.accountId,
        postedDate: input.postedDate,
        amount: input.amount,
        description,
        normalizedDescription: normalized,
        merchant,
        contentHash,
        categoryId,
        isTransfer: input.isTransfer ?? false,
        notes: input.notes ?? '',
        source: 'manual',
      })
      .returning()
      .all();
    return toTransactionDTO(row!);
  };

  const updateTransaction = async (id: number, patch: UpdateTxnInput): Promise<TransactionDTO> => {
    const current = db.select().from(transactions).where(eq(transactions.id, id)).get();
    if (!current) throw new Error(`Unknown transaction: ${id}`);
    if (patch.accountId !== undefined) {
      const acct = db.select().from(accounts).where(eq(accounts.id, patch.accountId)).get();
      if (!acct) throw new Error(`Unknown account: ${patch.accountId}`);
    }

    const set: Partial<typeof transactions.$inferInsert> = {};
    if (patch.accountId !== undefined) set.accountId = patch.accountId;
    if (patch.postedDate !== undefined) set.postedDate = patch.postedDate;
    if (patch.amount !== undefined) set.amount = patch.amount;
    if (patch.description !== undefined) {
      set.description = patch.description;
      set.normalizedDescription = normalizeDescription(patch.description);
    }
    if (patch.categoryId !== undefined) set.categoryId = patch.categoryId;
    if (patch.isTransfer !== undefined) set.isTransfer = patch.isTransfer;
    if (patch.notes !== undefined) set.notes = patch.notes;

    // Merchant: explicit value wins (empty re-derives); otherwise a changed
    // description re-derives it.
    if (patch.merchant !== undefined) {
      set.merchant =
        patch.merchant.trim() || deriveMerchant(patch.description ?? current.description);
    } else if (patch.description !== undefined) {
      set.merchant = deriveMerchant(patch.description);
    }

    // Editing a hashable field re-salts the mutable content hash so the edit
    // cannot collide with another ledger row. The immutable import fingerprint
    // remains untouched and continues to block the original CSV row.
    if (
      patch.postedDate !== undefined ||
      patch.amount !== undefined ||
      patch.description !== undefined
    ) {
      set.contentHash = saltedContentHash(
        patch.postedDate ?? current.postedDate,
        patch.amount ?? current.amount,
        set.normalizedDescription ?? current.normalizedDescription,
        randomUUID(),
      );
    }

    const [row] = db.update(transactions).set(set).where(eq(transactions.id, id)).returning().all();
    return toTransactionDTO(row!);
  };

  const deleteTransaction = async (id: number): Promise<void> => {
    // Any splits cascade via the FK.
    db.delete(transactions).where(eq(transactions.id, id)).run();
  };

  const bulkUpdateTransactions = async (ids: number[], patch: BulkTxnPatch): Promise<number> => {
    if (ids.length === 0) return 0;
    const set: Partial<typeof transactions.$inferInsert> = {};
    if (patch.categoryId !== undefined) set.categoryId = patch.categoryId;
    if (patch.isTransfer !== undefined) set.isTransfer = patch.isTransfer;
    if (Object.keys(set).length === 0) return 0;
    return db.update(transactions).set(set).where(inArray(transactions.id, ids)).run().changes;
  };

  const bulkDeleteTransactions = async (ids: number[]): Promise<number> => {
    if (ids.length === 0) return 0;
    return db.delete(transactions).where(inArray(transactions.id, ids)).run().changes;
  };

  const toSplitDTO = (s: typeof transactionSplits.$inferSelect): SplitDTO => ({
    id: s.id,
    transactionId: s.transactionId,
    categoryId: s.categoryId,
    amount: s.amount,
    notes: s.notes,
  });

  const listTransactionSplits = async (txnId: number): Promise<SplitDTO[]> =>
    db
      .select()
      .from(transactionSplits)
      .where(eq(transactionSplits.transactionId, txnId))
      .orderBy(asc(transactionSplits.id))
      .all()
      .map(toSplitDTO);

  const setTransactionSplits = async (txnId: number, splits: SplitInput[]): Promise<void> => {
    const txn = db.select().from(transactions).where(eq(transactions.id, txnId)).get();
    if (!txn) throw new Error(`Unknown transaction: ${txnId}`);
    if (splits.length === 0)
      throw new Error('A split needs at least one line (use clearTransactionSplits to remove).');
    const sum = splits.reduce((acc, s) => acc + s.amount, 0);
    if (sum !== txn.amount) {
      throw new Error(
        `Split amounts must sum to the transaction total (${txn.amount}); got ${sum}.`,
      );
    }
    // Replace wholesale so re-splitting is idempotent.
    db.transaction(() => {
      db.delete(transactionSplits).where(eq(transactionSplits.transactionId, txnId)).run();
      for (const s of splits) {
        db.insert(transactionSplits)
          .values({
            transactionId: txnId,
            categoryId: s.categoryId,
            amount: s.amount,
            notes: s.notes ?? '',
          })
          .run();
      }
    });
  };

  const clearTransactionSplits = async (txnId: number): Promise<void> => {
    db.delete(transactionSplits).where(eq(transactionSplits.transactionId, txnId)).run();
  };

  // ---- attachments ---------------------------------------------------------

  // Bytes live base64 in the row, so cap the size to keep the SQLite file (and
  // every export bundle) sane; receipts are well under this.
  const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

  const toAttachmentDTO = (a: typeof attachments.$inferSelect): AttachmentDTO => ({
    id: a.id,
    transactionId: a.transactionId,
    filename: a.filename,
    mimeType: a.mimeType,
    size: a.size,
    createdAt: a.createdAt,
  });

  const listAttachments = async (txnId: number): Promise<AttachmentDTO[]> =>
    db
      .select()
      .from(attachments)
      .where(eq(attachments.transactionId, txnId))
      .orderBy(asc(attachments.id))
      .all()
      .map(toAttachmentDTO);

  const addAttachment = async (
    txnId: number,
    input: AddAttachmentInput,
  ): Promise<AttachmentDTO> => {
    if (!db.select().from(transactions).where(eq(transactions.id, txnId)).get())
      throw new Error(`Unknown transaction: ${txnId}`);
    const filename = input.filename?.trim();
    if (!filename) throw new Error('A filename is required');
    const data = input.data ?? '';
    if (!data) throw new Error('Attachment is empty');
    const size = Buffer.byteLength(data, 'base64');
    if (size > MAX_ATTACHMENT_BYTES) {
      throw new Error(
        `Attachment is too large (${Math.round(size / 1048576)}MB); max is ${MAX_ATTACHMENT_BYTES / 1048576}MB`,
      );
    }
    const [row] = db
      .insert(attachments)
      .values({ transactionId: txnId, filename, mimeType: input.mimeType ?? '', size, data })
      .returning()
      .all();
    return toAttachmentDTO(row!);
  };

  const readAttachment = async (id: number): Promise<AttachmentData | null> => {
    const row = db.select().from(attachments).where(eq(attachments.id, id)).get();
    return row ? { ...toAttachmentDTO(row), data: row.data } : null;
  };

  const deleteAttachment = async (id: number): Promise<void> => {
    db.delete(attachments).where(eq(attachments.id, id)).run();
  };

  // ---- tags ----------------------------------------------------------------

  const listTags = async (): Promise<TagWithCount[]> =>
    db
      .select({
        id: tags.id,
        name: tags.name,
        count: sql<number>`count(${transactionTags.transactionId})`,
      })
      .from(tags)
      .leftJoin(transactionTags, eq(transactionTags.tagId, tags.id))
      .groupBy(tags.id)
      .orderBy(asc(tags.name))
      .all();

  const createTag = async (name: string): Promise<TagDTO> => {
    const n = name.trim();
    if (!n) throw new Error('Tag name is required');
    if (db.select().from(tags).where(eq(tags.name, n)).get())
      throw new Error(`A tag named "${n}" already exists`);
    const [row] = db.insert(tags).values({ name: n }).returning().all();
    return { id: row!.id, name: row!.name };
  };

  const renameTag = async (id: number, name: string): Promise<TagDTO> => {
    const n = name.trim();
    if (!n) throw new Error('Tag name is required');
    if (
      db
        .select()
        .from(tags)
        .where(and(eq(tags.name, n), ne(tags.id, id)))
        .get()
    )
      throw new Error(`A tag named "${n}" already exists`);
    const [row] = db.update(tags).set({ name: n }).where(eq(tags.id, id)).returning().all();
    if (!row) throw new Error(`Unknown tag: ${id}`);
    return { id: row.id, name: row.name };
  };

  const deleteTag = async (id: number): Promise<void> => {
    // transaction_tags rows cascade via the FK.
    db.delete(tags).where(eq(tags.id, id)).run();
  };

  const setTransactionTags = async (txnId: number, tagIds: number[]): Promise<void> => {
    if (!db.select().from(transactions).where(eq(transactions.id, txnId)).get())
      throw new Error(`Unknown transaction: ${txnId}`);
    db.transaction(() => {
      db.delete(transactionTags).where(eq(transactionTags.transactionId, txnId)).run();
      for (const tagId of new Set(tagIds)) {
        db.insert(transactionTags)
          .values({ transactionId: txnId, tagId })
          .onConflictDoNothing()
          .run();
      }
    });
  };

  const resolveReview = async (id: number, keep: boolean): Promise<void> => {
    if (keep) {
      db.update(transactions).set({ needsReview: false }).where(eq(transactions.id, id)).run();
    } else {
      db.delete(transactions).where(eq(transactions.id, id)).run();
    }
  };

  const reviewCount = async (): Promise<number> =>
    db
      .select({ n: sql<number>`count(*)` })
      .from(transactions)
      .where(eq(transactions.needsReview, true))
      .get()?.n ?? 0;

  const listReviewQueue = async (): Promise<ReviewItemDTO[]> => {
    const flagged = db
      .select()
      .from(transactions)
      .where(eq(transactions.needsReview, true))
      .orderBy(desc(transactions.postedDate), desc(transactions.id))
      .all();
    return flagged.map((t) => {
      // The rows it resembles: same account + date + amount, already established.
      const matches = db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.accountId, t.accountId),
            eq(transactions.postedDate, t.postedDate),
            eq(transactions.amount, t.amount),
            ne(transactions.id, t.id),
            eq(transactions.needsReview, false),
          ),
        )
        .all();
      return { transaction: toTransactionDTO(t), matches: matches.map((m) => toTransactionDTO(m)) };
    });
  };

  const mergeReview = async (reviewId: number, targetId: number): Promise<void> => {
    db.transaction(() => {
      const [review] = db.select().from(transactions).where(eq(transactions.id, reviewId)).all();
      const [target] = db.select().from(transactions).where(eq(transactions.id, targetId)).all();
      if (!review || !target) return;
      // Keep the established row; carry over a category if it lacked one and note
      // the alternate description, then drop the flagged duplicate.
      const notes = [
        target.notes,
        review.notes,
        review.description !== target.description ? `alt: ${review.description}` : '',
      ]
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' | ');
      db.update(transactions)
        .set({ categoryId: target.categoryId ?? review.categoryId, notes })
        .where(eq(transactions.id, targetId))
        .run();
      // The target now represents both source rows. Re-point every immutable
      // identity before deleting the review row (whose cascade would remove it).
      db.update(transactionImportIdentities)
        .set({ transactionId: targetId })
        .where(eq(transactionImportIdentities.transactionId, reviewId))
        .run();
      db.delete(transactions).where(eq(transactions.id, reviewId)).run();
    });
  };

  // ---- rules ---------------------------------------------------------------

  const toRuleDTO = (r: typeof rules.$inferSelect): RuleDTO => ({
    id: r.id,
    priority: r.priority,
    matcher: r.matcher as RuleDTO['matcher'],
    categoryId: r.categoryId,
    enabled: r.enabled,
  });

  const listRules = async (): Promise<RuleDTO[]> =>
    db.select().from(rules).orderBy(asc(rules.priority)).all().map(toRuleDTO);

  const createRule = async (input: CreateRuleInput): Promise<RuleDTO> => {
    const matcher = ruleMatcherSchema.parse(input.matcher); // reject empty/invalid matchers
    const priority =
      input.priority ??
      (db
        .select({ m: sql<number>`coalesce(max(priority), 0)` })
        .from(rules)
        .all()[0]?.m ?? 0) + 10;
    const [row] = db
      .insert(rules)
      .values({ priority, matcher, categoryId: input.categoryId, enabled: true })
      .returning()
      .all();
    return toRuleDTO(row!);
  };

  const updateRule = async (id: number, patch: UpdateRuleInput): Promise<RuleDTO> => {
    const matcher =
      patch.matcher !== undefined ? ruleMatcherSchema.parse(patch.matcher) : undefined;
    const [row] = db
      .update(rules)
      .set({
        ...(matcher !== undefined ? { matcher } : {}),
        ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      })
      .where(eq(rules.id, id))
      .returning()
      .all();
    if (!row) throw new Error(`Unknown rule: ${id}`);
    return toRuleDTO(row);
  };

  const deleteRule = async (id: number): Promise<void> => {
    db.delete(rules).where(eq(rules.id, id)).run();
  };

  const reorderRules = async (orderedIds: number[]): Promise<void> => {
    db.transaction(() => {
      orderedIds.forEach((id, i) => {
        db.update(rules)
          .set({ priority: (i + 1) * 10 })
          .where(eq(rules.id, id))
          .run();
      });
    });
  };

  const toggleRule = async (id: number, enabled: boolean): Promise<void> => {
    db.update(rules).set({ enabled }).where(eq(rules.id, id)).run();
  };

  const testRule = async (matcher: RuleMatcher): Promise<number> => {
    const probe: Rule = {
      id: -1,
      priority: 0,
      matcher: ruleMatcherSchema.parse(matcher),
      categoryId: -1,
      enabled: true,
    };
    const rows = db
      .select({
        normalizedDescription: transactions.normalizedDescription,
        amount: transactions.amount,
        accountId: transactions.accountId,
      })
      .from(transactions)
      .all();
    let count = 0;
    for (const t of rows) if (categorize(t, [probe]) !== null) count++;
    return count;
  };

  const applyRules = async (): Promise<number> => {
    const activeRules = loadRules();
    const uncategorized = db
      .select()
      .from(transactions)
      .where(sql`${transactions.categoryId} is null`)
      .all();
    let updated = 0;
    db.transaction(() => {
      for (const t of uncategorized) {
        const categoryId = categorize(
          {
            normalizedDescription: t.normalizedDescription,
            amount: t.amount,
            accountId: t.accountId,
          },
          activeRules,
        );
        if (categoryId !== null) {
          db.update(transactions).set({ categoryId }).where(eq(transactions.id, t.id)).run();
          updated++;
        }
      }
    });
    return updated;
  };

  // ---- budgets -------------------------------------------------------------

  const setBudget = async (
    categoryId: number,
    month: string,
    amount: number,
    rollover = false,
  ): Promise<void> => {
    db.insert(budgets)
      .values({ categoryId, month, amount, rollover })
      .onConflictDoUpdate({
        target: [budgets.categoryId, budgets.month],
        set: { amount, rollover },
      })
      .run();
  };

  const listBudgets = async (month: string): Promise<BudgetDTO[]> => {
    const names = categoryNames();
    return db
      .select()
      .from(budgets)
      .where(eq(budgets.month, month))
      .all()
      .map((b) => ({
        categoryId: b.categoryId,
        categoryName: names.get(b.categoryId) ?? 'Unknown',
        month: b.month,
        amount: b.amount,
        rollover: b.rollover,
      }));
  };

  const deleteBudget = async (categoryId: number, month: string): Promise<void> => {
    db.delete(budgets)
      .where(and(eq(budgets.categoryId, categoryId), eq(budgets.month, month)))
      .run();
  };

  const copyBudgets = async (fromMonth: string, toMonth: string): Promise<number> => {
    const source = db.select().from(budgets).where(eq(budgets.month, fromMonth)).all();
    if (source.length === 0) return 0;
    db.transaction(() => {
      for (const b of source) {
        db.insert(budgets)
          .values({
            categoryId: b.categoryId,
            month: toMonth,
            amount: b.amount,
            rollover: b.rollover,
          })
          .onConflictDoUpdate({
            target: [budgets.categoryId, budgets.month],
            set: { amount: b.amount, rollover: b.rollover },
          })
          .run();
      }
    });
    return source.length;
  };

  const budgetProgress = async (
    month: string,
    filter: AnalyticsFilter = {},
  ): Promise<BudgetProgressDTO[]> => {
    const budgetRows = db.select().from(budgets).where(eq(budgets.month, month)).all();
    if (budgetRows.length === 0) return [];
    const names = categoryNames();
    const descendants = buildDescendants();
    const accountSet = filter.accountIds?.length ? new Set(filter.accountIds) : undefined;

    // Load account-filtered history once (rollover needs prior months too) and
    // memoize per-month subtree spend maps.
    const analytics = toAnalyticsTxns(analyticsRows({ accountIds: filter.accountIds }));
    const spendByMonth = new Map<string, Map<number | null, number>>();
    const spendMapFor = (m: string) => {
      let map = spendByMonth.get(m);
      if (!map) {
        map = new Map(
          calcSpending(analytics, { range: monthBounds(m), accountIds: accountSet }).map((s) => [
            s.categoryId,
            s.total,
          ]),
        );
        spendByMonth.set(m, map);
      }
      return map;
    };
    const subtreeSpend = (categoryId: number, map: Map<number | null, number>): number => {
      let total = map.get(categoryId) ?? 0;
      for (const d of descendants.get(categoryId) ?? []) total += map.get(d) ?? 0;
      return total;
    };

    // Rolled-over balance = sum over prior rollover-budget months of (target − subtree spend).
    const carryInFor = (categoryId: number): number => {
      const priors = db
        .select()
        .from(budgets)
        .where(
          and(
            eq(budgets.categoryId, categoryId),
            eq(budgets.rollover, true),
            lt(budgets.month, month),
          ),
        )
        .all();
      let carry = 0;
      for (const p of priors) carry += p.amount - subtreeSpend(categoryId, spendMapFor(p.month));
      return carry;
    };

    const targets = budgetRows.map((b) => ({
      categoryId: b.categoryId,
      amount: b.amount,
      carryIn: b.rollover ? carryInFor(b.categoryId) : 0,
    }));

    const progress = calcBudgetProgress(analytics, targets, month, {
      accountIds: accountSet,
      descendants,
    });
    const rolloverById = new Map(budgetRows.map((b) => [b.categoryId, b.rollover]));
    return progress.map((p) => ({
      ...p,
      categoryName: names.get(p.categoryId) ?? 'Unknown',
      rollover: rolloverById.get(p.categoryId) ?? false,
    }));
  };

  // ---- goals ---------------------------------------------------------------

  const todayISO = () => new Date().toISOString().slice(0, 10);

  /** Full investment-account value from the latest complete snapshot on/before a date. */
  const snapshotAccountValue = (accountId: number, asOf: string): number | null => {
    const snapshot = db
      .select()
      .from(holdingSnapshots)
      .where(
        and(eq(holdingSnapshots.accountId, accountId), lte(holdingSnapshots.effectiveDate, asOf)),
      )
      .orderBy(desc(holdingSnapshots.effectiveDate), desc(holdingSnapshots.id))
      .get();
    if (!snapshot) return null;
    if (snapshot.accountTotal != null) return snapshot.accountTotal;
    if (snapshot.completeness !== 'complete') return null;
    const items = db
      .select({
        quantity: holdingSnapshotItems.quantity,
        marketValue: holdingSnapshotItems.marketValue,
        lastPrice: securities.lastPrice,
        lastPriceAt: securities.lastPriceAt,
      })
      .from(holdingSnapshotItems)
      .innerJoin(securities, eq(holdingSnapshotItems.securityId, securities.id))
      .where(eq(holdingSnapshotItems.snapshotId, snapshot.id))
      .all();
    let value = snapshot.cashValue ?? 0;
    for (const item of items) {
      const liveDate = item.lastPriceAt?.slice(0, 10);
      const liveIsApplicable =
        item.lastPrice != null &&
        liveDate != null &&
        liveDate > snapshot.effectiveDate &&
        liveDate <= asOf;
      const marketValue = liveIsApplicable
        ? Math.round((item.lastPrice! * item.quantity) / QUANTITY_SCALE)
        : item.marketValue;
      if (marketValue == null) return null;
      value += marketValue;
    }
    return value;
  };

  /**
   * Current balance of **every** account as of `asOf`, in one pass over the
   * ledger. `combinedBalance` answers the same question for a chosen few; this
   * exists because the callers that want all of them (the account list, the
   * summary tiles, the alert feed) would otherwise re-scan the transactions table
   * once per account.
   *
   * Same rules as `combinedBalance`: a dated starting balance is the *closing*
   * balance on that date, so rows on or before it are already inside the seed and
   * the account is unknown before it; a complete positions snapshot supersedes
   * the ledger sum for an investment account.
   */
  const allAccountBalances = (asOf: string): Map<number, number> => {
    const accountRows = db
      .select({
        id: accounts.id,
        type: accounts.type,
        startingBalance: accounts.startingBalance,
        startingBalanceDate: accounts.startingBalanceDate,
      })
      .from(accounts)
      .all();

    const sums = db
      .select({
        accountId: transactions.accountId,
        total: sql<number>`sum(${transactions.amount})`,
        seedDate: accounts.startingBalanceDate,
      })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .where(
        and(
          lte(transactions.postedDate, asOf),
          // Rows on or before a dated seed are already represented by it.
          sql`(${accounts.startingBalanceDate} is null or ${transactions.postedDate} > ${accounts.startingBalanceDate})`,
        ),
      )
      .groupBy(transactions.accountId)
      .all();
    const totals = new Map(sums.map((row) => [row.accountId, row.total ?? 0]));

    const balances = new Map<number, number>();
    for (const account of accountRows) {
      // A dated seed means the account did not exist yet as far as we know.
      if (account.startingBalanceDate && asOf < account.startingBalanceDate) {
        balances.set(account.id, 0);
        continue;
      }
      const ledger = account.startingBalance + (totals.get(account.id) ?? 0);
      const snapshotValue =
        account.type === 'investment' ? snapshotAccountValue(account.id, asOf) : null;
      balances.set(account.id, snapshotValue ?? ledger);
    }
    return balances;
  };

  /** Combined balance of `accountIds` as of `asOf`. A dated starting balance is
   * the closing balance on that date, so earlier/same-day rows are already in the
   * seed and an account is unknown before its seed date. */
  const combinedBalance = (accountIds: number[], asOf: string): number => {
    if (accountIds.length === 0) return 0;
    const accountRows = db
      .select({
        id: accounts.id,
        type: accounts.type,
        startingBalance: accounts.startingBalance,
        startingBalanceDate: accounts.startingBalanceDate,
      })
      .from(accounts)
      .where(inArray(accounts.id, accountIds))
      .all();
    const postedRows = db
      .select({
        accountId: transactions.accountId,
        postedDate: transactions.postedDate,
        amount: transactions.amount,
      })
      .from(transactions)
      .where(and(inArray(transactions.accountId, accountIds), lte(transactions.postedDate, asOf)))
      .all();

    const txnsByAccount = new Map<number, typeof postedRows>();
    for (const txn of postedRows) {
      const rows = txnsByAccount.get(txn.accountId);
      if (rows) rows.push(txn);
      else txnsByAccount.set(txn.accountId, [txn]);
    }

    let total = 0;
    for (const account of accountRows) {
      if (account.startingBalanceDate && asOf < account.startingBalanceDate) continue;
      let balance = account.startingBalance;
      for (const txn of txnsByAccount.get(account.id) ?? []) {
        if (account.startingBalanceDate && txn.postedDate <= account.startingBalanceDate) continue;
        balance += txn.amount;
      }
      const snapshotValue =
        account.type === 'investment' ? snapshotAccountValue(account.id, asOf) : null;
      total += snapshotValue ?? balance;
    }
    return total;
  };

  const existingAccountIds = (ids: number[]): number[] => {
    if (ids.length === 0) return [];
    const found = db
      .select({ id: accounts.id })
      .from(accounts)
      .where(inArray(accounts.id, ids))
      .all();
    const live = new Set(found.map((a) => a.id));
    return ids.filter((id) => live.has(id));
  };

  const toGoalDTO = (g: typeof goals.$inferSelect, today: string): GoalDTO => {
    // Drop ids whose account has since been deleted (JSON column, no FK).
    const accountIds = existingAccountIds(g.accountIds);
    const progress = calcGoalProgress(
      {
        baselineAmount: g.baselineAmount,
        baselineDate: g.baselineDate,
        targetAmount: g.targetAmount,
        targetDate: g.targetDate,
      },
      combinedBalance(accountIds, today),
      today,
    );
    return {
      id: g.id,
      name: g.name,
      kind: g.kind,
      accountIds,
      targetAmount: g.targetAmount,
      targetDate: g.targetDate,
      baselineAmount: g.baselineAmount,
      baselineDate: g.baselineDate,
      notes: g.notes,
      archived: g.archived,
      createdAt: g.createdAt,
      ...progress,
    };
  };

  const listGoals = async (): Promise<GoalDTO[]> => {
    const today = todayISO();
    return db
      .select()
      .from(goals)
      .all()
      .map((g) => toGoalDTO(g, today))
      .sort(
        (a, b) =>
          Number(a.archived) - Number(b.archived) ||
          (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') ||
          a.name.localeCompare(b.name),
      );
  };

  const assertGoalAccounts = (ids: number[]) => {
    if (ids.length === 0) throw new Error('A goal needs at least one linked account');
    const live = new Set(existingAccountIds(ids));
    const missing = ids.find((id) => !live.has(id));
    if (missing !== undefined) throw new Error(`Unknown account: ${missing}`);
  };

  const createGoal = async (input: CreateGoalInput): Promise<GoalDTO> => {
    const name = input.name.trim();
    if (!name) throw new Error('Goal name is required');
    const accountIds = [...new Set(input.accountIds)];
    assertGoalAccounts(accountIds);
    const today = todayISO();
    const [row] = db
      .insert(goals)
      .values({
        name,
        kind: input.kind ?? 'savings',
        accountIds,
        targetAmount: input.targetAmount,
        targetDate: input.targetDate ?? null,
        // Progress starts from where the linked accounts stand right now.
        baselineAmount: combinedBalance(accountIds, today),
        baselineDate: today,
        notes: input.notes ?? '',
      })
      .returning()
      .all();
    return toGoalDTO(row!, today);
  };

  const updateGoal = async (id: number, patch: UpdateGoalInput): Promise<GoalDTO> => {
    const accountIds = patch.accountIds !== undefined ? [...new Set(patch.accountIds)] : undefined;
    if (accountIds !== undefined) assertGoalAccounts(accountIds);
    if (patch.name !== undefined && !patch.name.trim()) throw new Error('Goal name is required');
    const [row] = db
      .update(goals)
      .set({
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
        ...(accountIds !== undefined ? { accountIds } : {}),
        ...(patch.targetAmount !== undefined ? { targetAmount: patch.targetAmount } : {}),
        ...(patch.targetDate !== undefined ? { targetDate: patch.targetDate } : {}),
        ...(patch.baselineAmount !== undefined ? { baselineAmount: patch.baselineAmount } : {}),
        ...(patch.baselineDate !== undefined ? { baselineDate: patch.baselineDate } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
      })
      .where(eq(goals.id, id))
      .returning()
      .all();
    if (!row) throw new Error(`Unknown goal: ${id}`);
    return toGoalDTO(row, todayISO());
  };

  const deleteGoal = async (id: number): Promise<void> => {
    db.delete(goals).where(eq(goals.id, id)).run();
  };

  // ---- bills ---------------------------------------------------------------

  /** Posted dates of the expense-side transactions matching a bill's merchant. */
  const billPaymentDates = (merchant: string): string[] =>
    db
      .select({ postedDate: transactions.postedDate })
      .from(transactions)
      .where(
        and(
          eq(transactions.merchant, merchant),
          lt(transactions.amount, 0),
          eq(transactions.isTransfer, false),
        ),
      )
      .all()
      .map((r) => r.postedDate);

  const toBillDTO = (b: typeof bills.$inferSelect, today: string): BillDTO => {
    const schedule = { anchorDate: b.anchorDate, cadence: b.cadence };
    // With a merchant we can detect payments (paid / overdue); without one the
    // status is schedule-only — just the next due date, except a one-time bill
    // still flags overdue as a plain reminder once its date passes.
    const status = b.merchant
      ? calcBillStatus(schedule, billPaymentDates(b.merchant), today)
      : {
          dueDate: nextDueDate(schedule, today),
          paid: null,
          paidDate: null,
          overdue: b.cadence === 'once' && b.anchorDate < today,
        };
    return {
      id: b.id,
      name: b.name,
      merchant: b.merchant,
      amount: b.amount,
      cadence: b.cadence,
      anchorDate: b.anchorDate,
      autopay: b.autopay,
      notes: b.notes,
      archived: b.archived,
      createdAt: b.createdAt,
      ...status,
    };
  };

  const listBills = async (): Promise<BillDTO[]> => {
    const today = todayISO();
    return db
      .select()
      .from(bills)
      .all()
      .map((b) => toBillDTO(b, today))
      .sort(
        (a, b) =>
          Number(a.archived) - Number(b.archived) ||
          Number(b.overdue) - Number(a.overdue) ||
          a.dueDate.localeCompare(b.dueDate) ||
          a.name.localeCompare(b.name),
      );
  };

  const createBill = async (input: CreateBillInput): Promise<BillDTO> => {
    const name = input.name.trim();
    if (!name) throw new Error('Bill name is required');
    if (!input.anchorDate) throw new Error('A due date is required');
    const [row] = db
      .insert(bills)
      .values({
        name,
        merchant: input.merchant?.trim() ?? '',
        amount: Math.abs(input.amount ?? 0),
        cadence: input.cadence ?? 'monthly',
        anchorDate: input.anchorDate,
        autopay: input.autopay ?? false,
        notes: input.notes ?? '',
      })
      .returning()
      .all();
    return toBillDTO(row!, todayISO());
  };

  const updateBill = async (id: number, patch: UpdateBillInput): Promise<BillDTO> => {
    if (patch.name !== undefined && !patch.name.trim()) throw new Error('Bill name is required');
    if (patch.anchorDate !== undefined && !patch.anchorDate)
      throw new Error('A due date is required');
    const [row] = db
      .update(bills)
      .set({
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.merchant !== undefined ? { merchant: patch.merchant.trim() } : {}),
        ...(patch.amount !== undefined ? { amount: Math.abs(patch.amount) } : {}),
        ...(patch.cadence !== undefined ? { cadence: patch.cadence } : {}),
        ...(patch.anchorDate !== undefined ? { anchorDate: patch.anchorDate } : {}),
        ...(patch.autopay !== undefined ? { autopay: patch.autopay } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
      })
      .where(eq(bills.id, id))
      .returning()
      .all();
    if (!row) throw new Error(`Unknown bill: ${id}`);
    return toBillDTO(row, todayISO());
  };

  const deleteBill = async (id: number): Promise<void> => {
    db.delete(bills).where(eq(bills.id, id)).run();
  };

  // ---- analytics -----------------------------------------------------------

  const spendingByCategory = async (filter: AnalyticsFilter): Promise<NamedCategoryTotal[]> => {
    const rows = analyticsRows(filter);
    const names = categoryNames();
    return calcSpending(toAnalyticsTxns(rows), {
      accountIds: filter.accountIds?.length ? new Set(filter.accountIds) : undefined,
    }).map((s) => ({
      categoryId: s.categoryId,
      categoryName:
        s.categoryId === null ? 'Uncategorized' : (names.get(s.categoryId) ?? 'Unknown'),
      total: s.total,
    }));
  };

  const incomeByCategory = async (filter: AnalyticsFilter): Promise<NamedCategoryTotal[]> => {
    const rows = analyticsRows(filter);
    const names = categoryNames();
    return calcIncome(toAnalyticsTxns(rows), {
      accountIds: filter.accountIds?.length ? new Set(filter.accountIds) : undefined,
    }).map((s) => ({
      categoryId: s.categoryId,
      categoryName:
        s.categoryId === null ? 'Uncategorized' : (names.get(s.categoryId) ?? 'Unknown'),
      total: s.total,
    }));
  };

  const spendingByMerchant = async (filter: AnalyticsFilter): Promise<MerchantTotal[]> => {
    const rows = analyticsRows(filter);
    const kinds = categoryKinds();
    const byMerchant = new Map<string, { total: number; count: number }>();
    for (const t of rows) {
      if (t.isTransfer) continue;
      const kind = t.categoryId != null ? (kinds.get(t.categoryId) ?? null) : null;
      // Expense side only, mirroring spendingByCategory: expense-kind rows always
      // count (a refund nets down), uncategorized rows only on their spending side.
      if (kind === 'transfer' || kind === 'income') continue;
      if (kind == null && t.amount >= 0) continue;
      const acc = byMerchant.get(t.merchant) ?? { total: 0, count: 0 };
      acc.total += -t.amount;
      acc.count += 1;
      byMerchant.set(t.merchant, acc);
    }
    return [...byMerchant.entries()]
      .map(([merchant, v]) => ({ merchant, total: v.total, count: v.count }))
      .filter((m) => m.total !== 0)
      .sort((a, b) => b.total - a.total);
  };

  const cashFlow = async (filter: AnalyticsFilter) => {
    const rows = analyticsRows(filter);
    return cashFlowByMonth(toAnalyticsTxns(rows), {
      accountIds: filter.accountIds?.length ? new Set(filter.accountIds) : undefined,
    });
  };

  const netWorth = async (filter: AnalyticsFilter) => {
    // `from` controls only which completed chart points are returned. Earlier
    // activity is still required to establish the opening balance.
    const rows = analyticsRows({ accountIds: filter.accountIds, to: filter.to });
    const accts = db.select().from(accounts).all();
    const seeds = accts
      .filter((a) => !filter.accountIds?.length || filter.accountIds.includes(a.id))
      .map((a) => ({
        accountId: a.id,
        startingBalance: a.startingBalance,
        startingBalanceDate: a.startingBalanceDate,
      }));
    const analytics = toAnalyticsTxns(rows);
    const selectedInvestmentIds = accts
      .filter(
        (account) =>
          account.type === 'investment' &&
          (!filter.accountIds?.length || filter.accountIds.includes(account.id)),
      )
      .map((account) => account.id);
    if (selectedInvestmentIds.length) {
      const snapshotDates = db
        .select({
          accountId: holdingSnapshots.accountId,
          effectiveDate: holdingSnapshots.effectiveDate,
        })
        .from(holdingSnapshots)
        .where(inArray(holdingSnapshots.accountId, selectedInvestmentIds))
        .all();
      for (const snapshot of snapshotDates) {
        if (filter.to && snapshot.effectiveDate > filter.to) continue;
        analytics.push({
          accountId: snapshot.accountId,
          postedDate: snapshot.effectiveDate,
          amount: 0,
          categoryId: null,
          isTransfer: false,
          kind: null,
        });
      }
    }
    const points = netWorthOverTime(analytics, seeds, {
      range: { from: filter.from, to: filter.to },
    });
    for (const point of points) {
      const monthEnd = filter.to?.startsWith(`${point.month}-`) ? filter.to : `${point.month}-31`;
      for (const accountId of selectedInvestmentIds) {
        const snapshotValue = snapshotAccountValue(accountId, monthEnd);
        if (snapshotValue == null) continue;
        const previous = point.perAccount[accountId] ?? 0;
        point.perAccount[accountId] = snapshotValue;
        point.total += snapshotValue - previous;
      }
    }
    return points;
  };

  const listRecurring = async (): Promise<RecurringSeries[]> => {
    // Recurring patterns span all history; only real spending/income counts, so
    // transfers and rows without a derived merchant are excluded.
    const rows = db
      .select({
        merchant: transactions.merchant,
        postedDate: transactions.postedDate,
        amount: transactions.amount,
      })
      .from(transactions)
      .where(and(ne(transactions.merchant, ''), eq(transactions.isTransfer, false)))
      .all();
    return detectRecurring(rows);
  };

  // ---- investments ---------------------------------------------------------

  /**
   * Feed the persisted investment ledger (the cash-leg date/amount joined with the
   * investment leg and its security) into the offline cost-basis engine, returning
   * realized gains, current holdings, and income. Pure computation — no market data.
   */
  const getInvestmentReport = async (
    accountId?: number,
    method?: CostBasisMethod,
  ): Promise<InvestmentReportDTO> => {
    // An explicit method wins; otherwise use the account's stored preference (FIFO
    // when spanning all accounts or the account is missing).
    const resolvedMethod: CostBasisMethod =
      method ??
      (accountId != null
        ? (db
            .select({ m: accounts.costBasisMethod })
            .from(accounts)
            .where(eq(accounts.id, accountId))
            .get()?.m ?? 'fifo')
        : 'fifo');
    const base = db
      .select({
        accountId: transactions.accountId,
        date: transactions.postedDate,
        amount: transactions.amount,
        action: investmentTransactions.action,
        quantity: investmentTransactions.quantity,
        symbol: securities.symbol,
      })
      .from(investmentTransactions)
      .innerJoin(transactions, eq(investmentTransactions.transactionId, transactions.id))
      .leftJoin(securities, eq(investmentTransactions.securityId, securities.id));
    const rows = (
      accountId != null ? base.where(eq(transactions.accountId, accountId)) : base
    ).all();

    const txns: InvestmentTxn[] = rows.map((r) => ({
      date: r.date,
      action: r.action as NormalizedAction,
      symbol: r.symbol ?? '',
      quantity: r.quantity,
      amount: r.amount,
    }));

    const { realized, warnings: costBasisWarnings } = computeCostBasis(txns, resolvedMethod);
    const income = investmentIncome(txns);

    const secRows = db
      .select({
        symbol: securities.symbol,
        name: securities.name,
        lastPrice: securities.lastPrice,
        lastPriceAt: securities.lastPriceAt,
        unresolved: securities.unresolved,
      })
      .from(securities)
      .all();
    const secBySymbol = new Map(secRows.map((s) => [s.symbol, s]));

    const selectedAccounts = db
      .select({ id: accounts.id, name: accounts.name })
      .from(accounts)
      .where(
        accountId != null
          ? and(eq(accounts.id, accountId), eq(accounts.type, 'investment'))
          : eq(accounts.type, 'investment'),
      )
      .all();
    const ledgerByAccount = new Map<
      number,
      Map<string, { symbol: string; quantity: number; basis: number }>
    >();
    for (const account of selectedAccounts) {
      const accountTxns: InvestmentTxn[] = rows
        .filter((row) => row.accountId === account.id)
        .map((row) => ({
          date: row.date,
          action: row.action as NormalizedAction,
          symbol: row.symbol ?? '',
          quantity: row.quantity,
          amount: row.amount,
        }));
      const accountHoldings = computeCostBasis(accountTxns, resolvedMethod).holdings;
      ledgerByAccount.set(
        account.id,
        new Map(accountHoldings.map((holding) => [holding.symbol, holding])),
      );
    }

    const latestSnapshotByAccount = new Map<number, typeof holdingSnapshots.$inferSelect>();
    if (selectedAccounts.length) {
      const snapshotRows = db
        .select()
        .from(holdingSnapshots)
        .where(
          inArray(
            holdingSnapshots.accountId,
            selectedAccounts.map((account) => account.id),
          ),
        )
        .orderBy(desc(holdingSnapshots.effectiveDate), desc(holdingSnapshots.id))
        .all();
      for (const snapshot of snapshotRows)
        if (!latestSnapshotByAccount.has(snapshot.accountId))
          latestSnapshotByAccount.set(snapshot.accountId, snapshot);
    }
    const snapshotIds = [...latestSnapshotByAccount.values()].map((snapshot) => snapshot.id);
    const snapshotItems = snapshotIds.length
      ? db
          .select({ item: holdingSnapshotItems, symbol: securities.symbol, name: securities.name })
          .from(holdingSnapshotItems)
          .innerJoin(securities, eq(holdingSnapshotItems.securityId, securities.id))
          .where(inArray(holdingSnapshotItems.snapshotId, snapshotIds))
          .all()
      : [];

    type AggregateHolding = {
      symbol: string;
      name: string;
      quantity: number;
      basis: number;
      marketValue: number;
      marketKnown: boolean;
      sources: Set<'live' | 'snapshot' | 'ledger' | 'none'>;
      snapshotDates: Set<string>;
    };
    const aggregate = new Map<string, AggregateHolding>();
    const addHolding = (
      symbol: string,
      name: string,
      quantity: number,
      basis: number,
      marketValue: number | null,
      source: 'live' | 'snapshot' | 'ledger' | 'none',
      snapshotDate?: string,
    ) => {
      const current = aggregate.get(symbol) ?? {
        symbol,
        name,
        quantity: 0,
        basis: 0,
        marketValue: 0,
        marketKnown: true,
        sources: new Set<'live' | 'snapshot' | 'ledger' | 'none'>(),
        snapshotDates: new Set<string>(),
      };
      current.quantity += quantity;
      current.basis += basis;
      if (marketValue == null) current.marketKnown = false;
      else current.marketValue += marketValue;
      current.sources.add(source);
      if (snapshotDate) current.snapshotDates.add(snapshotDate);
      aggregate.set(symbol, current);
    };

    const warnings = [...costBasisWarnings];
    const accountValues: Array<{
      value: number | null;
      source: InvestmentReportDTO['accountValueSource'];
    }> = [];
    for (const account of selectedAccounts) {
      const snapshot = latestSnapshotByAccount.get(account.id);
      const ledgerHoldings = ledgerByAccount.get(account.id) ?? new Map();
      if (!snapshot) {
        warnings.push(
          `${account.name}: no positions snapshot; showing transaction-ledger quantities.`,
        );
        for (const holding of ledgerHoldings.values()) {
          const sec = secBySymbol.get(holding.symbol);
          const marketValue =
            sec?.lastPrice != null
              ? Math.round((sec.lastPrice * holding.quantity) / QUANTITY_SCALE)
              : null;
          addHolding(
            holding.symbol,
            sec?.name ?? '',
            holding.quantity,
            holding.basis,
            marketValue,
            marketValue != null ? 'live' : 'ledger',
          );
        }
        accountValues.push({ value: combinedBalance([account.id], todayISO()), source: 'ledger' });
        continue;
      }

      const items = snapshotItems.filter(({ item }) => item.snapshotId === snapshot.id);
      let componentValue = snapshot.cashValue ?? 0;
      let componentsKnown = true;
      for (const { item, symbol, name } of items) {
        const sec = secBySymbol.get(symbol);
        const liveIsNewer =
          sec?.lastPrice != null &&
          sec.lastPriceAt != null &&
          sec.lastPriceAt.slice(0, 10) > snapshot.effectiveDate;
        const marketValue = liveIsNewer
          ? Math.round((sec!.lastPrice! * item.quantity) / QUANTITY_SCALE)
          : item.marketValue;
        const basis = item.costBasisTotal ?? ledgerHoldings.get(symbol)?.basis ?? 0;
        addHolding(
          symbol,
          name,
          item.quantity,
          basis,
          marketValue,
          liveIsNewer ? 'live' : marketValue != null ? 'snapshot' : 'none',
          snapshot.effectiveDate,
        );
        if (marketValue == null) componentsKnown = false;
        else componentValue += marketValue;
      }
      if (snapshot.accountTotal != null) {
        accountValues.push({ value: snapshot.accountTotal, source: 'snapshot_total' });
      } else if (snapshot.completeness === 'complete' && componentsKnown) {
        accountValues.push({ value: componentValue, source: 'snapshot_components' });
      } else {
        accountValues.push({ value: null, source: 'snapshot_components' });
        warnings.push(
          `${account.name}: the ${snapshot.effectiveDate} snapshot contains securities only, so it is not treated as the full account value.`,
        );
      }
    }

    const holdingDtos = [...aggregate.values()]
      .map((holding) => {
        const sec = secBySymbol.get(holding.symbol);
        const marketValue = holding.marketKnown ? holding.marketValue : null;
        const sources = [...holding.sources];
        const snapshotDates = [...holding.snapshotDates];
        return {
          symbol: holding.symbol,
          name: holding.name || sec?.name || '',
          quantity: holding.quantity,
          basis: holding.basis,
          lastPrice: sec?.lastPrice ?? null,
          lastPriceAt: sec?.lastPriceAt ?? null,
          marketValue,
          unrealized: marketValue != null ? marketValue - holding.basis : null,
          unresolved: sec?.unresolved ?? false,
          valuationSource: sources.length === 1 ? sources[0]! : ('mixed' as const),
          snapshotDate: snapshotDates.length === 1 ? snapshotDates[0]! : null,
        };
      })
      .sort((a, b) => a.symbol.localeCompare(b.symbol));
    // Newest sale first; break ties by symbol for a stable order.
    realized.sort((a, b) =>
      a.soldDate === b.soldDate
        ? a.symbol.localeCompare(b.symbol)
        : a.soldDate < b.soldDate
          ? 1
          : -1,
    );

    const knownAccountValue = accountValues.every((entry) => entry.value != null);
    const accountValue = knownAccountValue
      ? accountValues.reduce((total, entry) => total + entry.value!, 0)
      : null;
    const sources = new Set(accountValues.map((entry) => entry.source));
    const accountValueSource =
      sources.size === 1 ? (accountValues[0]?.source ?? 'ledger') : 'mixed';
    return {
      method: resolvedMethod,
      holdings: holdingDtos,
      realized,
      income,
      warnings,
      accountValue,
      accountValueSource,
    };
  };

  // ---- BYOK live prices ----------------------------------------------------

  const readPriceConfig = (): PriceConfigDTO => {
    const row = db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, PRICE_CONFIG_KEY))
      .get();
    if (!row) return { ...DEFAULT_PRICE_CONFIG };
    try {
      return { ...DEFAULT_PRICE_CONFIG, ...(JSON.parse(row.value) as Partial<PriceConfigDTO>) };
    } catch {
      return { ...DEFAULT_PRICE_CONFIG };
    }
  };

  const getPriceConfig = async (): Promise<PriceConfigDTO> => readPriceConfig();

  const setPriceConfig = async (config: PriceConfigDTO): Promise<PriceConfigDTO> => {
    const clean: PriceConfigDTO = {
      enabled: !!config.enabled,
      provider: (config.provider || 'twelvedata').trim(),
      apiKey: (config.apiKey ?? '').trim(),
    };
    db.insert(settings)
      .values({ key: PRICE_CONFIG_KEY, value: JSON.stringify(clean) })
      .onConflictDoUpdate({ target: settings.key, set: { value: JSON.stringify(clean) } })
      .run();
    return clean;
  };

  const refreshPrices = async (accountId?: number): Promise<PriceRefreshResult> => {
    const config = readPriceConfig();
    if (!config.enabled || !config.apiKey) {
      throw new Error('Live prices are off — enable them and add an API key in Settings.');
    }
    if (!deps.priceProviderFactory)
      throw new Error('No price provider is available in this build.');

    // Symbols to price: securities referenced by investment transactions (optionally
    // scoped to one account). Over-fetching fully-sold names is harmless.
    const symBase = db
      .selectDistinct({ symbol: securities.symbol })
      .from(securities)
      .innerJoin(investmentTransactions, eq(investmentTransactions.securityId, securities.id))
      .innerJoin(transactions, eq(investmentTransactions.transactionId, transactions.id));
    const symRows = (
      accountId != null ? symBase.where(eq(transactions.accountId, accountId)) : symBase
    ).all();
    const snapshotSymBase = db
      .selectDistinct({ symbol: securities.symbol })
      .from(securities)
      .innerJoin(holdingSnapshotItems, eq(holdingSnapshotItems.securityId, securities.id))
      .innerJoin(holdingSnapshots, eq(holdingSnapshotItems.snapshotId, holdingSnapshots.id));
    const snapshotSymRows = (
      accountId != null
        ? snapshotSymBase.where(eq(holdingSnapshots.accountId, accountId))
        : snapshotSymBase
    ).all();
    const symbols = [...new Set([...symRows, ...snapshotSymRows].map((row) => row.symbol))];
    if (symbols.length === 0) return { updated: 0, unresolved: [], asOf: null };

    const provider = deps.priceProviderFactory(config.provider, config.apiKey);
    const quotes = await provider.getQuotes(symbols);

    let updated = 0;
    const unresolved: string[] = [];
    let latest: string | null = null;
    db.transaction(() => {
      for (const symbol of symbols) {
        const quote = quotes.get(symbol) ?? null;
        if (quote) {
          db.update(securities)
            .set({ lastPrice: quote.price, lastPriceAt: quote.asOf, unresolved: false })
            .where(eq(securities.symbol, symbol))
            .run();
          updated++;
          if (latest == null || quote.asOf > latest) latest = quote.asOf;
        } else {
          db.update(securities)
            .set({ unresolved: true })
            .where(eq(securities.symbol, symbol))
            .run();
          unresolved.push(symbol);
        }
      }
    });

    return { updated, unresolved, asOf: latest };
  };

  // ---- alerts --------------------------------------------------------------

  const getAlertPreferences = async (): Promise<AlertPreferencesDTO> => {
    const row = db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, ALERT_PREFERENCES_KEY))
      .get();
    if (!row) return { ...DEFAULT_ALERT_PREFERENCES };
    try {
      const parsed: unknown = JSON.parse(row.value);
      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        Number.isInteger((parsed as Record<string, unknown>).rewardElectionDueDays) &&
        Number.isFinite((parsed as Record<string, unknown>).rewardCapNearFraction)
      ) {
        const candidate = parsed as AlertPreferences;
        if (
          candidate.rewardElectionDueDays >= 0 &&
          candidate.rewardElectionDueDays <= 366 &&
          candidate.rewardCapNearFraction > 0 &&
          candidate.rewardCapNearFraction <= 1
        )
          return { ...candidate };
      }
    } catch {
      // A malformed local preference falls back to safe defaults.
    }
    return { ...DEFAULT_ALERT_PREFERENCES };
  };

  const saveAlertPreferences = async (
    patch: Partial<AlertPreferencesDTO>,
  ): Promise<AlertPreferencesDTO> => {
    const current = await getAlertPreferences();
    const next: AlertPreferences = {
      rewardElectionDueDays: patch.rewardElectionDueDays ?? current.rewardElectionDueDays,
      rewardCapNearFraction: patch.rewardCapNearFraction ?? current.rewardCapNearFraction,
    };
    if (
      !Number.isInteger(next.rewardElectionDueDays) ||
      next.rewardElectionDueDays < 0 ||
      next.rewardElectionDueDays > 366
    )
      throw new Error('Reward election alert window must be an integer from 0 to 366 days');
    if (
      !Number.isFinite(next.rewardCapNearFraction) ||
      next.rewardCapNearFraction <= 0 ||
      next.rewardCapNearFraction > 1
    )
      throw new Error('Reward cap alert threshold must be greater than 0 and at most 1');
    db.insert(settings)
      .values({ key: ALERT_PREFERENCES_KEY, value: JSON.stringify(next) })
      .onConflictDoUpdate({ target: settings.key, set: { value: JSON.stringify(next) } })
      .run();
    return next;
  };

  const rewardCapInputsForAlerts = async (today: string): Promise<AlertRewardCapInput[]> => {
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - 400 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const links = db.select().from(accountProductLinks).all();
    const inputs: AlertRewardCapInput[] = [];
    for (const link of links) {
      const account = db.select().from(accounts).where(eq(accounts.id, link.accountId)).get();
      if (!account || (account.type !== 'credit_card' && account.type !== 'debit_card')) continue;
      const product = loadRewardProduct(link.productId);
      if (!product) continue;
      let knownVersions: RewardProductVersion[];
      try {
        knownVersions = versionsKnownAsOf(product, today);
      } catch {
        // An unavailable/stale catalog version must not break the general alert feed.
        continue;
      }
      const version = link.pinnedVersionId
        ? knownVersions.find((candidate) => candidate.id === link.pinnedVersionId)
        : knownVersions
            .filter(
              (candidate) =>
                candidate.effectiveFrom <= today &&
                (!candidate.effectiveTo || candidate.effectiveTo >= today),
            )
            .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
      if (!version || version.productKind !== account.type) continue;
      const cappedRules = version.rules.filter((rule) => rule.cap && rule.cap.period !== 'none');
      if (cappedRules.length === 0) continue;
      const helperInput: RewardOptimizerRunInput = {
        goal: 'current_cards',
        observationFrom: from,
        observationTo: today,
        projectionFrom: from,
        projectionTo: today,
        termsAsOf: today,
        accountIds: [account.id],
      };
      const foreignContext = foreignContextForRun(helperInput);
      const preview = await previewRewardSpend({ from, to: today, accountIds: [account.id] });
      const evidenceByTransaction = new Map(
        foreignContext.evidence.map((row) => [String(row.transactionId), row.details]),
      );
      const spend: RewardSpendItem[] = preview.items
        .filter((item) => item.eligibility === 'eligible' || item.eligibility === 'ambiguous')
        .filter((item) => item.amountMinor !== 0)
        .map((item) => ({
          id: item.id,
          date: item.date,
          originalDate: item.date,
          amountMinor: item.amountMinor,
          currency: item.currency,
          eligibility: item.eligibility,
          ...(evidenceByTransaction.get(item.id)
            ? { foreignTransaction: evidenceByTransaction.get(item.id) }
            : {}),
          rewardCategoryId: item.rewardCategory?.categoryId,
          rewardCategoryConfidenceBps: item.rewardCategory?.confidenceBps,
        }));
      const evaluation = evaluateRewardProduct(version, spend, {
        period: { from, to: today },
        facts: {},
        categoryElections: categoryElectionsForRun(helperInput),
        ...(foreignContext.fxRates.length > 0 ? { fxRates: foreignContext.fxRates } : {}),
        includeCosts: false,
      });
      if (evaluation.status !== 'eligible') continue;
      const capByPool = new Map(
        cappedRules.flatMap((rule) => {
          const cap = rule.cap!;
          const periodKey = rewardCapPeriodKey(today, cap);
          return periodKey
            ? [[`${cap.sharedPoolId ?? cap.id}:${periodKey}`, { cap, periodKey }] as const]
            : [];
        }),
      );
      for (const row of evaluation.capUsage) {
        const match = capByPool.get(`${row.poolId}:${row.periodKey}`);
        if (!match) continue;
        const latestEvidenceDate =
          preview.items
            .map((item) => item.date)
            .sort()
            .at(-1) ?? today;
        inputs.push({
          ...row,
          capId: match.cap.id,
          accountId: account.id,
          accountName: account.name,
          productId: product.id,
          productVersionId: version.id,
          productName: version.displayName,
          complete: true,
          evidenceDate: latestEvidenceDate,
        });
      }
    }
    return inputs;
  };

  const toAlertDismissalDTO = (row: typeof alertDismissals.$inferSelect): AlertDismissalDTO => ({
    alertId: row.alertId,
    dismissedAt: row.dismissedAt,
  });

  const listAlertDismissals = async (): Promise<AlertDismissalDTO[]> =>
    db
      .select()
      .from(alertDismissals)
      .orderBy(desc(alertDismissals.dismissedAt))
      .all()
      .map(toAlertDismissalDTO);

  const dismissAlert = async (alertId: string): Promise<void> => {
    const normalized = alertId.trim();
    if (!normalized) throw new Error('Alert ID is required');
    const dismissedAt = new Date().toISOString();
    db.insert(alertDismissals)
      .values({ alertId: normalized, dismissedAt })
      .onConflictDoUpdate({
        target: alertDismissals.alertId,
        set: { dismissedAt },
      })
      .run();
  };

  const restoreAlert = async (alertId: string): Promise<void> => {
    const normalized = alertId.trim();
    if (!normalized) throw new Error('Alert ID is required');
    db.delete(alertDismissals).where(eq(alertDismissals.alertId, normalized)).run();
  };

  /** Gather the current signals and turn them into a ranked alert feed. Reuses the
   * same computed status the Bills/Budgets/Goals views show, so alerts never
   * disagree with those screens. */
  const listAlerts = async (): Promise<AlertDTO[]> => {
    const today = todayISO();
    const preferences = await getAlertPreferences();
    const [billRows, budgetRows, goalRows] = await Promise.all([
      listBills(),
      budgetProgress(currentMonth(new Date(today))),
      listGoals(),
    ]);
    const accountRows = db.select().from(accounts).all();
    const alertBalances = allAccountBalances(today);
    // Only the newest assertion per account matters — an older gap the user has
    // since re-measured is not news.
    const newestAssertions = new Map<number, typeof balanceAssertions.$inferSelect>();
    for (const row of db
      .select()
      .from(balanceAssertions)
      .orderBy(asc(balanceAssertions.asOfDate), asc(balanceAssertions.id))
      .all()) {
      newestAssertions.set(row.accountId, row);
    }
    const electionRows = db.select().from(rewardCategoryElections).all();
    const savedElections = electionRows.map((election) =>
      parseRewardCategoryElection({
        key: election.electionKey,
        effectiveFrom: election.effectiveFrom,
        ...(election.effectiveTo ? { effectiveTo: election.effectiveTo } : {}),
        categoryIds: election.categoryIds,
        ...(election.maxSelections == null ? {} : { maxSelections: election.maxSelections }),
      }),
    );
    const selectionPeriodTo = new Date(Date.parse(`${today}T00:00:00Z`) + 366 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const selectionTimelines = [
      ...new Set(
        db
          .select({ productId: accountProductLinks.productId })
          .from(accountProductLinks)
          .all()
          .map((link) => link.productId),
      ),
    ].flatMap((productId) => {
      const product = loadRewardProduct(productId);
      if (!product) return [];
      const activeVersions = product.versions
        .filter(
          (version) =>
            version.effectiveFrom <= today &&
            (!version.effectiveTo || version.effectiveTo >= today),
        )
        .sort((left, right) => left.effectiveFrom.localeCompare(right.effectiveFrom));
      const version = activeVersions.at(-1);
      return version ? [{ productId: product.id, versions: [version] }] : [];
    });
    const rewardSelections = selectionRequirementsForTimelines(
      selectionTimelines,
      savedElections,
      { from: today, to: selectionPeriodTo },
      today,
    );

    const generated = buildAlerts(
      {
        bills: billRows
          .filter((b) => !b.archived)
          .map((b) => ({
            id: b.id,
            name: b.name,
            amount: b.amount,
            dueDate: b.dueDate,
            overdue: b.overdue,
            paid: b.paid,
          })),
        budgets: budgetRows.map((b) => ({
          categoryId: b.categoryId,
          categoryName: b.categoryName,
          budget: b.budget,
          actual: b.actual,
          over: b.over,
        })),
        goals: goalRows.map((g) => ({
          id: g.id,
          name: g.name,
          targetDate: g.targetDate,
          amountRemaining: g.amountRemaining,
          onTrack: g.onTrack,
          complete: g.complete,
          archived: g.archived,
        })),
        // One pass over the ledger for every account, rather than a full scan
        // per account as this loop used to do.
        accounts: accountRows.map((a) => ({
          id: a.id,
          name: a.name,
          type: a.type,
          balance: alertBalances.get(a.id) ?? 0,
        })),
        balanceDrift: [...newestAssertions.values()].map((row) => ({
          accountId: row.accountId,
          accountName: accountRows.find((a) => a.id === row.accountId)?.name ?? 'Account',
          asOfDate: row.asOfDate,
          delta: row.assertedBalance - row.computedBalance,
          resolved: row.adjustmentTxnId != null,
        })),
        rewardElections: electionRows.map((election) => ({
          id: election.id,
          key: election.electionKey,
          effectiveFrom: election.effectiveFrom,
          effectiveTo: election.effectiveTo,
        })),
        rewardSelections,
        rewardCaps: await rewardCapInputsForAlerts(today),
      },
      {
        today,
        rewardElectionDueDays: preferences.rewardElectionDueDays,
        rewardCapNearFraction: preferences.rewardCapNearFraction,
      },
    );
    const dismissed = new Set(
      db
        .select({ alertId: alertDismissals.alertId })
        .from(alertDismissals)
        .all()
        .map((row) => row.alertId),
    );
    return generated.filter((alert) => !dismissed.has(alert.id));
  };

  // ---- data management -----------------------------------------------------

  // Versions this build can restore. v1 bundles predate the editable-ledger tables
  // (missing `transactionSplits`/`source` default to empty/'import'); v2 predates
  // `goals`, v3 predates `bills`, v4 predates `attachments`, v5 predates
  // `securities`/`investmentTransactions` (each defaults to empty); v6 predates
  // positions snapshots; v7 predates immutable import fingerprints; v9 adds
  // the card optimizer catalog, mappings, and saved runs; v10 adds category
  // mapping overrides; v11 adds effective-dated category elections; v12 adds
  // acquisition application profiles; v13 adds relationship evidence, account
  // terms, and owned-account offers; v14 adds foreign-spend evidence and local
  // FX-rate assumptions; v15 adds local issuer statement imports and reconciliations;
  // v16 adds immutable renewal-cycle decision analyses; v17 adds local alert
  // dismissal rows to the portable bundle; v18 adds import/snapshot content
  // hashes so a renamed re-import can be recognized.
  const exportData = async (): Promise<ExportBundle> => ({
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    accounts: db.select().from(accounts).all(),
    adapters: db.select().from(adapters).all(),
    categories: db.select().from(categories).all(),
    securities: db.select().from(securities).all(),
    investmentTransactions: db.select().from(investmentTransactions).all(),
    holdingSnapshots: db.select().from(holdingSnapshots).all(),
    holdingSnapshotItems: db.select().from(holdingSnapshotItems).all(),
    transactionImportIdentities: db.select().from(transactionImportIdentities).all(),
    importBatches: db.select().from(importBatches).all(),
    transactions: db.select().from(transactions).all(),
    transactionSplits: db.select().from(transactionSplits).all(),
    rules: db.select().from(rules).all(),
    budgets: db.select().from(budgets).all(),
    goals: db.select().from(goals).all(),
    bills: db.select().from(bills).all(),
    tags: db.select().from(tags).all(),
    transactionTags: db.select().from(transactionTags).all(),
    attachments: db.select().from(attachments).all(),
    paymentProducts: db.select().from(paymentProducts).all(),
    paymentProductVersions: db.select().from(paymentProductVersions).all(),
    rewardCurrencies: db.select().from(rewardCurrencies).all(),
    rewardCaps: db.select().from(rewardCaps).all(),
    rewardRules: db.select().from(rewardRules).all(),
    productCosts: db.select().from(productCosts).all(),
    catalogSources: db.select().from(catalogSources).all(),
    productVersionSources: db.select().from(productVersionSources).all(),
    accountProductLinks: db.select().from(accountProductLinks).all(),
    accountRewardProfiles: db.select().from(accountRewardProfiles).all(),
    accountAcquisitionProfiles: db.select().from(accountAcquisitionProfiles).all(),
    rewardRelationshipProfiles: db.select().from(rewardRelationshipProfiles).all(),
    rewardRelationshipProgramVersions: db.select().from(rewardRelationshipProgramVersions).all(),
    rewardRelationshipProfileAccounts: db.select().from(rewardRelationshipProfileAccounts).all(),
    rewardRelationshipBalanceSamples: db.select().from(rewardRelationshipBalanceSamples).all(),
    rewardAccountTermsRecords: db.select().from(rewardAccountTermsRecords).all(),
    rewardAccountOffers: db.select().from(rewardAccountOffers).all(),
    rewardAccountOfferStates: db.select().from(rewardAccountOfferStates).all(),
    rewardForeignTransactionEvidence: db.select().from(rewardForeignTransactionEvidence).all(),
    rewardFxRateAssumptions: db.select().from(rewardFxRateAssumptions).all(),
    rewardStatementImports: db.select().from(rewardStatementImports).all(),
    rewardStatementPeriods: db.select().from(rewardStatementPeriods).all(),
    rewardStatementLines: db.select().from(rewardStatementLines).all(),
    rewardStatementReconciliations: db.select().from(rewardStatementReconciliations).all(),
    rewardRenewalPlans: db.select().from(rewardRenewalPlans).all(),
    alertDismissals: db.select().from(alertDismissals).all(),
    optimizerRuns: db.select().from(optimizerRuns).all(),
    rewardCategoryOverrides: db.select().from(rewardCategoryOverrides).all(),
    rewardCategoryElections: db.select().from(rewardCategoryElections).all(),
    balanceAssertions: db.select().from(balanceAssertions).all(),
  });

  const importData = async (bundle: ExportBundle): Promise<void> => {
    validateExportBundle(bundle);
    // Ids are preserved, so insert parents before children and wipe in reverse.
    const rows = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    db.transaction(() => {
      db.delete(transactionTags).run();
      // Before transactions/accounts: it references both.
      db.delete(balanceAssertions).run();
      db.delete(rewardRenewalPlans).run();
      db.delete(alertDismissals).run();
      db.delete(rewardStatementReconciliations).run();
      db.delete(rewardStatementLines).run();
      db.delete(rewardStatementPeriods).run();
      db.delete(rewardStatementImports).run();
      db.delete(optimizerRuns).run();
      db.delete(rewardCategoryElections).run();
      db.delete(rewardCategoryOverrides).run();
      db.delete(accountAcquisitionProfiles).run();
      db.delete(rewardAccountOfferStates).run();
      db.delete(rewardAccountOffers).run();
      db.delete(rewardAccountTermsRecords).run();
      db.delete(rewardForeignTransactionEvidence).run();
      db.delete(rewardFxRateAssumptions).run();
      db.delete(rewardRelationshipBalanceSamples).run();
      db.delete(rewardRelationshipProfileAccounts).run();
      db.delete(rewardRelationshipProfiles).run();
      db.delete(rewardRelationshipProgramVersions).run();
      db.delete(accountRewardProfiles).run();
      db.delete(accountProductLinks).run();
      db.delete(productVersionSources).run();
      db.delete(productCosts).run();
      db.delete(rewardRules).run();
      db.delete(rewardCaps).run();
      db.delete(paymentProductVersions).run();
      db.delete(catalogSources).run();
      db.delete(rewardCurrencies).run();
      db.delete(paymentProducts).run();
      db.delete(tags).run();
      db.delete(bills).run();
      db.delete(goals).run();
      db.delete(budgets).run();
      db.delete(rules).run();
      db.delete(attachments).run();
      db.delete(holdingSnapshotItems).run();
      db.delete(holdingSnapshots).run();
      db.delete(investmentTransactions).run();
      db.delete(transactionImportIdentities).run();
      db.delete(securities).run();
      db.delete(transactionSplits).run();
      db.delete(transactions).run();
      db.delete(importBatches).run();
      db.delete(categories).run();
      db.delete(adapters).run();
      db.delete(accounts).run();

      // Row-at-a-time keeps us clear of SQLite's bound-variable limit on big sets.
      for (const r of rows<typeof accounts.$inferInsert>(bundle.accounts))
        db.insert(accounts).values(r).run();
      for (const r of rows<typeof categories.$inferInsert>(bundle.categories))
        db.insert(categories).values(r).run();
      for (const r of rows<typeof adapters.$inferInsert>(bundle.adapters))
        db.insert(adapters).values(r).run();
      for (const r of rows<typeof importBatches.$inferInsert>(bundle.importBatches))
        db.insert(importBatches).values(r).run();
      for (const r of rows<typeof transactions.$inferInsert>(bundle.transactions))
        db.insert(transactions).values(r).run();
      const importedIdentities = rows<typeof transactionImportIdentities.$inferInsert>(
        bundle.transactionImportIdentities,
      );
      if (importedIdentities.length) {
        for (const identity of importedIdentities)
          db.insert(transactionImportIdentities).values(identity).run();
      } else {
        // Pre-v8 backups do not carry immutable identities. Reconstruct the best
        // available identity from each imported row before imports can resume.
        const importedRows = db
          .select({
            id: transactions.id,
            accountId: transactions.accountId,
            fingerprint: transactions.contentHash,
            externalId: transactions.externalId,
          })
          .from(transactions)
          .where(eq(transactions.source, 'import'))
          .all();
        for (const row of importedRows)
          db.insert(transactionImportIdentities)
            .values({
              transactionId: row.id,
              accountId: row.accountId,
              fingerprint: row.fingerprint,
              externalId: row.externalId,
            })
            .run();
      }
      // Securities are standalone reference data; absent in pre-v6 bundles (default to []).
      for (const r of rows<typeof securities.$inferInsert>(bundle.securities))
        db.insert(securities).values(r).run();
      // Snapshot headers reference accounts; absent in pre-v7 bundles.
      for (const r of rows<typeof holdingSnapshots.$inferInsert>(bundle.holdingSnapshots))
        db.insert(holdingSnapshots).values(r).run();
      // Investment legs reference transactions + securities; absent in pre-v6 bundles.
      for (const r of rows<typeof investmentTransactions.$inferInsert>(
        bundle.investmentTransactions,
      ))
        db.insert(investmentTransactions).values(r).run();
      // Snapshot items reference both snapshot headers and securities; absent in pre-v7 bundles.
      for (const r of rows<typeof holdingSnapshotItems.$inferInsert>(bundle.holdingSnapshotItems))
        db.insert(holdingSnapshotItems).values(r).run();
      // Splits reference transactions; absent in v1 bundles (defaults to []).
      for (const r of rows<typeof transactionSplits.$inferInsert>(bundle.transactionSplits))
        db.insert(transactionSplits).values(r).run();
      // Attachments reference transactions; absent in pre-v5 bundles (defaults to []).
      for (const r of rows<typeof attachments.$inferInsert>(bundle.attachments))
        db.insert(attachments).values(r).run();
      for (const r of rows<typeof rules.$inferInsert>(bundle.rules))
        db.insert(rules).values(r).run();
      for (const r of rows<typeof budgets.$inferInsert>(bundle.budgets))
        db.insert(budgets).values(r).run();
      // Goals/bills are standalone; absent in older bundles (default to []).
      for (const r of rows<typeof goals.$inferInsert>(bundle.goals))
        db.insert(goals).values(r).run();
      for (const r of rows<typeof bills.$inferInsert>(bundle.bills))
        db.insert(bills).values(r).run();
      for (const r of rows<typeof tags.$inferInsert>(bundle.tags)) db.insert(tags).values(r).run();
      for (const r of rows<typeof transactionTags.$inferInsert>(bundle.transactionTags))
        db.insert(transactionTags).values(r).run();
      // Card optimizer catalog/mappings/runs were introduced in v9; category
      // overrides were introduced in v10 and elections in v11. Older bundles
      // omit these arrays and restore them as empty.
      for (const r of rows<typeof paymentProducts.$inferInsert>(bundle.paymentProducts))
        db.insert(paymentProducts).values(r).run();
      for (const r of rows<typeof rewardCurrencies.$inferInsert>(bundle.rewardCurrencies))
        db.insert(rewardCurrencies).values(r).run();
      for (const r of rows<typeof catalogSources.$inferInsert>(bundle.catalogSources))
        db.insert(catalogSources).values(r).run();
      for (const r of rows<typeof paymentProductVersions.$inferInsert>(
        bundle.paymentProductVersions,
      ))
        db.insert(paymentProductVersions).values(r).run();
      for (const r of rows<typeof rewardCaps.$inferInsert>(bundle.rewardCaps))
        db.insert(rewardCaps).values(r).run();
      for (const r of rows<typeof rewardRules.$inferInsert>(bundle.rewardRules))
        db.insert(rewardRules).values(r).run();
      for (const r of rows<typeof productCosts.$inferInsert>(bundle.productCosts))
        db.insert(productCosts).values(r).run();
      for (const r of rows<typeof productVersionSources.$inferInsert>(bundle.productVersionSources))
        db.insert(productVersionSources).values(r).run();
      for (const r of rows<typeof accountProductLinks.$inferInsert>(bundle.accountProductLinks))
        db.insert(accountProductLinks).values(r).run();
      for (const r of rows<typeof accountRewardProfiles.$inferInsert>(bundle.accountRewardProfiles))
        db.insert(accountRewardProfiles).values(r).run();
      for (const r of rows<typeof accountAcquisitionProfiles.$inferInsert>(
        bundle.accountAcquisitionProfiles,
      ))
        db.insert(accountAcquisitionProfiles).values(r).run();
      for (const r of rows<typeof rewardRelationshipProfiles.$inferInsert>(
        bundle.rewardRelationshipProfiles,
      ))
        db.insert(rewardRelationshipProfiles).values(r).run();
      for (const r of rows<typeof rewardRelationshipProgramVersions.$inferInsert>(
        bundle.rewardRelationshipProgramVersions,
      ))
        db.insert(rewardRelationshipProgramVersions).values(r).run();
      for (const r of rows<typeof rewardRelationshipProfileAccounts.$inferInsert>(
        bundle.rewardRelationshipProfileAccounts,
      ))
        db.insert(rewardRelationshipProfileAccounts).values(r).run();
      for (const r of rows<typeof rewardRelationshipBalanceSamples.$inferInsert>(
        bundle.rewardRelationshipBalanceSamples,
      ))
        db.insert(rewardRelationshipBalanceSamples).values(r).run();
      for (const r of rows<typeof rewardAccountTermsRecords.$inferInsert>(
        bundle.rewardAccountTermsRecords,
      ))
        db.insert(rewardAccountTermsRecords).values(r).run();
      for (const r of rows<typeof rewardAccountOffers.$inferInsert>(bundle.rewardAccountOffers))
        db.insert(rewardAccountOffers).values(r).run();
      for (const r of rows<typeof rewardAccountOfferStates.$inferInsert>(
        bundle.rewardAccountOfferStates,
      ))
        db.insert(rewardAccountOfferStates).values(r).run();
      for (const r of rows<typeof rewardForeignTransactionEvidence.$inferInsert>(
        bundle.rewardForeignTransactionEvidence,
      ))
        db.insert(rewardForeignTransactionEvidence).values(r).run();
      for (const r of rows<typeof rewardFxRateAssumptions.$inferInsert>(
        bundle.rewardFxRateAssumptions,
      ))
        db.insert(rewardFxRateAssumptions).values(r).run();
      for (const r of rows<typeof optimizerRuns.$inferInsert>(bundle.optimizerRuns))
        db.insert(optimizerRuns).values(r).run();
      for (const r of rows<typeof rewardStatementImports.$inferInsert>(
        bundle.rewardStatementImports,
      ))
        db.insert(rewardStatementImports).values(r).run();
      for (const r of rows<typeof rewardStatementPeriods.$inferInsert>(
        bundle.rewardStatementPeriods,
      ))
        db.insert(rewardStatementPeriods).values(r).run();
      for (const r of rows<typeof rewardStatementLines.$inferInsert>(bundle.rewardStatementLines))
        db.insert(rewardStatementLines).values(r).run();
      for (const r of rows<typeof rewardStatementReconciliations.$inferInsert>(
        bundle.rewardStatementReconciliations,
      ))
        db.insert(rewardStatementReconciliations).values(r).run();
      for (const r of rows<typeof rewardRenewalPlans.$inferInsert>(bundle.rewardRenewalPlans))
        db.insert(rewardRenewalPlans).values(r).run();
      for (const r of rows<typeof alertDismissals.$inferInsert>(bundle.alertDismissals))
        db.insert(alertDismissals).values(r).run();
      for (const r of rows<typeof rewardCategoryOverrides.$inferInsert>(
        bundle.rewardCategoryOverrides,
      ))
        db.insert(rewardCategoryOverrides).values(r).run();
      for (const r of rows<typeof rewardCategoryElections.$inferInsert>(
        bundle.rewardCategoryElections,
      ))
        db.insert(rewardCategoryElections).values(r).run();
      // After transactions and accounts, which it references.
      for (const r of rows<typeof balanceAssertions.$inferInsert>(bundle.balanceAssertions))
        db.insert(balanceAssertions).values(r).run();

      const foreignKeyFailures = db.all(sql`PRAGMA foreign_key_check`) as unknown[];
      if (foreignKeyFailures.length > 0)
        throw new Error('Backup restore failed foreign-key validation');
      const integrity = db.get(sql`PRAGMA integrity_check`) as
        { integrity_check?: string } | undefined;
      if (integrity?.integrity_check !== 'ok')
        throw new Error('Backup restore failed database integrity validation');
    });
  };

  return {
    listAccounts,
    balanceSummary,
    accountBalanceHistory,
    reconcileAccount,
    listBalanceAssertions,
    createAccount,
    updateAccount,
    deleteAccount,
    listRewardProducts,
    createCustomRewardProduct,
    createCustomRewardProductVersion,
    getAccountProductLink,
    setAccountProductLink,
    deleteAccountProductLink,
    previewRewardSpend,
    previewRewardProjection,
    listRewardCategoryOverrides,
    saveRewardCategoryOverride,
    deleteRewardCategoryOverride,
    resolveRewardCategory: resolveRewardCategoryForTransaction,
    listRewardCategoryElections,
    saveRewardCategoryElection,
    deleteRewardCategoryElection,
    listRewardValuationProfiles,
    saveRewardValuationProfile,
    deleteRewardValuationProfile,
    listRewardAcquisitionProfiles,
    saveRewardAcquisitionProfile,
    deleteRewardAcquisitionProfile,
    listRewardRelationshipPrograms,
    createRewardRelationshipProgramVersion,
    listRewardRelationshipProfiles,
    saveRewardRelationshipProfile,
    deleteRewardRelationshipProfile,
    listRewardAccountTerms,
    createRewardAccountTerms,
    listRewardAccountOffers,
    createRewardAccountOffer,
    saveRewardAccountOfferState,
    listRewardForeignSpendEvidence,
    saveRewardForeignSpendEvidence,
    deleteRewardForeignSpendEvidence,
    listRewardFxRateAssumptions,
    saveRewardFxRateAssumption,
    deleteRewardFxRateAssumption,
    listRewardStatementImports,
    importRewardStatement,
    deleteRewardStatementImport,
    listRewardStatementPeriods,
    reconcileRewardStatement,
    listRewardStatementReconciliations,
    runRewardRenewal,
    listRewardRenewalPlans,
    getRewardRenewalPlan,
    updateRewardRenewalPlan,
    deleteRewardRenewalPlan,
    rerunRewardRenewalPlan,
    runRewardOptimizer,
    listRewardOptimizerRuns,
    getRewardOptimizerRun,
    updateRewardOptimizerRun,
    deleteRewardOptimizerRun,
    rerunRewardOptimizerRun,
    listAdapters,
    saveAdapter,
    deleteAdapter,
    listCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    previewImport,
    commitImport,
    undoImport,
    listImportBatches,
    listPositionsAdapters,
    previewPositionsImport,
    commitPositionsImport,
    listHoldingSnapshots,
    listSnapshotHoldings,
    undoHoldingSnapshot,
    listTransactions,
    createTransaction,
    updateTransaction,
    deleteTransaction,
    bulkUpdateTransactions,
    bulkDeleteTransactions,
    setTransactionCategory,
    setTransactionTransfer,
    setTransactionSplits,
    clearTransactionSplits,
    listTransactionSplits,
    listAttachments,
    addAttachment,
    readAttachment,
    deleteAttachment,
    listTags,
    createTag,
    renameTag,
    deleteTag,
    setTransactionTags,
    resolveReview,
    reviewCount,
    listReviewQueue,
    mergeReview,
    listRules,
    createRule,
    updateRule,
    deleteRule,
    reorderRules,
    toggleRule,
    testRule,
    applyRules,
    setBudget,
    listBudgets,
    deleteBudget,
    copyBudgets,
    budgetProgress,
    listGoals,
    createGoal,
    updateGoal,
    deleteGoal,
    listBills,
    createBill,
    updateBill,
    deleteBill,
    spendingByCategory,
    incomeByCategory,
    spendingByMerchant,
    cashFlow,
    netWorth,
    listRecurring,
    getInvestmentReport,
    getPriceConfig,
    setPriceConfig,
    refreshPrices,
    listAlerts,
    listAlertDismissals,
    dismissAlert,
    restoreAlert,
    getAlertPreferences,
    saveAlertPreferences,
    exportData,
    importData,
  };
}

function toTransactionDTO(
  t: typeof transactions.$inferSelect,
  splitCount = 0,
  tags: TagDTO[] = [],
  attachmentCount = 0,
  runningBalance?: number,
): TransactionDTO {
  return {
    id: t.id,
    accountId: t.accountId,
    postedDate: t.postedDate,
    amount: t.amount,
    description: t.description,
    categoryId: t.categoryId,
    isTransfer: t.isTransfer,
    needsReview: t.needsReview,
    balance: t.balance,
    runningBalance: runningBalance ?? null,
    externalId: t.externalId,
    notes: t.notes,
    merchant: t.merchant,
    source: t.source,
    splitCount,
    attachmentCount,
    tags,
  };
}
