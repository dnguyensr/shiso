import { z } from 'zod';
import { REWARD_CATEGORIES, type RewardCategoryId } from './categories.js';

const REWARD_CATEGORY_IDS = REWARD_CATEGORIES.map((category) => category.id) as [
  RewardCategoryId,
  ...RewardCategoryId[],
];
const rewardCategoryIdSchema = z.enum(REWARD_CATEGORY_IDS);

/** A positive integer ratio. Rates are kept as ratios so reward math never
 * depends on JavaScript floating point rounding. */
export interface RewardRatio {
  numerator: number;
  denominator: number;
}

export type RewardCurrencyKind = 'cashback' | 'points' | 'miles';

/**
 * A reward unit and its human meaning. For Phase 1 cashback, one reward unit
 * is one minor currency unit and the redemption ratio is 1:1. Points/miles
 * can use a different redemption ratio without changing the earn rule shape.
 */
export interface RewardCurrency {
  id: string;
  kind: RewardCurrencyKind;
  name: string;
}

/** Supported redemption paths in the initial points/valuation foundation. */
export type RewardRedemptionKind = 'cash' | 'statement_credit' | 'travel_portal' | 'gift_card';

/** A dated bonus applied to a transfer ratio, expressed as a fractional rate. */
export interface RewardTransferBonus {
  id: string;
  label: string;
  effectiveFrom: string;
  effectiveTo?: string;
  /** 25% bonus is represented as 1:4. */
  bonusRate: RewardRatio;
}

export type RewardForfeiturePolicy = 'none' | 'on_expiration' | 'on_account_closure';

/** Issuer terms for moving source points/miles to a partner currency. */
export interface RewardTransferTerms {
  partnerId: string;
  partnerName: string;
  destinationCurrencyId: string;
  /** Destination reward units per one source reward unit. */
  ratio: RewardRatio;
  bonuses?: readonly RewardTransferBonus[];
  /** Minimum source units that must be transferred in one redemption. */
  minimumTransferUnits?: RewardRatio;
  /** Optional lifetime of earned units before they expire. */
  expirationDays?: number;
  forfeiture?: RewardForfeiturePolicy;
}

/**
 * A way to turn one reward unit into local minor currency units. The value is
 * catalog-owned by default, while a valuation profile may override it without
 * mutating the immutable product terms.
 */
export interface RewardRedemptionOption {
  id: string;
  label: string;
  kind: RewardRedemptionKind;
  rewardCurrencyId: string;
  /** Local minor currency units per one reward unit. */
  value: RewardRatio;
  /** Marks the issuer's conservative cash-equivalent floor when known. */
  cashFloor?: boolean;
  /** Optional transfer-partner economics applied before the value ratio. */
  transfer?: RewardTransferTerms;
  /** Minimum source reward units required before this redemption realizes value. */
  minimumRedemptionUnits?: RewardRatio;
}

/** User assumptions applied to redemption options during an analysis. */
export interface RewardValuationProfile {
  id: string;
  label: string;
  /** Keys may be a redemption option ID, transfer destination currency ID, or reward currency ID. */
  valuations: Readonly<Record<string, RewardRatio>>;
  /** When set, other redemption options are not eligible for this profile. */
  allowedRedemptionOptionIds?: readonly string[];
}

export type RewardValuationSource = 'rule_default' | 'catalog_option' | 'profile';

/** The value actually used for one reward currency during an evaluation. */
export interface RewardValuationApplication {
  rewardCurrencyId: string;
  redemptionOptionId?: string;
  label?: string;
  kind?: RewardRedemptionKind;
  value: RewardRatio;
  source: RewardValuationSource;
  transferPartnerId?: string;
  transferRatio?: RewardRatio;
  transferBonusId?: string;
  transferBonusRate?: RewardRatio;
  minimumRedemptionUnits?: RewardRatio;
  expirationDays?: number;
  forfeiture?: RewardForfeiturePolicy;
}

export type RewardProductKind = 'credit_card' | 'debit_card';
export type RewardProductStatus = 'active' | 'discontinued' | 'invite_only' | 'unknown';

export type RewardRuleKind = 'base' | 'fallback' | 'bonus' | 'adjustment';
export type RewardRuleScope = 'all_eligible_purchases' | 'reward_categories';

export type RewardCapMetric = 'eligible_spend';
export type RewardCapPeriod =
  'none' | 'calendar_month' | 'calendar_quarter' | 'calendar_year' | 'cardmember_year';

export interface RewardCap {
  id: string;
  metric: RewardCapMetric;
  /** Cap amount in minor currency units for eligible-spend caps. */
  amountMinor: number;
  period: RewardCapPeriod;
  /** Required for cardmember-year caps. ISO date, usually account open date. */
  anchorDate?: string;
  /** Rules that share this pool consume the same cap state. */
  sharedPoolId?: string;
  /** Whether a purchase may be split at the cap boundary. */
  splitTransactions: boolean;
}

export type RewardFactValue = boolean | string | number;

export interface RewardRequirement {
  key: string;
  label: string;
  expected?: RewardFactValue;
}

/** A fixed reward paid after an acquisition offer's qualifying spend is met. */
export interface RewardAcquisitionBonus {
  rewardCurrencyId: string;
  /** Reward units granted once, represented exactly as a ratio. */
  units: RewardRatio;
}

export type RewardAcquisitionOfferStatus = 'available' | 'targeted' | 'expired' | 'unknown';

/** Spend filters that determine which purchases count toward an acquisition offer. */
export interface RewardAcquisitionQualification {
  rewardCategoryIds?: readonly RewardCategoryId[];
  excludedRewardCategoryIds?: readonly RewardCategoryId[];
  /** Currency codes accepted by the issuer for the minimum-spend window. */
  currencies?: readonly string[];
}

/** Versioned issuer offer terms consumed by the deterministic acquisition evaluator. */
export interface RewardAcquisitionOffer {
  id: string;
  label: string;
  status: RewardAcquisitionOfferStatus;
  effectiveFrom: string;
  effectiveTo?: string;
  minimumSpendMinor: number;
  spendWindowDays: number;
  bonus?: RewardAcquisitionBonus;
  qualification?: RewardAcquisitionQualification;
  payoutDelayDays?: number;
  firstYearFeeWaiverMinor?: number;
  downgradeProductId?: string;
  requirements?: readonly RewardRequirement[];
}

export type RewardAcquisitionApplicationStatus =
  'unknown' | 'not_applied' | 'planned' | 'applied' | 'approved' | 'declined';

export type RewardAcquisitionOwnershipStatus = 'unknown' | 'not_owned' | 'owned' | 'closed';

export type RewardAcquisitionBonusStatus = 'unknown' | 'not_received' | 'received';

/** User-entered facts used to assess an acquisition offer without guessing. */
export interface RewardAcquisitionProfile {
  productId: string;
  offerId?: string;
  applicationStatus: RewardAcquisitionApplicationStatus;
  ownershipStatus: RewardAcquisitionOwnershipStatus;
  applicationDate?: string;
  decisionDate?: string;
  accountOpenedDate?: string;
  issuerFacts: Readonly<Record<string, RewardFactValue | undefined>>;
  bonusStatus: RewardAcquisitionBonusStatus;
  bonusReceivedDate?: string;
  hardInquiryAccepted?: boolean;
  notes?: string;
}

export type RewardCalculationGranularity = 'per_transaction' | 'per_period' | 'aggregate';
export type RewardRoundingMode = 'floor' | 'nearest' | 'ceil';

export interface RewardCalculation {
  granularity: RewardCalculationGranularity;
  rounding: RewardRoundingMode;
}

export interface RewardRule {
  id: string;
  kind: RewardRuleKind;
  scope: RewardRuleScope;
  /** Categories eligible for a category-scoped rule. */
  categoryIds?: readonly RewardCategoryId[];
  /** Optional user-election key whose selected categories must include the purchase category. */
  electionKey?: string;
  /** Earned reward units per one minor unit of eligible spend. */
  earnRate: RewardRatio;
  rewardCurrencyId: string;
  /** Minor currency value per one reward unit. */
  redemptionValue: RewardRatio;
  /** Optional product-version redemption path whose value can be overridden. */
  redemptionOptionId?: string;
  cap?: RewardCap;
  requirements?: readonly RewardRequirement[];
  /** Rule applied when this rule is capped or otherwise has overflow. */
  fallbackRuleId?: string;
}

export type ProductCostKind = 'annual_fee' | 'membership' | 'other';
export type ProductCostCadence = 'annual' | 'monthly' | 'one_time';

export interface ProductCost {
  id: string;
  kind: ProductCostKind;
  cadence: ProductCostCadence;
  amountMinor: number;
  label: string;
  required: boolean;
}

export interface ProductSource {
  id: string;
  url: string;
  title: string;
  retrievedAt: string;
  reviewedAt: string;
  notes?: string;
}

export type RewardForeignTransactionStatus = 'domestic' | 'foreign' | 'unknown';
export type RewardForeignTransactionProvenance = 'issuer_settlement' | 'imported' | 'user_supplied';

/** Optional evidence about the transaction before it posted to the card account. */
export interface RewardForeignTransactionDetails {
  status: RewardForeignTransactionStatus;
  provenance: RewardForeignTransactionProvenance;
  originalAmountMinor?: number;
  originalCurrency?: string;
}

/** A local, effective-dated conversion assumption; never fetched during evaluation. */
export interface RewardFxRateAssumption {
  id: string;
  sourceCurrency: string;
  targetCurrency: string;
  /** Target minor units per source minor unit. */
  rate: RewardRatio;
  rounding: RewardRoundingMode;
  effectiveFrom: string;
  effectiveTo?: string;
  observedAt: string;
  provenance: 'issuer_settlement' | 'user_supplied';
}

export type RewardForeignTransactionFeeRefundPolicy =
  'reversed_with_refund' | 'not_refunded' | 'unknown';

/** Immutable per-transaction fee terms for one product version. */
export interface RewardForeignTransactionFeeTerms {
  id: string;
  label: string;
  rate: RewardRatio;
  basis: 'settled_amount';
  rounding: RewardRoundingMode;
  refundPolicy: RewardForeignTransactionFeeRefundPolicy;
}

export type RewardRelationshipAccountKind =
  'checking' | 'savings' | 'investment' | 'retirement' | 'cash_management' | 'other';

export type RewardRelationshipOwnershipScope = 'individual' | 'household';

export type RewardRelationshipMeasurementPolicy =
  | { method: 'current_balance' }
  | { method: 'daily_average'; lookbackDays: number }
  | { method: 'monthly_average'; lookbackMonths: number }
  | { method: 'issuer_reported_tier' };

interface RewardRelationshipBenefitBase {
  id: string;
  productId: string;
  /** Lower priorities are applied first; priorities must be unique within a tier. */
  priority: number;
}

export interface RewardRelationshipMultiplierBenefit extends RewardRelationshipBenefitBase {
  kind: 'reward_multiplier';
  ruleIds: readonly string[];
  multiplier: RewardRatio;
}

export interface RewardRelationshipRateAdditionBenefit extends RewardRelationshipBenefitBase {
  kind: 'reward_rate_addition';
  ruleIds: readonly string[];
  rewardCurrencyId: string;
  rate: RewardRatio;
}

export interface RewardRelationshipFeeWaiverBenefit extends RewardRelationshipBenefitBase {
  kind: 'fee_waiver';
  costIds: readonly string[];
  qualificationTiming: 'period_start' | 'period_end';
}

export interface RewardRelationshipFeeCreditBenefit extends RewardRelationshipBenefitBase {
  kind: 'fee_credit';
  costIds: readonly string[];
  amountMinor: number;
  qualificationTiming: 'period_start' | 'period_end';
}

export type RewardRelationshipBenefit =
  | RewardRelationshipMultiplierBenefit
  | RewardRelationshipRateAdditionBenefit
  | RewardRelationshipFeeWaiverBenefit
  | RewardRelationshipFeeCreditBenefit;

export interface RewardRelationshipTier {
  id: string;
  label: string;
  /** Inclusive lower bound in the program currency's minor units. */
  minimumBalanceMinor: number;
  benefits: readonly RewardRelationshipBenefit[];
}

/** Immutable issuer-wide relationship terms for one effective period. */
export interface RewardRelationshipProgramVersion {
  id: string;
  programId: string;
  displayName: string;
  effectiveFrom: string;
  effectiveTo?: string;
  recordedAt: string;
  supersedesVersionId?: string;
  region: string;
  currency: string;
  ownershipScope: RewardRelationshipOwnershipScope;
  qualifyingAccountKinds: readonly RewardRelationshipAccountKind[];
  /** Account kinds that must be present in addition to contributing balance. */
  requiredAccountKinds?: readonly RewardRelationshipAccountKind[];
  measurementPolicy: RewardRelationshipMeasurementPolicy;
  tiers: readonly RewardRelationshipTier[];
  sources?: readonly ProductSource[];
  dataQuality?: 'verified' | 'partial' | 'user_supplied';
}

export interface RewardRelationshipBalanceSample {
  accountId: number;
  accountKind: RewardRelationshipAccountKind;
  currency: string;
  date: string;
  balanceMinor: number;
}

interface RewardRelationshipProfileBase {
  id: string;
  programId: string;
  /** Optional immutable program version pin used by saved analyses. */
  programVersionId?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  ownershipScope: RewardRelationshipOwnershipScope;
  notes?: string;
}

export interface RewardLinkedAccountsRelationshipProfile extends RewardRelationshipProfileBase {
  evidenceMode: 'linked_accounts';
  accountIds: readonly number[];
  balanceSamples: readonly RewardRelationshipBalanceSample[];
}

export interface RewardManualBalanceRelationshipProfile extends RewardRelationshipProfileBase {
  evidenceMode: 'manual_balance';
  balanceMinor: number;
  currency: string;
  measurementDate: string;
}

export interface RewardIssuerTierRelationshipProfile extends RewardRelationshipProfileBase {
  evidenceMode: 'issuer_reported_tier';
  tierId: string;
  measurementDate: string;
}

/** Private, user-owned evidence used to resolve an issuer relationship tier. */
export type RewardRelationshipProfile =
  | RewardLinkedAccountsRelationshipProfile
  | RewardManualBalanceRelationshipProfile
  | RewardIssuerTierRelationshipProfile;

export type RewardRelationshipEvidenceConfidence = 'issuer_confirmed' | 'estimated' | 'incomplete';

export type RewardRelationshipResolutionWarningCode =
  | 'PROFILE_NOT_EFFECTIVE'
  | 'PROGRAM_VERSION_UNAVAILABLE'
  | 'PROGRAM_VERSION_MISMATCH'
  | 'OWNERSHIP_SCOPE_MISMATCH'
  | 'EVIDENCE_MODE_MISMATCH'
  | 'UNSUPPORTED_CURRENCY'
  | 'UNSUPPORTED_ACCOUNT_KIND'
  | 'MISSING_REQUIRED_ACCOUNT_KIND'
  | 'MISSING_BALANCE_HISTORY'
  | 'INCOMPLETE_MEASUREMENT_WINDOW'
  | 'STALE_BALANCE_EVIDENCE'
  | 'FUTURE_BALANCE_EVIDENCE'
  | 'NEGATIVE_BALANCE_IGNORED'
  | 'UNKNOWN_ISSUER_TIER';

export interface RewardRelationshipResolutionWarning {
  code: RewardRelationshipResolutionWarningCode;
  message: string;
  severity: 'warning' | 'error';
  accountId?: number;
}

export interface RewardRelationshipTierResolution {
  date: string;
  status: 'resolved' | 'provisional' | 'unavailable';
  programVersionId?: string;
  tierId?: string;
  tierLabel?: string;
  balanceWindow?: RewardEvaluationPeriod;
  /** Exact qualifying balance or average balance in minor units. */
  balanceBasis?: RewardRatio;
  nextTierId?: string;
  nextTierLabel?: string;
  nextTierMinimumBalanceMinor?: number;
  shortfallMinor?: number;
  confidence: RewardRelationshipEvidenceConfidence;
  warnings: readonly RewardRelationshipResolutionWarning[];
}

export interface RewardRelationshipEvaluationInput {
  programVersions: readonly RewardRelationshipProgramVersion[];
  profile: RewardRelationshipProfile;
  /** Optional freshness policy for current-balance and issuer-tier evidence. */
  maxSampleAgeDays?: number;
}

export interface RewardRelationshipBenefitApplication {
  benefitId: string;
  tierId: string;
  kind: RewardRelationshipBenefit['kind'];
  qualificationDate: string;
  ruleId?: string;
  costId?: string;
  valueMinor: number;
}

export interface RewardRelationshipEvaluation {
  productId: string;
  productVersionId: string;
  programId: string;
  profileId: string;
  status: 'eligible' | 'provisional';
  tierTimeline: readonly RewardRelationshipTierResolution[];
  appliedBenefits: readonly RewardRelationshipBenefitApplication[];
  rewardValueDeltaMinor: number;
  feeBenefitMinor: number;
  warnings: readonly RewardRelationshipResolutionWarning[];
}

export type RewardAccountTermsProvenance = 'issuer_document' | 'user_supplied';

interface RewardAccountTermOverrideBase {
  id: string;
  provenance: RewardAccountTermsProvenance;
  observedAt: string;
  effectiveFrom: string;
  effectiveTo?: string;
  source?: ProductSource;
  notes?: string;
}

export interface RewardAccountEarnRateOverride extends RewardAccountTermOverrideBase {
  kind: 'rule_earn_rate';
  ruleId: string;
  earnRate: RewardRatio;
}

export interface RewardAccountCapOverride extends RewardAccountTermOverrideBase {
  kind: 'rule_cap';
  ruleId: string;
  cap: RewardCap;
}

export interface RewardAccountFeeOverride extends RewardAccountTermOverrideBase {
  kind: 'cost_amount';
  costId: string;
  amountMinor: number;
}

/** Narrow, auditable account exceptions. Generic product patches are intentionally unsupported. */
export type RewardAccountTermOverride =
  RewardAccountEarnRateOverride | RewardAccountCapOverride | RewardAccountFeeOverride;

/** Immutable account-to-catalog context for one non-overlapping effective period. */
export interface RewardAccountTermsRecord {
  id: string;
  accountId: number;
  productId: string;
  variantId?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  observedAt: string;
  recordedAt: string;
  provenance: RewardAccountTermsProvenance;
  source?: ProductSource;
  accountOpenedDate?: string;
  cardmemberYearAnchorDate?: string;
  notes?: string;
  overrides: readonly RewardAccountTermOverride[];
}

export type RewardAccountTermsIssueCode =
  | 'INVALID_RECORD'
  | 'DUPLICATE_RECORD_ID'
  | 'OVERLAPPING_RECORDS'
  | 'PRODUCT_MISMATCH'
  | 'VERSION_UNAVAILABLE'
  | 'VARIANT_UNAVAILABLE'
  | 'OVERRIDE_TARGET_UNAVAILABLE';

export interface RewardAccountTermsIssue {
  code: RewardAccountTermsIssueCode;
  message: string;
  severity: 'warning' | 'error';
  recordId?: string;
  overrideId?: string;
}

export interface RewardAccountTermApplication {
  overrideId?: string;
  kind: 'mapped_variant' | 'cardmember_year_anchor' | RewardAccountTermOverride['kind'];
  targetId?: string;
  provenance: RewardAccountTermsProvenance;
}

export interface RewardAccountTermsResolution {
  accountId: number;
  productId: string;
  date: string;
  status: 'resolved' | 'provisional' | 'unavailable';
  recordId?: string;
  baseProductVersion?: RewardProductVersion;
  effectiveProductVersion?: RewardProductVersion;
  applications: readonly RewardAccountTermApplication[];
  /** Terms are resolved before relationship modifiers; valuation and rounding remain evaluator-owned. */
  precedence: readonly [
    'saved_version_pin_or_scheduled_catalog',
    'mapped_variant',
    'account_overrides',
    'relationship_modifiers',
  ];
  issues: readonly RewardAccountTermsIssue[];
}

export type RewardAccountOfferKind = 'targeted_earn_bonus' | 'retention';
export type RewardAccountOfferWindowAnchor = 'effective_from' | 'accepted_at' | 'activated_at';
export type RewardAccountOfferStacking = 'stackable' | 'exclusive';
export type RewardAccountOfferSpendPolicy = 'shared' | 'exclusive';

export type RewardAccountOfferPayout =
  | { kind: 'statement_credit'; amountMinor: number }
  | { kind: 'reward_units'; rewardCurrencyId: string; units: RewardRatio }
  | {
      kind: 'earn_rate_bonus';
      rewardCurrencyId: string;
      rate: RewardRatio;
      maxSpendMinor?: number;
    };

/** Immutable targeted or retention terms for an already-owned account. */
export interface RewardAccountOffer {
  id: string;
  accountId: number;
  productId: string;
  kind: RewardAccountOfferKind;
  label: string;
  effectiveFrom: string;
  effectiveTo?: string;
  windowAnchor: RewardAccountOfferWindowAnchor;
  spendWindowDays?: number;
  minimumSpendMinor?: number;
  qualification?: RewardAcquisitionQualification;
  payout: RewardAccountOfferPayout;
  payoutDelayDays?: number;
  acceptanceRequired: boolean;
  activationRequired: boolean;
  stackingGroupId: string;
  stacking: RewardAccountOfferStacking;
  spendPolicy: RewardAccountOfferSpendPolicy;
  priority: number;
  provenance: RewardAccountTermsProvenance;
  observedAt: string;
  source?: ProductSource;
  notes?: string;
}

export type RewardAccountOfferConfirmation = 'unknown' | 'no' | 'yes';
export type RewardAccountOfferPayoutStatus = 'unknown' | 'not_received' | 'received';

/** Editable user evidence kept separate from immutable offer terms. */
export interface RewardAccountOfferState {
  offerId: string;
  accountId: number;
  received: RewardAccountOfferConfirmation;
  accepted: RewardAccountOfferConfirmation;
  acceptedAt?: string;
  activated: RewardAccountOfferConfirmation;
  activatedAt?: string;
  payoutStatus: RewardAccountOfferPayoutStatus;
  payoutReceivedDate?: string;
}

export type RewardAccountOfferEvaluationStatus = 'eligible' | 'provisional' | 'ineligible' | 'paid';

export interface RewardAccountOfferEvaluation {
  offerId: string;
  accountId: number;
  productId: string;
  kind: RewardAccountOfferKind;
  status: RewardAccountOfferEvaluationStatus;
  window?: RewardEvaluationPeriod;
  qualifyingSpendMinor: number;
  minimumSpendMinor: number;
  minimumSpendRemainingMinor: number;
  thresholdMetDate?: string;
  payoutDate?: string;
  payoutValueMinor: number;
  remainingValueMinor: number;
  allocatedSpendItemIds: readonly string[];
  warnings: readonly RewardWarning[];
}

export interface RewardAccountOffersEvaluation {
  accountId: number;
  productId: string;
  status: RewardEvaluationStatus;
  payoutValueMinor: number;
  remainingValueMinor: number;
  offers: readonly RewardAccountOfferEvaluation[];
  warnings: readonly RewardWarning[];
}

export interface RewardAccountOfferEvaluationContext {
  accountId: number;
  period: RewardEvaluationPeriod;
  valuationProfile?: RewardValuationProfile;
}

/** Immutable economic terms for one product/variant and effective date. */
export interface RewardProductVersion {
  id: string;
  productId: string;
  variantId?: string;
  displayName: string;
  productKind: RewardProductKind;
  status: RewardProductStatus;
  currency: string;
  effectiveFrom: string;
  effectiveTo?: string;
  recordedAt: string;
  supersedesVersionId?: string;
  baseRuleId: string;
  rules: readonly RewardRule[];
  redemptionOptions?: readonly RewardRedemptionOption[];
  activationWorkflows?: readonly RewardActivationWorkflow[];
  acquisitionOffers?: readonly RewardAcquisitionOffer[];
  costs?: readonly ProductCost[];
  foreignTransactionFee?: RewardForeignTransactionFeeTerms;
  calculation?: RewardCalculation;
  sources?: readonly ProductSource[];
  /** Built-in/reviewed facts are verified; custom facts are user supplied. */
  dataQuality?: 'verified' | 'partial' | 'user_supplied';
}

/** Economic terms for one product across effective-dated versions. */
export interface RewardProductTimeline {
  productId: string;
  versions: readonly RewardProductVersion[];
  /** When set, replay this version for every date in the evaluation period. */
  pinnedVersionId?: string;
}

export type RewardSpendEligibility = 'eligible' | 'excluded' | 'ambiguous';

/** A normalized spend line supplied by the backend or a test fixture. */
export interface RewardSpendItem {
  id: string;
  /** Evaluation date. The backend may project an observed transaction onto it. */
  date: string;
  /** Optional original ledger date for explanations and audit. */
  originalDate?: string;
  /** Positive purchase; negative refund/credit. */
  amountMinor: number;
  currency: string;
  foreignTransaction?: RewardForeignTransactionDetails;
  eligibility?: RewardSpendEligibility;
  /** Stable reward category resolved from MCC/merchant/budget evidence. */
  rewardCategoryId?: RewardCategoryId;
  /** Mapping confidence in basis points, retained for provisional explanations. */
  rewardCategoryConfidenceBps?: number;
  /** Links a refund to the purchase whose cap tranche it reverses. */
  refundOfId?: string;
}

export interface RewardEvaluationPeriod {
  from: string;
  to: string;
}

export interface RewardEvaluationContext {
  facts?: Readonly<Record<string, RewardFactValue | undefined>>;
  period: RewardEvaluationPeriod;
  /** Whether required costs should be included in net value. */
  includeCosts?: boolean;
  /** Full cadence charge or time-proportional charge for this scenario. */
  costTreatment?: 'full' | 'prorated';
  /** Effective-dated category elections supplied by the user for this run. */
  categoryElections?: readonly RewardCategoryElection[];
  /** Optional user assumptions for product redemption values. */
  valuationProfile?: RewardValuationProfile;
  /** Account closure date, used by redemption options with closure forfeiture. */
  accountClosedDate?: string;
  /** Optional private relationship evidence and immutable issuer program terms. */
  relationship?: RewardRelationshipEvaluationInput;
  /** Local effective-dated assumptions used only when spend is not already settled. */
  fxRates?: readonly RewardFxRateAssumption[];
}

export interface RewardCategoryElection {
  /** Stable product rule key, for example `quarterly_bonus`. */
  key: string;
  effectiveFrom: string;
  effectiveTo?: string;
  categoryIds: readonly RewardCategoryId[];
  /** Optional issuer limit used to validate a selection before evaluation. */
  maxSelections?: number;
}

export type RewardActivationCadence = 'monthly' | 'quarterly' | 'annual';

/** Issuer-specific metadata describing how a selectable reward rule is activated. */
export interface RewardActivationWorkflow {
  /** Stable workflow key within a product version. */
  id: string;
  label: string;
  /** One workflow may activate several coordinated election keys. */
  electionKeys: readonly string[];
  cadence: RewardActivationCadence;
  /** Number of days before a period starts when activation should be surfaced. */
  activationWindowDays: number;
  /** Optional issuer help page for the activation step. */
  helpUrl?: string;
}

export type RewardSelectionStatus = 'active' | 'missing' | 'upcoming' | 'expired';

/** Selection state captured with an optimizer run or generated for Alerts. */
export interface RewardSelectionRequirement {
  productId: string;
  productVersionId: string;
  productName: string;
  workflowId: string;
  workflowLabel: string;
  electionKey: string;
  cadence: RewardActivationCadence;
  activationWindowDays: number;
  effectiveFrom: string;
  effectiveTo: string;
  status: RewardSelectionStatus;
  selectedCategoryIds?: readonly RewardCategoryId[];
  helpUrl?: string;
}

export type RewardEvaluationStatus = 'eligible' | 'provisional' | 'ineligible';

export type RewardWarningCode =
  | 'MISSING_PREREQUISITE'
  | 'UNMET_PREREQUISITE'
  | 'UNSUPPORTED_SCOPE'
  | 'UNSUPPORTED_CAP'
  | 'CAP_OVERFLOW_UNMODELED'
  | 'MISSING_CAP_ANCHOR'
  | 'OUTSIDE_PERIOD'
  | 'CURRENCY_MISMATCH'
  | 'MISSING_FX_RATE'
  | 'AMBIGUOUS_FX_RATE'
  | 'INVALID_FX_RATE'
  | 'FOREIGN_STATUS_UNKNOWN'
  | 'FOREIGN_FEE_REFUND_UNKNOWN'
  | 'FOREIGN_FEE_REFUND_UNMODELED'
  | 'INVALID_SPEND'
  | 'UNKNOWN_REWARD_CURRENCY'
  | 'UNKNOWN_REDEMPTION_OPTION'
  | 'REDEMPTION_CONSTRAINT'
  | 'MINIMUM_REDEMPTION_NOT_MET'
  | 'REWARD_EXPIRATION'
  | 'UNKNOWN_RULE'
  | 'RULE_CYCLE'
  | 'MISSING_CATEGORY'
  | 'MISSING_CATEGORY_ELECTION'
  | 'INVALID_CATEGORY_ELECTION'
  | 'UNSUPPORTED_PRODUCT'
  | 'MISSING_VERSION'
  | 'UNMODELED_REFUND'
  | 'ACQUISITION_APPLICATION_DATE_ASSUMED'
  | 'ACQUISITION_OFFER_UNAVAILABLE'
  | 'ACQUISITION_REQUIREMENT_UNKNOWN'
  | 'ACQUISITION_BONUS_ALREADY_RECEIVED'
  | 'ACQUISITION_HARD_INQUIRY_DECLINED'
  | 'ACQUISITION_MINIMUM_NOT_MET'
  | 'ACQUISITION_WINDOW_CATEGORY_UNKNOWN'
  | 'ACQUISITION_SEARCH_TRUNCATED'
  | 'ACQUISITION_GOAL_UNSATISFIED'
  | 'RELATIONSHIP_EVIDENCE_INCOMPLETE'
  | 'RELATIONSHIP_TERMS_UNAVAILABLE'
  | 'ACCOUNT_OFFER_UNCONFIRMED'
  | 'ACCOUNT_OFFER_NOT_ACCEPTED'
  | 'ACCOUNT_OFFER_NOT_ACTIVATED'
  | 'ACCOUNT_OFFER_EXPIRED'
  | 'ACCOUNT_OFFER_WINDOW_UNAVAILABLE'
  | 'ACCOUNT_OFFER_MINIMUM_NOT_MET'
  | 'ACCOUNT_OFFER_CATEGORY_UNKNOWN'
  | 'ACCOUNT_OFFER_STACKING_CONFLICT'
  | 'ACCOUNT_OFFER_PAYOUT_ALREADY_RECEIVED';

export interface RewardWarning {
  code: RewardWarningCode;
  message: string;
  ruleId?: string;
  spendItemId?: string;
  relationshipProgramId?: string;
  relationshipBenefitId?: string;
  accountOfferId?: string;
}

export interface RewardSegment {
  spendItemId: string;
  date: string;
  periodKey: string;
  ruleId: string;
  amountMinor: number;
  rewardValueMinor: number;
  relationshipRewardDeltaMinor?: number;
  relationshipBenefitIds?: readonly string[];
  relationshipBenefits?: readonly { benefitId: string; valueMinor: number }[];
  relationshipTierId?: string;
  redemptionOptionId?: string;
  /** The cap pool state after this segment, when the rule is capped. */
  capPoolId?: string;
}

export interface RewardCapUsage {
  capId: string;
  poolId: string;
  periodKey: string;
  limitMinor: number;
  usedMinor: number;
  remainingMinor: number;
}

export interface RewardCostLine {
  costId: string;
  label: string;
  amountMinor: number;
  baseAmountMinor?: number;
  relationshipBenefitMinor?: number;
  relationshipBenefitIds?: readonly string[];
  relationshipBenefits?: readonly { benefitId: string; valueMinor: number }[];
  relationshipTierId?: string;
  relationshipQualificationDate?: string;
}

export interface RewardCurrencyConversionApplication {
  spendItemId: string;
  sourceAmountMinor: number;
  sourceCurrency: string;
  settledAmountMinor: number;
  settlementCurrency: string;
  fxRateId: string;
  rate: RewardRatio;
  rounding: RewardRoundingMode;
  effectiveFrom: string;
  effectiveTo?: string;
  observedAt: string;
  provenance: RewardFxRateAssumption['provenance'];
}

export interface RewardForeignTransactionFeeLine {
  feeId: string;
  label: string;
  spendItemId: string;
  basisMinor: number;
  amountMinor: number;
  rate: RewardRatio;
  refundPolicy: RewardForeignTransactionFeeRefundPolicy;
  /** Original purchase whose fee is reversed by this line. */
  refundOfId?: string;
}

export interface RewardEvaluation {
  productId: string;
  productVersionId: string;
  status: RewardEvaluationStatus;
  eligibleSpendMinor: number;
  grossRewardMinor: number;
  costsMinor: number;
  netRewardMinor: number;
  effectiveRateBps: number | null;
  segments: readonly RewardSegment[];
  capUsage: readonly RewardCapUsage[];
  costs: readonly RewardCostLine[];
  foreignTransactionFeesMinor?: number;
  foreignTransactionFees?: readonly RewardForeignTransactionFeeLine[];
  currencyConversions?: readonly RewardCurrencyConversionApplication[];
  valuations: readonly RewardValuationApplication[];
  warnings: readonly RewardWarning[];
  relationship?: RewardRelationshipEvaluation;
}

export interface PortfolioAllocation {
  spendItemId: string;
  productId: string;
  amountMinor: number;
  rewardValueMinor: number;
  /** Category evidence carried through so routing recommendations are explainable. */
  rewardCategoryId?: RewardCategoryId;
  /** Rule that supplied the marginal reward for this allocation tranche. */
  ruleId?: string;
}

export interface PortfolioEvaluation {
  status: RewardEvaluationStatus;
  eligibleSpendMinor: number;
  grossRewardMinor: number;
  costsMinor: number;
  netRewardMinor: number;
  allocations: readonly PortfolioAllocation[];
  perProduct: readonly RewardEvaluation[];
  warnings: readonly RewardWarning[];
  relationships?: readonly RewardRelationshipEvaluation[];
  foreignTransactionFeesMinor?: number;
  currencyConversions?: readonly RewardCurrencyConversionApplication[];
}

/** User-selectable objective for a bounded acquisition search. */
export type RewardAcquisitionGoal =
  | 'maximize_first_year_value'
  | 'maximize_ongoing_value'
  | 'no_annual_fee'
  | 'maximum_new_cards'
  | 'minimum_meaningful_gain';

/** Inputs needed to value one offer across its introductory and steady-state periods. */
export interface RewardAcquisitionEvaluationContext {
  firstYear: RewardEvaluationContext;
  /** Defaults to firstYear when a separate steady-state horizon is not supplied. */
  ongoing?: RewardEvaluationContext;
  applicationDate?: string;
  profile?: RewardAcquisitionProfile;
  valuationProfile?: RewardValuationProfile;
  /** Optional no-fee/downgrade product used after the first year. */
  downgradeProduct?: RewardProductVersion;
}

export interface RewardAcquisitionOfferEvaluation {
  productId: string;
  productVersionId: string;
  offerId: string;
  status: RewardEvaluationStatus;
  applicationDate: string;
  qualifyingSpendMinor: number;
  minimumSpendMinor: number;
  minimumSpendRemainingMinor: number;
  bonusValueMinor: number;
  firstYearRewardMinor: number;
  firstYearCostsMinor: number;
  firstYearFeeWaiverMinor: number;
  grossFirstYearValueMinor: number;
  netFirstYearValueMinor: number;
  ongoingRewardMinor: number;
  ongoingCostsMinor: number;
  ongoingValueMinor: number;
  breakEvenSpendMinor: number | null;
  downgradeProductId?: string;
  downgradeOngoingValueMinor?: number;
  downgradeValueDeltaMinor?: number;
  warnings: readonly RewardWarning[];
}

/** A product/offer pair considered by the acquisition optimizer. */
export interface RewardAcquisitionCandidate {
  product: RewardProductVersion;
  offer: RewardAcquisitionOffer;
  profile?: RewardAcquisitionProfile;
  downgradeProduct?: RewardProductVersion;
}

export interface RewardAcquisitionOptimizationContext extends RewardAcquisitionEvaluationContext {
  goal: RewardAcquisitionGoal;
  /** Existing-card baseline values, in local minor currency units. */
  baselineFirstYearValueMinor?: number;
  baselineOngoingValueMinor?: number;
  maxNewCards?: number;
  minimumMeaningfulGainMinor?: number;
  /** Exact-search safety bound. Defaults to twelve candidates. */
  maxCandidates?: number;
}

export interface RewardAcquisitionSelection {
  candidate: RewardAcquisitionCandidate;
  evaluation: RewardAcquisitionOfferEvaluation;
  allocatedSpendItemIds: readonly string[];
}

export interface RewardAcquisitionOptimizationResult {
  status: RewardEvaluationStatus;
  goal: RewardAcquisitionGoal;
  selected: readonly RewardAcquisitionSelection[];
  firstYearValueMinor: number;
  ongoingValueMinor: number;
  baselineFirstYearValueMinor: number;
  baselineOngoingValueMinor: number;
  firstYearGainMinor: number;
  ongoingGainMinor: number;
  totalAnnualFeesMinor: number;
  warnings: readonly RewardWarning[];
}

const ratioSchema = z.object({
  numerator: z.number().int().nonnegative(),
  denominator: z.number().int().positive(),
});

const requirementSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  expected: z.union([z.boolean(), z.string(), z.number()]).optional(),
});

const capSchema = z.object({
  id: z.string().min(1),
  metric: z.literal('eligible_spend'),
  amountMinor: z.number().int().positive(),
  period: z.enum([
    'none',
    'calendar_month',
    'calendar_quarter',
    'calendar_year',
    'cardmember_year',
  ]),
  anchorDate: z.string().optional(),
  sharedPoolId: z.string().optional(),
  splitTransactions: z.boolean(),
});

const ruleSchema: z.ZodType<RewardRule> = z.object({
  id: z.string().min(1),
  kind: z.enum(['base', 'fallback', 'bonus', 'adjustment']),
  scope: z.enum(['all_eligible_purchases', 'reward_categories']),
  categoryIds: z.array(rewardCategoryIdSchema).optional(),
  electionKey: z.string().min(1).optional(),
  earnRate: ratioSchema,
  rewardCurrencyId: z.string().min(1),
  redemptionValue: ratioSchema,
  redemptionOptionId: z.string().min(1).optional(),
  cap: capSchema.optional(),
  requirements: z.array(requirementSchema).optional(),
  fallbackRuleId: z.string().min(1).optional(),
});

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => Number.isFinite(Date.parse(`${value}T00:00:00Z`)), 'Invalid ISO date');

const acquisitionQualificationSchema: z.ZodType<RewardAcquisitionQualification> = z
  .object({
    rewardCategoryIds: z.array(rewardCategoryIdSchema).min(1).optional(),
    excludedRewardCategoryIds: z.array(rewardCategoryIdSchema).min(1).optional(),
    currencies: z.array(z.string().length(3)).min(1).optional(),
  })
  .superRefine((value, context) => {
    const included = value.rewardCategoryIds ?? [];
    const excluded = value.excludedRewardCategoryIds ?? [];
    if (new Set(included).size !== included.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rewardCategoryIds must be unique',
      });
    if (new Set(excluded).size !== excluded.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'excludedRewardCategoryIds must be unique',
      });
    if (included.some((categoryId) => excluded.includes(categoryId)))
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A category cannot be both included and excluded',
      });
  });

const acquisitionOfferSchema: z.ZodType<RewardAcquisitionOffer> = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    status: z.enum(['available', 'targeted', 'expired', 'unknown']),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional(),
    minimumSpendMinor: z.number().int().positive(),
    spendWindowDays: z.number().int().positive(),
    bonus: z.object({ rewardCurrencyId: z.string().min(1), units: ratioSchema }).optional(),
    qualification: acquisitionQualificationSchema.optional(),
    payoutDelayDays: z.number().int().nonnegative().optional(),
    firstYearFeeWaiverMinor: z.number().int().nonnegative().optional(),
    downgradeProductId: z.string().min(1).optional(),
    requirements: z.array(requirementSchema).optional(),
  })
  .superRefine((value, context) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo precedes effectiveFrom',
      });
    const keys = (value.requirements ?? []).map((requirement) => requirement.key);
    if (new Set(keys).size !== keys.length)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'requirements must be unique' });
  });

export const rewardAcquisitionProfileSchema: z.ZodType<RewardAcquisitionProfile> = z.object({
  productId: z.string().min(1),
  offerId: z.string().min(1).optional(),
  applicationStatus: z.enum([
    'unknown',
    'not_applied',
    'planned',
    'applied',
    'approved',
    'declined',
  ]),
  ownershipStatus: z.enum(['unknown', 'not_owned', 'owned', 'closed']),
  applicationDate: isoDateSchema.optional(),
  decisionDate: isoDateSchema.optional(),
  accountOpenedDate: isoDateSchema.optional(),
  issuerFacts: z.record(z.union([z.boolean(), z.string(), z.number()]).optional()),
  bonusStatus: z.enum(['unknown', 'not_received', 'received']),
  bonusReceivedDate: isoDateSchema.optional(),
  hardInquiryAccepted: z.boolean().optional(),
  notes: z.string().optional(),
});

export const rewardAcquisitionOfferSchema: z.ZodType<RewardAcquisitionOffer> =
  acquisitionOfferSchema;

export const rewardCategoryElectionSchema: z.ZodType<RewardCategoryElection> = z
  .object({
    key: z.string().min(1),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional(),
    categoryIds: z.array(rewardCategoryIdSchema).min(1),
    maxSelections: z.number().int().positive().optional(),
  })
  .superRefine((value, context) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo precedes effectiveFrom',
      });
    if (new Set(value.categoryIds).size !== value.categoryIds.length)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'categoryIds must be unique' });
    if (value.maxSelections !== undefined && value.categoryIds.length > value.maxSelections)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'categoryIds exceed maxSelections',
      });
  });

const costSchema: z.ZodType<ProductCost> = z.object({
  id: z.string().min(1),
  kind: z.enum(['annual_fee', 'membership', 'other']),
  cadence: z.enum(['annual', 'monthly', 'one_time']),
  amountMinor: z.number().int().nonnegative(),
  label: z.string().min(1),
  required: z.boolean(),
});

const foreignTransactionFeeSchema: z.ZodType<RewardForeignTransactionFeeTerms> = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    rate: ratioSchema,
    basis: z.literal('settled_amount'),
    rounding: z.enum(['floor', 'nearest', 'ceil']),
    refundPolicy: z.enum(['reversed_with_refund', 'not_refunded', 'unknown']),
  })
  .superRefine((value, context) => {
    if (value.rate.numerator <= 0)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'foreign transaction fee rate must be positive',
      });
  });

const sourceSchema: z.ZodType<ProductSource> = z.object({
  id: z.string().min(1),
  url: z.string().url(),
  title: z.string().min(1),
  retrievedAt: z.string().min(1),
  reviewedAt: z.string().min(1),
  notes: z.string().optional(),
});

const accountOverrideBaseShape = {
  id: z.string().min(1),
  provenance: z.enum(['issuer_document', 'user_supplied']),
  observedAt: z.string().min(1),
  effectiveFrom: isoDateSchema,
  effectiveTo: isoDateSchema.optional(),
  source: sourceSchema.optional(),
  notes: z.string().optional(),
};

const rewardAccountTermOverrideSchema: z.ZodType<RewardAccountTermOverride> = z
  .discriminatedUnion('kind', [
    z
      .object({
        ...accountOverrideBaseShape,
        kind: z.literal('rule_earn_rate'),
        ruleId: z.string().min(1),
        earnRate: ratioSchema,
      })
      .strict(),
    z
      .object({
        ...accountOverrideBaseShape,
        kind: z.literal('rule_cap'),
        ruleId: z.string().min(1),
        cap: capSchema,
      })
      .strict(),
    z
      .object({
        ...accountOverrideBaseShape,
        kind: z.literal('cost_amount'),
        costId: z.string().min(1),
        amountMinor: z.number().int().nonnegative(),
      })
      .strict(),
  ])
  .superRefine((value, context) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo precedes effectiveFrom',
      });
    if (value.provenance === 'issuer_document' && !value.source)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'issuer_document overrides require a source',
      });
  });

export const rewardAccountTermsRecordSchema: z.ZodType<RewardAccountTermsRecord> = z
  .object({
    id: z.string().min(1),
    accountId: z.number().int().positive(),
    productId: z.string().min(1),
    variantId: z.string().min(1).optional(),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional(),
    observedAt: z.string().min(1),
    recordedAt: z.string().min(1),
    provenance: z.enum(['issuer_document', 'user_supplied']),
    source: sourceSchema.optional(),
    accountOpenedDate: isoDateSchema.optional(),
    cardmemberYearAnchorDate: isoDateSchema.optional(),
    notes: z.string().optional(),
    overrides: z.array(rewardAccountTermOverrideSchema),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo precedes effectiveFrom',
      });
    if (value.provenance === 'issuer_document' && !value.source)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'issuer_document account terms require a source',
      });
    const ids = value.overrides.map((override) => override.id);
    if (new Set(ids).size !== ids.length)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'override IDs must be unique' });
    for (const override of value.overrides) {
      if (
        override.effectiveFrom < value.effectiveFrom ||
        (value.effectiveTo !== undefined &&
          (override.effectiveTo ?? override.effectiveFrom) > value.effectiveTo)
      )
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `override ${override.id} falls outside its account terms period`,
        });
    }
  });

const accountOfferPayoutSchema: z.ZodType<RewardAccountOfferPayout> = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('statement_credit'), amountMinor: z.number().int().positive() })
    .strict(),
  z
    .object({
      kind: z.literal('reward_units'),
      rewardCurrencyId: z.string().min(1),
      units: ratioSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('earn_rate_bonus'),
      rewardCurrencyId: z.string().min(1),
      rate: ratioSchema,
      maxSpendMinor: z.number().int().positive().optional(),
    })
    .strict(),
]);

export const rewardAccountOfferSchema: z.ZodType<RewardAccountOffer> = z
  .object({
    id: z.string().min(1),
    accountId: z.number().int().positive(),
    productId: z.string().min(1),
    kind: z.enum(['targeted_earn_bonus', 'retention']),
    label: z.string().min(1),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional(),
    windowAnchor: z.enum(['effective_from', 'accepted_at', 'activated_at']),
    spendWindowDays: z.number().int().positive().optional(),
    minimumSpendMinor: z.number().int().nonnegative().optional(),
    qualification: acquisitionQualificationSchema.optional(),
    payout: accountOfferPayoutSchema,
    payoutDelayDays: z.number().int().nonnegative().optional(),
    acceptanceRequired: z.boolean(),
    activationRequired: z.boolean(),
    stackingGroupId: z.string().min(1),
    stacking: z.enum(['stackable', 'exclusive']),
    spendPolicy: z.enum(['shared', 'exclusive']),
    priority: z.number().int().nonnegative(),
    provenance: z.enum(['issuer_document', 'user_supplied']),
    observedAt: z.string().min(1),
    source: sourceSchema.optional(),
    notes: z.string().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo precedes effectiveFrom',
      });
    if (value.provenance === 'issuer_document' && !value.source)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'issuer_document offers require a source',
      });
    if (value.windowAnchor === 'accepted_at' && !value.acceptanceRequired)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'accepted_at requires acceptance' });
    if (value.windowAnchor === 'activated_at' && !value.activationRequired)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'activated_at requires activation',
      });
    if (
      (value.minimumSpendMinor !== undefined || value.payout.kind === 'earn_rate_bonus') &&
      value.spendWindowDays === undefined &&
      value.effectiveTo === undefined
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'spend-based offers require a bounded window',
      });
  });

export const rewardAccountOfferStateSchema: z.ZodType<RewardAccountOfferState> = z
  .object({
    offerId: z.string().min(1),
    accountId: z.number().int().positive(),
    received: z.enum(['unknown', 'no', 'yes']),
    accepted: z.enum(['unknown', 'no', 'yes']),
    acceptedAt: isoDateSchema.optional(),
    activated: z.enum(['unknown', 'no', 'yes']),
    activatedAt: isoDateSchema.optional(),
    payoutStatus: z.enum(['unknown', 'not_received', 'received']),
    payoutReceivedDate: isoDateSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.accepted === 'yes' && !value.acceptedAt)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'acceptedAt is required when accepted',
      });
    if (value.activated === 'yes' && !value.activatedAt)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'activatedAt is required when activated',
      });
    if (value.payoutStatus === 'received' && !value.payoutReceivedDate)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'payoutReceivedDate is required when payout was received',
      });
  });

const relationshipAccountKindSchema = z.enum([
  'checking',
  'savings',
  'investment',
  'retirement',
  'cash_management',
  'other',
]);

const relationshipOwnershipScopeSchema = z.enum(['individual', 'household']);

const relationshipMeasurementPolicySchema: z.ZodType<RewardRelationshipMeasurementPolicy> =
  z.discriminatedUnion('method', [
    z.object({ method: z.literal('current_balance') }),
    z.object({ method: z.literal('daily_average'), lookbackDays: z.number().int().positive() }),
    z.object({
      method: z.literal('monthly_average'),
      lookbackMonths: z.number().int().positive(),
    }),
    z.object({ method: z.literal('issuer_reported_tier') }),
  ]);

const relationshipBenefitBaseSchema = z.object({
  id: z.string().min(1),
  productId: z.string().min(1),
  priority: z.number().int().nonnegative(),
});

const positiveRelationshipRatioSchema = ratioSchema.refine((value) => value.numerator > 0, {
  message: 'Relationship benefit ratio must be positive',
});

const relationshipBenefitSchema: z.ZodType<RewardRelationshipBenefit> = z.discriminatedUnion(
  'kind',
  [
    relationshipBenefitBaseSchema.extend({
      kind: z.literal('reward_multiplier'),
      ruleIds: z.array(z.string().min(1)).min(1),
      multiplier: positiveRelationshipRatioSchema,
    }),
    relationshipBenefitBaseSchema.extend({
      kind: z.literal('reward_rate_addition'),
      ruleIds: z.array(z.string().min(1)).min(1),
      rewardCurrencyId: z.string().min(1),
      rate: positiveRelationshipRatioSchema,
    }),
    relationshipBenefitBaseSchema.extend({
      kind: z.literal('fee_waiver'),
      costIds: z.array(z.string().min(1)).min(1),
      qualificationTiming: z.enum(['period_start', 'period_end']),
    }),
    relationshipBenefitBaseSchema.extend({
      kind: z.literal('fee_credit'),
      costIds: z.array(z.string().min(1)).min(1),
      amountMinor: z.number().int().positive(),
      qualificationTiming: z.enum(['period_start', 'period_end']),
    }),
  ],
);

export const rewardRelationshipProgramVersionSchema: z.ZodType<RewardRelationshipProgramVersion> = z
  .object({
    id: z.string().min(1),
    programId: z.string().min(1),
    displayName: z.string().min(1),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional(),
    recordedAt: z.string().min(1),
    supersedesVersionId: z.string().min(1).optional(),
    region: z.string().min(1),
    currency: z.string().regex(/^[A-Z]{3}$/),
    ownershipScope: relationshipOwnershipScopeSchema,
    qualifyingAccountKinds: z.array(relationshipAccountKindSchema).min(1),
    requiredAccountKinds: z.array(relationshipAccountKindSchema).optional(),
    measurementPolicy: relationshipMeasurementPolicySchema,
    tiers: z
      .array(
        z.object({
          id: z.string().min(1),
          label: z.string().min(1),
          minimumBalanceMinor: z.number().int().nonnegative(),
          benefits: z.array(relationshipBenefitSchema),
        }),
      )
      .min(1),
    sources: z.array(sourceSchema).optional(),
    dataQuality: z.enum(['verified', 'partial', 'user_supplied']).optional(),
  })
  .superRefine((value, context) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo precedes effectiveFrom',
      });
    if (new Set(value.qualifyingAccountKinds).size !== value.qualifyingAccountKinds.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'qualifyingAccountKinds must be unique',
      });
    if (
      value.requiredAccountKinds &&
      (new Set(value.requiredAccountKinds).size !== value.requiredAccountKinds.length ||
        value.requiredAccountKinds.some((kind) => !value.qualifyingAccountKinds.includes(kind)))
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'requiredAccountKinds must be unique qualifying account kinds',
      });
    const tierIds = value.tiers.map((tier) => tier.id);
    if (new Set(tierIds).size !== tierIds.length)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'tier IDs must be unique' });
    const thresholds = value.tiers.map((tier) => tier.minimumBalanceMinor);
    if (new Set(thresholds).size !== thresholds.length)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'tier thresholds must be unique' });
    for (const tier of value.tiers) {
      const benefitIds = tier.benefits.map((benefit) => benefit.id);
      if (new Set(benefitIds).size !== benefitIds.length)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `benefit IDs must be unique in tier ${tier.id}`,
        });
      const priorities = tier.benefits.map((benefit) => benefit.priority);
      if (new Set(priorities).size !== priorities.length)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `benefit priorities must be unique in tier ${tier.id}`,
        });
      for (const benefit of tier.benefits) {
        const targetIds = 'ruleIds' in benefit ? benefit.ruleIds : benefit.costIds;
        if (new Set(targetIds).size !== targetIds.length)
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: `benefit targets must be unique in ${benefit.id}`,
          });
      }
    }
  });

const relationshipProfileBaseSchema = z.object({
  id: z.string().min(1),
  programId: z.string().min(1),
  programVersionId: z.string().min(1).optional(),
  effectiveFrom: isoDateSchema,
  effectiveTo: isoDateSchema.optional(),
  ownershipScope: relationshipOwnershipScopeSchema,
  notes: z.string().optional(),
});

const relationshipBalanceSampleSchema: z.ZodType<RewardRelationshipBalanceSample> = z.object({
  accountId: z.number().int().positive(),
  accountKind: relationshipAccountKindSchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  date: isoDateSchema,
  balanceMinor: z.number().int(),
});

export const rewardRelationshipProfileSchema: z.ZodType<RewardRelationshipProfile> = z
  .discriminatedUnion('evidenceMode', [
    relationshipProfileBaseSchema.extend({
      evidenceMode: z.literal('linked_accounts'),
      accountIds: z.array(z.number().int().positive()).min(1),
      balanceSamples: z.array(relationshipBalanceSampleSchema),
    }),
    relationshipProfileBaseSchema.extend({
      evidenceMode: z.literal('manual_balance'),
      balanceMinor: z.number().int(),
      currency: z.string().regex(/^[A-Z]{3}$/),
      measurementDate: isoDateSchema,
    }),
    relationshipProfileBaseSchema.extend({
      evidenceMode: z.literal('issuer_reported_tier'),
      tierId: z.string().min(1),
      measurementDate: isoDateSchema,
    }),
  ])
  .superRefine((value, context) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo precedes effectiveFrom',
      });
    if (value.evidenceMode !== 'linked_accounts') return;
    if (new Set(value.accountIds).size !== value.accountIds.length)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'accountIds must be unique' });
    const accountIds = new Set(value.accountIds);
    if (value.balanceSamples.some((sample) => !accountIds.has(sample.accountId)))
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'balanceSamples must reference an included account',
      });
  });

const activationWorkflowSchema: z.ZodType<RewardActivationWorkflow> = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  electionKeys: z.array(z.string().min(1)).min(1),
  cadence: z.enum(['monthly', 'quarterly', 'annual']),
  activationWindowDays: z.number().int().nonnegative(),
  helpUrl: z.string().url().optional(),
});

const redemptionOptionSchema: z.ZodType<RewardRedemptionOption> = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(['cash', 'statement_credit', 'travel_portal', 'gift_card']),
  rewardCurrencyId: z.string().min(1),
  value: ratioSchema,
  cashFloor: z.boolean().optional(),
  transfer: z
    .object({
      partnerId: z.string().min(1),
      partnerName: z.string().min(1),
      destinationCurrencyId: z.string().min(1),
      ratio: ratioSchema,
      bonuses: z
        .array(
          z.object({
            id: z.string().min(1),
            label: z.string().min(1),
            effectiveFrom: isoDateSchema,
            effectiveTo: isoDateSchema.optional(),
            bonusRate: ratioSchema,
          }),
        )
        .optional(),
      minimumTransferUnits: ratioSchema.optional(),
      expirationDays: z.number().int().nonnegative().optional(),
      forfeiture: z.enum(['none', 'on_expiration', 'on_account_closure']).optional(),
    })
    .optional(),
  minimumRedemptionUnits: ratioSchema.optional(),
});

export const rewardValuationProfileSchema: z.ZodType<RewardValuationProfile> = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  valuations: z.record(ratioSchema),
  allowedRedemptionOptionIds: z.array(z.string().min(1)).min(1).optional(),
});

export const rewardFxRateAssumptionSchema: z.ZodType<RewardFxRateAssumption> = z
  .object({
    id: z.string().min(1),
    sourceCurrency: z.string().regex(/^[A-Z]{3}$/),
    targetCurrency: z.string().regex(/^[A-Z]{3}$/),
    rate: ratioSchema,
    rounding: z.enum(['floor', 'nearest', 'ceil']),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional(),
    observedAt: z.string().min(1),
    provenance: z.enum(['issuer_settlement', 'user_supplied']),
  })
  .superRefine((value, context) => {
    if (value.sourceCurrency === value.targetCurrency)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'FX source and target currencies must differ',
      });
    if (value.rate.numerator <= 0)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'FX rate must be positive' });
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo precedes effectiveFrom',
      });
  });

export const rewardSpendItemSchema: z.ZodType<RewardSpendItem> = z
  .object({
    id: z.string().min(1),
    date: isoDateSchema,
    originalDate: isoDateSchema.optional(),
    amountMinor: z
      .number()
      .int()
      .safe()
      .refine((value) => value !== 0),
    currency: z.string().regex(/^[A-Z]{3}$/),
    foreignTransaction: z
      .object({
        status: z.enum(['domestic', 'foreign', 'unknown']),
        provenance: z.enum(['issuer_settlement', 'imported', 'user_supplied']),
        originalAmountMinor: z
          .number()
          .int()
          .safe()
          .refine((value) => value !== 0)
          .optional(),
        originalCurrency: z
          .string()
          .regex(/^[A-Z]{3}$/)
          .optional(),
      })
      .optional(),
    eligibility: z.enum(['eligible', 'excluded', 'ambiguous']).optional(),
    rewardCategoryId: rewardCategoryIdSchema.optional(),
    rewardCategoryConfidenceBps: z.number().int().min(0).max(10_000).optional(),
    refundOfId: z.string().min(1).optional(),
  })
  .superRefine((value, context) => {
    const foreign = value.foreignTransaction;
    if (!foreign) return;
    if ((foreign.originalAmountMinor === undefined) !== (foreign.originalCurrency === undefined))
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'original foreign amount and currency must be supplied together',
      });
    if (
      foreign.originalAmountMinor !== undefined &&
      Math.sign(foreign.originalAmountMinor) !== Math.sign(value.amountMinor)
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'original and settled amounts must have the same sign',
      });
    if (
      foreign.status === 'domestic' &&
      foreign.originalCurrency !== undefined &&
      foreign.originalCurrency !== value.currency
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'domestic spend cannot declare a different original currency',
      });
  });

export const rewardProductVersionSchema: z.ZodType<RewardProductVersion> = z.object({
  id: z.string().min(1),
  productId: z.string().min(1),
  variantId: z.string().min(1).optional(),
  displayName: z.string().min(1),
  productKind: z.enum(['credit_card', 'debit_card']),
  status: z.enum(['active', 'discontinued', 'invite_only', 'unknown']),
  currency: z.string().length(3),
  effectiveFrom: z.string().min(10),
  effectiveTo: z.string().min(10).optional(),
  recordedAt: z.string().min(1),
  supersedesVersionId: z.string().min(1).optional(),
  baseRuleId: z.string().min(1),
  rules: z.array(ruleSchema),
  redemptionOptions: z.array(redemptionOptionSchema).optional(),
  activationWorkflows: z.array(activationWorkflowSchema).optional(),
  acquisitionOffers: z.array(acquisitionOfferSchema).optional(),
  costs: z.array(costSchema).optional(),
  foreignTransactionFee: foreignTransactionFeeSchema.optional(),
  calculation: z
    .object({
      granularity: z.enum(['per_transaction', 'per_period', 'aggregate']),
      rounding: z.enum(['floor', 'nearest', 'ceil']),
    })
    .optional(),
  sources: z.array(sourceSchema).optional(),
  dataQuality: z.enum(['verified', 'partial', 'user_supplied']).optional(),
});

/** Validate a catalog/product version before it reaches the evaluator. */
export function parseRewardProductVersion(value: unknown): RewardProductVersion {
  return rewardProductVersionSchema.parse(value);
}

export function parseRewardSpendItem(value: unknown): RewardSpendItem {
  return rewardSpendItemSchema.parse(value);
}

export function parseRewardFxRateAssumption(value: unknown): RewardFxRateAssumption {
  return rewardFxRateAssumptionSchema.parse(value);
}

export function parseRewardAcquisitionProfile(value: unknown): RewardAcquisitionProfile {
  return rewardAcquisitionProfileSchema.parse(value);
}

export function parseRewardAcquisitionOffer(value: unknown): RewardAcquisitionOffer {
  return rewardAcquisitionOfferSchema.parse(value);
}

export function parseRewardRelationshipProgramVersion(
  value: unknown,
): RewardRelationshipProgramVersion {
  return rewardRelationshipProgramVersionSchema.parse(value);
}

export function parseRewardRelationshipProfile(value: unknown): RewardRelationshipProfile {
  return rewardRelationshipProfileSchema.parse(value);
}

export function parseRewardAccountTermsRecord(value: unknown): RewardAccountTermsRecord {
  return rewardAccountTermsRecordSchema.parse(value);
}

export function parseRewardAccountOffer(value: unknown): RewardAccountOffer {
  return rewardAccountOfferSchema.parse(value);
}

export function parseRewardAccountOfferState(value: unknown): RewardAccountOfferState {
  return rewardAccountOfferStateSchema.parse(value);
}

/** Validate a user-supplied effective-dated category election. */
export function parseRewardCategoryElection(value: unknown): RewardCategoryElection {
  return rewardCategoryElectionSchema.parse(value);
}

/** Validate a user valuation profile before it reaches the evaluator. */
export function parseRewardValuationProfile(value: unknown): RewardValuationProfile {
  return rewardValuationProfileSchema.parse(value);
}
