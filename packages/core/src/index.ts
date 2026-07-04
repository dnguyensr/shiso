// Money
export { parseAmountToMinor, formatMinor, type Minor, type ParseAmountOptions } from './money.js';
// Dates
export { parseDate } from './dates.js';
// Hashing / normalization
export { fnv1a64, normalizeDescription, contentHash } from './hash.js';
// Domain types
export type { ParsedTransaction, RowError, ParseResult, CategoryKind } from './types.js';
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
// Importer
export { parseCsv } from './importer/parseCsv.js';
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
  cashFlowByMonth,
  netWorthOverTime,
  budgetProgress,
  type AnalyticsTxn,
  type DateRange,
  type CategoryTotal,
  type MonthlyCashFlow,
  type NetWorthPoint,
  type AccountSeed,
  type BudgetTarget,
  type BudgetProgress,
} from './analytics/analytics.js';
// Categories
export { DEFAULT_CATEGORIES, type SeedCategory } from './categories.js';
