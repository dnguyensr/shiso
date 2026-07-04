import { and, asc, desc, eq, gte, inArray, like, lte, sql } from 'drizzle-orm';
import {
  parseCsv,
  parseAdapterConfig,
  classifyTransactions,
  createDedupContext,
  categorize,
  spendingByCategory as calcSpending,
  cashFlowByMonth,
  netWorthOverTime,
  budgetProgress as calcBudgetProgress,
  type Rule,
  type AnalyticsTxn,
} from '@shiso/core';
import type { DB } from './db/client.js';
import {
  accounts,
  adapters,
  budgets,
  categories,
  importBatches,
  rules,
  transactions,
} from './db/schema.js';
import type {
  AccountDTO,
  AdapterDTO,
  AnalyticsFilter,
  BudgetProgressDTO,
  CategoryDTO,
  CreateAccountInput,
  CreateRuleInput,
  ImportPreview,
  ImportRequest,
  ImportResult,
  NamedCategoryTotal,
  RuleDTO,
  ShisoApi,
  TransactionDTO,
  TxnPage,
  TxnQuery,
} from '../shared/api.js';

/**
 * The concrete backend: implements the ShisoApi contract over the SQLite/Drizzle
 * database and the pure @shiso/core logic. Deliberately free of any Electron
 * imports so it can be exercised headlessly (see scripts/smoke.ts) and unit
 * tested. The IPC layer (./ipc.ts) is the only thing that knows about Electron.
 */
type AcctType = (typeof accounts.$inferSelect)['type'];

export function createBackend(db: DB): ShisoApi {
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

  const toAnalyticsTxns = (rows: (typeof transactions.$inferSelect)[]): AnalyticsTxn[] =>
    rows.map((t) => ({
      postedDate: t.postedDate,
      amount: t.amount,
      accountId: t.accountId,
      categoryId: t.categoryId,
      isTransfer: t.isTransfer,
    }));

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

  // ---- accounts ------------------------------------------------------------

  const listAccounts = async (): Promise<AccountDTO[]> =>
    db.select().from(accounts).orderBy(asc(accounts.name)).all();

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
      })
      .returning()
      .all();
    return row!;
  };

  const updateAccount = async (id: number, patch: Partial<CreateAccountInput>): Promise<AccountDTO> => {
    const [row] = db
      .update(accounts)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.institution !== undefined ? { institution: patch.institution } : {}),
        ...(patch.type !== undefined ? { type: patch.type as AcctType } : {}),
        ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
        ...(patch.startingBalance !== undefined ? { startingBalance: patch.startingBalance } : {}),
        ...(patch.startingBalanceDate !== undefined ? { startingBalanceDate: patch.startingBalanceDate } : {}),
        ...(patch.adapterId !== undefined ? { adapterId: patch.adapterId } : {}),
      })
      .where(eq(accounts.id, id))
      .returning()
      .all();
    return row!;
  };

  const deleteAccount = async (id: number): Promise<void> => {
    db.delete(accounts).where(eq(accounts.id, id)).run();
  };

  // ---- adapters ------------------------------------------------------------

  const listAdapters = async (): Promise<AdapterDTO[]> =>
    db.select().from(adapters).orderBy(asc(adapters.name)).all() as AdapterDTO[];

  const saveAdapter = async (adapter: AdapterDTO): Promise<AdapterDTO> => {
    const config = parseAdapterConfig(adapter.config); // validate before persisting
    db.insert(adapters)
      .values({ id: adapter.id, name: adapter.name, builtin: false, config })
      .onConflictDoUpdate({ target: adapters.id, set: { name: adapter.name, config } })
      .run();
    return { ...adapter, builtin: false, config };
  };

  // ---- categories ----------------------------------------------------------

  const listCategories = async (): Promise<CategoryDTO[]> =>
    db.select().from(categories).orderBy(asc(categories.name)).all() as CategoryDTO[];

  // ---- import --------------------------------------------------------------

  const resolveAdapterConfig = (adapterId: string) => {
    const [row] = db.select().from(adapters).where(eq(adapters.id, adapterId)).all();
    if (!row) throw new Error(`Unknown adapter: ${adapterId}`);
    return parseAdapterConfig(row.config);
  };

  const buildDedupContext = (accountId: number) => {
    const existing = db
      .select({
        externalId: transactions.externalId,
        contentHash: transactions.contentHash,
        postedDate: transactions.postedDate,
        amount: transactions.amount,
        normalizedDescription: transactions.normalizedDescription,
      })
      .from(transactions)
      .where(eq(transactions.accountId, accountId))
      .all();
    return createDedupContext({
      externalIds: existing.filter((e) => e.externalId).map((e) => e.externalId as string),
      contentHashes: existing.map((e) => e.contentHash),
      dateAmountPairs: existing.map((e) => ({
        date: e.postedDate,
        amount: e.amount,
        normalizedDescription: e.normalizedDescription,
      })),
    });
  };

  const previewImport = async (req: ImportRequest): Promise<ImportPreview> => {
    const config = resolveAdapterConfig(req.adapterId);
    const { transactions: parsed, errors } = parseCsv(req.csvText, config);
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
      counts,
    };
  };

  const commitImport = async (req: ImportRequest): Promise<ImportResult> => {
    const config = resolveAdapterConfig(req.adapterId);
    const { transactions: parsed, errors } = parseCsv(req.csvText, config);
    const decisions = classifyTransactions(parsed, buildDedupContext(req.accountId));
    const toInsert = decisions.filter((d) => d.status !== 'duplicate');

    if (toInsert.length === 0) {
      return { batchId: null, inserted: 0, duplicates: decisions.length, review: 0, errors: errors.length };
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
          rowCount: toInsert.length,
        })
        .returning({ id: importBatches.id })
        .all();
      const batchId = batch!.id;

      for (const d of toInsert) {
        const t = d.transaction;
        const categoryId = categorize(
          { normalizedDescription: t.normalizedDescription, amount: t.amount, accountId: req.accountId },
          activeRules,
        );
        const needsReview = d.status === 'review';
        db.insert(transactions)
          .values({
            accountId: req.accountId,
            postedDate: t.postedDate,
            amount: t.amount,
            description: t.description,
            normalizedDescription: t.normalizedDescription,
            balance: t.balance ?? null,
            externalId: t.externalId ?? null,
            contentHash: t.contentHash,
            categoryId,
            needsReview,
            importBatchId: batchId,
          })
          .onConflictDoNothing()
          .run();
        inserted++;
        if (needsReview) review++;
      }
      return batchId;
    });

    return { batchId, inserted, duplicates: decisions.length - toInsert.length, review, errors: errors.length };
  };

  const undoImport = async (batchId: number): Promise<void> => {
    db.transaction(() => {
      db.delete(transactions).where(eq(transactions.importBatchId, batchId)).run();
      db.delete(importBatches).where(eq(importBatches.id, batchId)).run();
    });
  };

  // ---- transactions --------------------------------------------------------

  const listTransactions = async (query: TxnQuery): Promise<TxnPage> => {
    const conds = [];
    if (query.accountIds?.length) conds.push(inArray(transactions.accountId, query.accountIds));
    if (query.from) conds.push(gte(transactions.postedDate, query.from));
    if (query.to) conds.push(lte(transactions.postedDate, query.to));
    if (query.categoryId !== undefined && query.categoryId !== null)
      conds.push(eq(transactions.categoryId, query.categoryId));
    if (query.needsReview) conds.push(eq(transactions.needsReview, true));
    if (query.search) conds.push(like(transactions.normalizedDescription, `%${query.search.toLowerCase()}%`));
    const where = conds.length ? and(...conds) : undefined;

    const total =
      db.select({ total: sql<number>`count(*)` }).from(transactions).where(where).get()?.total ?? 0;

    const rows = db
      .select()
      .from(transactions)
      .where(where)
      .orderBy(desc(transactions.postedDate), desc(transactions.id))
      .limit(query.limit ?? 100)
      .offset(query.offset ?? 0)
      .all();

    return { total, rows: rows.map(toTransactionDTO) };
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
        (db.select({ m: sql<number>`coalesce(max(priority), 0)` }).from(rules).all()[0]?.m ?? 0) + 10;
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

  const resolveReview = async (id: number, keep: boolean): Promise<void> => {
    if (keep) {
      db.update(transactions).set({ needsReview: false }).where(eq(transactions.id, id)).run();
    } else {
      db.delete(transactions).where(eq(transactions.id, id)).run();
    }
  };

  // ---- rules ---------------------------------------------------------------

  const listRules = async (): Promise<RuleDTO[]> =>
    db
      .select()
      .from(rules)
      .orderBy(asc(rules.priority))
      .all()
      .map((r) => ({
        id: r.id,
        priority: r.priority,
        matcher: r.matcher as RuleDTO['matcher'],
        categoryId: r.categoryId,
        enabled: r.enabled,
      }));

  const createRule = async (input: CreateRuleInput): Promise<RuleDTO> => {
    const priority =
      input.priority ??
      (db.select({ m: sql<number>`coalesce(max(priority), 0)` }).from(rules).all()[0]?.m ?? 0) + 10;
    const [row] = db
      .insert(rules)
      .values({ priority, matcher: input.matcher, categoryId: input.categoryId, enabled: true })
      .returning()
      .all();
    return {
      id: row!.id,
      priority: row!.priority,
      matcher: row!.matcher as RuleDTO['matcher'],
      categoryId: row!.categoryId,
      enabled: row!.enabled,
    };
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
          { normalizedDescription: t.normalizedDescription, amount: t.amount, accountId: t.accountId },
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

  const setBudget = async (categoryId: number, month: string, amount: number): Promise<void> => {
    db.insert(budgets)
      .values({ categoryId, month, amount })
      .onConflictDoUpdate({ target: [budgets.categoryId, budgets.month], set: { amount } })
      .run();
  };

  const budgetProgress = async (month: string, filter: AnalyticsFilter = {}): Promise<BudgetProgressDTO[]> => {
    const rows = analyticsRows({ ...filter });
    const budgetRows = db.select().from(budgets).where(eq(budgets.month, month)).all();
    const names = categoryNames();
    const progress = calcBudgetProgress(
      toAnalyticsTxns(rows),
      budgetRows.map((b) => ({ categoryId: b.categoryId, amount: b.amount })),
      month,
      { accountIds: filter.accountIds?.length ? new Set(filter.accountIds) : undefined },
    );
    return progress.map((p) => ({ ...p, categoryName: names.get(p.categoryId) ?? 'Unknown' }));
  };

  // ---- analytics -----------------------------------------------------------

  const spendingByCategory = async (filter: AnalyticsFilter): Promise<NamedCategoryTotal[]> => {
    const rows = analyticsRows(filter);
    const names = categoryNames();
    return calcSpending(toAnalyticsTxns(rows), {
      accountIds: filter.accountIds?.length ? new Set(filter.accountIds) : undefined,
    }).map((s) => ({
      categoryId: s.categoryId,
      categoryName: s.categoryId === null ? 'Uncategorized' : names.get(s.categoryId) ?? 'Unknown',
      total: s.total,
    }));
  };

  const cashFlow = async (filter: AnalyticsFilter) => {
    const rows = analyticsRows(filter);
    return cashFlowByMonth(toAnalyticsTxns(rows), {
      accountIds: filter.accountIds?.length ? new Set(filter.accountIds) : undefined,
    });
  };

  const netWorth = async (filter: AnalyticsFilter) => {
    const rows = analyticsRows(filter);
    const accts = db.select().from(accounts).all();
    const seeds = accts
      .filter((a) => !filter.accountIds?.length || filter.accountIds.includes(a.id))
      .map((a) => ({ accountId: a.id, startingBalance: a.startingBalance }));
    return netWorthOverTime(toAnalyticsTxns(rows), seeds);
  };

  return {
    listAccounts,
    createAccount,
    updateAccount,
    deleteAccount,
    listAdapters,
    saveAdapter,
    listCategories,
    previewImport,
    commitImport,
    undoImport,
    listTransactions,
    setTransactionCategory,
    setTransactionTransfer,
    resolveReview,
    listRules,
    createRule,
    applyRules,
    setBudget,
    budgetProgress,
    spendingByCategory,
    cashFlow,
    netWorth,
  };
}

function toTransactionDTO(t: typeof transactions.$inferSelect): TransactionDTO {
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
    externalId: t.externalId,
    notes: t.notes,
  };
}
