import { rewardAccountOfferSchema, rewardAccountOfferStateSchema } from './types.js';
import type {
  RewardAccountOffer,
  RewardAccountOfferEvaluation,
  RewardAccountOfferEvaluationContext,
  RewardAccountOffersEvaluation,
  RewardAccountOfferState,
  RewardEvaluationPeriod,
  RewardEvaluationStatus,
  RewardProductVersion,
  RewardRatio,
  RewardSpendItem,
  RewardValuationProfile,
  RewardWarning,
} from './types.js';

const DAY_MS = 86_400_000;

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function warning(
  code: RewardWarning['code'],
  offer: RewardAccountOffer,
  message: string,
  spendItemId?: string,
): RewardWarning {
  return {
    code,
    message,
    accountOfferId: offer.id,
    ...(spendItemId ? { spendItemId } : {}),
  };
}

function roundNearest(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) throw new Error('Reward ratio denominator must be positive');
  const result = Number((numerator * 2n + denominator) / (denominator * 2n));
  if (!Number.isSafeInteger(result))
    throw new Error('Account offer value exceeds safe integer range');
  return result;
}

function valuationFor(
  product: RewardProductVersion,
  currencyId: string,
  profile?: RewardValuationProfile,
): RewardRatio | undefined {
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
  if (profileValue) return profileValue;
  const option = options.find((candidate) => candidate.cashFloor) ?? options[0];
  return (
    option?.value ??
    product.rules.find((rule) => rule.rewardCurrencyId === currencyId)?.redemptionValue
  );
}

function payoutValue(
  product: RewardProductVersion,
  offer: RewardAccountOffer,
  qualifyingSpendMinor: number,
  profile?: RewardValuationProfile,
): number | undefined {
  if (offer.payout.kind === 'statement_credit') return offer.payout.amountMinor;
  const value = valuationFor(product, offer.payout.rewardCurrencyId, profile);
  if (!value) return undefined;
  if (offer.payout.kind === 'reward_units')
    return roundNearest(
      BigInt(offer.payout.units.numerator) * BigInt(value.numerator),
      BigInt(offer.payout.units.denominator) * BigInt(value.denominator),
    );
  const spend = Math.min(qualifyingSpendMinor, offer.payout.maxSpendMinor ?? qualifyingSpendMinor);
  return roundNearest(
    BigInt(spend) * BigInt(offer.payout.rate.numerator) * BigInt(value.numerator),
    BigInt(offer.payout.rate.denominator) * BigInt(value.denominator),
  );
}

function intersectWindow(
  offer: RewardAccountOffer,
  state: RewardAccountOfferState | undefined,
  period: RewardEvaluationPeriod,
): RewardEvaluationPeriod | undefined {
  const anchor =
    offer.windowAnchor === 'effective_from'
      ? offer.effectiveFrom
      : offer.windowAnchor === 'accepted_at'
        ? state?.acceptedAt
        : state?.activatedAt;
  if (!anchor) return undefined;
  const termsTo = offer.effectiveTo ?? '9999-12-31';
  const durationTo = offer.spendWindowDays ? addDays(anchor, offer.spendWindowDays - 1) : termsTo;
  const from = anchor > offer.effectiveFrom ? anchor : offer.effectiveFrom;
  const to = durationTo < termsTo ? durationTo : termsTo;
  if (to < period.from || from > period.to) return { from, to };
  return { from: from > period.from ? from : period.from, to: to < period.to ? to : period.to };
}

function qualifies(
  item: RewardSpendItem,
  offer: RewardAccountOffer,
  product: RewardProductVersion,
  warnings: RewardWarning[],
): boolean {
  if (item.amountMinor <= 0 || item.eligibility === 'excluded' || item.eligibility === 'ambiguous')
    return false;
  if (item.currency.toUpperCase() !== product.currency.toUpperCase()) return false;
  const qualification = offer.qualification;
  if (
    qualification?.currencies &&
    !qualification.currencies.some(
      (currency) => currency.toUpperCase() === item.currency.toUpperCase(),
    )
  )
    return false;
  if (qualification?.rewardCategoryIds) {
    if (!item.rewardCategoryId) {
      warnings.push(
        warning(
          'ACCOUNT_OFFER_CATEGORY_UNKNOWN',
          offer,
          `Spend item ${item.id} has no category evidence for this offer`,
          item.id,
        ),
      );
      return false;
    }
    if (!qualification.rewardCategoryIds.includes(item.rewardCategoryId)) return false;
  }
  return !(
    item.rewardCategoryId &&
    qualification?.excludedRewardCategoryIds?.includes(item.rewardCategoryId)
  );
}

function netPurchases(
  spend: readonly RewardSpendItem[],
  period: RewardEvaluationPeriod,
): Map<string, { item: RewardSpendItem; amountMinor: number }> {
  const result = new Map<string, { item: RewardSpendItem; amountMinor: number }>();
  for (const item of [...spend].sort(
    (left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id),
  )) {
    if (item.date < period.from || item.date > period.to) continue;
    if (item.amountMinor > 0) result.set(item.id, { item, amountMinor: item.amountMinor });
    else if (item.amountMinor < 0 && item.refundOfId) {
      const purchase = result.get(item.refundOfId);
      if (purchase) purchase.amountMinor = Math.max(0, purchase.amountMinor + item.amountMinor);
    }
  }
  return result;
}

function uniqueWarnings(warnings: readonly RewardWarning[]): RewardWarning[] {
  const seen = new Set<string>();
  return warnings.filter((item) => {
    const key = `${item.code}|${item.accountOfferId ?? ''}|${item.spendItemId ?? ''}|${item.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Evaluate targeted and retention offers without application or hard-inquiry semantics. */
export function evaluateRewardAccountOffers(
  product: RewardProductVersion,
  spend: readonly RewardSpendItem[],
  offers: readonly RewardAccountOffer[],
  states: readonly RewardAccountOfferState[],
  context: RewardAccountOfferEvaluationContext,
): RewardAccountOffersEvaluation {
  const parsedOffers = offers.map((offer) => rewardAccountOfferSchema.parse(offer));
  const parsedStates = states.map((state) => rewardAccountOfferStateSchema.parse(state));
  const stateByOffer = new Map(parsedStates.map((state) => [state.offerId, state]));
  const purchases = netPurchases(spend, context.period);
  const exclusiveRemaining = new Map(
    [...purchases].map(([id, purchase]) => [id, purchase.amountMinor]),
  );
  const claimedGroups = new Set<string>();
  const evaluations: RewardAccountOfferEvaluation[] = [];

  for (const offer of [...parsedOffers]
    .filter(
      (candidate) =>
        candidate.accountId === context.accountId && candidate.productId === product.productId,
    )
    .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id))) {
    const state = stateByOffer.get(offer.id);
    const warnings: RewardWarning[] = [];
    let status: RewardAccountOfferEvaluation['status'] = 'eligible';
    if (!state || state.accountId !== context.accountId || state.received === 'unknown') {
      status = 'provisional';
      warnings.push(
        warning(
          'ACCOUNT_OFFER_UNCONFIRMED',
          offer,
          'Offer receipt requires explicit user confirmation',
        ),
      );
    } else if (state.received === 'no') status = 'ineligible';
    if (offer.acceptanceRequired) {
      if (!state || state.accepted === 'unknown') {
        if (status !== 'ineligible') status = 'provisional';
        warnings.push(
          warning('ACCOUNT_OFFER_UNCONFIRMED', offer, 'Offer acceptance is not confirmed'),
        );
      } else if (state.accepted === 'no') {
        status = 'ineligible';
        warnings.push(warning('ACCOUNT_OFFER_NOT_ACCEPTED', offer, 'Offer was not accepted'));
      }
    }
    if (offer.activationRequired) {
      if (!state || state.activated === 'unknown') {
        if (status !== 'ineligible') status = 'provisional';
        warnings.push(
          warning('ACCOUNT_OFFER_UNCONFIRMED', offer, 'Offer activation is not confirmed'),
        );
      } else if (state.activated === 'no') {
        status = 'ineligible';
        warnings.push(warning('ACCOUNT_OFFER_NOT_ACTIVATED', offer, 'Offer was not activated'));
      }
    }
    if (offer.provenance === 'user_supplied' && status !== 'ineligible') {
      status = 'provisional';
      warnings.push(
        warning(
          'ACCOUNT_OFFER_UNCONFIRMED',
          offer,
          'Offer wording is user supplied and remains provisional',
        ),
      );
    }

    const window = intersectWindow(offer, state, context.period);
    const noOverlap =
      window !== undefined && (window.to < context.period.from || window.from > context.period.to);
    if (!window) {
      if (status !== 'ineligible') status = 'provisional';
      warnings.push(
        warning('ACCOUNT_OFFER_WINDOW_UNAVAILABLE', offer, 'The offer window cannot be resolved'),
      );
    } else if (noOverlap) {
      status = 'ineligible';
      warnings.push(
        warning('ACCOUNT_OFFER_EXPIRED', offer, 'The offer window does not overlap this period'),
      );
    }

    const eligible: { id: string; date: string; amountMinor: number }[] = [];
    if (window && !noOverlap) {
      for (const [id, purchase] of purchases) {
        if (purchase.item.date < window.from || purchase.item.date > window.to) continue;
        if (!qualifies(purchase.item, offer, product, warnings)) continue;
        const amountMinor =
          offer.spendPolicy === 'exclusive'
            ? Math.min(purchase.amountMinor, exclusiveRemaining.get(id) ?? 0)
            : purchase.amountMinor;
        if (amountMinor > 0) eligible.push({ id, date: purchase.item.date, amountMinor });
      }
    }
    eligible.sort(
      (left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id),
    );
    const limit =
      offer.payout.kind === 'earn_rate_bonus'
        ? (offer.payout.maxSpendMinor ?? Number.MAX_SAFE_INTEGER)
        : offer.minimumSpendMinor === undefined
          ? 0
          : offer.spendPolicy === 'exclusive'
            ? offer.minimumSpendMinor
            : Number.MAX_SAFE_INTEGER;
    let qualifyingSpendMinor = 0;
    const allocatedSpendItemIds: string[] = [];
    const exclusiveAllocations = new Map<string, number>();
    let thresholdMetDate: string | undefined =
      (offer.minimumSpendMinor ?? 0) === 0 ? window?.from : undefined;
    for (const line of eligible) {
      const used = Math.min(line.amountMinor, Math.max(0, limit - qualifyingSpendMinor));
      if (used <= 0) break;
      qualifyingSpendMinor += used;
      allocatedSpendItemIds.push(line.id);
      if (offer.spendPolicy === 'exclusive') exclusiveAllocations.set(line.id, used);
      if (!thresholdMetDate && qualifyingSpendMinor >= (offer.minimumSpendMinor ?? 0))
        thresholdMetDate = line.date;
    }
    const minimumSpendMinor = offer.minimumSpendMinor ?? 0;
    const minimumSpendRemainingMinor = Math.max(0, minimumSpendMinor - qualifyingSpendMinor);
    if (minimumSpendRemainingMinor > 0) {
      warnings.push(
        warning(
          'ACCOUNT_OFFER_MINIMUM_NOT_MET',
          offer,
          `Qualifying spend is ${minimumSpendRemainingMinor} below the offer minimum`,
        ),
      );
    }
    if (
      warnings.some((item) => item.code === 'ACCOUNT_OFFER_CATEGORY_UNKNOWN') &&
      status !== 'ineligible'
    )
      status = 'provisional';

    const canPay = status !== 'ineligible' && minimumSpendRemainingMinor === 0;
    if (canPay && offer.stacking === 'exclusive' && claimedGroups.has(offer.stackingGroupId)) {
      status = 'ineligible';
      warnings.push(
        warning(
          'ACCOUNT_OFFER_STACKING_CONFLICT',
          offer,
          `Another offer already claims exclusive stacking group ${offer.stackingGroupId}`,
        ),
      );
    } else if (canPay && offer.stacking === 'exclusive') claimedGroups.add(offer.stackingGroupId);
    if (canPay && status !== 'ineligible' && offer.spendPolicy === 'exclusive')
      for (const [id, used] of exclusiveAllocations)
        exclusiveRemaining.set(id, (exclusiveRemaining.get(id) ?? 0) - used);

    let value =
      canPay && status !== 'ineligible'
        ? payoutValue(product, offer, qualifyingSpendMinor, context.valuationProfile)
        : 0;
    if (value === undefined) {
      value = 0;
      if (status !== 'ineligible') status = 'provisional';
      warnings.push(
        warning(
          'UNKNOWN_REWARD_CURRENCY',
          offer,
          `No valuation is available for account offer currency ${offer.payout.kind === 'statement_credit' ? product.currency : offer.payout.rewardCurrencyId}`,
        ),
      );
    }
    if (state?.payoutStatus === 'unknown' && canPay && status !== 'ineligible') {
      status = 'provisional';
      warnings.push(
        warning('ACCOUNT_OFFER_UNCONFIRMED', offer, 'Offer payout status is not confirmed'),
      );
    }
    if (state?.payoutStatus === 'received' && canPay && status !== 'ineligible') {
      status = 'paid';
      warnings.push(
        warning('ACCOUNT_OFFER_PAYOUT_ALREADY_RECEIVED', offer, 'The offer payout was received'),
      );
    }
    const payoutBasisDate = offer.payout.kind === 'earn_rate_bonus' ? window?.to : thresholdMetDate;
    const payoutDate =
      state?.payoutStatus === 'received'
        ? state.payoutReceivedDate
        : payoutBasisDate
          ? addDays(payoutBasisDate, offer.payoutDelayDays ?? 0)
          : undefined;
    evaluations.push({
      offerId: offer.id,
      accountId: offer.accountId,
      productId: offer.productId,
      kind: offer.kind,
      status,
      ...(window ? { window } : {}),
      qualifyingSpendMinor,
      minimumSpendMinor,
      minimumSpendRemainingMinor,
      ...(thresholdMetDate ? { thresholdMetDate } : {}),
      ...(payoutDate ? { payoutDate } : {}),
      payoutValueMinor: value,
      remainingValueMinor: status === 'paid' ? 0 : value,
      allocatedSpendItemIds,
      warnings: uniqueWarnings(warnings),
    });
  }

  const allWarnings = uniqueWarnings(evaluations.flatMap((evaluation) => evaluation.warnings));
  const aggregateStatus: RewardEvaluationStatus = evaluations.some(
    (evaluation) => evaluation.status === 'provisional',
  )
    ? 'provisional'
    : evaluations.length > 0 &&
        evaluations.every((evaluation) => evaluation.status === 'ineligible')
      ? 'ineligible'
      : 'eligible';
  return {
    accountId: context.accountId,
    productId: product.productId,
    status: aggregateStatus,
    payoutValueMinor: evaluations.reduce((sum, evaluation) => sum + evaluation.payoutValueMinor, 0),
    remainingValueMinor: evaluations.reduce(
      (sum, evaluation) => sum + evaluation.remainingValueMinor,
      0,
    ),
    offers: evaluations,
    warnings: allWarnings,
  };
}
