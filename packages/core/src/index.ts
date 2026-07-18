// Money
export {
  parseAmountToMinor,
  formatMinor,
  formatMoney,
  QUANTITY_SCALE,
  type Minor,
  type ParseAmountOptions,
} from './money.js';
// Dates
export { parseDate } from './dates.js';
export {
  resolveDateRange,
  monthBounds,
  currentMonth,
  shiftMonth,
  previousRange,
  DATE_RANGE_PRESETS,
  type DateRangePreset,
} from './dateRange.js';
// Hashing / normalization
export { fnv1a64, normalizeDescription, contentHash, saltedContentHash } from './hash.js';
// Merchant normalization
export { deriveMerchant } from './merchant.js';
// Recurring detection
export {
  detectRecurring,
  type RecurringTxn,
  type RecurringSeries,
  type Cadence,
} from './recurring.js';
// Goals
export { goalProgress, type GoalKind, type GoalSpec, type GoalProgress } from './goals.js';
// Bills
export { nextDueDate, billStatus, type BillCadence, type BillSchedule, type BillStatus } from './bills.js';
// Cost basis / investments
export {
  computeCostBasis,
  investmentIncome,
  type CostBasisMethod,
  type InvestmentTxn,
  type RealizedGain,
  type Holding,
  type CostBasisResult,
  type InvestmentIncome,
} from './costBasis.js';
// Alerts
export {
  buildAlerts,
  type Alert,
  type AlertKind,
  type AlertSeverity,
  type AlertInputs,
  type AlertOptions,
  type AlertBillInput,
  type AlertBudgetInput,
  type AlertGoalInput,
  type AlertAccountInput,
} from './alerts.js';
// Domain types
export type {
  ParsedTransaction,
  RowError,
  RowWarning,
  ParseResult,
  ParsedHolding,
  PositionsParseResult,
  CategoryKind,
} from './types.js';
// Adapters
export {
  adapterConfigSchema,
  amountStrategySchema,
  institutionAdapterSchema,
  parseAdapterConfig,
  type AdapterConfig,
  type AmountStrategy,
  type InstitutionAdapter,
} from './adapters/types.js';
export { BUILTIN_ADAPTERS } from './adapters/builtin.js';
export {
  positionsAdapterConfigSchema,
  positionsAdapterSchema,
  parsePositionsAdapterConfig,
  BUILTIN_POSITIONS_ADAPTERS,
  type PositionsAdapterConfig,
  type PositionsAdapter,
} from './adapters/positions.js';
export {
  resolveAction,
  NORMALIZED_ACTIONS,
  type NormalizedAction,
  type ActionMapRule,
} from './adapters/actions.js';
export {
  sampleCsv,
  inferAdapter,
  type CsvSample,
  type InferResult,
} from './adapters/infer.js';
// Importer
export { parseCsv } from './importer/parseCsv.js';
export { parsePositions } from './importer/parsePositions.js';
// Dedup
export {
  createDedupContext,
  classifyTransactions,
  type DedupContext,
  type DedupDecision,
  type DedupStatus,
} from './dedup/dedup.js';
// Rules engine
export {
  ruleMatcherSchema,
  categorize,
  suggestRuleFromDescription,
  type Rule,
  type RuleMatcher,
  type RuleInput,
} from './rules/engine.js';
// Analytics
export {
  monthOf,
  filterTxns,
  spendingByCategory,
  incomeByCategory,
  cashFlowByMonth,
  netWorthOverTime,
  budgetProgress,
  type AnalyticsTxn,
  type DateRange,
  type CategoryTotal,
  type MonthlyCashFlow,
  type NetWorthPoint,
  type NetWorthOptions,
  type AccountSeed,
  type BudgetTarget,
  type BudgetProgress,
} from './analytics/analytics.js';
// Categories
export { DEFAULT_CATEGORIES, type SeedCategory } from './categories.js';
export {
  wouldCreateCycle,
  orderCategoryTree,
  type CategoryNode,
  type CategoryTreeItem,
} from './categoryTree.js';
export {
  findCategoryConflict,
  editDistance,
  type NamedCategory,
  type CategoryConflict,
  type CategoryConflictType,
} from './categoryConflicts.js';
