import type {
  RuleMatcher,
  MonthlyCashFlow,
  NetWorthPoint,
  DedupStatus,
  RecurringSeries,
  BillCadence,
  Alert,
  CostBasisMethod,
  RealizedGain,
  InvestmentIncome,
  ParsedHolding,
  RowError,
  RewardProductVersion,
  RewardCapPeriod,
  RewardFactValue,
  RewardSpendEligibility,
  PortfolioEvaluation,
  RewardCategoryId,
  RewardCategoryMapping,
  RewardCategoryMappingInput,
  RewardCategoryElection,
  RewardSelectionRequirement,
  RewardRatio,
  RewardValuationApplication,
  RewardAcquisitionOffer,
  RewardAcquisitionApplicationStatus,
  RewardAcquisitionOwnershipStatus,
  RewardAcquisitionBonusStatus,
  RewardAcquisitionGoal,
  RewardAcquisitionOfferEvaluation,
  RewardAccountOffer,
  RewardAccountOfferEvaluation,
  RewardAccountOfferState,
  RewardAccountTermsRecord,
  RewardAccountTermsResolution,
  RewardRelationshipEvaluation,
  RewardRelationshipProfile,
  RewardRelationshipProgramVersion,
  RewardForeignTransactionDetails,
  RewardFxRateAssumption,
  RewardRenewalAnalysis,
  RewardRenewalEvidenceStatus,
  RewardRenewalFeeEvent,
  RewardRenewalScenarioKind,
  RewardReconciliationStatus,
  RewardStatementLine,
  RewardStatementPeriod,
  RewardStatementReconciliation,
  RewardStatementTotals,
  AlertDismissal,
  AlertPreferences,
  RewardProjectionInput,
  RewardProjectionResult,
  RewardProjectionItem,
  RewardProjectionWarning,
  AccountClass,
  LiquidityTier,
  BalanceSummary,
  BalancePoint,
  Reconciliation,
  ReconcileStatus,
} from '@shiso/core';

export type {
  RecurringSeries,
  BillCadence,
  AlertKind,
  AlertSeverity,
  CostBasisMethod,
} from '@shiso/core';

/** An actionable notice computed from bills/budgets/goals/balances. See core `buildAlerts`. */
export type AlertDTO = Alert;

export interface AlertDismissalDTO extends AlertDismissal {
  dismissedAt: string;
}

export type AlertPreferencesDTO = AlertPreferences;
export type RewardProjectionRequest = RewardProjectionInput;
export type RewardProjectionDTO = RewardProjectionResult;
export type RewardProjectionItemDTO = RewardProjectionItem;
export type RewardProjectionWarningDTO = RewardProjectionWarning;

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
  costBasisMethod: CostBasisMethod;
  createdAt: string;
  /** Current balance in signed minor units: the starting balance plus every
   * applicable transaction through `balanceAsOf`. For an investment account a
   * complete positions snapshot supersedes the ledger sum. */
  balance: number;
  /** ISO date the balance was computed as of (today). */
  balanceAsOf: string;
  /** Posted date of the newest transaction, or null when the account is empty. */
  lastTransactionDate: string | null;
  transactionCount: number;
  /** Liquidity tier — a stored override, else derived from `type`. Null means
   * the account is not cash and stays out of every cash total. */
  liquidityTier: LiquidityTier | null;
  /** Broad classification driving asset-vs-liability grouping. */
  accountClass: AccountClass;
}

/** Per-currency balance subtotals. Never a single cross-currency scalar — adding
 * yen to dollars needs an FX rate that an offline app does not have. */
export type BalanceSummaryDTO = BalanceSummary;

/** One day's closing balance for an account. */
export type BalancePointDTO = BalancePoint;

/** Where a balance assertion's authoritative number came from. */
export type BalanceAssertionSource = 'statement' | 'csv_balance_column' | 'manual';

/**
 * A dated record of what an account really held, and what the ledger thought at
 * the time. Append-only — a correction is a new row, never an edit.
 */
export interface BalanceAssertionDTO {
  id: number;
  accountId: number;
  asOfDate: string;
  /** What the authority says the balance was, signed minor units. */
  assertedBalance: number;
  /** What the ledger computed when the assertion was recorded. */
  computedBalance: number;
  source: BalanceAssertionSource;
  /** The adjustment transaction created to close the gap, if one was. */
  adjustmentTxnId: number | null;
  notes: string;
  createdAt: string;
  /** `assertedBalance - computedBalance`. */
  delta: number;
  status: ReconcileStatus;
}

export interface ReconcileAccountInput {
  accountId: number;
  asOfDate: string;
  /** What the account really held, signed minor units. */
  assertedBalance: number;
  /** Post a transaction to make the ledger agree. Defaults to false. */
  createAdjustment?: boolean;
  /** Override the category the adjustment lands in. */
  categoryId?: number;
  source?: BalanceAssertionSource;
  notes?: string;
}

export interface ReconcileResultDTO extends Reconciliation {
  assertion: BalanceAssertionDTO;
}

export interface CreateAccountInput {
  name: string;
  institution?: string;
  type?: string;
  currency?: string;
  startingBalance?: number;
  startingBalanceDate?: string | null;
  adapterId?: string | null;
  costBasisMethod?: CostBasisMethod;
}

export interface RewardProductDTO {
  id: string;
  issuer: string;
  slug: string;
  productKind: 'credit_card' | 'debit_card';
  origin: 'builtin' | 'user_custom';
  archived: boolean;
  versions: RewardProductVersion[];
}

/** Baseline catch-all fields used by the custom/legacy product editor. */
export interface CustomRewardProductVersionInput {
  displayName: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  status?: 'active' | 'discontinued' | 'invite_only' | 'unknown';
  baselineRateBps: number;
  annualFeeMinor?: number;
  capAmountMinor?: number;
  capPeriod?: Exclude<RewardCapPeriod, 'none'>;
  capAnchorDate?: string | null;
  acquisitionOffers?: RewardAcquisitionOffer[];
}

export interface CreateCustomRewardProductInput extends CustomRewardProductVersionInput {
  issuer: string;
  productKind?: 'credit_card' | 'debit_card';
}

export interface AccountProductLinkDTO {
  accountId: number;
  productId: string;
  variantId: string | null;
  pinnedVersionId: string | null;
  openedDate: string | null;
  label: string;
  product: RewardProductDTO | null;
}

export interface SetAccountProductLinkInput {
  productId: string;
  variantId?: string | null;
  pinnedVersionId?: string | null;
  openedDate?: string | null;
  label?: string;
}

export interface RewardSpendPreviewRequest {
  from: string;
  to: string;
  accountIds?: number[];
  eligibilityOverrides?: Record<string, RewardSpendEligibility>;
}

export type RewardCategoryOverrideScope = 'merchant' | 'description' | 'budget_category' | 'mcc';

export interface RewardCategoryOverrideDTO {
  id: number;
  scope: RewardCategoryOverrideScope;
  matchValue: string;
  rewardCategoryId: RewardCategoryId;
  confidenceBps: number;
  enabled: boolean;
  createdAt: string;
}

export interface SaveRewardCategoryOverrideInput {
  scope: RewardCategoryOverrideScope;
  matchValue: string;
  rewardCategoryId: RewardCategoryId;
  confidenceBps?: number;
  enabled?: boolean;
}

export type RewardCategoryMappingRequest = RewardCategoryMappingInput;
export type RewardCategoryMappingDTO = RewardCategoryMapping;

export interface RewardCategoryElectionDTO extends RewardCategoryElection {
  id: number;
  createdAt: string;
}

export type SaveRewardCategoryElectionInput = RewardCategoryElection;

/** Effective-dated user assumptions for valuing reward currencies/options. */
export interface RewardValuationProfileDTO {
  id: number;
  accountId: number;
  validFrom: string;
  validTo: string | null;
  facts: Record<string, RewardFactValue | undefined>;
  valuations: Record<string, RewardRatio>;
  allowedRedemptionOptionIds?: string[];
}

export interface SaveRewardValuationProfileInput {
  id?: number;
  accountId: number;
  validFrom: string;
  validTo?: string | null;
  facts?: Record<string, RewardFactValue | undefined>;
  valuations: Record<string, RewardRatio>;
  allowedRedemptionOptionIds?: string[];
}

export interface RewardAcquisitionProfileDTO {
  id: number;
  accountId: number | null;
  productId: string;
  offerId: string | null;
  applicationStatus: RewardAcquisitionApplicationStatus;
  ownershipStatus: RewardAcquisitionOwnershipStatus;
  applicationDate: string | null;
  decisionDate: string | null;
  accountOpenedDate: string | null;
  issuerFacts: Record<string, RewardFactValue | undefined>;
  bonusStatus: RewardAcquisitionBonusStatus;
  bonusReceivedDate: string | null;
  hardInquiryAccepted: boolean | null;
  notes: string;
  updatedAt: string;
  product: RewardProductDTO | null;
}

export interface SaveRewardAcquisitionProfileInput {
  id?: number;
  accountId?: number | null;
  productId: string;
  offerId?: string | null;
  applicationStatus?: RewardAcquisitionApplicationStatus;
  ownershipStatus?: RewardAcquisitionOwnershipStatus;
  applicationDate?: string | null;
  decisionDate?: string | null;
  accountOpenedDate?: string | null;
  issuerFacts?: Record<string, RewardFactValue | undefined>;
  bonusStatus?: RewardAcquisitionBonusStatus;
  bonusReceivedDate?: string | null;
  hardInquiryAccepted?: boolean | null;
  notes?: string;
}

export interface RewardRelationshipProfileDTO {
  id: number;
  profile: RewardRelationshipProfile;
  updatedAt: string;
}

export interface SaveRewardRelationshipProfileInput {
  id?: number;
  profile: RewardRelationshipProfile;
}

export type RewardAccountTermsRecordDTO = RewardAccountTermsRecord;
export type CreateRewardAccountTermsRecordInput = RewardAccountTermsRecord;

export interface RewardAccountOfferDTO {
  offer: RewardAccountOffer;
  state: RewardAccountOfferState | null;
  createdAt: string;
  updatedAt: string | null;
}

export type CreateRewardAccountOfferInput = RewardAccountOffer;
export type SaveRewardAccountOfferStateInput = RewardAccountOfferState;

export interface RewardForeignSpendEvidenceDTO {
  id: number;
  transactionId: number;
  details: RewardForeignTransactionDetails;
  notes: string;
  updatedAt: string;
}

export interface SaveRewardForeignSpendEvidenceInput {
  transactionId: number;
  details: RewardForeignTransactionDetails;
  notes?: string;
}

export interface RewardFxRateAssumptionDTO {
  recordId: number;
  assumption: RewardFxRateAssumption;
  updatedAt: string;
}

export interface RewardStatementImportDTO {
  id: number;
  importKey: string;
  issuer: string;
  accountId: number;
  productId: string | null;
  productVersionId: string | null;
  sourceName: string;
  importedAt: string;
  rawRows: unknown[];
  rowCount: number;
  periods: RewardStatementPeriodDTO[];
  lines: RewardStatementLineDTO[];
}

export interface RewardStatementPeriodDTO {
  id: number;
  importId: number;
  periodKey: string;
  issuer: string;
  accountId: number;
  productId: string | null;
  productVersionId: string | null;
  periodFrom: string;
  periodTo: string;
  statementDate: string;
  currency: string;
  status: RewardStatementPeriod['status'];
  totals: RewardStatementTotals | null;
  notes: string;
}

export interface RewardStatementLineDTO {
  id: number;
  importId: number;
  periodId: number;
  lineId: string;
  sourceRowHash: string;
  postedDate: string;
  kind: RewardStatementLine['kind'];
  rewardCurrencyId: string | null;
  units: RewardStatementLine['units'] | null;
  valueMinor: number | null;
  description: string;
  mappingStatus: RewardStatementLine['mappingStatus'];
  raw: unknown;
}

export interface ImportRewardStatementInput {
  /** Stable issuer/account/file fingerprint. Re-importing it is a no-op. */
  importKey: string;
  issuer: string;
  accountId: number;
  productId?: string;
  productVersionId?: string;
  sourceName?: string;
  rawRows: unknown[];
  periods: RewardStatementPeriod[];
  lines: RewardStatementLine[];
}

export interface RewardStatementReconciliationDTO {
  id: number;
  periodId: number;
  optimizerRunId: number | null;
  status: RewardReconciliationStatus;
  result: RewardStatementReconciliation;
  createdAt: string;
}

export interface RewardRenewalFactsInput {
  anniversaryDate: string;
  nextFeeDate?: string;
  nextFeeMinor?: number;
  retentionCreditStatus: RewardRenewalEvidenceStatus;
  retentionCreditMinor?: number;
  retentionCreditDate?: string;
  forfeitureStatus: RewardRenewalEvidenceStatus;
  forfeitureMinor?: number;
  forfeitureDate?: string;
  notes?: string;
}

export interface RewardRenewalScenarioInput {
  id: string;
  kind: RewardRenewalScenarioKind;
  label: string;
  productId?: string;
  productVersionId?: string;
  /** Captured product terms make a saved renewal run replayable after catalog updates. */
  productSnapshot?: RewardProductVersion;
  switchDate?: string;
  feeStatus: RewardRenewalEvidenceStatus;
  feeEvents?: RewardRenewalFeeEvent[];
  creditStatus: RewardRenewalEvidenceStatus;
  creditMinor?: number;
  creditDate?: string;
  forfeitureStatus: RewardRenewalEvidenceStatus;
  forfeitureMinor?: number;
  forfeitureDate?: string;
  provenance: 'issuer_document' | 'user_supplied';
  notes?: string;
}

export interface RewardRenewalRunInput {
  accountId: number;
  horizonFrom: string;
  horizonTo: string;
  termsAsOf: string;
  facts: RewardRenewalFactsInput;
  scenarios: RewardRenewalScenarioInput[];
  categoryElections?: RewardCategoryElection[];
  valuationProfileIds?: number[];
  valuationProfilesSnapshot?: RewardValuationProfileDTO[];
  relationshipProfileIds?: number[];
  relationshipProfilesSnapshot?: RewardRelationshipProfileDTO[];
  relationshipProgramVersionsSnapshot?: RewardRelationshipProgramVersion[];
  foreignSpendEvidenceSnapshot?: RewardForeignSpendEvidenceDTO[];
  fxRateAssumptionsSnapshot?: RewardFxRateAssumption[];
  spendSnapshot?: RewardSpendPreviewItemDTO[];
  label?: string;
}

export interface RewardRenewalPlanDTO {
  id: number;
  accountId: number;
  input: RewardRenewalRunInput;
  result: RewardRenewalAnalysis;
  label: string;
  archived: boolean;
  createdAt: string;
}

export interface UpdateRewardRenewalPlanInput {
  label?: string;
  archived?: boolean;
}

export interface ReconcileRewardStatementInput {
  periodId: number;
  optimizerRunId?: number;
  /** Optional exact unit estimate when the saved run does not expose units. */
  estimatedUnits?: RewardStatementLine['units'];
  /** Overrides the run's modeled value when an explicit statement valuation is supplied. */
  estimatedValueMinor?: number;
  valueKnown?: boolean;
}

export interface SaveRewardFxRateAssumptionInput {
  assumption: RewardFxRateAssumption;
}

export interface RewardSpendPreviewItemDTO {
  id: string;
  accountId: number;
  date: string;
  description: string;
  amountMinor: number;
  currency: string;
  eligibility: RewardSpendEligibility;
  reason: string | null;
  rewardCategory?: RewardCategoryMappingDTO;
  foreignTransaction?: RewardForeignTransactionDetails;
}

export interface RewardSpendPreviewDTO {
  from: string;
  to: string;
  items: RewardSpendPreviewItemDTO[];
  totalEligibleMinor: number;
  excludedMinor: number;
  ambiguousMinor: number;
}

export interface RewardOptimizerRunInput {
  goal: 'current_cards' | 'one_other_card' | 'acquisition';
  observationFrom: string;
  observationTo: string;
  projectionFrom: string;
  projectionTo: string;
  termsAsOf: string;
  accountIds: number[];
  candidateProductIds?: string[];
  includeCosts?: boolean;
  costTreatment?: 'full' | 'prorated';
  /** `prospective` evaluates only the explicit future-spend snapshot below. */
  spendMode?: 'historical' | 'prospective';
  /** Immutable dated scenario items returned by previewRewardProjection. */
  projectionSnapshot?: RewardProjectionItemDTO[];
  projectionWarningsSnapshot?: RewardProjectionWarningDTO[];
  factsByProduct?: Record<string, Record<string, boolean | string | number | undefined>>;
  eligibilityOverrides?: Record<string, RewardSpendEligibility>;
  categoryElections?: RewardCategoryElection[];
  /** Optional persisted effective-dated valuation profile IDs to apply. */
  valuationProfileIds?: number[];
  /** Acquisition candidates use the same product IDs plus one offer per product. */
  acquisitionGoal?: RewardAcquisitionGoal;
  acquisitionOfferIds?: Record<string, string>;
  acquisitionProfileIds?: number[];
  acquisitionProfilesSnapshot?: RewardAcquisitionProfileDTO[];
  acquisitionApplicationDate?: string;
  acquisitionMaxNewCards?: number;
  acquisitionMinimumMeaningfulGainMinor?: number;
  /** Apply the selected relationship scenario only when the user explicitly maintains it. */
  maintainRelationship?: boolean;
  relationshipProfileIds?: number[];
  relationshipProfilesSnapshot?: RewardRelationshipProfileDTO[];
  relationshipProgramVersionsSnapshot?: RewardRelationshipProgramVersion[];
  accountTermsSnapshot?: RewardAccountTermsRecordDTO[];
  accountOfferIds?: string[];
  accountOffersSnapshot?: RewardAccountOfferDTO[];
  /** Exact foreign-spend evidence captured for an immutable run. */
  foreignSpendEvidenceSnapshot?: RewardForeignSpendEvidenceDTO[];
  /** Exact local FX assumptions captured for an immutable run. */
  fxRateAssumptionsSnapshot?: RewardFxRateAssumption[];
  label?: string;
}

export interface RewardRelationshipRunResult {
  engineVersion: string;
  maintained: boolean;
  profiles: RewardRelationshipProfileDTO[];
  programVersions: RewardRelationshipProgramVersion[];
  evaluations: RewardRelationshipEvaluation[];
}

export interface RewardAccountProgramsRunResult {
  terms: RewardAccountTermsRecordDTO[];
  termResolutions: RewardAccountTermsResolution[];
  offers: RewardAccountOfferDTO[];
  offerEvaluations: RewardAccountOfferEvaluation[];
}

export interface RewardForeignRunResult {
  evidence: RewardForeignSpendEvidenceDTO[];
  fxRates: RewardFxRateAssumption[];
}

export interface RewardAcquisitionRunSelection {
  productId: string;
  productVersionId: string;
  offerId: string;
  evaluation: RewardAcquisitionOfferEvaluation;
  allocatedSpendItemIds: string[];
}

export interface RewardAcquisitionRunResult {
  goal: RewardAcquisitionGoal;
  selected: RewardAcquisitionRunSelection[];
  firstYearValueMinor: number;
  ongoingValueMinor: number;
  baselineFirstYearValueMinor: number;
  baselineOngoingValueMinor: number;
  firstYearGainMinor: number;
  ongoingGainMinor: number;
  totalAnnualFeesMinor: number;
  candidateProductIds: string[];
  candidateOfferIds: Record<string, string>;
  profiles: RewardAcquisitionProfileDTO[];
  warnings: RewardAcquisitionOfferEvaluation['warnings'];
}

export interface RewardOptimizerRunResult {
  preview: RewardSpendPreviewDTO;
  products: RewardProductDTO[];
  /** Product-scoped prerequisite answers captured with the immutable run snapshot. */
  factsByProduct?: Record<string, Record<string, RewardFactValue | undefined>>;
  /** Product-version IDs that were active for at least one evaluated spend line. */
  evaluatedVersionIds?: string[];
  portfolio: PortfolioEvaluation;
  /** For one-other-card runs, the optimized current-card baseline used for comparison. */
  baselinePortfolio?: PortfolioEvaluation;
  /** Candidate net value minus the current-card baseline net value. */
  incrementalNetRewardMinor?: number;
  /** Activation state for selectable-category rules in the immutable run snapshot. */
  selectionRequirements?: RewardSelectionRequirement[];
  /** Persisted valuation profiles copied into this immutable run snapshot. */
  valuationProfiles?: RewardValuationProfileDTO[];
  /** Selected-value evaluations under the conservative cash-floor assumptions. */
  cashFloorPortfolio?: PortfolioEvaluation;
  /** Current-card baseline evaluated under the conservative cash-floor assumptions. */
  cashFloorBaselinePortfolio?: PortfolioEvaluation;
  /** Valuation records used by each selected product evaluation. */
  valuationApplications?: RewardValuationApplication[];
  /** Acquisition economics and eligibility facts captured with this run. */
  acquisition?: RewardAcquisitionRunResult;
  /** Exact private evidence and immutable program terms used by this saved run. */
  relationship?: RewardRelationshipRunResult;
  /** Exact account overrides and owned-account offer state used by this saved run. */
  accountPrograms?: RewardAccountProgramsRunResult;
  /** Exact foreign transaction evidence and local FX assumptions used by this run. */
  foreign?: RewardForeignRunResult;
  /** Exact prospective source expansion used by this run, when applicable. */
  projection?: RewardProjectionDTO;
  /** Sensitivity range when projected items have uncertain eligibility. */
  projectionSensitivity?: RewardProjectionSensitivity;
}

export interface RewardProjectionSensitivity {
  uncertainItemCount: number;
  uncertainAmountMinor: number;
  inclusiveNetRewardMinor: number;
  eligibleOnlyNetRewardMinor: number;
  explanation: string;
}

export interface RewardOptimizerRunDTO {
  id: number;
  goal: RewardOptimizerRunInput['goal'];
  observationFrom: string;
  observationTo: string;
  projectionFrom: string;
  projectionTo: string;
  termsAsOf: string;
  engineVersion: string;
  catalogHash: string;
  label: string;
  archived: boolean;
  createdAt: string;
  result: RewardOptimizerRunResult;
}

export interface UpdateRewardOptimizerRunInput {
  label?: string;
  archived?: boolean;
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

export interface PositionsImportRequest {
  accountId: number;
  adapterId: string;
  csvText: string;
  filename: string;
  /** Statement date in ISO YYYY-MM-DD form. */
  effectiveDate: string;
}

export interface PositionsImportPreview {
  holdings: ParsedHolding[];
  errors: RowError[];
  skipped: number;
  cashValue: number | null;
  accountTotal: number | null;
  completeness: 'complete' | 'securities_only';
  /** The most recent prior import of this exact file, if any. */
  fileMatch: ImportFileMatch | null;
}

export interface PositionsImportResult {
  snapshotId: number;
  inserted: number;
  /**
   * True when this exact file was already saved for this account: nothing was
   * written and `snapshotId` points at the existing snapshot. Unlike
   * transactions, snapshots have no row-level dedup to fall back on.
   */
  duplicate: boolean;
}

export interface HoldingSnapshotDTO {
  id: number;
  accountId: number;
  accountName: string;
  adapterId: string;
  filename: string;
  contentHash: string;
  effectiveDate: string;
  importedAt: string;
  cashValue: number | null;
  accountTotal: number | null;
  completeness: 'complete' | 'securities_only';
  holdingCount: number;
}

export interface SnapshotHoldingDTO {
  id: number;
  snapshotId: number;
  securityId: number;
  symbol: string;
  name: string;
  quantity: number;
  price: number | null;
  marketValue: number | null;
  costBasisTotal: number | null;
}

export interface TagDTO {
  id: number;
  name: string;
}

/** A tag plus how many transactions carry it (for the Tags management view). */
export interface TagWithCount extends TagDTO {
  count: number;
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
  /** The institution's own running balance from the CSV, when the adapter mapped it. */
  balance: number | null;
  /** Balance after this row, computed from the ledger. Populated only when the
   * query is scoped to a single account with no row-excluding filter — see
   * `TxnPage.registerScoped`. */
  runningBalance: number | null;
  externalId: string | null;
  notes: string;
  /** Cleaned display name derived from the description (grouped in the Merchants view). */
  merchant: string;
  /** 'manual' rows were hand-entered; 'import' rows came from a CSV batch. */
  source: 'import' | 'manual';
  /** Number of split lines overlaying this transaction; 0 = a plain single-category row. */
  splitCount: number;
  /** Number of files (receipts/invoices) attached to this transaction. */
  attachmentCount: number;
  /** Tags attached to this transaction. */
  tags: TagDTO[];
}

/** Metadata for one attached file (never carries the bytes — use `readAttachment`). */
export interface AttachmentDTO {
  id: number;
  transactionId: number;
  filename: string;
  mimeType: string;
  size: number; // original bytes
  createdAt: string;
}

/** An attachment's metadata plus its base64-encoded contents, for preview/download. */
export interface AttachmentData extends AttachmentDTO {
  data: string; // base64
}

/** A file to attach to a transaction; `data` is the base64-encoded contents. */
export interface AddAttachmentInput {
  filename: string;
  mimeType?: string;
  data: string; // base64
}

/** A split line reallocating part of a transaction's amount to a category. */
export interface SplitDTO {
  id: number;
  transactionId: number;
  categoryId: number | null;
  amount: number; // signed minor units
  notes: string;
}

/** One line to write when (re)splitting a transaction. */
export interface SplitInput {
  categoryId: number | null;
  amount: number; // signed minor units; lines must sum to the transaction amount
  notes?: string;
}

/** Fields for a hand-entered transaction. Omitting `categoryId` auto-applies rules
 * (as import does); passing `null` forces uncategorized. */
export interface CreateTxnInput {
  accountId: number;
  postedDate: string;
  amount: number;
  description: string;
  categoryId?: number | null;
  isTransfer?: boolean;
  notes?: string;
  /** Override the auto-derived merchant; omit/empty to derive from the description. */
  merchant?: string;
}

/** Partial edit of any transaction. Only present keys change. Editing the date,
 * amount, or description re-salts the content hash (the row then opts out of dedup). */
export interface UpdateTxnInput {
  accountId?: number;
  postedDate?: string;
  amount?: number;
  description?: string;
  categoryId?: number | null;
  isTransfer?: boolean;
  notes?: string;
  /** Set the merchant explicitly; empty re-derives from the (new) description. */
  merchant?: string;
}

/** The fields a bulk edit can set across many transactions at once. */
export interface BulkTxnPatch {
  categoryId?: number | null;
  isTransfer?: boolean;
}

/** A goal plus its computed progress (from the linked accounts' current balance). */
export interface GoalDTO {
  id: number;
  name: string;
  /** 'savings' climbs to a higher balance; 'debt' climbs from a negative baseline toward 0. */
  kind: 'savings' | 'debt';
  /** Linked account ids (ids whose account was deleted are dropped on read). */
  accountIds: number[];
  targetAmount: number; // balance to reach (signed minor units)
  targetDate: string | null;
  baselineAmount: number; // combined balance when the goal started
  baselineDate: string;
  notes: string;
  archived: boolean;
  createdAt: string;
  // Computed by the backend on every read:
  currentAmount: number;
  progress: number; // 0..1
  amountRemaining: number;
  complete: boolean;
  monthlyNeeded: number | null; // pace required to hit targetDate
  projectedDate: string | null; // extrapolated finish at the historical pace
  onTrack: boolean | null;
}

/** Baseline amount/date default to the linked accounts' current balance today. */
export interface CreateGoalInput {
  name: string;
  kind?: 'savings' | 'debt';
  accountIds: number[];
  targetAmount: number;
  targetDate?: string | null;
  notes?: string;
}

export interface UpdateGoalInput {
  name?: string;
  kind?: 'savings' | 'debt';
  accountIds?: number[];
  targetAmount?: number;
  targetDate?: string | null;
  baselineAmount?: number;
  baselineDate?: string;
  notes?: string;
  archived?: boolean;
}

/** A bill plus its computed schedule/payment status. */
export interface BillDTO {
  id: number;
  name: string;
  /** Auto-match key: transactions with this merchant count as payments. Empty = no auto-matching. */
  merchant: string;
  /** Expected charge, positive minor units. Informational — matching is by merchant. */
  amount: number;
  cadence: BillCadence;
  /** The first (or only) due date; occurrences step from here. */
  anchorDate: string;
  autopay: boolean;
  notes: string;
  archived: boolean;
  createdAt: string;
  // Computed by the backend on every read:
  dueDate: string;
  /** Whether the current due date is covered; null when no merchant is set (can't auto-match). */
  paid: boolean | null;
  paidDate: string | null;
  overdue: boolean;
}

export interface CreateBillInput {
  name: string;
  merchant?: string;
  amount?: number;
  cadence?: BillCadence;
  anchorDate: string;
  autopay?: boolean;
  notes?: string;
}

export interface UpdateBillInput {
  name?: string;
  merchant?: string;
  amount?: number;
  cadence?: BillCadence;
  anchorDate?: string;
  autopay?: boolean;
  notes?: string;
  archived?: boolean;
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

/**
 * An earlier import whose file *contents* match the one being previewed, found
 * by content hash rather than filename. Row-level dedup already makes a
 * same-account re-import a no-op, so the value here is naming it ("you already
 * imported this on Aug 14 as activity.csv") and — the case dedup cannot see —
 * catching a file about to land on the wrong account.
 */
export interface ImportFileMatch {
  accountId: number;
  accountName: string;
  filename: string;
  importedAt: string;
  /** False when the earlier import landed on a *different* account. */
  sameAccount: boolean;
}

export interface ImportPreview {
  rows: ImportPreviewRow[];
  errors: { sourceLine: number; reason: string }[];
  warnings: { sourceLine: number; reason: string }[];
  counts: { new: number; duplicate: number; review: number };
  /** The most recent prior import of this exact file, if any. */
  fileMatch: ImportFileMatch | null;
}

export interface ImportResult {
  batchId: number | null;
  inserted: number;
  duplicates: number;
  review: number;
  errors: number;
  warnings: number;
  /** Set when the file carried the institution's own balance column: what it
   * said the balance was, and whether the ledger agrees. Null when the file had
   * no balance column, the newest date was ambiguous, or the same evidence was
   * already recorded. */
  balanceCheck?: BalanceAssertionDTO | null;
}

export interface ImportBatchDTO {
  id: number;
  accountId: number;
  adapterId: string | null;
  filename: string;
  contentHash: string;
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
  /** Only transactions carrying this tag. */
  tagId?: number;
  /** Only transactions with this exact merchant (for Merchants drill-down). */
  merchant?: string;
  search?: string;
  needsReview?: boolean;
  limit?: number;
  offset?: number;
}

export interface TxnPage {
  rows: TransactionDTO[];
  total: number;
  /** True when the query was narrow enough for `runningBalance` to be meaningful
   * (one account, no row-excluding filter), so the UI can show the register
   * column. */
  registerScoped: boolean;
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

export interface MerchantTotal {
  merchant: string;
  total: number; // positive minor units of spending
  count: number; // number of transactions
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
  baseBudget: number; // this month's own target
  carryIn: number; // rolled-over balance (0 when not a rollover budget)
  budget: number; // effective target = baseBudget + carryIn
  actual: number; // subtree total for a group (parent) budget
  remaining: number;
  over: boolean;
  rollover: boolean;
}

export interface BudgetDTO {
  categoryId: number;
  categoryName: string;
  month: string; // 'YYYY-MM'
  amount: number; // positive minor units
  rollover: boolean;
}

/**
 * A full-dataset snapshot for backup/portability. Each field is the raw rows of a
 * table (ids preserved so foreign keys line up on import). Typed as `unknown[]`
 * because it's a serialization blob — the backend casts to its insert types.
 */
/** A current open position with cost basis, enriched with the security name and
 * (when BYOK live prices are on and a mark exists) current market value. */
export interface HoldingDTO {
  symbol: string;
  name: string;
  /** Open quantity in micro-shares (QUANTITY_SCALE). */
  quantity: number;
  /** Total remaining cost basis in minor units. */
  basis: number;
  /** Latest per-share mark in minor units, or null when no price has been fetched. */
  lastPrice: number | null;
  /** ISO timestamp of the latest mark, or null. */
  lastPriceAt: string | null;
  /** Market value (lastPrice × shares) in minor units, or null with no mark. */
  marketValue: number | null;
  /** Unrealized gain/loss (marketValue − basis) in minor units, or null. */
  unrealized: number | null;
  /** True when the price provider could not resolve this symbol. */
  unresolved: boolean;
  /** Which source supplied the quantity/value shown for this holding. */
  valuationSource: 'live' | 'snapshot' | 'ledger' | 'none' | 'mixed';
  /** Effective date of the authoritative positions snapshot, when used. */
  snapshotDate: string | null;
}

/** BYOK market-data configuration (device-local; never in an export bundle). */
export interface PriceConfigDTO {
  enabled: boolean;
  provider: string;
  apiKey: string;
}

/** Outcome of an on-demand price refresh. */
export interface PriceRefreshResult {
  updated: number;
  /** Symbols the provider could not resolve. */
  unresolved: string[];
  /** Latest quote timestamp across the batch, or null when nothing updated. */
  asOf: string | null;
}

/** Realized gains + holdings + income for an account (or all), at a cost-basis method. */
export interface InvestmentReportDTO {
  method: CostBasisMethod;
  holdings: HoldingDTO[];
  /** Per-disposal realized gains, newest sale first. */
  realized: RealizedGain[];
  income: InvestmentIncome;
  /** Notes about rows the engine could not fully account for (oversell, splits). */
  warnings: string[];
  /** Full account value when it can be established without guessing. */
  accountValue: number | null;
  accountValueSource: 'snapshot_total' | 'snapshot_components' | 'ledger' | 'mixed';
}

export interface ExportBundle {
  version: number;
  exportedAt: string;
  balanceAssertions: unknown[];
  accounts: unknown[];
  adapters: unknown[];
  categories: unknown[];
  securities: unknown[];
  investmentTransactions: unknown[];
  holdingSnapshots: unknown[];
  holdingSnapshotItems: unknown[];
  importBatches: unknown[];
  transactions: unknown[];
  transactionImportIdentities: unknown[];
  transactionSplits: unknown[];
  rules: unknown[];
  budgets: unknown[];
  goals: unknown[];
  bills: unknown[];
  tags: unknown[];
  transactionTags: unknown[];
  attachments: unknown[];
  paymentProducts?: unknown[];
  paymentProductVersions?: unknown[];
  rewardCurrencies?: unknown[];
  rewardCaps?: unknown[];
  rewardRules?: unknown[];
  productCosts?: unknown[];
  catalogSources?: unknown[];
  productVersionSources?: unknown[];
  accountProductLinks?: unknown[];
  accountRewardProfiles?: unknown[];
  accountAcquisitionProfiles?: unknown[];
  rewardRelationshipProfiles?: unknown[];
  rewardRelationshipProgramVersions?: unknown[];
  rewardRelationshipProfileAccounts?: unknown[];
  rewardRelationshipBalanceSamples?: unknown[];
  rewardAccountTermsRecords?: unknown[];
  rewardAccountOffers?: unknown[];
  rewardAccountOfferStates?: unknown[];
  rewardForeignTransactionEvidence?: unknown[];
  rewardFxRateAssumptions?: unknown[];
  rewardStatementImports?: unknown[];
  rewardStatementPeriods?: unknown[];
  rewardStatementLines?: unknown[];
  rewardStatementReconciliations?: unknown[];
  rewardRenewalPlans?: unknown[];
  alertDismissals?: unknown[];
  optimizerRuns?: unknown[];
  rewardCategoryOverrides?: unknown[];
  rewardCategoryElections?: unknown[];
}

export interface ShisoApi {
  // Accounts
  listAccounts(): Promise<AccountDTO[]>;
  createAccount(input: CreateAccountInput): Promise<AccountDTO>;
  updateAccount(id: number, patch: Partial<CreateAccountInput>): Promise<AccountDTO>;
  deleteAccount(id: number): Promise<void>;
  /** Class and liquidity subtotals for every account, bucketed by currency. */
  balanceSummary(): Promise<BalanceSummaryDTO>;
  /** Daily closing balances for one account, carried through inactive days. */
  accountBalanceHistory(
    accountId: number,
    range?: { from?: string; to?: string },
  ): Promise<BalancePointDTO[]>;
  /** Record what an account really held on a date, optionally posting an
   * adjustment so the ledger agrees. */
  reconcileAccount(input: ReconcileAccountInput): Promise<ReconcileResultDTO>;
  /** Assertion history for an account, newest first. */
  listBalanceAssertions(accountId: number): Promise<BalanceAssertionDTO[]>;

  // Credit-card rewards optimizer
  /** List the versioned reward catalog, optionally filtered by issuer/name/slug. */
  listRewardProducts(search?: string): Promise<RewardProductDTO[]>;
  /** Create a user-owned baseline product for a discontinued or legacy card. */
  createCustomRewardProduct(input: CreateCustomRewardProductInput): Promise<RewardProductDTO>;
  /** Append immutable terms to a user-owned product. */
  createCustomRewardProductVersion(
    productId: string,
    input: CustomRewardProductVersionInput,
  ): Promise<RewardProductDTO>;
  /** Read the product mapped to a ledger account, if any. */
  getAccountProductLink(accountId: number): Promise<AccountProductLinkDTO | null>;
  /** Map a credit-card account to a catalog product/version. */
  setAccountProductLink(
    accountId: number,
    input: SetAccountProductLinkInput,
  ): Promise<AccountProductLinkDTO>;
  deleteAccountProductLink(accountId: number): Promise<void>;
  /** Classify ledger purchases for a baseline rewards run without persisting a run. */
  previewRewardSpend(request: RewardSpendPreviewRequest): Promise<RewardSpendPreviewDTO>;
  previewRewardProjection(input: RewardProjectionRequest): Promise<RewardProjectionDTO>;
  listRewardCategoryOverrides(): Promise<RewardCategoryOverrideDTO[]>;
  saveRewardCategoryOverride(
    input: SaveRewardCategoryOverrideInput,
  ): Promise<RewardCategoryOverrideDTO>;
  deleteRewardCategoryOverride(id: number): Promise<void>;
  resolveRewardCategory(input: RewardCategoryMappingRequest): Promise<RewardCategoryMappingDTO>;
  listRewardCategoryElections(): Promise<RewardCategoryElectionDTO[]>;
  saveRewardCategoryElection(
    input: SaveRewardCategoryElectionInput,
  ): Promise<RewardCategoryElectionDTO>;
  deleteRewardCategoryElection(id: number): Promise<void>;
  listRewardValuationProfiles(accountId?: number): Promise<RewardValuationProfileDTO[]>;
  saveRewardValuationProfile(
    input: SaveRewardValuationProfileInput,
  ): Promise<RewardValuationProfileDTO>;
  deleteRewardValuationProfile(id: number): Promise<void>;
  listRewardAcquisitionProfiles(accountId?: number): Promise<RewardAcquisitionProfileDTO[]>;
  saveRewardAcquisitionProfile(
    input: SaveRewardAcquisitionProfileInput,
  ): Promise<RewardAcquisitionProfileDTO>;
  deleteRewardAcquisitionProfile(id: number): Promise<void>;
  listRewardRelationshipPrograms(): Promise<RewardRelationshipProgramVersion[]>;
  createRewardRelationshipProgramVersion(
    input: RewardRelationshipProgramVersion,
  ): Promise<RewardRelationshipProgramVersion>;
  listRewardRelationshipProfiles(): Promise<RewardRelationshipProfileDTO[]>;
  saveRewardRelationshipProfile(
    input: SaveRewardRelationshipProfileInput,
  ): Promise<RewardRelationshipProfileDTO>;
  deleteRewardRelationshipProfile(id: number): Promise<void>;
  listRewardAccountTerms(accountId?: number): Promise<RewardAccountTermsRecordDTO[]>;
  createRewardAccountTerms(
    input: CreateRewardAccountTermsRecordInput,
  ): Promise<RewardAccountTermsRecordDTO>;
  listRewardAccountOffers(accountId?: number): Promise<RewardAccountOfferDTO[]>;
  createRewardAccountOffer(input: CreateRewardAccountOfferInput): Promise<RewardAccountOfferDTO>;
  saveRewardAccountOfferState(
    input: SaveRewardAccountOfferStateInput,
  ): Promise<RewardAccountOfferDTO>;
  listRewardForeignSpendEvidence(accountId?: number): Promise<RewardForeignSpendEvidenceDTO[]>;
  saveRewardForeignSpendEvidence(
    input: SaveRewardForeignSpendEvidenceInput,
  ): Promise<RewardForeignSpendEvidenceDTO>;
  deleteRewardForeignSpendEvidence(transactionId: number): Promise<void>;
  listRewardFxRateAssumptions(): Promise<RewardFxRateAssumptionDTO[]>;
  saveRewardFxRateAssumption(
    input: SaveRewardFxRateAssumptionInput,
  ): Promise<RewardFxRateAssumptionDTO>;
  deleteRewardFxRateAssumption(recordId: number): Promise<void>;
  listRewardStatementImports(accountId?: number): Promise<RewardStatementImportDTO[]>;
  importRewardStatement(input: ImportRewardStatementInput): Promise<RewardStatementImportDTO>;
  deleteRewardStatementImport(id: number): Promise<void>;
  listRewardStatementPeriods(accountId?: number): Promise<RewardStatementPeriodDTO[]>;
  reconcileRewardStatement(
    input: ReconcileRewardStatementInput,
  ): Promise<RewardStatementReconciliationDTO>;
  listRewardStatementReconciliations(
    periodId?: number,
  ): Promise<RewardStatementReconciliationDTO[]>;
  runRewardRenewal(input: RewardRenewalRunInput): Promise<RewardRenewalPlanDTO>;
  listRewardRenewalPlans(accountId?: number): Promise<RewardRenewalPlanDTO[]>;
  getRewardRenewalPlan(id: number): Promise<RewardRenewalPlanDTO | null>;
  updateRewardRenewalPlan(
    id: number,
    patch: UpdateRewardRenewalPlanInput,
  ): Promise<RewardRenewalPlanDTO>;
  deleteRewardRenewalPlan(id: number): Promise<void>;
  rerunRewardRenewalPlan(id: number): Promise<RewardRenewalPlanDTO>;
  /** Evaluate and persist a versioned baseline optimizer run. */
  runRewardOptimizer(input: RewardOptimizerRunInput): Promise<RewardOptimizerRunDTO>;
  listRewardOptimizerRuns(): Promise<RewardOptimizerRunDTO[]>;
  getRewardOptimizerRun(id: number): Promise<RewardOptimizerRunDTO | null>;
  updateRewardOptimizerRun(
    id: number,
    patch: UpdateRewardOptimizerRunInput,
  ): Promise<RewardOptimizerRunDTO>;
  deleteRewardOptimizerRun(id: number): Promise<void>;
  /** Re-run a saved request with the current catalog terms as a new immutable run. */
  rerunRewardOptimizerRun(
    id: number,
    termsAsOf?: string,
    useCurrentState?: boolean,
  ): Promise<RewardOptimizerRunDTO>;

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
  listPositionsAdapters(): Promise<AdapterDTO[]>;
  previewPositionsImport(req: PositionsImportRequest): Promise<PositionsImportPreview>;
  commitPositionsImport(req: PositionsImportRequest): Promise<PositionsImportResult>;
  listHoldingSnapshots(accountId?: number): Promise<HoldingSnapshotDTO[]>;
  listSnapshotHoldings(snapshotId: number): Promise<SnapshotHoldingDTO[]>;
  undoHoldingSnapshot(snapshotId: number): Promise<void>;

  // Transactions
  listTransactions(query: TxnQuery): Promise<TxnPage>;
  /** Hand-enter a transaction (source='manual'). */
  createTransaction(input: CreateTxnInput): Promise<TransactionDTO>;
  /** Edit any transaction's fields; re-salts the content hash if date/amount/description change. */
  updateTransaction(id: number, patch: UpdateTxnInput): Promise<TransactionDTO>;
  deleteTransaction(id: number): Promise<void>;
  /** Apply the same category/transfer patch to many rows; returns the number changed. */
  bulkUpdateTransactions(ids: number[], patch: BulkTxnPatch): Promise<number>;
  /** Delete many rows at once; returns the number removed. */
  bulkDeleteTransactions(ids: number[]): Promise<number>;
  setTransactionCategory(id: number, categoryId: number | null, makeRule?: boolean): Promise<void>;
  setTransactionTransfer(id: number, isTransfer: boolean): Promise<void>;
  /** Replace a transaction's split lines; the lines must sum to its amount. */
  setTransactionSplits(txnId: number, splits: SplitInput[]): Promise<void>;
  /** Remove all split lines, restoring the transaction's own category. */
  clearTransactionSplits(txnId: number): Promise<void>;
  listTransactionSplits(txnId: number): Promise<SplitDTO[]>;

  // Attachments
  /** Metadata for the files attached to a transaction, oldest first. */
  listAttachments(txnId: number): Promise<AttachmentDTO[]>;
  /** Attach a file (base64) to a transaction; returns its metadata. */
  addAttachment(txnId: number, input: AddAttachmentInput): Promise<AttachmentDTO>;
  /** Fetch one attachment's metadata + base64 contents for preview/download; null if gone. */
  readAttachment(id: number): Promise<AttachmentData | null>;
  deleteAttachment(id: number): Promise<void>;

  // Tags
  /** All tags with usage counts, ordered by name. */
  listTags(): Promise<TagWithCount[]>;
  createTag(name: string): Promise<TagDTO>;
  renameTag(id: number, name: string): Promise<TagDTO>;
  deleteTag(id: number): Promise<void>;
  /** Replace the set of tags on a transaction. */
  setTransactionTags(txnId: number, tagIds: number[]): Promise<void>;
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
  setBudget(categoryId: number, month: string, amount: number, rollover?: boolean): Promise<void>;
  listBudgets(month: string): Promise<BudgetDTO[]>;
  deleteBudget(categoryId: number, month: string): Promise<void>;
  /** Copy every target from one month into another (upsert); returns count copied. */
  copyBudgets(fromMonth: string, toMonth: string): Promise<number>;
  budgetProgress(month: string, filter?: AnalyticsFilter): Promise<BudgetProgressDTO[]>;

  // Goals
  /** All goals with computed progress: active first (soonest target date leading), archived last. */
  listGoals(): Promise<GoalDTO[]>;
  createGoal(input: CreateGoalInput): Promise<GoalDTO>;
  updateGoal(id: number, patch: UpdateGoalInput): Promise<GoalDTO>;
  deleteGoal(id: number): Promise<void>;

  // Bills
  /** All bills with computed status: active first (overdue leading, then by due date), archived last. */
  listBills(): Promise<BillDTO[]>;
  createBill(input: CreateBillInput): Promise<BillDTO>;
  updateBill(id: number, patch: UpdateBillInput): Promise<BillDTO>;
  deleteBill(id: number): Promise<void>;

  // Analytics
  spendingByCategory(filter: AnalyticsFilter): Promise<NamedCategoryTotal[]>;
  /** Income per category (the mirror of spendingByCategory), descending. */
  incomeByCategory(filter: AnalyticsFilter): Promise<NamedCategoryTotal[]>;
  /** Total spend + transaction count per merchant, descending. */
  spendingByMerchant(filter: AnalyticsFilter): Promise<MerchantTotal[]>;
  cashFlow(filter: AnalyticsFilter): Promise<MonthlyCashFlow[]>;
  netWorth(filter: AnalyticsFilter): Promise<NetWorthPoint[]>;
  /** Detected recurring series (subscriptions, bills, paychecks), soonest next date first. */
  listRecurring(): Promise<RecurringSeries[]>;

  // Investments
  /**
   * Realized gains, current holdings (quantity + cost basis) and income, computed
   * offline from the imported brokerage history via the given cost-basis method.
   * `accountId` omitted spans all accounts; `method` omitted defaults to the
   * account's stored method (or FIFO).
   */
  getInvestmentReport(accountId?: number, method?: CostBasisMethod): Promise<InvestmentReportDTO>;
  /** Read the BYOK market-data config (provider, opt-in toggle, API key). */
  getPriceConfig(): Promise<PriceConfigDTO>;
  /** Save the BYOK market-data config. */
  setPriceConfig(config: PriceConfigDTO): Promise<PriceConfigDTO>;
  /**
   * Fetch latest marks for held securities from the configured provider and cache
   * them. Rejects when live prices are off or no API key is set. `accountId`
   * omitted refreshes symbols held in any account.
   */
  refreshPrices(accountId?: number): Promise<PriceRefreshResult>;

  // Alerts
  /** Notices computed from current local ledger/reward state, ranked most-severe first. */
  listAlerts(): Promise<AlertDTO[]>;
  listAlertDismissals(): Promise<AlertDismissalDTO[]>;
  dismissAlert(alertId: string): Promise<void>;
  restoreAlert(alertId: string): Promise<void>;
  getAlertPreferences(): Promise<AlertPreferencesDTO>;
  saveAlertPreferences(patch: Partial<AlertPreferencesDTO>): Promise<AlertPreferencesDTO>;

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
  'balanceSummary',
  'accountBalanceHistory',
  'reconcileAccount',
  'listBalanceAssertions',
  'listRewardProducts',
  'createCustomRewardProduct',
  'createCustomRewardProductVersion',
  'getAccountProductLink',
  'setAccountProductLink',
  'deleteAccountProductLink',
  'previewRewardSpend',
  'previewRewardProjection',
  'listRewardCategoryOverrides',
  'saveRewardCategoryOverride',
  'deleteRewardCategoryOverride',
  'resolveRewardCategory',
  'listRewardCategoryElections',
  'saveRewardCategoryElection',
  'deleteRewardCategoryElection',
  'listRewardValuationProfiles',
  'saveRewardValuationProfile',
  'deleteRewardValuationProfile',
  'listRewardAcquisitionProfiles',
  'saveRewardAcquisitionProfile',
  'deleteRewardAcquisitionProfile',
  'listRewardRelationshipPrograms',
  'createRewardRelationshipProgramVersion',
  'listRewardRelationshipProfiles',
  'saveRewardRelationshipProfile',
  'deleteRewardRelationshipProfile',
  'listRewardAccountTerms',
  'createRewardAccountTerms',
  'listRewardAccountOffers',
  'createRewardAccountOffer',
  'saveRewardAccountOfferState',
  'listRewardForeignSpendEvidence',
  'saveRewardForeignSpendEvidence',
  'deleteRewardForeignSpendEvidence',
  'listRewardFxRateAssumptions',
  'saveRewardFxRateAssumption',
  'deleteRewardFxRateAssumption',
  'listRewardStatementImports',
  'importRewardStatement',
  'deleteRewardStatementImport',
  'listRewardStatementPeriods',
  'reconcileRewardStatement',
  'listRewardStatementReconciliations',
  'runRewardRenewal',
  'listRewardRenewalPlans',
  'getRewardRenewalPlan',
  'updateRewardRenewalPlan',
  'deleteRewardRenewalPlan',
  'rerunRewardRenewalPlan',
  'runRewardOptimizer',
  'listRewardOptimizerRuns',
  'getRewardOptimizerRun',
  'updateRewardOptimizerRun',
  'deleteRewardOptimizerRun',
  'rerunRewardOptimizerRun',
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
  'listPositionsAdapters',
  'previewPositionsImport',
  'commitPositionsImport',
  'listHoldingSnapshots',
  'listSnapshotHoldings',
  'undoHoldingSnapshot',
  'listTransactions',
  'createTransaction',
  'updateTransaction',
  'deleteTransaction',
  'bulkUpdateTransactions',
  'bulkDeleteTransactions',
  'setTransactionCategory',
  'setTransactionTransfer',
  'setTransactionSplits',
  'clearTransactionSplits',
  'listTransactionSplits',
  'listAttachments',
  'addAttachment',
  'readAttachment',
  'deleteAttachment',
  'listTags',
  'createTag',
  'renameTag',
  'deleteTag',
  'setTransactionTags',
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
  'listGoals',
  'createGoal',
  'updateGoal',
  'deleteGoal',
  'listBills',
  'createBill',
  'updateBill',
  'deleteBill',
  'spendingByCategory',
  'incomeByCategory',
  'spendingByMerchant',
  'cashFlow',
  'netWorth',
  'listRecurring',
  'listAlerts',
  'listAlertDismissals',
  'dismissAlert',
  'restoreAlert',
  'getAlertPreferences',
  'saveAlertPreferences',
  'getInvestmentReport',
  'getPriceConfig',
  'setPriceConfig',
  'refreshPrices',
  'exportData',
  'importData',
];

export const INVOKE_CHANNEL = 'shiso:invoke';
