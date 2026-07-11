import type {
  RuleMatcher,
  MonthlyCashFlow,
  NetWorthPoint,
  DedupStatus,
} from '@shiso/core';

/**
 * The IPC contract shared by the main process (implementation), the preload
 * bridge (typed forwarding), and the renderer (typed consumer). A single
 * generic channel ('shiso:invoke') dispatches by method name, so adding a
 * backend method only means extending this interface and API_METHODS.
 */

export interface AccountDTO {
  id: number;
  name: string;
  institution: string;
  type: string;
  currency: string;
  startingBalance: number;
  startingBalanceDate: string | null;
  adapterId: string | null;
  createdAt: string;
}

export interface CreateAccountInput {
  name: string;
  institution?: string;
  type?: string;
  currency?: string;
  startingBalance?: number;
  startingBalanceDate?: string | null;
  adapterId?: string | null;
}

export interface CategoryDTO {
  id: number;
  name: string;
  parentId: number | null;
  kind: 'income' | 'expense' | 'transfer';
}

export interface CreateCategoryInput {
  name: string;
  kind?: 'income' | 'expense' | 'transfer';
  parentId?: number | null;
}

export interface UpdateCategoryInput {
  name?: string;
  kind?: 'income' | 'expense' | 'transfer';
  parentId?: number | null;
}

export interface AdapterDTO {
  id: string;
  name: string;
  builtin: boolean;
  config: unknown;
}

export interface TransactionDTO {
  id: number;
  accountId: number;
  postedDate: string;
  amount: number;
  description: string;
  categoryId: number | null;
  isTransfer: boolean;
  needsReview: boolean;
  balance: number | null;
  externalId: string | null;
  notes: string;
}

export interface ImportRequest {
  accountId: number;
  adapterId: string;
  csvText: string;
  filename: string;
}

export interface ImportPreviewRow {
  status: DedupStatus;
  postedDate: string;
  amount: number;
  description: string;
  reason: string;
}

export interface ImportPreview {
  rows: ImportPreviewRow[];
  errors: { sourceLine: number; reason: string }[];
  counts: { new: number; duplicate: number; review: number };
}

export interface ImportResult {
  batchId: number | null;
  inserted: number;
  duplicates: number;
  review: number;
  errors: number;
}

export interface ImportBatchDTO {
  id: number;
  accountId: number;
  adapterId: string | null;
  filename: string;
  importedAt: string;
  rowCount: number;
}

/** A flagged (near-duplicate) transaction paired with the existing rows it
 * resembles (same account + date + amount), for side-by-side resolution. */
export interface ReviewItemDTO {
  transaction: TransactionDTO;
  matches: TransactionDTO[];
}

export interface TxnQuery {
  accountIds?: number[];
  from?: string;
  to?: string;
  /** Undefined = no category filter; null = only uncategorized; number = that category. */
  categoryId?: number | null;
  search?: string;
  needsReview?: boolean;
  limit?: number;
  offset?: number;
}

export interface TxnPage {
  rows: TransactionDTO[];
  total: number;
}

export interface AnalyticsFilter {
  accountIds?: number[];
  from?: string;
  to?: string;
}

export interface NamedCategoryTotal {
  categoryId: number | null;
  categoryName: string;
  total: number;
}

export interface RuleDTO {
  id: number;
  priority: number;
  matcher: RuleMatcher;
  categoryId: number;
  enabled: boolean;
}

export interface CreateRuleInput {
  matcher: RuleMatcher;
  categoryId: number;
  priority?: number;
}

export interface UpdateRuleInput {
  matcher?: RuleMatcher;
  categoryId?: number;
  enabled?: boolean;
  priority?: number;
}

export interface BudgetProgressDTO {
  categoryId: number;
  categoryName: string;
  budget: number;
  actual: number;
  remaining: number;
  over: boolean;
}

export interface BudgetDTO {
  categoryId: number;
  categoryName: string;
  month: string; // 'YYYY-MM'
  amount: number; // positive minor units
}

/**
 * A full-dataset snapshot for backup/portability. Each field is the raw rows of a
 * table (ids preserved so foreign keys line up on import). Typed as `unknown[]`
 * because it's a serialization blob — the backend casts to its insert types.
 */
export interface ExportBundle {
  version: number;
  exportedAt: string;
  accounts: unknown[];
  adapters: unknown[];
  categories: unknown[];
  importBatches: unknown[];
  transactions: unknown[];
  rules: unknown[];
  budgets: unknown[];
  tags: unknown[];
  transactionTags: unknown[];
}

export interface ShisoApi {
  // Accounts
  listAccounts(): Promise<AccountDTO[]>;
  createAccount(input: CreateAccountInput): Promise<AccountDTO>;
  updateAccount(id: number, patch: Partial<CreateAccountInput>): Promise<AccountDTO>;
  deleteAccount(id: number): Promise<void>;

  // Adapters
  listAdapters(): Promise<AdapterDTO[]>;
  saveAdapter(adapter: AdapterDTO): Promise<AdapterDTO>;
  /** Delete a user adapter. Rejects if the id belongs to a built-in. */
  deleteAdapter(id: string): Promise<void>;

  // Categories
  listCategories(): Promise<CategoryDTO[]>;
  createCategory(input: CreateCategoryInput): Promise<CategoryDTO>;
  updateCategory(id: number, patch: UpdateCategoryInput): Promise<CategoryDTO>;
  /** Delete a category, reassigning its transactions to its parent (or Uncategorized)
   * and promoting its children to that same parent. */
  deleteCategory(id: number): Promise<void>;

  // Import
  previewImport(req: ImportRequest): Promise<ImportPreview>;
  commitImport(req: ImportRequest): Promise<ImportResult>;
  undoImport(batchId: number): Promise<void>;
  /** Recent import batches for an account, most recent first. */
  listImportBatches(accountId: number): Promise<ImportBatchDTO[]>;

  // Transactions
  listTransactions(query: TxnQuery): Promise<TxnPage>;
  setTransactionCategory(id: number, categoryId: number | null, makeRule?: boolean): Promise<void>;
  setTransactionTransfer(id: number, isTransfer: boolean): Promise<void>;
  resolveReview(id: number, keep: boolean): Promise<void>;
  /** Flagged near-duplicates paired with the rows they resemble. */
  listReviewQueue(): Promise<ReviewItemDTO[]>;
  /** Number of transactions still awaiting review (for the nav badge). */
  reviewCount(): Promise<number>;
  /** Resolve a flagged row as a duplicate of `targetId`: enrich the kept row and
   * delete the flagged one. */
  mergeReview(reviewId: number, targetId: number): Promise<void>;

  // Rules
  listRules(): Promise<RuleDTO[]>;
  createRule(input: CreateRuleInput): Promise<RuleDTO>;
  updateRule(id: number, patch: UpdateRuleInput): Promise<RuleDTO>;
  deleteRule(id: number): Promise<void>;
  /** Reassign priorities so rules evaluate in the given id order (first = wins first). */
  reorderRules(orderedIds: number[]): Promise<void>;
  toggleRule(id: number, enabled: boolean): Promise<void>;
  /** Count how many existing transactions the given matcher would hit (dry run). */
  testRule(matcher: RuleMatcher): Promise<number>;
  applyRules(): Promise<number>;

  // Budgets
  setBudget(categoryId: number, month: string, amount: number): Promise<void>;
  listBudgets(month: string): Promise<BudgetDTO[]>;
  deleteBudget(categoryId: number, month: string): Promise<void>;
  /** Copy every target from one month into another (upsert); returns count copied. */
  copyBudgets(fromMonth: string, toMonth: string): Promise<number>;
  budgetProgress(month: string, filter?: AnalyticsFilter): Promise<BudgetProgressDTO[]>;

  // Analytics
  spendingByCategory(filter: AnalyticsFilter): Promise<NamedCategoryTotal[]>;
  cashFlow(filter: AnalyticsFilter): Promise<MonthlyCashFlow[]>;
  netWorth(filter: AnalyticsFilter): Promise<NetWorthPoint[]>;

  // Data management
  exportData(): Promise<ExportBundle>;
  /** Replace the entire dataset with a previously exported bundle. Destructive. */
  importData(bundle: ExportBundle): Promise<void>;
}

export const API_METHODS: (keyof ShisoApi)[] = [
  'listAccounts',
  'createAccount',
  'updateAccount',
  'deleteAccount',
  'listAdapters',
  'saveAdapter',
  'deleteAdapter',
  'listCategories',
  'createCategory',
  'updateCategory',
  'deleteCategory',
  'previewImport',
  'commitImport',
  'undoImport',
  'listImportBatches',
  'listTransactions',
  'setTransactionCategory',
  'setTransactionTransfer',
  'resolveReview',
  'listReviewQueue',
  'reviewCount',
  'mergeReview',
  'listRules',
  'createRule',
  'updateRule',
  'deleteRule',
  'reorderRules',
  'toggleRule',
  'testRule',
  'applyRules',
  'setBudget',
  'listBudgets',
  'deleteBudget',
  'copyBudgets',
  'budgetProgress',
  'spendingByCategory',
  'cashFlow',
  'netWorth',
  'exportData',
  'importData',
];

export const INVOKE_CHANNEL = 'shiso:invoke';
