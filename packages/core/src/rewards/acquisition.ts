import { optimizeCatchAllPortfolio, evaluateRewardProduct } from './evaluate.js';
import type {
  PortfolioAllocation,
  RewardAcquisitionCandidate,
  RewardAcquisitionEvaluationContext,
  RewardAcquisitionGoal,
  RewardAcquisitionOffer,
  RewardAcquisitionOfferEvaluation,
  RewardAcquisitionOptimizationContext,
  RewardAcquisitionOptimizationResult,
  RewardAcquisitionSelection,
  RewardEvaluationContext,
  RewardEvaluationStatus,
  RewardProductVersion,
  RewardSpendItem,
  RewardWarning,
} from './types.js';

const DAY_MS = 86_400_000;
const DEFAULT_MAX_CANDIDATES = 12;

function warning(
  code: RewardWarning['code'],
  message: string,
  extra: Partial<RewardWarning> = {},
): RewardWarning {
  return { code, message, ...extra };
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function inPeriod(date: string, from: string, to: string): boolean {
  return date >= from && date <= to;
}

function roundNearest(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) throw new Error('Reward ratio denominator must be positive');
  const rounded = (numerator * 2n + denominator) / (denominator * 2n);
  const value = Number(rounded);
  if (!Number.isSafeInteger(value)) throw new Error('Acquisition value exceeds safe integer range');
  return value;
}

function ceilRatio(numerator: bigint, denominator: bigint): number {
  if (numerator <= 0n) return 0;
  const value = (numerator + denominator - 1n) / denominator;
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Break-even value exceeds safe integer range');
  return result;
}

function ratioValue(
  units: { numerator: number; denominator: number },
  value: { numerator: number; denominator: number },
): number {
  return roundNearest(
    BigInt(units.numerator) * BigInt(value.numerator),
    BigInt(units.denominator) * BigInt(value.denominator),
  );
}

function uniqueWarnings(warnings: readonly RewardWarning[]): RewardWarning[] {
  const seen = new Set<string>();
  return warnings.filter((item) => {
    const key = `${item.code}|${item.message}|${item.spendItemId ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function requirementStatus(
  offer: RewardAcquisitionOffer,
  context: RewardAcquisitionEvaluationContext,
): { status: RewardEvaluationStatus; warnings: RewardWarning[] } {
  let status: RewardEvaluationStatus = 'eligible';
  const warnings: RewardWarning[] = [];
  const facts = context.profile?.issuerFacts;
  for (const requirement of offer.requirements ?? []) {
    const actual = facts?.[requirement.key];
    if (actual === undefined || (requirement.expected !== undefined && actual === undefined)) {
      status = 'provisional';
      warnings.push(
        warning(
          'ACQUISITION_REQUIREMENT_UNKNOWN',
          `Issuer eligibility fact is unknown: ${requirement.label}`,
        ),
      );
      continue;
    }
    if (requirement.expected !== undefined && actual !== requirement.expected) {
      status = 'ineligible';
      warnings.push(
        warning('UNMET_PREREQUISITE', `Acquisition requirement is not met: ${requirement.label}`),
      );
    }
  }
  if (context.profile?.hardInquiryAccepted === false) {
    status = 'ineligible';
    warnings.push(
      warning(
        'ACQUISITION_HARD_INQUIRY_DECLINED',
        'User does not permit a hard inquiry for this offer',
      ),
    );
  }
  if (context.profile?.applicationStatus === 'declined') {
    status = 'ineligible';
    warnings.push(
      warning('ACQUISITION_OFFER_UNAVAILABLE', 'The recorded application was declined'),
    );
  }
  return { status, warnings };
}

function resolveBonusValue(
  product: RewardProductVersion,
  offer: RewardAcquisitionOffer,
  context: RewardAcquisitionEvaluationContext,
): { valueMinor: number; warning?: RewardWarning } {
  if (!offer.bonus || context.profile?.bonusStatus === 'received') return { valueMinor: 0 };
  const currencyId = offer.bonus.rewardCurrencyId;
  const profile = context.valuationProfile ?? context.firstYear.valuationProfile;
  const options = (product.redemptionOptions ?? [])
    .filter((option) => option.rewardCurrencyId === currencyId)
    .filter(
      (option) =>
        !profile?.allowedRedemptionOptionIds ||
        profile.allowedRedemptionOptionIds.includes(option.id),
    );
  const profileOption = options.find((option) => profile?.valuations[option.id] !== undefined);
  const profileValue =
    profile?.valuations[currencyId] ?? (profileOption && profile?.valuations[profileOption.id]);
  if (profileValue) return { valueMinor: ratioValue(offer.bonus.units, profileValue) };
  const option = options.find((candidate) => candidate.cashFloor) ?? options[0];
  if (option) return { valueMinor: ratioValue(offer.bonus.units, option.value) };
  const rule = product.rules.find((candidate) => candidate.rewardCurrencyId === currencyId);
  if (rule) return { valueMinor: ratioValue(offer.bonus.units, rule.redemptionValue) };
  return {
    valueMinor: 0,
    warning: warning(
      'UNKNOWN_REWARD_CURRENCY',
      `No valuation is available for acquisition bonus currency ${currencyId}`,
    ),
  };
}

function spendQualifies(
  item: RewardSpendItem,
  offer: RewardAcquisitionOffer,
  product: RewardProductVersion,
  warnings: RewardWarning[],
): boolean {
  if (item.eligibility === 'excluded' || item.eligibility === 'ambiguous') return false;
  if (item.currency.toUpperCase() !== product.currency.toUpperCase()) return false;
  const qualification = offer.qualification;
  if (
    qualification?.currencies &&
    !qualification.currencies.some(
      (currency) => currency.toUpperCase() === item.currency.toUpperCase(),
    )
  )
    return false;
  const category = item.rewardCategoryId;
  if (qualification?.rewardCategoryIds) {
    if (!category) {
      warnings.push(
        warning(
          'ACQUISITION_WINDOW_CATEGORY_UNKNOWN',
          `Spend item ${item.id} has no category evidence for the acquisition offer`,
          { spendItemId: item.id },
        ),
      );
      return false;
    }
    if (!qualification.rewardCategoryIds.includes(category)) return false;
  }
  if (category && qualification?.excludedRewardCategoryIds?.includes(category)) return false;
  return true;
}

function annualFeeMinor(product: RewardProductVersion): number {
  return (product.costs ?? [])
    .filter((cost) => cost.required && cost.kind === 'annual_fee')
    .reduce((sum, cost) => sum + cost.amountMinor, 0);
}

/**
 * Evaluate one versioned acquisition offer. The regular reward ledger is run
 * once per period; qualifying-spend accounting is a separate filtered view of
 * the same spend and never creates a second reward allocation.
 */
export function evaluateRewardAcquisitionOffer(
  product: RewardProductVersion,
  spend: readonly RewardSpendItem[],
  offer: RewardAcquisitionOffer,
  context: RewardAcquisitionEvaluationContext,
): RewardAcquisitionOfferEvaluation {
  const firstYearContext: RewardEvaluationContext = {
    ...context.firstYear,
    includeCosts: false,
  };
  const ongoingContext: RewardEvaluationContext = {
    ...(context.ongoing ?? context.firstYear),
    includeCosts: false,
  };
  const firstYearWithCosts = evaluateRewardProduct(product, spend, {
    ...context.firstYear,
    includeCosts: true,
  });
  const ongoingWithCosts = evaluateRewardProduct(product, spend, {
    ...ongoingContext,
    includeCosts: true,
  });
  const firstYearRewards = evaluateRewardProduct(product, spend, firstYearContext);
  const ongoingRewards = evaluateRewardProduct(product, spend, ongoingContext);
  const warnings: RewardWarning[] = [...firstYearRewards.warnings, ...ongoingRewards.warnings];
  let status: RewardEvaluationStatus =
    firstYearRewards.status === 'ineligible' || ongoingRewards.status === 'ineligible'
      ? 'ineligible'
      : firstYearRewards.status === 'provisional' || ongoingRewards.status === 'provisional'
        ? 'provisional'
        : 'eligible';

  const applicationDate =
    context.applicationDate ?? context.profile?.applicationDate ?? context.firstYear.period.from;
  if (!context.applicationDate && !context.profile?.applicationDate) {
    status = status === 'ineligible' ? status : 'provisional';
    warnings.push(
      warning(
        'ACQUISITION_APPLICATION_DATE_ASSUMED',
        `Application date was assumed to be ${applicationDate}`,
      ),
    );
  }
  if (
    offer.status === 'expired' ||
    offer.status === 'unknown' ||
    applicationDate < offer.effectiveFrom ||
    (offer.effectiveTo !== undefined && applicationDate > offer.effectiveTo)
  ) {
    if (offer.status === 'unknown') status = status === 'ineligible' ? status : 'provisional';
    else status = 'ineligible';
    warnings.push(
      warning(
        'ACQUISITION_OFFER_UNAVAILABLE',
        `Offer ${offer.id} is not available on ${applicationDate}`,
      ),
    );
  }
  if (offer.status === 'targeted') {
    status = status === 'ineligible' ? status : 'provisional';
    warnings.push(
      warning(
        'ACQUISITION_REQUIREMENT_UNKNOWN',
        'This offer is targeted and requires user confirmation of eligibility',
      ),
    );
  }
  const requirements = requirementStatus(offer, context);
  warnings.push(...requirements.warnings);
  if (requirements.status === 'ineligible') status = 'ineligible';
  else if (requirements.status === 'provisional' && status !== 'ineligible') status = 'provisional';

  const windowTo = addDays(applicationDate, offer.spendWindowDays - 1);
  let qualifyingSpendMinor = 0;
  for (const item of spend) {
    if (
      !inPeriod(item.date, applicationDate, windowTo) ||
      !inPeriod(item.date, context.firstYear.period.from, context.firstYear.period.to)
    )
      continue;
    if (spendQualifies(item, offer, product, warnings)) qualifyingSpendMinor += item.amountMinor;
  }
  qualifyingSpendMinor = Math.max(0, qualifyingSpendMinor);
  if (
    warnings.some((item) => item.code === 'ACQUISITION_WINDOW_CATEGORY_UNKNOWN') &&
    status !== 'ineligible'
  )
    status = 'provisional';
  const minimumSpendRemainingMinor = Math.max(0, offer.minimumSpendMinor - qualifyingSpendMinor);
  if (minimumSpendRemainingMinor > 0) {
    warnings.push(
      warning(
        'ACQUISITION_MINIMUM_NOT_MET',
        `Projected qualifying spend is ${minimumSpendRemainingMinor} below the offer minimum`,
      ),
    );
  }

  const bonus = resolveBonusValue(product, offer, context);
  let bonusValueMinor = minimumSpendRemainingMinor === 0 ? bonus.valueMinor : 0;
  if (context.profile?.bonusStatus === 'received' && offer.bonus) {
    bonusValueMinor = 0;
    warnings.push(
      warning(
        'ACQUISITION_BONUS_ALREADY_RECEIVED',
        'The recorded profile says this bonus was received',
      ),
    );
  } else if (bonus.warning) {
    warnings.push(bonus.warning);
    status = status === 'ineligible' ? status : 'provisional';
  }

  const firstYearAnnualFeesMinor = firstYearWithCosts.costs
    .filter((line) => product.costs?.find((cost) => cost.id === line.costId)?.kind === 'annual_fee')
    .reduce((sum, line) => sum + line.amountMinor, 0);
  const firstYearFeeWaiverMinor = Math.min(
    offer.firstYearFeeWaiverMinor ?? 0,
    firstYearAnnualFeesMinor,
  );
  const firstYearRewardMinor = firstYearRewards.grossRewardMinor;
  const grossFirstYearValueMinor = firstYearRewardMinor + bonusValueMinor;
  const firstYearCostsMinor = Math.max(0, firstYearWithCosts.costsMinor - firstYearFeeWaiverMinor);
  const netFirstYearValueMinor = grossFirstYearValueMinor - firstYearCostsMinor;
  const ongoingRewardMinor = ongoingRewards.grossRewardMinor;
  const ongoingCostsMinor = ongoingWithCosts.costsMinor;
  const ongoingValueMinor = ongoingRewardMinor - ongoingCostsMinor;
  const uncoveredCostsMinor = Math.max(0, firstYearCostsMinor - bonusValueMinor);
  const breakEvenSpendMinor =
    uncoveredCostsMinor === 0
      ? 0
      : firstYearRewardMinor > 0 && firstYearRewards.eligibleSpendMinor > 0
        ? ceilRatio(
            BigInt(uncoveredCostsMinor) * BigInt(firstYearRewards.eligibleSpendMinor),
            BigInt(firstYearRewardMinor),
          )
        : null;

  let downgradeOngoingValueMinor: number | undefined;
  let downgradeValueDeltaMinor: number | undefined;
  if (context.downgradeProduct) {
    const downgrade = evaluateRewardProduct(context.downgradeProduct, spend, {
      ...ongoingContext,
      includeCosts: true,
    });
    downgradeOngoingValueMinor = downgrade.netRewardMinor;
    downgradeValueDeltaMinor = ongoingValueMinor - downgradeOngoingValueMinor;
    warnings.push(...downgrade.warnings);
    if (downgrade.status === 'ineligible') status = 'ineligible';
    else if (downgrade.status === 'provisional' && status !== 'ineligible') status = 'provisional';
  }

  return {
    productId: product.productId,
    productVersionId: product.id,
    offerId: offer.id,
    status,
    applicationDate,
    qualifyingSpendMinor,
    minimumSpendMinor: offer.minimumSpendMinor,
    minimumSpendRemainingMinor,
    bonusValueMinor,
    firstYearRewardMinor,
    firstYearCostsMinor,
    firstYearFeeWaiverMinor,
    grossFirstYearValueMinor,
    netFirstYearValueMinor,
    ongoingRewardMinor,
    ongoingCostsMinor,
    ongoingValueMinor,
    breakEvenSpendMinor,
    ...(offer.downgradeProductId ? { downgradeProductId: offer.downgradeProductId } : {}),
    ...(downgradeOngoingValueMinor !== undefined ? { downgradeOngoingValueMinor } : {}),
    ...(downgradeValueDeltaMinor !== undefined ? { downgradeValueDeltaMinor } : {}),
    warnings: uniqueWarnings(warnings),
  };
}

function allocatedSpend(
  spend: readonly RewardSpendItem[],
  allocations: readonly PortfolioAllocation[],
  productId: string,
): RewardSpendItem[] {
  const source = new Map(spend.map((item) => [item.id, item]));
  return allocations
    .filter((allocation) => allocation.productId === productId && allocation.amountMinor > 0)
    .map((allocation, index) => {
      const item = source.get(allocation.spendItemId);
      return item
        ? {
            ...item,
            id: `${item.id}::acquisition::${index}`,
            amountMinor: allocation.amountMinor,
          }
        : undefined;
    })
    .filter((item): item is RewardSpendItem => Boolean(item));
}

function compareResult(
  left: CandidateResult,
  right: CandidateResult,
  goal: RewardAcquisitionGoal,
): number {
  const leftScore =
    goal === 'maximize_ongoing_value' ? left.ongoingValueMinor : left.firstYearValueMinor;
  const rightScore =
    goal === 'maximize_ongoing_value' ? right.ongoingValueMinor : right.firstYearValueMinor;
  return (
    leftScore - rightScore ||
    right.selected.length - left.selected.length ||
    left.selected
      .map((item) => item.candidate.product.productId)
      .join(',')
      .localeCompare(right.selected.map((item) => item.candidate.product.productId).join(','))
  );
}

interface CandidateResult {
  selected: RewardAcquisitionSelection[];
  firstYearValueMinor: number;
  ongoingValueMinor: number;
  totalAnnualFeesMinor: number;
  warnings: RewardWarning[];
  status: RewardEvaluationStatus;
}

function evaluateSelection(
  selectedCandidates: readonly RewardAcquisitionCandidate[],
  spend: readonly RewardSpendItem[],
  context: RewardAcquisitionOptimizationContext,
): CandidateResult {
  const products = selectedCandidates.map((candidate) => candidate.product);
  const portfolio = optimizeCatchAllPortfolio(products, spend, {
    ...context.firstYear,
    includeCosts: false,
  });
  const selections: RewardAcquisitionSelection[] = [];
  const warnings: RewardWarning[] = [...portfolio.warnings];
  let firstYearValueMinor = 0;
  let ongoingValueMinor = 0;
  let totalAnnualFeesMinor = 0;
  let status: RewardEvaluationStatus = portfolio.status;
  for (const candidate of selectedCandidates) {
    const assigned = allocatedSpend(spend, portfolio.allocations, candidate.product.productId);
    if (assigned.length === 0) continue;
    const evaluation = evaluateRewardAcquisitionOffer(
      candidate.product,
      assigned,
      candidate.offer,
      {
        ...context,
        profile: candidate.profile ?? context.profile,
        downgradeProduct: candidate.downgradeProduct ?? context.downgradeProduct,
      },
    );
    firstYearValueMinor += evaluation.netFirstYearValueMinor;
    ongoingValueMinor += evaluation.ongoingValueMinor;
    totalAnnualFeesMinor += annualFeeMinor(candidate.product);
    warnings.push(...evaluation.warnings);
    if (evaluation.status === 'ineligible') status = 'ineligible';
    else if (evaluation.status === 'provisional' && status !== 'ineligible') status = 'provisional';
    selections.push({
      candidate,
      evaluation,
      allocatedSpendItemIds: portfolio.allocations
        .filter((allocation) => allocation.productId === candidate.product.productId)
        .map((allocation) => allocation.spendItemId),
    });
  }
  return {
    selected: selections,
    firstYearValueMinor,
    ongoingValueMinor,
    totalAnnualFeesMinor,
    warnings: uniqueWarnings(warnings),
    status,
  };
}

/**
 * Bounded exact-search optimizer for acquisition goals. Candidate products are
 * routed by the existing cap-aware catch-all optimizer, then each offer is
 * valued on only the spend allocated to that product. This keeps Phase 1's
 * baseline semantics intact while allowing a later solver to replace the
 * subset enumeration behind the same result contract.
 */
export function optimizeRewardAcquisition(
  candidates: readonly RewardAcquisitionCandidate[],
  spend: readonly RewardSpendItem[],
  context: RewardAcquisitionOptimizationContext,
): RewardAcquisitionOptimizationResult {
  const baselineFirstYearValueMinor = context.baselineFirstYearValueMinor ?? 0;
  const baselineOngoingValueMinor = context.baselineOngoingValueMinor ?? 0;
  const maxCandidates = Math.max(1, context.maxCandidates ?? DEFAULT_MAX_CANDIDATES);
  const warnings: RewardWarning[] = [];
  const bounded = candidates.slice(0, maxCandidates);
  if (candidates.length > bounded.length) {
    warnings.push(
      warning(
        'ACQUISITION_SEARCH_TRUNCATED',
        `Exact acquisition search is bounded to ${bounded.length} candidates`,
      ),
    );
  }
  const limit =
    context.goal === 'maximum_new_cards'
      ? Math.max(0, context.maxNewCards ?? 1)
      : Math.max(0, context.maxNewCards ?? bounded.length);
  if (context.goal === 'maximum_new_cards' && context.maxNewCards === undefined)
    warnings.push(
      warning(
        'ACQUISITION_REQUIREMENT_UNKNOWN',
        'Maximum new-card count was not supplied; assumed one',
      ),
    );
  if (
    context.goal === 'minimum_meaningful_gain' &&
    context.minimumMeaningfulGainMinor === undefined
  ) {
    warnings.push(
      warning('ACQUISITION_GOAL_UNSATISFIED', 'Minimum meaningful gain was not supplied'),
    );
  }

  let best: CandidateResult | undefined;
  const visit = (start: number, chosen: RewardAcquisitionCandidate[]): void => {
    if (chosen.length > 0) {
      const result = evaluateSelection(chosen, spend, context);
      const firstGain = result.firstYearValueMinor - baselineFirstYearValueMinor;
      const annualFeeAllowed =
        context.goal !== 'no_annual_fee' || result.totalAnnualFeesMinor === 0;
      const gainAllowed =
        context.goal !== 'minimum_meaningful_gain' ||
        (context.minimumMeaningfulGainMinor !== undefined &&
          firstGain >= context.minimumMeaningfulGainMinor);
      if (
        annualFeeAllowed &&
        gainAllowed &&
        result.status !== 'ineligible' &&
        result.selected.length <= limit &&
        result.selected.length > 0 &&
        (best === undefined || compareResult(result, best, context.goal) > 0)
      )
        best = result;
    }
    if (chosen.length >= limit) return;
    for (let index = start; index < bounded.length; index++) {
      const candidate = bounded[index];
      if (
        !candidate ||
        chosen.some((item) => item.product.productId === candidate.product.productId)
      )
        continue;
      visit(index + 1, [...chosen, candidate]);
    }
  };
  if (limit > 0) visit(0, []);
  if (!best && (context.goal === 'minimum_meaningful_gain' || context.goal === 'no_annual_fee')) {
    warnings.push(
      warning(
        'ACQUISITION_GOAL_UNSATISFIED',
        `No candidate satisfied the ${context.goal.replaceAll('_', ' ')} constraints`,
      ),
    );
  }

  const selected = best?.selected ?? [];
  const firstYearValueMinor = best?.firstYearValueMinor ?? baselineFirstYearValueMinor;
  const ongoingValueMinor = best?.ongoingValueMinor ?? baselineOngoingValueMinor;
  const status = best?.status ?? 'eligible';
  warnings.push(...(best?.warnings ?? []));
  return {
    status,
    goal: context.goal,
    selected,
    firstYearValueMinor,
    ongoingValueMinor,
    baselineFirstYearValueMinor,
    baselineOngoingValueMinor,
    firstYearGainMinor: firstYearValueMinor - baselineFirstYearValueMinor,
    ongoingGainMinor: ongoingValueMinor - baselineOngoingValueMinor,
    totalAnnualFeesMinor: best?.totalAnnualFeesMinor ?? 0,
    warnings: uniqueWarnings(warnings),
  };
}

export const evaluateAcquisitionOffer = evaluateRewardAcquisitionOffer;
export const optimizeAcquisitionGoals = optimizeRewardAcquisition;
