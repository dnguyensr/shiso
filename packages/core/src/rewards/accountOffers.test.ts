import { describe, expect, it } from 'vitest';
import { evaluateRewardAccountOffers } from './accountOffers.js';
import type {
  ProductSource,
  RewardAccountOffer,
  RewardAccountOfferState,
  RewardProductVersion,
  RewardSpendItem,
} from './types.js';

const source: ProductSource = {
  id: 'offer-email',
  url: 'https://issuer.example/offer',
  title: 'Issuer offer',
  retrievedAt: '2026-01-01T00:00:00Z',
  reviewedAt: '2026-01-01T00:00:00Z',
};

const product: RewardProductVersion = {
  id: 'card-v1',
  productId: 'card',
  displayName: 'Card',
  productKind: 'credit_card',
  status: 'active',
  currency: 'USD',
  effectiveFrom: '2026-01-01',
  recordedAt: '2026-01-01T00:00:00Z',
  baseRuleId: 'base',
  rules: [
    {
      id: 'base',
      kind: 'base',
      scope: 'all_eligible_purchases',
      earnRate: { numerator: 1, denominator: 100 },
      rewardCurrencyId: 'cash-usd',
      redemptionValue: { numerator: 1, denominator: 1 },
    },
  ],
};

function offer(options: Partial<RewardAccountOffer> = {}): RewardAccountOffer {
  return {
    id: 'retention-1',
    accountId: 7,
    productId: 'card',
    kind: 'retention',
    label: 'Retention credit',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31',
    windowAnchor: 'accepted_at',
    spendWindowDays: 90,
    minimumSpendMinor: 50_000,
    payout: { kind: 'statement_credit', amountMinor: 10_000 },
    payoutDelayDays: 7,
    acceptanceRequired: true,
    activationRequired: true,
    stackingGroupId: 'retention',
    stacking: 'stackable',
    spendPolicy: 'shared',
    priority: 1,
    provenance: 'issuer_document',
    observedAt: '2026-01-01T00:00:00Z',
    source,
    ...options,
  };
}

function state(options: Partial<RewardAccountOfferState> = {}): RewardAccountOfferState {
  return {
    offerId: 'retention-1',
    accountId: 7,
    received: 'yes',
    accepted: 'yes',
    acceptedAt: '2026-01-10',
    activated: 'yes',
    activatedAt: '2026-01-10',
    payoutStatus: 'not_received',
    ...options,
  };
}

function spend(
  id: string,
  amountMinor: number,
  options: Partial<RewardSpendItem> = {},
): RewardSpendItem {
  return { id, date: '2026-02-01', amountMinor, currency: 'USD', ...options };
}

const context = {
  accountId: 7,
  period: { from: '2026-01-01', to: '2026-12-31' },
} as const;

describe('account-specific offer evaluation', () => {
  it('evaluates an accepted retention offer and its payout timing without application messaging', () => {
    const result = evaluateRewardAccountOffers(
      product,
      [spend('purchase', 60_000)],
      [offer()],
      [state()],
      context,
    );
    expect(result.status).toBe('eligible');
    expect(result.remainingValueMinor).toBe(10_000);
    expect(result.offers[0]).toMatchObject({
      kind: 'retention',
      qualifyingSpendMinor: 60_000,
      minimumSpendRemainingMinor: 0,
      thresholdMetDate: '2026-02-01',
      payoutDate: '2026-02-08',
    });
    expect(result.warnings.map((item) => item.code)).not.toContain(
      'ACQUISITION_HARD_INQUIRY_DECLINED',
    );
  });

  it('fails closed on unconfirmed receipt or activation', () => {
    const result = evaluateRewardAccountOffers(
      product,
      [spend('purchase', 60_000)],
      [offer()],
      [],
      context,
    );
    expect(result.status).toBe('provisional');
    expect(result.offers[0]?.warnings.map((item) => item.code)).toContain(
      'ACCOUNT_OFFER_UNCONFIRMED',
    );
  });

  it('marks an offer whose bounded window does not overlap as expired', () => {
    const expired = offer({
      effectiveFrom: '2025-01-01',
      effectiveTo: '2025-12-31',
      windowAnchor: 'effective_from',
      acceptanceRequired: false,
      activationRequired: false,
    });
    const result = evaluateRewardAccountOffers(product, [], [expired], [state()], context);
    expect(result.offers[0]?.status).toBe('ineligible');
    expect(result.offers[0]?.warnings.map((item) => item.code)).toContain('ACCOUNT_OFFER_EXPIRED');
  });

  it('reverses qualifying spend when a linked purchase is refunded', () => {
    const result = evaluateRewardAccountOffers(
      product,
      [
        spend('purchase', 60_000),
        spend('refund', -20_000, { date: '2026-02-10', refundOfId: 'purchase' }),
      ],
      [offer()],
      [state()],
      context,
    );
    expect(result.offers[0]).toMatchObject({
      qualifyingSpendMinor: 40_000,
      minimumSpendRemainingMinor: 10_000,
      payoutValueMinor: 0,
    });
  });

  it('does not silently reuse exclusive threshold spend across concurrent offers', () => {
    const second = offer({
      id: 'retention-2',
      stackingGroupId: 'second',
      spendPolicy: 'exclusive',
      priority: 2,
    });
    const result = evaluateRewardAccountOffers(
      product,
      [spend('purchase', 50_000)],
      [offer({ spendPolicy: 'exclusive' }), second],
      [state(), state({ offerId: 'retention-2' })],
      context,
    );
    expect(result.offers.map((item) => item.minimumSpendRemainingMinor)).toEqual([0, 50_000]);
  });

  it('enforces explicit non-stacking groups even when spend is shared', () => {
    const result = evaluateRewardAccountOffers(
      product,
      [spend('purchase', 50_000)],
      [
        offer({ id: 'first', stacking: 'exclusive', priority: 1 }),
        offer({ id: 'second', stacking: 'exclusive', priority: 2 }),
      ],
      [state({ offerId: 'first' }), state({ offerId: 'second' })],
      context,
    );
    expect(result.offers[0]?.status).toBe('eligible');
    expect(result.offers[1]?.status).toBe('ineligible');
    expect(result.offers[1]?.warnings.map((item) => item.code)).toContain(
      'ACCOUNT_OFFER_STACKING_CONFLICT',
    );
  });

  it('values a bounded targeted earn bonus and distinguishes it from retention', () => {
    const targeted = offer({
      id: 'targeted-rate',
      kind: 'targeted_earn_bonus',
      minimumSpendMinor: 0,
      payout: {
        kind: 'earn_rate_bonus',
        rewardCurrencyId: 'cash-usd',
        rate: { numerator: 5, denominator: 100 },
        maxSpendMinor: 100_000,
      },
    });
    const result = evaluateRewardAccountOffers(
      product,
      [spend('purchase', 50_000)],
      [targeted],
      [state({ offerId: 'targeted-rate' })],
      context,
    );
    expect(result.offers[0]).toMatchObject({
      kind: 'targeted_earn_bonus',
      qualifyingSpendMinor: 50_000,
      payoutValueMinor: 2_500,
    });
  });

  it('keeps a successfully paid offer in history without counting remaining value twice', () => {
    const result = evaluateRewardAccountOffers(
      product,
      [spend('purchase', 50_000)],
      [offer()],
      [
        state({
          payoutStatus: 'received',
          payoutReceivedDate: '2026-02-15',
        }),
      ],
      context,
    );
    expect(result.offers[0]).toMatchObject({
      status: 'paid',
      payoutDate: '2026-02-15',
      payoutValueMinor: 10_000,
      remainingValueMinor: 0,
    });
  });
});
