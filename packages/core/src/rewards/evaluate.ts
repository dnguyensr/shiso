import type {
  ProductCost,
  RewardCalculation,
  RewardEvaluation,
  RewardEvaluationContext,
  RewardEvaluationPeriod,
  RewardEvaluationStatus,
  RewardProductVersion,
  RewardProductTimeline,
  RewardRule,
  RewardSegment,
  RewardSpendItem,
  RewardWarning,
  RewardWarningCode,
  RewardCapUsage,
  PortfolioAllocation,
  PortfolioEvaluation,
  RewardCategoryElection,
  RewardValuationApplication,
  RewardRedemptionOption,
  RewardTransferBonus,
  RewardRelationshipBenefit,
  RewardRelationshipEvaluation,
  RewardRelationshipProgramVersion,
  RewardRelationshipTier,
  RewardRelationshipTierResolution,
  RewardCurrencyConversionApplication,
  RewardForeignTransactionFeeLine,
  RewardFxRateAssumption,
} from './types.js';
import { resolveRewardRelationshipTiers } from './relationship.js';

type BigFraction = { num: bigint; den: bigint };

interface InternalSegment {
  spendItemId: string;
  date: string;
  periodKey: string;
  ruleId: string;
  amountMinor: number;
  rawReward: BigFraction;
  baseRawReward: BigFraction;
  rewardUnits: BigFraction;
  valuation: RewardValuationApplication;
  capPoolId?: string;
  reversibleAmount: number;
  relationshipBenefitIds: string[];
  relationshipBenefitStages: { benefitId: string; rawDelta: BigFraction }[];
  relationshipTierId?: string;
}

interface LedgerState {
  capUsage: Map<string, number>;
  appliedByItem: Map<string, InternalSegment[]>;
}

interface ForeignFeeLedgerEntry {
  remainingBasisMinor: number;
  remainingFeeMinor: number;
}

interface ProcessResult {
  segments: InternalSegment[];
  warnings: RewardWarning[];
  status: RewardEvaluationStatus;
}

interface ActiveRelationship {
  point: RewardRelationshipTierResolution;
  version?: RewardRelationshipProgramVersion;
  tier?: RewardRelationshipTier;
}

interface EvaluationRuntime {
  relationshipCache: Map<string, ActiveRelationship | undefined>;
}

function createRuntime(): EvaluationRuntime {
  return { relationshipCache: new Map() };
}

const DEFAULT_CALCULATION: RewardCalculation = {
  granularity: 'per_transaction',
  rounding: 'nearest',
};
const DAY_MS = 86_400_000;

function warning(
  code: RewardWarningCode,
  message: string,
  extra: Partial<RewardWarning> = {},
): RewardWarning {
  return { code, message, ...extra };
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}

function compareDate(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function inPeriod(date: string, period: RewardEvaluationPeriod): boolean {
  return compareDate(date, period.from) >= 0 && compareDate(date, period.to) <= 0;
}

function daysInclusive(period: RewardEvaluationPeriod): number {
  const from = Date.parse(`${period.from}T00:00:00Z`);
  const to = Date.parse(`${period.to}T00:00:00Z`);
  return Math.max(0, Math.floor((to - from) / DAY_MS) + 1);
}

function assertSafeMinor(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error(`${label} must be a non-negative safe integer`);
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x === 0n ? 1n : x;
}

function reduceFraction(num: bigint, den: bigint): BigFraction {
  if (den === 0n) throw new Error('Reward fraction denominator cannot be zero');
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  const divisor = gcd(num, den);
  return { num: num / divisor, den: den / divisor };
}

function addFraction(a: BigFraction, b: BigFraction): BigFraction {
  return reduceFraction(a.num * b.den + b.num * a.den, a.den * b.den);
}

function subtractFraction(a: BigFraction, b: BigFraction): BigFraction {
  return reduceFraction(a.num * b.den - b.num * a.den, a.den * b.den);
}

function multiplyFraction(a: BigFraction, b: BigFraction): BigFraction {
  return reduceFraction(a.num * b.num, a.den * b.den);
}

function compareFractions(a: BigFraction, b: BigFraction): number {
  const left = a.num * b.den;
  const right = b.num * a.den;
  return left < right ? -1 : left > right ? 1 : 0;
}

function ratioFromFraction(value: BigFraction): { numerator: number; denominator: number } {
  if (value.num < 0n) throw new Error('Reward ratio cannot be negative');
  return {
    numerator: toSafeNumber(value.num, 'Reward ratio numerator'),
    denominator: toSafeNumber(value.den, 'Reward ratio denominator'),
  };
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function fractionFromInteger(value: number): BigFraction {
  return { num: BigInt(value), den: 1n };
}

function fractionForRule(
  amountMinor: number,
  rule: RewardRule,
  valuation: RewardValuationApplication,
): BigFraction {
  return reduceFraction(
    BigInt(amountMinor) * BigInt(rule.earnRate.numerator) * BigInt(valuation.value.numerator),
    BigInt(rule.earnRate.denominator) * BigInt(valuation.value.denominator),
  );
}

function relationshipAt(
  context: RewardEvaluationContext,
  date: string,
  runtime?: EvaluationRuntime,
): ActiveRelationship | undefined {
  if (!context.relationship) return undefined;
  if (runtime?.relationshipCache.has(date)) return runtime.relationshipCache.get(date);
  const result = resolveRewardRelationshipTiers({
    programVersions: context.relationship.programVersions,
    profile: context.relationship.profile,
    dates: [date],
    ...(context.relationship.maxSampleAgeDays === undefined
      ? {}
      : { maxSampleAgeDays: context.relationship.maxSampleAgeDays }),
  });
  const point = result.points[0]!;
  const version = point.programVersionId
    ? context.relationship.programVersions.find(
        (candidate) => candidate.id === point.programVersionId,
      )
    : undefined;
  const tier =
    point.status === 'resolved' && point.tierId
      ? version?.tiers.find((candidate) => candidate.id === point.tierId)
      : undefined;
  const relationship = { point, version, tier };
  runtime?.relationshipCache.set(date, relationship);
  return relationship;
}

function relationshipWarnings(
  context: RewardEvaluationContext,
  relationship: ActiveRelationship | undefined,
): RewardWarning[] {
  if (!context.relationship || !relationship || relationship.point.status === 'resolved') return [];
  return relationship.point.warnings.map((item) =>
    warning(
      item.code === 'PROGRAM_VERSION_UNAVAILABLE' || item.code === 'PROGRAM_VERSION_MISMATCH'
        ? 'RELATIONSHIP_TERMS_UNAVAILABLE'
        : 'RELATIONSHIP_EVIDENCE_INCOMPLETE',
      item.message,
      { relationshipProgramId: context.relationship!.profile.programId },
    ),
  );
}

function relationshipRuleReward(
  product: RewardProductVersion,
  rule: RewardRule,
  amountMinor: number,
  valuation: RewardValuationApplication,
  relationship: ActiveRelationship | undefined,
): {
  rawReward: BigFraction;
  baseRawReward: BigFraction;
  rewardUnits: BigFraction;
  benefitIds: string[];
  benefitStages: { benefitId: string; rawDelta: BigFraction }[];
  tierId?: string;
} {
  const baseRawReward = fractionForRule(amountMinor, rule, valuation);
  const baseRewardUnits = reduceFraction(
    BigInt(amountMinor) * BigInt(rule.earnRate.numerator),
    BigInt(rule.earnRate.denominator),
  );
  if (!relationship?.tier || relationship.point.status !== 'resolved')
    return {
      rawReward: baseRawReward,
      baseRawReward,
      rewardUnits: baseRewardUnits,
      benefitIds: [],
      benefitStages: [],
    };
  let rate = {
    num: BigInt(rule.earnRate.numerator),
    den: BigInt(rule.earnRate.denominator),
  };
  const benefitIds: string[] = [];
  const benefitStages: { benefitId: string; rawDelta: BigFraction }[] = [];
  const benefits = [...relationship.tier.benefits]
    .filter(
      (
        benefit,
      ): benefit is Extract<
        RewardRelationshipBenefit,
        { kind: 'reward_multiplier' | 'reward_rate_addition' }
      > =>
        benefit.productId === product.productId &&
        (benefit.kind === 'reward_multiplier' || benefit.kind === 'reward_rate_addition') &&
        benefit.ruleIds.includes(rule.id),
    )
    .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id));
  for (const benefit of benefits) {
    const before = multiplyFraction(multiplyFraction(fractionFromInteger(amountMinor), rate), {
      num: BigInt(valuation.value.numerator),
      den: BigInt(valuation.value.denominator),
    });
    if (benefit.kind === 'reward_multiplier')
      rate = multiplyFraction(rate, {
        num: BigInt(benefit.multiplier.numerator),
        den: BigInt(benefit.multiplier.denominator),
      });
    else {
      if (benefit.rewardCurrencyId !== rule.rewardCurrencyId) continue;
      rate = addFraction(rate, {
        num: BigInt(benefit.rate.numerator),
        den: BigInt(benefit.rate.denominator),
      });
    }
    benefitIds.push(benefit.id);
    const after = multiplyFraction(multiplyFraction(fractionFromInteger(amountMinor), rate), {
      num: BigInt(valuation.value.numerator),
      den: BigInt(valuation.value.denominator),
    });
    benefitStages.push({ benefitId: benefit.id, rawDelta: subtractFraction(after, before) });
  }
  if (benefitIds.length === 0)
    return {
      rawReward: baseRawReward,
      baseRawReward,
      rewardUnits: baseRewardUnits,
      benefitIds,
      benefitStages,
    };
  const rewardUnits = multiplyFraction(fractionFromInteger(amountMinor), rate);
  const rawReward = multiplyFraction(rewardUnits, {
    num: BigInt(valuation.value.numerator),
    den: BigInt(valuation.value.denominator),
  });
  return {
    rawReward,
    baseRawReward,
    rewardUnits,
    benefitIds,
    benefitStages,
    tierId: relationship.tier.id,
  };
}

function activeTransferBonus(
  option: RewardRedemptionOption,
  date: string,
): RewardTransferBonus | undefined {
  return [...(option.transfer?.bonuses ?? [])]
    .filter(
      (bonus) => bonus.effectiveFrom <= date && (!bonus.effectiveTo || bonus.effectiveTo >= date),
    )
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
}

function resolveRuleValuation(
  product: RewardProductVersion,
  rule: RewardRule,
  context: RewardEvaluationContext,
  date: string,
): RewardValuationApplication | null {
  const option = rule.redemptionOptionId
    ? product.redemptionOptions?.find((candidate) => candidate.id === rule.redemptionOptionId)
    : undefined;
  if (rule.redemptionOptionId && !option)
    return {
      rewardCurrencyId: rule.rewardCurrencyId,
      value: rule.redemptionValue,
      source: 'rule_default',
    };
  if (
    option &&
    context.valuationProfile?.allowedRedemptionOptionIds &&
    !context.valuationProfile.allowedRedemptionOptionIds.includes(option.id)
  )
    return null;
  const transfer = option?.transfer;
  const profileValue =
    (option && context.valuationProfile?.valuations[option.id]) ??
    (transfer?.destinationCurrencyId
      ? context.valuationProfile?.valuations[transfer.destinationCurrencyId]
      : undefined) ??
    context.valuationProfile?.valuations[rule.rewardCurrencyId];
  const source = profileValue ? 'profile' : option ? 'catalog_option' : 'rule_default';
  const baseValue = profileValue ?? option?.value ?? rule.redemptionValue;
  const bonus = option ? activeTransferBonus(option, date) : undefined;
  const transferFactor = transfer
    ? multiplyFraction(
        { num: BigInt(transfer.ratio.numerator), den: BigInt(transfer.ratio.denominator) },
        bonus
          ? {
              num: BigInt(bonus.bonusRate.denominator + bonus.bonusRate.numerator),
              den: BigInt(bonus.bonusRate.denominator),
            }
          : { num: 1n, den: 1n },
      )
    : { num: 1n, den: 1n };
  const effectiveValue = ratioFromFraction(
    multiplyFraction(
      { num: BigInt(baseValue.numerator), den: BigInt(baseValue.denominator) },
      transferFactor,
    ),
  );
  return {
    rewardCurrencyId: rule.rewardCurrencyId,
    ...(option
      ? {
          redemptionOptionId: option.id,
          label: option.label,
          kind: option.kind,
          ...(transfer
            ? {
                transferPartnerId: transfer.partnerId,
                transferRatio: transfer.ratio,
                ...(bonus ? { transferBonusId: bonus.id, transferBonusRate: bonus.bonusRate } : {}),
                ...(transfer.expirationDays === undefined
                  ? {}
                  : { expirationDays: transfer.expirationDays }),
                ...(transfer.forfeiture ? { forfeiture: transfer.forfeiture } : {}),
              }
            : {}),
          ...((option.minimumRedemptionUnits ?? transfer?.minimumTransferUnits)
            ? {
                minimumRedemptionUnits:
                  option.minimumRedemptionUnits ?? transfer?.minimumTransferUnits,
              }
            : {}),
          ...(option.transfer?.expirationDays === undefined
            ? {}
            : { expirationDays: option.transfer.expirationDays }),
          ...(option.transfer?.forfeiture ? { forfeiture: option.transfer.forfeiture } : {}),
        }
      : {}),
    value: effectiveValue,
    source,
  };
}

function floorDiv(num: bigint, den: bigint): bigint {
  const quotient = num / den;
  const remainder = num % den;
  return remainder !== 0n && num < 0n ? quotient - 1n : quotient;
}

function ceilDiv(num: bigint, den: bigint): bigint {
  const quotient = num / den;
  const remainder = num % den;
  return remainder !== 0n && num > 0n ? quotient + 1n : quotient;
}

function roundFraction(value: BigFraction, mode: 'floor' | 'nearest' | 'ceil'): bigint {
  if (mode === 'floor') return floorDiv(value.num, value.den);
  if (mode === 'ceil') return ceilDiv(value.num, value.den);
  const sign = value.num < 0n ? -1n : 1n;
  const abs = value.num < 0n ? -value.num : value.num;
  return sign * ((abs * 2n + value.den) / (2n * value.den));
}

function toSafeNumber(value: bigint, label: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${label} exceeded the safe integer range`);
  return number;
}

function validPositiveRatio(value: { numerator: number; denominator: number }): boolean {
  return (
    Number.isInteger(value.numerator) &&
    value.numerator > 0 &&
    Number.isInteger(value.denominator) &&
    value.denominator > 0
  );
}

function activeFxRates(
  rates: readonly RewardFxRateAssumption[] | undefined,
  sourceCurrency: string,
  targetCurrency: string,
  date: string,
): RewardFxRateAssumption[] {
  return (rates ?? []).filter(
    (rate) =>
      rate.sourceCurrency === sourceCurrency &&
      rate.targetCurrency === targetCurrency &&
      rate.effectiveFrom <= date &&
      (rate.effectiveTo === undefined || rate.effectiveTo >= date),
  );
}

function normalizeSpendCurrency(
  item: RewardSpendItem,
  settlementCurrency: string,
  context: RewardEvaluationContext,
): {
  item?: RewardSpendItem;
  conversion?: RewardCurrencyConversionApplication;
  warnings: RewardWarning[];
  status: RewardEvaluationStatus;
} {
  const sourceCurrency = item.currency.toUpperCase();
  const targetCurrency = settlementCurrency.toUpperCase();
  if (sourceCurrency === targetCurrency)
    return {
      item: item.currency === targetCurrency ? item : { ...item, currency: targetCurrency },
      warnings: [],
      status: 'eligible',
    };

  const rates = activeFxRates(context.fxRates, sourceCurrency, targetCurrency, item.date);
  if (rates.length === 0)
    return {
      warnings: [
        warning(
          'MISSING_FX_RATE',
          `Spend item ${item.id} needs a local ${sourceCurrency} to ${targetCurrency} FX assumption on ${item.date}`,
          { spendItemId: item.id },
        ),
      ],
      status: 'provisional',
    };
  if (rates.length > 1)
    return {
      warnings: [
        warning(
          'AMBIGUOUS_FX_RATE',
          `Spend item ${item.id} has ${rates.length} overlapping ${sourceCurrency} to ${targetCurrency} FX assumptions`,
          { spendItemId: item.id },
        ),
      ],
      status: 'provisional',
    };
  const rate = rates[0]!;
  if (
    !validPositiveRatio(rate.rate) ||
    !isIsoDate(rate.effectiveFrom) ||
    (rate.effectiveTo !== undefined &&
      (!isIsoDate(rate.effectiveTo) || rate.effectiveTo < rate.effectiveFrom))
  )
    return {
      warnings: [
        warning('INVALID_FX_RATE', `FX assumption ${rate.id} has invalid dates or ratio`, {
          spendItemId: item.id,
        }),
      ],
      status: 'provisional',
    };

  const settledAmountMinor = toSafeNumber(
    roundFraction(
      reduceFraction(
        BigInt(item.amountMinor) * BigInt(rate.rate.numerator),
        BigInt(rate.rate.denominator),
      ),
      rate.rounding,
    ),
    `FX conversion for ${item.id}`,
  );
  if (settledAmountMinor === 0)
    return {
      warnings: [
        warning('INVALID_FX_RATE', `FX conversion for ${item.id} rounded to zero`, {
          spendItemId: item.id,
        }),
      ],
      status: 'provisional',
    };
  return {
    item: { ...item, amountMinor: settledAmountMinor, currency: targetCurrency },
    conversion: {
      spendItemId: item.id,
      sourceAmountMinor: item.amountMinor,
      sourceCurrency,
      settledAmountMinor,
      settlementCurrency: targetCurrency,
      fxRateId: rate.id,
      rate: rate.rate,
      rounding: rate.rounding,
      effectiveFrom: rate.effectiveFrom,
      ...(rate.effectiveTo ? { effectiveTo: rate.effectiveTo } : {}),
      observedAt: rate.observedAt,
      provenance: rate.provenance,
    },
    warnings: [],
    status: 'eligible',
  };
}

function foreignFeeAmount(
  basisMinor: number,
  rate: { numerator: number; denominator: number },
  rounding: 'floor' | 'nearest' | 'ceil',
): number {
  return toSafeNumber(
    roundFraction(
      reduceFraction(
        BigInt(Math.abs(basisMinor)) * BigInt(rate.numerator),
        BigInt(rate.denominator),
      ),
      rounding,
    ),
    'Foreign transaction fee',
  );
}

function foreignFeeForItem(
  product: RewardProductVersion,
  item: RewardSpendItem,
  ledger: Map<string, ForeignFeeLedgerEntry>,
): {
  line?: RewardForeignTransactionFeeLine;
  warnings: RewardWarning[];
  status: RewardEvaluationStatus;
} {
  const terms = product.foreignTransactionFee;
  if (!terms) return { warnings: [], status: 'eligible' };
  if (!validPositiveRatio(terms.rate))
    return {
      warnings: [
        warning('INVALID_SPEND', `Foreign transaction fee ${terms.id} has an invalid rate`, {
          spendItemId: item.id,
        }),
      ],
      status: 'provisional',
    };

  if (item.amountMinor < 0) {
    if (terms.refundPolicy === 'not_refunded') return { warnings: [], status: 'eligible' };
    if (terms.refundPolicy === 'unknown')
      return {
        warnings: [
          warning(
            'FOREIGN_FEE_REFUND_UNKNOWN',
            `Foreign fee refund behavior is unknown for ${item.id}`,
            { spendItemId: item.id },
          ),
        ],
        status: 'provisional',
      };
    const original = item.refundOfId ? ledger.get(item.refundOfId) : undefined;
    if (!original)
      return {
        warnings: [
          warning(
            'FOREIGN_FEE_REFUND_UNMODELED',
            `Foreign fee reversal for ${item.id} has no linked fee-bearing purchase`,
            { spendItemId: item.id },
          ),
        ],
        status: 'provisional',
      };
    const basisMinor = Math.min(Math.abs(item.amountMinor), original.remainingBasisMinor);
    const amountMinor =
      basisMinor === original.remainingBasisMinor
        ? original.remainingFeeMinor
        : Math.min(
            original.remainingFeeMinor,
            foreignFeeAmount(basisMinor, terms.rate, terms.rounding),
          );
    original.remainingBasisMinor -= basisMinor;
    original.remainingFeeMinor -= amountMinor;
    return {
      line: {
        feeId: terms.id,
        label: terms.label,
        spendItemId: item.id,
        basisMinor: -basisMinor,
        amountMinor: -amountMinor,
        rate: terms.rate,
        refundPolicy: terms.refundPolicy,
        refundOfId: item.refundOfId!,
      },
      warnings: [],
      status: 'eligible',
    };
  }

  const status = item.foreignTransaction?.status ?? 'unknown';
  if (status === 'domestic') return { warnings: [], status: 'eligible' };
  if (status !== 'foreign')
    return {
      warnings: [
        warning(
          'FOREIGN_STATUS_UNKNOWN',
          `Foreign transaction status is unknown for ${item.id}; no foreign fee was assumed`,
          { spendItemId: item.id },
        ),
      ],
      status: 'provisional',
    };

  const amountMinor = foreignFeeAmount(item.amountMinor, terms.rate, terms.rounding);
  ledger.set(item.id, {
    remainingBasisMinor: item.amountMinor,
    remainingFeeMinor: amountMinor,
  });
  return {
    line: {
      feeId: terms.id,
      label: terms.label,
      spendItemId: item.id,
      basisMinor: item.amountMinor,
      amountMinor,
      rate: terms.rate,
      refundPolicy: terms.refundPolicy,
    },
    warnings: [],
    status: 'eligible',
  };
}

export function rewardCapPeriodKey(
  date: string,
  cap: NonNullable<RewardRule['cap']>,
): string | null {
  switch (cap.period) {
    case 'none':
      return 'all';
    case 'calendar_month':
      return date.slice(0, 7);
    case 'calendar_quarter': {
      const month = Number(date.slice(5, 7));
      return `${date.slice(0, 4)}-Q${Math.floor((month - 1) / 3) + 1}`;
    }
    case 'calendar_year':
      return date.slice(0, 4);
    case 'cardmember_year': {
      if (!cap.anchorDate || !isIsoDate(cap.anchorDate)) return null;
      const [, monthText, dayText] = cap.anchorDate.split('-');
      const month = Number(monthText);
      const day = Number(dayText);
      let year = Number(date.slice(0, 4));
      const anniversary = (candidateYear: number): string => {
        // February 29 cardmember anniversaries use February 28 in non-leap years.
        const lastDay = new Date(Date.UTC(candidateYear, month, 0)).getUTCDate();
        return `${candidateYear}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
      };
      if (anniversary(year) > date) year -= 1;
      return anniversary(year);
    }
  }
}

function capPoolId(cap: NonNullable<RewardRule['cap']>): string {
  return cap.sharedPoolId ?? cap.id;
}

function usageKey(poolId: string, capPeriodKey: string): string {
  return `${poolId}::${capPeriodKey}`;
}

function requirementState(
  requirements: RewardRule['requirements'],
  facts: RewardEvaluationContext['facts'],
): 'met' | 'unmet' | 'unknown' {
  if (!requirements || requirements.length === 0) return 'met';
  let unknown = false;
  for (const requirement of requirements) {
    const actual = facts?.[requirement.key];
    if (actual === undefined) {
      unknown = true;
      continue;
    }
    if (requirement.expected === undefined ? !actual : actual !== requirement.expected)
      return 'unmet';
  }
  return unknown ? 'unknown' : 'met';
}

function activeCategoryElection(
  elections: readonly RewardCategoryElection[] | undefined,
  key: string,
  date: string,
): RewardCategoryElection | undefined {
  return [...(elections ?? [])]
    .filter(
      (election) =>
        election.key === key &&
        election.effectiveFrom <= date &&
        (!election.effectiveTo || election.effectiveTo >= date),
    )
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
}

function categoryRuleState(
  rule: RewardRule,
  item: RewardSpendItem,
  context: RewardEvaluationContext,
): { state: 'matched' | 'not_matched' | 'unknown'; warning?: RewardWarning } {
  if (rule.scope === 'all_eligible_purchases') return { state: 'matched' };
  if (!rule.categoryIds || rule.categoryIds.length === 0)
    return {
      state: 'unknown',
      warning: warning('INVALID_CATEGORY_ELECTION', `Category rule ${rule.id} has no categories`, {
        ruleId: rule.id,
        spendItemId: item.id,
      }),
    };
  if (!item.rewardCategoryId)
    return {
      state: 'unknown',
      warning: warning(
        'MISSING_CATEGORY',
        `Reward category is missing for ${item.id}; using the rule fallback when available`,
        { ruleId: rule.id, spendItemId: item.id },
      ),
    };
  if (!rule.categoryIds.includes(item.rewardCategoryId)) return { state: 'not_matched' };
  if (!rule.electionKey) return { state: 'matched' };
  const election = activeCategoryElection(context.categoryElections, rule.electionKey, item.date);
  if (!election)
    return {
      state: 'unknown',
      warning: warning(
        'MISSING_CATEGORY_ELECTION',
        `Category election ${rule.electionKey} is missing for ${item.date}; using the rule fallback when available`,
        { ruleId: rule.id, spendItemId: item.id },
      ),
    };
  if (election.maxSelections !== undefined && election.categoryIds.length > election.maxSelections)
    return {
      state: 'unknown',
      warning: warning(
        'INVALID_CATEGORY_ELECTION',
        `Category election ${election.key} exceeds its ${election.maxSelections} selection limit`,
        { ruleId: rule.id, spendItemId: item.id },
      ),
    };
  return election.categoryIds.includes(item.rewardCategoryId)
    ? { state: 'matched' }
    : { state: 'not_matched' };
}

function validateRules(product: RewardProductVersion): RewardWarning[] {
  const warnings: RewardWarning[] = [];
  const ids = new Set<string>();
  for (const rule of product.rules) {
    if (ids.has(rule.id))
      warnings.push(
        warning('UNKNOWN_RULE', `Duplicate reward rule id: ${rule.id}`, { ruleId: rule.id }),
      );
    ids.add(rule.id);
    if (rule.scope !== 'all_eligible_purchases' && rule.scope !== 'reward_categories') {
      warnings.push(
        warning('UNSUPPORTED_SCOPE', `Reward rule ${rule.id} has an unsupported scope`, {
          ruleId: rule.id,
        }),
      );
    }
    if (rule.scope === 'reward_categories' && (!rule.categoryIds || rule.categoryIds.length === 0))
      warnings.push(
        warning('INVALID_CATEGORY_ELECTION', `Category rule ${rule.id} has no categories`, {
          ruleId: rule.id,
        }),
      );
    if (
      rule.redemptionOptionId &&
      !product.redemptionOptions?.some((option) => option.id === rule.redemptionOptionId)
    )
      warnings.push(
        warning(
          'UNKNOWN_REDEMPTION_OPTION',
          `Reward rule ${rule.id} references missing redemption option ${rule.redemptionOptionId}`,
          { ruleId: rule.id },
        ),
      );
    if (rule.electionKey && rule.scope !== 'reward_categories')
      warnings.push(
        warning(
          'INVALID_CATEGORY_ELECTION',
          `Rule ${rule.id} references an election but is not category-scoped`,
          { ruleId: rule.id },
        ),
      );
    if (rule.cap && rule.cap.metric !== 'eligible_spend') {
      warnings.push(
        warning('UNSUPPORTED_CAP', `Reward cap ${rule.cap.id} has an unsupported metric`, {
          ruleId: rule.id,
        }),
      );
    }
  }
  if (!ids.has(product.baseRuleId))
    warnings.push(warning('UNKNOWN_RULE', `Base reward rule is missing: ${product.baseRuleId}`));
  for (const rule of product.rules) {
    const visited = new Set<string>();
    let next: string | undefined = rule.id;
    while (next) {
      if (visited.has(next)) {
        warnings.push(
          warning('RULE_CYCLE', `Reward rule fallback cycle includes ${next}`, { ruleId: rule.id }),
        );
        break;
      }
      visited.add(next);
      next = product.rules.find((candidate) => candidate.id === next)?.fallbackRuleId;
    }
  }
  return warnings;
}

function resolveCostAmount(
  cost: ProductCost,
  period: RewardEvaluationPeriod,
  treatment: 'full' | 'prorated',
): number {
  assertSafeMinor(cost.amountMinor, `Cost ${cost.id}`);
  if (cost.amountMinor === 0) return 0;
  if (treatment === 'prorated') {
    const days = daysInclusive(period);
    const cadenceDays = cost.cadence === 'annual' ? 365 : cost.cadence === 'monthly' ? 30.44 : 1;
    return toSafeNumber(
      roundFraction(
        reduceFraction(
          BigInt(cost.amountMinor) * BigInt(Math.round(days * 100)),
          BigInt(Math.round(cadenceDays * 100)),
        ),
        'nearest',
      ),
      `Cost ${cost.id}`,
    );
  }
  if (cost.cadence === 'one_time') return cost.amountMinor;
  if (cost.cadence === 'annual') return daysInclusive(period) > 0 ? cost.amountMinor : 0;
  // Count each calendar month touched by the horizon. This makes a normal
  // twelve-month run charge a monthly membership twelve times.
  let year = Number(period.from.slice(0, 4));
  let month = Number(period.from.slice(5, 7));
  const endYear = Number(period.to.slice(0, 4));
  const endMonth = Number(period.to.slice(5, 7));
  let count = 0;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    count++;
    month++;
    if (month === 13) {
      month = 1;
      year++;
    }
  }
  return toSafeNumber(BigInt(cost.amountMinor) * BigInt(count), `Cost ${cost.id}`);
}

function costsFor(
  product: RewardProductVersion,
  context: RewardEvaluationContext,
  runtime?: EvaluationRuntime,
): {
  lines: {
    costId: string;
    label: string;
    amountMinor: number;
    baseAmountMinor?: number;
    relationshipBenefitMinor?: number;
    relationshipBenefitIds?: readonly string[];
    relationshipBenefits?: readonly { benefitId: string; valueMinor: number }[];
    relationshipTierId?: string;
    relationshipQualificationDate?: string;
  }[];
  total: number;
  warnings: RewardWarning[];
} {
  if (!context.includeCosts) return { lines: [], total: 0, warnings: [] };
  const treatment = context.costTreatment ?? 'full';
  const lines = (product.costs ?? [])
    .filter((cost) => cost.required)
    .map((cost) => {
      const baseAmountMinor = resolveCostAmount(cost, context.period, treatment);
      const timingBenefits = (context.relationship?.programVersions ?? [])
        .flatMap((version) => version.tiers)
        .flatMap((tier) => tier.benefits)
        .filter(
          (
            benefit,
          ): benefit is Extract<RewardRelationshipBenefit, { kind: 'fee_waiver' | 'fee_credit' }> =>
            benefit.productId === product.productId &&
            (benefit.kind === 'fee_waiver' || benefit.kind === 'fee_credit') &&
            benefit.costIds.includes(cost.id),
        );
      const qualificationDates = new Set(
        timingBenefits.map((benefit) =>
          benefit.qualificationTiming === 'period_start' ? context.period.from : context.period.to,
        ),
      );
      let amountMinor = baseAmountMinor;
      const benefitIds: string[] = [];
      const relationshipBenefits: { benefitId: string; valueMinor: number }[] = [];
      let relationshipTierId: string | undefined;
      let relationshipQualificationDate: string | undefined;
      const relationshipWarningRows: RewardWarning[] = [];
      for (const qualificationDate of [...qualificationDates].sort()) {
        const relationship = relationshipAt(context, qualificationDate, runtime);
        relationshipWarningRows.push(...relationshipWarnings(context, relationship));
        if (!relationship?.tier || relationship.point.status !== 'resolved') continue;
        const benefits = [...relationship.tier.benefits]
          .filter(
            (
              benefit,
            ): benefit is Extract<
              RewardRelationshipBenefit,
              { kind: 'fee_waiver' | 'fee_credit' }
            > =>
              benefit.productId === product.productId &&
              (benefit.kind === 'fee_waiver' || benefit.kind === 'fee_credit') &&
              benefit.costIds.includes(cost.id) &&
              (benefit.qualificationTiming === 'period_start'
                ? context.period.from
                : context.period.to) === qualificationDate,
          )
          .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id));
        for (const benefit of benefits) {
          const before = amountMinor;
          if (benefit.kind === 'fee_waiver') amountMinor = 0;
          else amountMinor = Math.max(0, amountMinor - benefit.amountMinor);
          benefitIds.push(benefit.id);
          relationshipBenefits.push({ benefitId: benefit.id, valueMinor: before - amountMinor });
          relationshipTierId = relationship.tier.id;
          relationshipQualificationDate = qualificationDate;
        }
      }
      return {
        line: {
          costId: cost.id,
          label: cost.label,
          amountMinor,
          ...(benefitIds.length > 0
            ? {
                baseAmountMinor,
                relationshipBenefitMinor: baseAmountMinor - amountMinor,
                relationshipBenefitIds: benefitIds,
                relationshipBenefits,
                relationshipTierId,
                relationshipQualificationDate,
              }
            : {}),
        },
        warnings: relationshipWarningRows,
      };
    });
  return {
    lines: lines.map((item) => item.line),
    total: lines.reduce((sum, item) => sum + item.line.amountMinor, 0),
    warnings: lines.flatMap((item) => item.warnings),
  };
}

function capUsageRows(state: LedgerState, product: RewardProductVersion): RewardCapUsage[] {
  const caps = new Map<string, NonNullable<RewardRule['cap']>>();
  for (const rule of product.rules)
    if (rule.cap) caps.set(`${capPoolId(rule.cap)}::${rule.cap.id}`, rule.cap);
  const rows: RewardCapUsage[] = [];
  for (const [key, used] of state.capUsage) {
    const [poolId, period] = key.split('::');
    const cap = [...caps.values()].find((candidate) => capPoolId(candidate) === poolId);
    if (!cap || !poolId || !period) continue;
    rows.push({
      capId: cap.id,
      poolId,
      periodKey: period,
      limitMinor: cap.amountMinor,
      usedMinor: used,
      remainingMinor: Math.max(0, cap.amountMinor - used),
    });
  }
  return rows.sort((a, b) =>
    `${a.poolId}:${a.periodKey}`.localeCompare(`${b.poolId}:${b.periodKey}`),
  );
}

function applyPositiveSpend(
  product: RewardProductVersion,
  item: RewardSpendItem,
  context: RewardEvaluationContext,
  state: LedgerState,
  runtime?: EvaluationRuntime,
): ProcessResult {
  const ruleById = new Map(product.rules.map((rule) => [rule.id, rule]));
  const segments: InternalSegment[] = [];
  const warnings: RewardWarning[] = [];
  let status: RewardEvaluationStatus = 'eligible';
  let remaining = item.amountMinor;
  let ruleId: string | undefined = product.baseRuleId;
  let guard = 0;

  while (remaining > 0 && ruleId && guard++ <= product.rules.length + 1) {
    const rule = ruleById.get(ruleId);
    if (!rule) {
      warnings.push(
        warning('UNKNOWN_RULE', `Reward rule ${ruleId} is missing`, {
          ruleId,
          spendItemId: item.id,
        }),
      );
      status = 'provisional';
      break;
    }
    if (rule.scope !== 'all_eligible_purchases') {
      const categoryState = categoryRuleState(rule, item, context);
      if (categoryState.warning) warnings.push(categoryState.warning);
      if (categoryState.state === 'unknown') status = 'provisional';
      if (categoryState.state !== 'matched') {
        ruleId = rule.fallbackRuleId;
        continue;
      }
    }
    const requirements = requirementState(rule.requirements, context.facts);
    if (requirements !== 'met') {
      warnings.push(
        warning(
          requirements === 'unknown' ? 'MISSING_PREREQUISITE' : 'UNMET_PREREQUISITE',
          requirements === 'unknown'
            ? `Prerequisite facts are missing for ${rule.id}; using its fallback when available`
            : `Prerequisites are not met for ${rule.id}; using its fallback when available`,
          { ruleId: rule.id, spendItemId: item.id },
        ),
      );
      status = requirements === 'unknown' ? 'provisional' : status;
      ruleId = rule.fallbackRuleId;
      continue;
    }

    let capPeriodKey: string | null = null;
    let poolId: string | undefined;
    let capacity = remaining;
    if (rule.cap && rule.cap.period !== 'none') {
      capPeriodKey = rewardCapPeriodKey(item.date, rule.cap);
      if (!capPeriodKey) {
        warnings.push(
          warning(
            'MISSING_CAP_ANCHOR',
            `Cardmember-year cap ${rule.cap.id} needs a valid anchor date`,
            { ruleId: rule.id, spendItemId: item.id },
          ),
        );
        status = 'provisional';
        ruleId = rule.fallbackRuleId;
        continue;
      }
      poolId = capPoolId(rule.cap);
      const key = usageKey(poolId, capPeriodKey);
      const used = state.capUsage.get(key) ?? 0;
      capacity = Math.max(0, rule.cap.amountMinor - used);
      if (capacity === 0 || (capacity < remaining && !rule.cap.splitTransactions)) {
        ruleId = rule.fallbackRuleId;
        continue;
      }
    }

    const allocated = Math.min(remaining, capacity);
    if (allocated <= 0) {
      ruleId = rule.fallbackRuleId;
      continue;
    }
    const valuation = resolveRuleValuation(product, rule, context, item.date);
    if (!valuation) {
      warnings.push(
        warning(
          'REDEMPTION_CONSTRAINT',
          `Redemption option for ${rule.id} is not allowed by the selected valuation profile; using its fallback when available`,
          { ruleId: rule.id, spendItemId: item.id },
        ),
      );
      status = 'provisional';
      ruleId = rule.fallbackRuleId;
      continue;
    }
    const relationship = relationshipAt(context, item.date, runtime);
    const relationshipWarningRows = relationshipWarnings(context, relationship);
    warnings.push(...relationshipWarningRows);
    if (relationshipWarningRows.length > 0) status = 'provisional';
    const relationshipReward = relationshipRuleReward(
      product,
      rule,
      allocated,
      valuation,
      relationship,
    );
    const segment: InternalSegment = {
      spendItemId: item.id,
      date: item.date,
      periodKey: capPeriodKey ?? 'all',
      ruleId: rule.id,
      amountMinor: allocated,
      rawReward: relationshipReward.rawReward,
      baseRawReward: relationshipReward.baseRawReward,
      rewardUnits: relationshipReward.rewardUnits,
      valuation,
      ...(poolId ? { capPoolId: poolId } : {}),
      reversibleAmount: allocated,
      relationshipBenefitIds: relationshipReward.benefitIds,
      relationshipBenefitStages: relationshipReward.benefitStages,
      ...(relationshipReward.tierId ? { relationshipTierId: relationshipReward.tierId } : {}),
    };
    segments.push(segment);
    if (rule.cap && capPeriodKey && poolId)
      state.capUsage.set(
        usageKey(poolId, capPeriodKey),
        (state.capUsage.get(usageKey(poolId, capPeriodKey)) ?? 0) + allocated,
      );
    remaining -= allocated;
    if (remaining > 0) {
      if (rule.fallbackRuleId) ruleId = rule.fallbackRuleId;
      else {
        warnings.push(
          warning('CAP_OVERFLOW_UNMODELED', `Spend exceeded ${rule.id} without a fallback rule`, {
            ruleId: rule.id,
            spendItemId: item.id,
          }),
        );
        status = 'provisional';
        break;
      }
    }
  }

  if (guard > product.rules.length + 1) {
    warnings.push(
      warning('RULE_CYCLE', `Reward rule fallback cycle prevented evaluation`, {
        spendItemId: item.id,
      }),
    );
    status = 'provisional';
  }
  state.appliedByItem.set(item.id, segments);
  return { segments, warnings, status };
}

function applyRefund(item: RewardSpendItem, state: LedgerState): ProcessResult {
  const warnings: RewardWarning[] = [];
  const segments: InternalSegment[] = [];
  if (!item.refundOfId) {
    warnings.push(
      warning('UNMODELED_REFUND', `Refund ${item.id} is not linked to an original purchase`, {
        spendItemId: item.id,
      }),
    );
    return { segments, warnings, status: 'provisional' };
  }
  let remaining = Math.abs(item.amountMinor);
  const original = state.appliedByItem.get(item.refundOfId);
  if (!original) {
    warnings.push(
      warning('UNMODELED_REFUND', `Refund ${item.id} references an unknown purchase`, {
        spendItemId: item.id,
      }),
    );
    return { segments, warnings, status: 'provisional' };
  }
  for (const source of [...original].reverse()) {
    if (remaining <= 0) break;
    const amount = Math.min(remaining, source.reversibleAmount);
    if (amount <= 0) continue;
    source.reversibleAmount -= amount;
    const ratio = reduceFraction(BigInt(amount), BigInt(source.amountMinor));
    const rawReward = multiplyFraction(source.rawReward, ratio);
    const baseRawReward = multiplyFraction(source.baseRawReward, ratio);
    const rewardUnits = multiplyFraction(source.rewardUnits, ratio);
    const refundSegment: InternalSegment = {
      spendItemId: item.id,
      date: item.date,
      periodKey: source.periodKey,
      ruleId: source.ruleId,
      amountMinor: -amount,
      rawReward: { num: -rawReward.num, den: rawReward.den },
      baseRawReward: { num: -baseRawReward.num, den: baseRawReward.den },
      rewardUnits: { num: -rewardUnits.num, den: rewardUnits.den },
      valuation: source.valuation,
      ...(source.capPoolId ? { capPoolId: source.capPoolId } : {}),
      reversibleAmount: 0,
      relationshipBenefitIds: [...source.relationshipBenefitIds],
      relationshipBenefitStages: source.relationshipBenefitStages.map((stage) => ({
        benefitId: stage.benefitId,
        rawDelta: multiplyFraction({ num: -stage.rawDelta.num, den: stage.rawDelta.den }, ratio),
      })),
      ...(source.relationshipTierId ? { relationshipTierId: source.relationshipTierId } : {}),
    };
    segments.push(refundSegment);
    if (source.capPoolId && source.periodKey !== 'all') {
      const key = usageKey(source.capPoolId, source.periodKey);
      state.capUsage.set(key, Math.max(0, (state.capUsage.get(key) ?? 0) - amount));
    }
    remaining -= amount;
  }
  if (remaining > 0)
    warnings.push(
      warning('UNMODELED_REFUND', `Refund ${item.id} exceeded its linked purchase`, {
        spendItemId: item.id,
      }),
    );
  state.appliedByItem.set(item.id, segments);
  return { segments, warnings, status: warnings.length ? 'provisional' : 'eligible' };
}

function roundSegments(
  segments: readonly InternalSegment[],
  calculation: RewardCalculation,
): { publicSegments: RewardSegment[]; total: number } {
  if (segments.length === 0) return { publicSegments: [], total: 0 };
  const groups = new Map<string, InternalSegment[]>();
  for (const segment of segments) {
    const key =
      calculation.granularity === 'aggregate'
        ? 'aggregate'
        : calculation.granularity === 'per_period'
          ? segment.periodKey
          : segment.spendItemId;
    const group = groups.get(key);
    if (group) group.push(segment);
    else groups.set(key, [segment]);
  }
  const publicSegments: RewardSegment[] = [];
  let total = 0;
  for (const group of groups.values()) {
    const exact = group.reduce(
      (sum, segment) => addFraction(sum, segment.rawReward),
      fractionFromInteger(0),
    );
    const baseExact = group.reduce(
      (sum, segment) => addFraction(sum, segment.baseRawReward),
      fractionFromInteger(0),
    );
    const roundedGroup = toSafeNumber(roundFraction(exact, calculation.rounding), 'Reward value');
    const roundedBaseGroup = toSafeNumber(
      roundFraction(baseExact, calculation.rounding),
      'Base reward value',
    );
    let assigned = 0;
    let assignedBase = 0;
    group.forEach((segment, index) => {
      const independent = toSafeNumber(
        roundFraction(segment.rawReward, calculation.rounding),
        'Reward segment value',
      );
      const independentBase = toSafeNumber(
        roundFraction(segment.baseRawReward, calculation.rounding),
        'Base reward segment value',
      );
      const value = index === group.length - 1 ? roundedGroup - assigned : independent;
      const baseValue =
        index === group.length - 1 ? roundedBaseGroup - assignedBase : independentBase;
      const relationshipDelta = value - baseValue;
      let assignedRelationshipDelta = 0;
      const relationshipBenefits = segment.relationshipBenefitStages.map(
        (stage, stageIndex, stages) => {
          const independentDelta = toSafeNumber(
            roundFraction(stage.rawDelta, calculation.rounding),
            'Relationship benefit value',
          );
          const valueMinor =
            stageIndex === stages.length - 1
              ? relationshipDelta - assignedRelationshipDelta
              : independentDelta;
          assignedRelationshipDelta += valueMinor;
          return { benefitId: stage.benefitId, valueMinor };
        },
      );
      assigned += value;
      assignedBase += baseValue;
      publicSegments.push({
        spendItemId: segment.spendItemId,
        date: segment.date,
        periodKey: segment.periodKey,
        ruleId: segment.ruleId,
        amountMinor: segment.amountMinor,
        rewardValueMinor: value,
        ...(segment.relationshipBenefitIds.length > 0
          ? {
              relationshipRewardDeltaMinor: relationshipDelta,
              relationshipBenefitIds: segment.relationshipBenefitIds,
              relationshipBenefits,
              relationshipTierId: segment.relationshipTierId,
            }
          : {}),
        ...(segment.valuation.redemptionOptionId
          ? { redemptionOptionId: segment.valuation.redemptionOptionId }
          : {}),
        ...(segment.capPoolId ? { capPoolId: segment.capPoolId } : {}),
      });
    });
    total += roundedGroup;
  }
  return { publicSegments, total };
}

function valuationRows(segments: readonly InternalSegment[]): RewardValuationApplication[] {
  const values = new Map<string, RewardValuationApplication>();
  for (const segment of segments) {
    const valuation = segment.valuation;
    const key = `${valuation.rewardCurrencyId}:${valuation.redemptionOptionId ?? 'rule'}:${valuation.value.numerator}/${valuation.value.denominator}`;
    if (!values.has(key)) values.set(key, valuation);
  }
  return [...values.values()].sort((left, right) =>
    `${left.rewardCurrencyId}:${left.redemptionOptionId ?? ''}`.localeCompare(
      `${right.rewardCurrencyId}:${right.redemptionOptionId ?? ''}`,
    ),
  );
}

function applyRedemptionConstraints(
  segments: readonly InternalSegment[],
  context: RewardEvaluationContext,
): { segments: InternalSegment[]; warnings: RewardWarning[]; status: RewardEvaluationStatus } {
  const constrained = segments.map((segment) => ({ ...segment }));
  const warnings: RewardWarning[] = [];
  let status: RewardEvaluationStatus = 'eligible';
  for (const segment of constrained) {
    const expirationDays = segment.valuation.expirationDays;
    const expirationDate =
      expirationDays === undefined ? undefined : addDays(segment.date, expirationDays);
    const expired = expirationDate !== undefined && context.period.to > expirationDate;
    const closed =
      segment.valuation.forfeiture === 'on_account_closure' &&
      context.accountClosedDate !== undefined &&
      context.accountClosedDate <= context.period.to;
    if (!expired && !closed) continue;
    warnings.push(
      warning(
        'REWARD_EXPIRATION',
        closed
          ? `Rewards for ${segment.spendItemId} are forfeited when the account closes`
          : `Rewards for ${segment.spendItemId} expire on ${expirationDate}`,
        { spendItemId: segment.spendItemId, ruleId: segment.ruleId },
      ),
    );
    status = 'provisional';
    if (
      segment.valuation.forfeiture === 'on_expiration' ||
      (closed && segment.valuation.forfeiture === 'on_account_closure')
    )
      segment.rawReward = { num: 0n, den: 1n };
    segment.baseRawReward = { num: 0n, den: 1n };
  }

  const minimums = new Map<
    string,
    {
      minimum: NonNullable<RewardValuationApplication['minimumRedemptionUnits']>;
      segments: InternalSegment[];
    }
  >();
  for (const segment of constrained) {
    const optionId = segment.valuation.redemptionOptionId;
    const minimum = segment.valuation.minimumRedemptionUnits;
    if (!optionId || !minimum) continue;
    const row = minimums.get(optionId);
    if (row) row.segments.push(segment);
    else minimums.set(optionId, { minimum, segments: [segment] });
  }
  for (const [optionId, row] of minimums) {
    const units = row.segments.reduce(
      (sum, segment) => addFraction(sum, segment.rewardUnits),
      fractionFromInteger(0),
    );
    const minimum = {
      num: BigInt(row.minimum.numerator),
      den: BigInt(row.minimum.denominator),
    };
    if (compareFractions(units, minimum) >= 0) continue;
    warnings.push(
      warning(
        'MINIMUM_REDEMPTION_NOT_MET',
        `Redemption option ${optionId} requires at least ${row.minimum.numerator}/${row.minimum.denominator} reward units; only ${units.num}/${units.den} were earned`,
      ),
    );
    status = 'provisional';
    for (const segment of row.segments) {
      segment.rawReward = { num: 0n, den: 1n };
      segment.baseRawReward = { num: 0n, den: 1n };
    }
  }
  return { segments: constrained, warnings, status };
}

function reconcileAllocationRewards(
  allocations: readonly PortfolioAllocation[],
  evaluations: readonly RewardEvaluation[],
): PortfolioAllocation[] {
  const rewards = new Map<string, number>();
  for (const evaluation of evaluations)
    for (const segment of evaluation.segments) {
      // Portfolio routing splits a source item into synthetic `::piece` IDs;
      // expose the reward against the original allocation row instead.
      const sourceSpendItemId = segment.spendItemId.split('::', 1)[0]!;
      const key = `${evaluation.productId}:${sourceSpendItemId}`;
      rewards.set(key, (rewards.get(key) ?? 0) + segment.rewardValueMinor);
    }
  return allocations.map((allocation) => ({
    ...allocation,
    rewardValueMinor:
      rewards.get(`${allocation.productId}:${allocation.spendItemId}`) ??
      allocation.rewardValueMinor,
  }));
}

function relationshipEvaluation(
  product: RewardProductVersion,
  context: RewardEvaluationContext,
  segments: readonly RewardSegment[],
  costs: readonly RewardEvaluation['costs'][number][],
): RewardRelationshipEvaluation | undefined {
  if (!context.relationship) return undefined;
  const dates = [
    ...segments.map((segment) => segment.date),
    ...costs.flatMap((cost) =>
      cost.relationshipQualificationDate ? [cost.relationshipQualificationDate] : [],
    ),
  ];
  if (dates.length === 0) dates.push(context.period.from, context.period.to);
  const resolved = resolveRewardRelationshipTiers({
    programVersions: context.relationship.programVersions,
    profile: context.relationship.profile,
    dates,
    ...(context.relationship.maxSampleAgeDays === undefined
      ? {}
      : { maxSampleAgeDays: context.relationship.maxSampleAgeDays }),
  });
  const benefitKind = (benefitId: string): RewardRelationshipBenefit['kind'] =>
    context
      .relationship!.programVersions.flatMap((version) => version.tiers)
      .flatMap((tier) => tier.benefits)
      .find((benefit) => benefit.id === benefitId)?.kind ?? 'reward_multiplier';
  const appliedBenefits = [
    ...segments.flatMap((segment) =>
      (segment.relationshipBenefits ?? []).map((benefit) => ({
        benefitId: benefit.benefitId,
        tierId: segment.relationshipTierId!,
        kind: benefitKind(benefit.benefitId),
        qualificationDate: segment.date,
        ruleId: segment.ruleId,
        valueMinor: benefit.valueMinor,
      })),
    ),
    ...costs.flatMap((cost) =>
      (cost.relationshipBenefits ?? []).map((benefit) => ({
        benefitId: benefit.benefitId,
        tierId: cost.relationshipTierId!,
        kind: benefitKind(benefit.benefitId),
        qualificationDate: cost.relationshipQualificationDate!,
        costId: cost.costId,
        valueMinor: benefit.valueMinor,
      })),
    ),
  ];
  return {
    productId: product.productId,
    productVersionId: product.id,
    programId: context.relationship.profile.programId,
    profileId: context.relationship.profile.id,
    status: resolved.status === 'resolved' ? 'eligible' : 'provisional',
    tierTimeline: resolved.points,
    appliedBenefits,
    rewardValueDeltaMinor: segments.reduce(
      (sum, segment) => sum + (segment.relationshipRewardDeltaMinor ?? 0),
      0,
    ),
    feeBenefitMinor: costs.reduce((sum, cost) => sum + (cost.relationshipBenefitMinor ?? 0), 0),
    warnings: resolved.warnings,
  };
}

function evaluateWithStateBasic(
  product: RewardProductVersion,
  spend: readonly RewardSpendItem[],
  context: RewardEvaluationContext,
  state: LedgerState,
  runtime: EvaluationRuntime = createRuntime(),
): { evaluation: RewardEvaluation; state: LedgerState } {
  const warnings = validateRules(product);
  let status: RewardEvaluationStatus = warnings.length ? 'provisional' : 'eligible';
  const internalSegments: InternalSegment[] = [];
  let eligibleSpendMinor = 0;

  for (const item of [...spend].sort(
    (a, b) => compareDate(a.date, b.date) || a.id.localeCompare(b.id),
  )) {
    if (!isIsoDate(item.date) || !inPeriod(item.date, context.period)) {
      warnings.push(
        warning('OUTSIDE_PERIOD', `Spend item ${item.id} is outside the evaluation period`, {
          spendItemId: item.id,
        }),
      );
      continue;
    }
    if (item.eligibility && item.eligibility !== 'eligible') continue;
    if (item.currency.toUpperCase() !== product.currency.toUpperCase()) {
      warnings.push(
        warning(
          'CURRENCY_MISMATCH',
          `Spend item ${item.id} is ${item.currency}, but the product is ${product.currency}`,
          { spendItemId: item.id },
        ),
      );
      status = 'provisional';
      continue;
    }
    if (!Number.isSafeInteger(item.amountMinor) || item.amountMinor === 0) {
      warnings.push(
        warning('INVALID_SPEND', `Spend item ${item.id} has an invalid amount`, {
          spendItemId: item.id,
        }),
      );
      status = 'provisional';
      continue;
    }
    eligibleSpendMinor += item.amountMinor;
    const processed =
      item.amountMinor > 0
        ? applyPositiveSpend(product, item, context, state, runtime)
        : applyRefund(item, state);
    internalSegments.push(...processed.segments);
    warnings.push(...processed.warnings);
    if (processed.status === 'provisional') status = 'provisional';
  }

  eligibleSpendMinor = Math.max(0, eligibleSpendMinor);
  const constrained = applyRedemptionConstraints(internalSegments, context);
  warnings.push(...constrained.warnings);
  if (constrained.status === 'provisional') status = 'provisional';
  const calculation = product.calculation ?? DEFAULT_CALCULATION;
  const rounded = roundSegments(constrained.segments, calculation);
  const costs = costsFor(product, context, runtime);
  warnings.push(...costs.warnings);
  if (costs.warnings.length > 0) status = 'provisional';
  const netRewardMinor = rounded.total - costs.total;
  const effectiveRateBps =
    eligibleSpendMinor > 0 ? Math.floor((rounded.total * 10_000) / eligibleSpendMinor) : null;
  const relationship = relationshipEvaluation(
    product,
    context,
    rounded.publicSegments,
    costs.lines,
  );
  if (relationship?.status === 'provisional') status = 'provisional';
  const evaluation: RewardEvaluation = {
    productId: product.productId,
    productVersionId: product.id,
    status,
    eligibleSpendMinor,
    grossRewardMinor: rounded.total,
    costsMinor: costs.total,
    netRewardMinor,
    effectiveRateBps,
    segments: rounded.publicSegments,
    capUsage: capUsageRows(state, product),
    costs: costs.lines,
    valuations: valuationRows(constrained.segments),
    warnings,
    ...(relationship ? { relationship } : {}),
  };
  return { evaluation, state };
}

function evaluateWithState(
  product: RewardProductVersion,
  spend: readonly RewardSpendItem[],
  context: RewardEvaluationContext,
  state: LedgerState,
  runtime: EvaluationRuntime = createRuntime(),
): { evaluation: RewardEvaluation; state: LedgerState } {
  const hasCurrencyDifference = spend.some(
    (item) => item.currency !== product.currency,
  );
  if (!product.foreignTransactionFee && !context.fxRates?.length && !hasCurrencyDifference)
    return evaluateWithStateBasic(product, spend, context, state, runtime);
  const warnings = validateRules(product);
  let status: RewardEvaluationStatus = warnings.length ? 'provisional' : 'eligible';
  const internalSegments: InternalSegment[] = [];
  const foreignTransactionFees: RewardForeignTransactionFeeLine[] = [];
  const foreignFeeLedger = product.foreignTransactionFee
    ? new Map<string, ForeignFeeLedgerEntry>()
    : undefined;
  const currencyConversions: RewardCurrencyConversionApplication[] = [];
  const needsCurrencyNormalization = spend.some((item) => item.currency !== product.currency);
  let eligibleSpendMinor = 0;

  for (const sourceItem of [...spend].sort(
    (a, b) => compareDate(a.date, b.date) || a.id.localeCompare(b.id),
  )) {
    if (!isIsoDate(sourceItem.date) || !inPeriod(sourceItem.date, context.period)) {
      warnings.push(
        warning('OUTSIDE_PERIOD', `Spend item ${sourceItem.id} is outside the evaluation period`, {
          spendItemId: sourceItem.id,
        }),
      );
      continue;
    }
    if (sourceItem.eligibility && sourceItem.eligibility !== 'eligible') continue;
    if (!Number.isSafeInteger(sourceItem.amountMinor) || sourceItem.amountMinor === 0) {
      warnings.push(
        warning('INVALID_SPEND', `Spend item ${sourceItem.id} has an invalid amount`, {
          spendItemId: sourceItem.id,
        }),
      );
      status = 'provisional';
      continue;
    }
    let item = sourceItem;
    if (needsCurrencyNormalization) {
      const normalized = normalizeSpendCurrency(sourceItem, product.currency, context);
      warnings.push(...normalized.warnings);
      if (!normalized.item) {
        status = 'provisional';
        continue;
      }
      if (normalized.conversion) currencyConversions.push(normalized.conversion);
      item = normalized.item;
    }
    if (item.amountMinor > 0) eligibleSpendMinor += item.amountMinor;
    else eligibleSpendMinor += item.amountMinor;
    const processed =
      item.amountMinor > 0
        ? applyPositiveSpend(product, item, context, state, runtime)
        : applyRefund(item, state);
    internalSegments.push(...processed.segments);
    warnings.push(...processed.warnings);
    if (processed.status === 'provisional') status = 'provisional';
    if (foreignFeeLedger) {
      const fee = foreignFeeForItem(product, item, foreignFeeLedger);
      if (fee.line) foreignTransactionFees.push(fee.line);
      warnings.push(...fee.warnings);
      if (fee.status === 'provisional') status = 'provisional';
    }
  }

  eligibleSpendMinor = Math.max(0, eligibleSpendMinor);
  const constrained = applyRedemptionConstraints(internalSegments, context);
  warnings.push(...constrained.warnings);
  if (constrained.status === 'provisional') status = 'provisional';
  const calculation = product.calculation ?? DEFAULT_CALCULATION;
  const rounded = roundSegments(constrained.segments, calculation);
  const costs = costsFor(product, context, runtime);
  warnings.push(...costs.warnings);
  if (costs.warnings.length > 0) status = 'provisional';
  const foreignTransactionFeesMinor = foreignTransactionFees.reduce(
    (sum, line) => sum + line.amountMinor,
    0,
  );
  const totalCostsMinor = costs.total + foreignTransactionFeesMinor;
  const netRewardMinor = rounded.total - totalCostsMinor;
  const effectiveRateBps =
    eligibleSpendMinor > 0 ? Math.floor((rounded.total * 10_000) / eligibleSpendMinor) : null;
  const relationship = relationshipEvaluation(
    product,
    context,
    rounded.publicSegments,
    costs.lines,
  );
  if (relationship?.status === 'provisional') status = 'provisional';
  const evaluation: RewardEvaluation = {
    productId: product.productId,
    productVersionId: product.id,
    status,
    eligibleSpendMinor,
    grossRewardMinor: rounded.total,
    costsMinor: totalCostsMinor,
    netRewardMinor,
    effectiveRateBps,
    segments: rounded.publicSegments,
    capUsage: capUsageRows(state, product),
    costs: costs.lines,
    ...(product.foreignTransactionFee
      ? { foreignTransactionFeesMinor, foreignTransactionFees }
      : {}),
    ...(currencyConversions.length > 0 ? { currencyConversions } : {}),
    valuations: valuationRows(constrained.segments),
    warnings,
    ...(relationship ? { relationship } : {}),
  };
  return { evaluation, state };
}

/** Evaluate one product version over projected, normalized spend. */
export function evaluateRewardProduct(
  product: RewardProductVersion,
  spend: readonly RewardSpendItem[],
  context: RewardEvaluationContext,
): RewardEvaluation {
  return evaluateWithState(
    product,
    spend,
    context,
    {
      capUsage: new Map(),
      appliedByItem: new Map(),
    },
    createRuntime(),
  ).evaluation;
}

function cloneState(state: LedgerState): LedgerState {
  // Portfolio routing only probes positive spend, so applyPositiveSpend adds a
  // new map entry and never mutates an existing segment array. Sharing those
  // immutable prior arrays avoids copying the full transaction history for
  // every candidate trial (which otherwise becomes quadratic for large ledgers).
  // Refunds are evaluated through evaluateWithState with their own fresh state.
  return {
    capUsage: new Map(state.capUsage),
    appliedByItem: new Map(state.appliedByItem),
  };
}

function marginalReward(
  product: RewardProductVersion,
  item: RewardSpendItem,
  context: RewardEvaluationContext,
  state: LedgerState,
  runtime?: EvaluationRuntime,
): ProcessResult {
  if (item.currency.toUpperCase() !== product.currency.toUpperCase()) {
    return {
      segments: [],
      warnings: [
        warning(
          'CURRENCY_MISMATCH',
          `Spend item ${item.id} is ${item.currency}, but the product is ${product.currency}`,
          { spendItemId: item.id },
        ),
      ],
      status: 'ineligible',
    };
  }
  return item.amountMinor > 0
    ? applyPositiveSpend(product, item, context, state, runtime)
    : applyRefund(item, state);
}

/**
 * Greedy catch-all portfolio routing. It is optimal for Phase 1's positive,
 * cap-only tranches because there are no category interactions or minimum-
 * spend thresholds. Fixed costs are applied after all spend is allocated.
 */
export function optimizeCatchAllPortfolio(
  products: readonly RewardProductVersion[],
  spend: readonly RewardSpendItem[],
  context: RewardEvaluationContext,
): PortfolioEvaluation {
  if (products.length === 0) {
    return {
      status: 'ineligible',
      eligibleSpendMinor: 0,
      grossRewardMinor: 0,
      costsMinor: 0,
      netRewardMinor: 0,
      allocations: [],
      perProduct: [],
      warnings: [warning('UNKNOWN_RULE', 'No reward products were provided')],
    };
  }
  const portfolioCurrencies = new Set(products.map((product) => product.currency.toUpperCase()));
  if (portfolioCurrencies.size !== 1) {
    return {
      status: 'ineligible',
      eligibleSpendMinor: 0,
      grossRewardMinor: 0,
      costsMinor: 0,
      netRewardMinor: 0,
      allocations: [],
      perProduct: [],
      warnings: [
        warning(
          'CURRENCY_MISMATCH',
          'Portfolio products must share one settlement currency before their values can be compared',
        ),
      ],
    };
  }
  const settlementCurrency = [...portfolioCurrencies][0]!;
  const states = products.map(() => ({
    capUsage: new Map<string, number>(),
    appliedByItem: new Map<string, InternalSegment[]>(),
  }));
  const runtime = createRuntime();
  const spendByProduct = products.map(() => [] as RewardSpendItem[]);
  const warnings: RewardWarning[] = [];
  const allocations: PortfolioAllocation[] = [];
  const currencyConversions: RewardCurrencyConversionApplication[] = [];
  const needsCurrencyNormalization = spend.some((item) => item.currency !== settlementCurrency);
  let eligibleSpendMinor = 0;
  let status: RewardEvaluationStatus = 'eligible';

  for (const sourceItem of [...spend].sort(
    (a, b) => compareDate(a.date, b.date) || a.id.localeCompare(b.id),
  )) {
    if (
      sourceItem.amountMinor <= 0 ||
      sourceItem.eligibility === 'excluded' ||
      sourceItem.eligibility === 'ambiguous'
    )
      continue;
    let item = sourceItem;
    if (needsCurrencyNormalization) {
      const normalized = normalizeSpendCurrency(sourceItem, settlementCurrency, context);
      warnings.push(...normalized.warnings);
      if (!normalized.item) {
        status = 'provisional';
        continue;
      }
      if (normalized.conversion) currencyConversions.push(normalized.conversion);
      item = normalized.item;
    }
    let remaining = item.amountMinor;
    let piece = 0;
    while (remaining > 0) {
      // A capped card may be able to model only the first part of a purchase.
      // Probe the remaining amount and let the next iteration route overflow to
      // the next marginal tranche/card.
      const probe = { ...item, id: `${item.id}::${piece}`, amountMinor: remaining };
      const candidates = products.map((product, index) => {
        const trial = cloneState(states[index]!);
        const processed = marginalReward(product, probe, context, trial, runtime);
        const rounded = roundSegments(
          processed.segments,
          product.calculation ?? DEFAULT_CALCULATION,
        );
        const allocatedAmount = processed.segments.reduce(
          (sum, segment) => sum + segment.amountMinor,
          0,
        );
        const fee = product.foreignTransactionFee
          ? foreignFeeForItem(product, probe, new Map())
          : undefined;
        if (fee) {
          processed.warnings.push(...fee.warnings);
          if (fee.status === 'provisional') processed.status = 'provisional';
        }
        const foreignFeeMinor = fee?.line?.amountMinor ?? 0;
        return {
          index,
          trial,
          processed,
          rewardValueMinor: rounded.total,
          netValueMinor: rounded.total - foreignFeeMinor,
          allocatedAmount,
        };
      });
      const viable = candidates.filter((candidate) => candidate.allocatedAmount > 0);
      if (viable.length === 0) {
        warnings.push(...candidates.flatMap((candidate) => candidate.processed.warnings));
        warnings.push(
          warning('CAP_OVERFLOW_UNMODELED', `No portfolio card could model spend item ${item.id}`, {
            spendItemId: item.id,
          }),
        );
        status = 'provisional';
        break;
      }
      viable.sort((a, b) => {
        // Compare the marginal rate, not the total value of a differently-sized
        // tranche. This makes a 3% card's remaining $1000 beat an uncapped 2%
        // card even when the original purchase is larger than the cap.
        const left = BigInt(b.netValueMinor) * BigInt(a.allocatedAmount);
        const right = BigInt(a.netValueMinor) * BigInt(b.allocatedAmount);
        return (
          Number(left - right) ||
          products[a.index]!.productId.localeCompare(products[b.index]!.productId)
        );
      });
      const chosen = viable[0]!;
      states[chosen.index] = chosen.trial;
      const allocatedItem = { ...probe, amountMinor: chosen.allocatedAmount };
      spendByProduct[chosen.index]!.push(allocatedItem);
      allocations.push({
        spendItemId: item.id,
        productId: products[chosen.index]!.productId,
        amountMinor: chosen.allocatedAmount,
        rewardValueMinor: chosen.rewardValueMinor,
        ...(item.rewardCategoryId ? { rewardCategoryId: item.rewardCategoryId } : {}),
        ...(chosen.processed.segments[0]?.ruleId
          ? { ruleId: chosen.processed.segments[0].ruleId }
          : {}),
      });
      const intentionallyRoutedOverflow = chosen.allocatedAmount < probe.amountMinor;
      const chosenWarnings = chosen.processed.warnings.filter(
        (itemWarning) =>
          !(intentionallyRoutedOverflow && itemWarning.code === 'CAP_OVERFLOW_UNMODELED'),
      );
      warnings.push(...chosenWarnings);
      if (chosen.processed.status === 'provisional' && chosenWarnings.length > 0)
        status = 'provisional';
      remaining -= chosen.allocatedAmount;
      piece++;
    }
    eligibleSpendMinor += item.amountMinor - Math.max(0, remaining);
  }

  const perProduct = products.map((product, index) =>
    evaluateRewardProduct(product, spendByProduct[index]!, context),
  );
  for (const evaluation of perProduct) {
    warnings.push(...evaluation.warnings);
    if (evaluation.status === 'provisional') status = 'provisional';
  }
  const reconciledAllocations = reconcileAllocationRewards(allocations, perProduct);
  const grossRewardMinor = perProduct.reduce(
    (sum, evaluation) => sum + evaluation.grossRewardMinor,
    0,
  );
  const usedProductIds = new Set(allocations.map((allocation) => allocation.productId));
  const costs = products.flatMap((product) => {
    if (!usedProductIds.has(product.productId)) return [];
    return costsFor(product, context, runtime).lines;
  });
  const foreignTransactionFeesMinor = perProduct.reduce(
    (sum, evaluation) => sum + (evaluation.foreignTransactionFeesMinor ?? 0),
    0,
  );
  const costsMinor =
    costs.reduce((sum, cost) => sum + cost.amountMinor, 0) + foreignTransactionFeesMinor;
  return {
    status,
    eligibleSpendMinor,
    grossRewardMinor,
    costsMinor,
    netRewardMinor: grossRewardMinor - costsMinor,
    allocations: reconciledAllocations,
    perProduct,
    warnings,
    ...(foreignTransactionFeesMinor !== 0 ? { foreignTransactionFeesMinor } : {}),
    ...(currencyConversions.length > 0 ? { currencyConversions } : {}),
    ...(perProduct.some((evaluation) => evaluation.relationship)
      ? {
          relationships: perProduct.flatMap((evaluation) =>
            evaluation.relationship ? [evaluation.relationship] : [],
          ),
        }
      : {}),
  };
}

function activeTimelineVersion(
  timeline: RewardProductTimeline,
  date: string,
): RewardProductVersion | undefined {
  if (timeline.pinnedVersionId)
    return timeline.versions.find((version) => version.id === timeline.pinnedVersionId);
  return [...timeline.versions]
    .filter(
      (version) =>
        version.effectiveFrom <= date && (!version.effectiveTo || version.effectiveTo >= date),
    )
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
}

function intersectPeriods(
  left: RewardEvaluationPeriod,
  right: RewardEvaluationPeriod,
): RewardEvaluationPeriod | null {
  const from = left.from > right.from ? left.from : right.from;
  const to = left.to < right.to ? left.to : right.to;
  return from <= to ? { from, to } : null;
}

/**
 * Date-aware portfolio routing. Each spend line is evaluated against the
 * version effective on its date; cap state is retained while a version remains
 * active and starts a fresh ledger when a new version takes effect. Costs are
 * prorated to the portion of the projection covered by each used version.
 */
export function optimizeCatchAllPortfolioTimeline(
  products: readonly RewardProductTimeline[],
  spend: readonly RewardSpendItem[],
  context: RewardEvaluationContext,
): PortfolioEvaluation {
  if (products.length === 0) return optimizeCatchAllPortfolio([], spend, context);

  const portfolioCurrencies = new Set(
    products.flatMap((timeline) =>
      timeline.versions.map((version) => version.currency.toUpperCase()),
    ),
  );
  if (portfolioCurrencies.size !== 1)
    return {
      status: 'ineligible',
      eligibleSpendMinor: 0,
      grossRewardMinor: 0,
      costsMinor: 0,
      netRewardMinor: 0,
      allocations: [],
      perProduct: [],
      warnings: [
        warning(
          'CURRENCY_MISMATCH',
          'Portfolio product timelines must share one settlement currency before their values can be compared',
        ),
      ],
    };
  const settlementCurrency = [...portfolioCurrencies][0]!;

  const states = new Map<string, LedgerState>();
  const runtime = createRuntime();
  const spendByVersion = new Map<
    string,
    { product: RewardProductTimeline; version: RewardProductVersion; spend: RewardSpendItem[] }
  >();
  const warnings: RewardWarning[] = [];
  const allocations: PortfolioAllocation[] = [];
  const currencyConversions: RewardCurrencyConversionApplication[] = [];
  let eligibleSpendMinor = 0;
  let status: RewardEvaluationStatus = 'eligible';

  const sortedSpend = [...spend].sort(
    (a, b) => compareDate(a.date, b.date) || a.id.localeCompare(b.id),
  );
  const needsCurrencyNormalization = sortedSpend.some(
    (item) => item.currency !== settlementCurrency,
  );
  for (const sourceItem of sortedSpend) {
    if (
      sourceItem.amountMinor <= 0 ||
      sourceItem.eligibility === 'excluded' ||
      sourceItem.eligibility === 'ambiguous'
    )
      continue;
    let item = sourceItem;
    if (needsCurrencyNormalization) {
      const normalized = normalizeSpendCurrency(sourceItem, settlementCurrency, context);
      warnings.push(...normalized.warnings);
      if (!normalized.item) {
        status = 'provisional';
        continue;
      }
      if (normalized.conversion) currencyConversions.push(normalized.conversion);
      item = normalized.item;
    }
    const active = products
      .map((product) => {
        const version = activeTimelineVersion(product, item.date);
        return version
          ? { product, version, stateKey: `${product.productId}:${version.id}` }
          : null;
      })
      .filter(
        (
          candidate,
        ): candidate is {
          product: RewardProductTimeline;
          version: RewardProductVersion;
          stateKey: string;
        } => Boolean(candidate),
      );
    if (active.length === 0) {
      warnings.push(
        warning('MISSING_VERSION', `No product version was effective for spend item ${item.id}`, {
          spendItemId: item.id,
        }),
      );
      status = 'provisional';
      continue;
    }
    let remaining = item.amountMinor;
    let piece = 0;
    while (remaining > 0) {
      const probe = { ...item, id: `${item.id}::${piece}`, amountMinor: remaining };
      const candidates = active.map((candidate) => {
        const current = states.get(candidate.stateKey) ?? {
          capUsage: new Map(),
          appliedByItem: new Map(),
        };
        const trial = cloneState(current);
        const processed = marginalReward(candidate.version, probe, context, trial, runtime);
        const rounded = roundSegments(
          processed.segments,
          candidate.version.calculation ?? DEFAULT_CALCULATION,
        );
        const allocatedAmount = processed.segments.reduce(
          (sum, segment) => sum + segment.amountMinor,
          0,
        );
        const fee = candidate.version.foreignTransactionFee
          ? foreignFeeForItem(candidate.version, probe, new Map())
          : undefined;
        if (fee) {
          processed.warnings.push(...fee.warnings);
          if (fee.status === 'provisional') processed.status = 'provisional';
        }
        const foreignFeeMinor = fee?.line?.amountMinor ?? 0;
        return {
          ...candidate,
          trial,
          processed,
          rewardValueMinor: rounded.total,
          netValueMinor: rounded.total - foreignFeeMinor,
          allocatedAmount,
        };
      });
      const viable = candidates.filter((candidate) => candidate.allocatedAmount > 0);
      if (viable.length === 0) {
        warnings.push(...candidates.flatMap((candidate) => candidate.processed.warnings));
        warnings.push(
          warning('CAP_OVERFLOW_UNMODELED', `No portfolio card could model spend item ${item.id}`, {
            spendItemId: item.id,
          }),
        );
        status = 'provisional';
        break;
      }
      viable.sort((a, b) => {
        const left = BigInt(b.netValueMinor) * BigInt(a.allocatedAmount);
        const right = BigInt(a.netValueMinor) * BigInt(b.allocatedAmount);
        return Number(left - right) || a.product.productId.localeCompare(b.product.productId);
      });
      const chosen = viable[0]!;
      states.set(chosen.stateKey, chosen.trial);
      const allocatedItem = { ...probe, amountMinor: chosen.allocatedAmount };
      const versionSpend = spendByVersion.get(chosen.stateKey);
      if (versionSpend) versionSpend.spend.push(allocatedItem);
      else
        spendByVersion.set(chosen.stateKey, {
          product: chosen.product,
          version: chosen.version,
          spend: [allocatedItem],
        });
      allocations.push({
        spendItemId: item.id,
        productId: chosen.product.productId,
        amountMinor: chosen.allocatedAmount,
        rewardValueMinor: chosen.rewardValueMinor,
        ...(item.rewardCategoryId ? { rewardCategoryId: item.rewardCategoryId } : {}),
        ...(chosen.processed.segments[0]?.ruleId
          ? { ruleId: chosen.processed.segments[0].ruleId }
          : {}),
      });
      const intentionallyRoutedOverflow = chosen.allocatedAmount < probe.amountMinor;
      const chosenWarnings = chosen.processed.warnings.filter(
        (itemWarning) =>
          !(intentionallyRoutedOverflow && itemWarning.code === 'CAP_OVERFLOW_UNMODELED'),
      );
      warnings.push(...chosenWarnings);
      if (chosen.processed.status === 'provisional' && chosenWarnings.length > 0)
        status = 'provisional';
      remaining -= chosen.allocatedAmount;
      piece++;
    }
    eligibleSpendMinor += item.amountMinor - Math.max(0, remaining);
  }

  const perProduct: RewardEvaluation[] = [];
  for (const entry of spendByVersion.values()) {
    const evaluation = evaluateRewardProduct(entry.version, entry.spend, {
      ...context,
      includeCosts: false,
    });
    perProduct.push(evaluation);
    warnings.push(...evaluation.warnings);
    if (evaluation.status === 'provisional') status = 'provisional';
  }

  let costsMinor = 0;
  const usedVersionKeys = new Set(spendByVersion.keys());
  for (const entry of spendByVersion.values()) {
    if (!usedVersionKeys.has(`${entry.product.productId}:${entry.version.id}`)) continue;
    const versionPeriod = intersectPeriods(context.period, {
      from: entry.version.effectiveFrom,
      to: entry.version.effectiveTo ?? context.period.to,
    });
    if (!versionPeriod) continue;
    const partialVersionPeriod =
      versionPeriod.from !== context.period.from || versionPeriod.to !== context.period.to;
    costsMinor += costsFor(
      entry.version,
      {
        ...context,
        period: versionPeriod,
        costTreatment: partialVersionPeriod ? 'prorated' : context.costTreatment,
      },
      runtime,
    ).total;
  }
  const foreignTransactionFeesMinor = perProduct.reduce(
    (sum, evaluation) => sum + (evaluation.foreignTransactionFeesMinor ?? 0),
    0,
  );
  costsMinor += foreignTransactionFeesMinor;
  const reconciledAllocations = reconcileAllocationRewards(allocations, perProduct);
  const grossRewardMinor = perProduct.reduce(
    (sum, evaluation) => sum + evaluation.grossRewardMinor,
    0,
  );
  return {
    status,
    eligibleSpendMinor,
    grossRewardMinor,
    costsMinor,
    netRewardMinor: grossRewardMinor - costsMinor,
    allocations: reconciledAllocations,
    perProduct,
    warnings,
    ...(foreignTransactionFeesMinor !== 0 ? { foreignTransactionFeesMinor } : {}),
    ...(currencyConversions.length > 0 ? { currencyConversions } : {}),
    ...(perProduct.some((evaluation) => evaluation.relationship)
      ? {
          relationships: perProduct.flatMap((evaluation) =>
            evaluation.relationship ? [evaluation.relationship] : [],
          ),
        }
      : {}),
  };
}
