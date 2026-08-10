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
export {
  nextDueDate,
  billStatus,
  type BillCadence,
  type BillSchedule,
  type BillStatus,
} from './bills.js';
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
  type AlertRewardElectionInput,
  type AlertRewardSelectionInput,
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
export { sampleCsv, inferAdapter, type CsvSample, type InferResult } from './adapters/infer.js';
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
// Card rewards / optimizer
export {
  assertValidRewardCatalog,
  BUILTIN_REWARD_CATALOG,
  diffRewardProductVersions,
  GOLDEN_REWARD_FIXTURES,
  buildRewardSelectionRequirements,
  findRewardCatalogReviewDue,
  evaluateRewardProduct,
  optimizeCatchAllPortfolio,
  optimizeCatchAllPortfolioTimeline,
  evaluateAcquisitionOffer,
  evaluateRewardAcquisitionOffer,
  optimizeAcquisitionGoals,
  optimizeRewardAcquisition,
  parseRewardProductVersion,
  parseRewardAcquisitionProfile,
  parseRewardAcquisitionOffer,
  parseRewardValuationProfile,
  rewardAcquisitionProfileSchema,
  rewardAcquisitionOfferSchema,
  rewardValuationProfileSchema,
  rewardProductVersionSchema,
  validateRewardCatalog,
  type PortfolioAllocation,
  type PortfolioEvaluation,
  type RewardCatalogIssue,
  type RewardCatalogIssueCode,
  type RewardCatalogIssueSeverity,
  type RewardCatalogProduct,
  type RewardCatalogReviewDue,
  type RewardCatalogReviewDueOptions,
  type RewardCatalogValidationOptions,
  type RewardCatalogChange,
  type RewardCatalogChangeKind,
  type RewardGoldenFixture,
  type ProductCost,
  type ProductCostCadence,
  type ProductCostKind,
  type ProductSource,
  type RewardCalculation,
  type RewardCalculationGranularity,
  type RewardCategoryElection,
  type RewardAcquisitionBonus,
  type RewardAcquisitionOffer,
  type RewardAcquisitionOfferStatus,
  type RewardAcquisitionProfile,
  type RewardAcquisitionApplicationStatus,
  type RewardAcquisitionOwnershipStatus,
  type RewardAcquisitionBonusStatus,
  type RewardAcquisitionQualification,
  type RewardAcquisitionCandidate,
  type RewardAcquisitionEvaluationContext,
  type RewardAcquisitionGoal,
  type RewardAcquisitionOfferEvaluation,
  type RewardAcquisitionOptimizationContext,
  type RewardAcquisitionOptimizationResult,
  type RewardAcquisitionSelection,
  type RewardActivationCadence,
  type RewardActivationWorkflow,
  type RewardCap,
  type RewardCapMetric,
  type RewardCapPeriod,
  type RewardCurrency,
  type RewardCurrencyKind,
  type RewardRedemptionKind,
  type RewardRedemptionOption,
  type RewardTransferBonus,
  type RewardTransferTerms,
  type RewardForfeiturePolicy,
  type RewardEvaluation,
  type RewardEvaluationContext,
  type RewardEvaluationPeriod,
  type RewardEvaluationStatus,
  type RewardFactValue,
  type RewardProductKind,
  type RewardProductTimeline,
  type RewardProductStatus,
  type RewardProductVersion,
  type RewardSelectionRequirement,
  type RewardSelectionStatus,
  type RewardRatio,
  type RewardRequirement,
  type RewardRule,
  type RewardRuleKind,
  type RewardRuleScope,
  type RewardRoundingMode,
  type RewardSegment,
  type RewardSpendEligibility,
  type RewardSpendItem,
  type RewardValuationProfile,
  type RewardValuationApplication,
  type RewardValuationSource,
  type RewardWarning,
  type RewardWarningCode,
  type RewardCapUsage,
  type RewardCategoryCandidate,
  type RewardCategoryDefinition,
  type RewardCategoryId,
  type RewardCategoryMapping,
  type RewardCategoryMappingInput,
  type RewardCategoryMappingSource,
} from './rewards/index.js';
export {
  REWARD_CATEGORIES,
  resolveRewardCategory,
  parseRewardCategoryElection,
  rewardCategoryElectionSchema,
} from './rewards/index.js';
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
