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

export interface TxnQuery {
  accountIds?: number[];
  from?: string;
  to?: string;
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

export interface BudgetProgressDTO {
  categoryId: number;
  categoryName: string;
  budget: number;
  actual: number;
  remaining: number;
  over: boolean;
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

  // Categories
  listCategories(): Promise<CategoryDTO[]>;

  // Import
  previewImport(req: ImportRequest): Promise<ImportPreview>;
  commitImport(req: ImportRequest): Promise<ImportResult>;
  undoImport(batchId: number): Promise<void>;

  // Transactions
  listTransactions(query: TxnQuery): Promise<TxnPage>;
  setTransactionCategory(id: number, categoryId: number | null, makeRule?: boolean): Promise<void>;
  setTransactionTransfer(id: number, isTransfer: boolean): Promise<void>;
  resolveReview(id: number, keep: boolean): Promise<void>;

  // Rules
  listRules(): Promise<RuleDTO[]>;
  createRule(input: CreateRuleInput): Promise<RuleDTO>;
  applyRules(): Promise<number>;

  // Budgets
  setBudget(categoryId: number, month: string, amount: number): Promise<void>;
  budgetProgress(month: string, filter?: AnalyticsFilter): Promise<BudgetProgressDTO[]>;

  // Analytics
  spendingByCategory(filter: AnalyticsFilter): Promise<NamedCategoryTotal[]>;
  cashFlow(filter: AnalyticsFilter): Promise<MonthlyCashFlow[]>;
  netWorth(filter: AnalyticsFilter): Promise<NetWorthPoint[]>;
}

export const API_METHODS: (keyof ShisoApi)[] = [
  'listAccounts',
  'createAccount',
  'updateAccount',
  'deleteAccount',
  'listAdapters',
  'saveAdapter',
  'listCategories',
  'previewImport',
  'commitImport',
  'undoImport',
  'listTransactions',
  'setTransactionCategory',
  'setTransactionTransfer',
  'resolveReview',
  'listRules',
  'createRule',
  'applyRules',
  'setBudget',
  'budgetProgress',
  'spendingByCategory',
  'cashFlow',
  'netWorth',
];

export const INVOKE_CHANNEL = 'shiso:invoke';
