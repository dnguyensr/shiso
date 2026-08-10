import { describe, expect, it } from 'vitest';
import {
  parseRewardAcquisitionOffer,
  parseRewardAcquisitionProfile,
  type RewardAcquisitionOffer,
} from './types.js';

const offer: RewardAcquisitionOffer = {
  id: 'welcome-2026',
  label: 'Welcome offer',
  status: 'available',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  minimumSpendMinor: 300_000,
  spendWindowDays: 90,
  bonus: {
    rewardCurrencyId: 'cash-usd',
    units: { numerator: 75_000, denominator: 1 },
  },
  qualification: {
    excludedRewardCategoryIds: ['other'],
    currencies: ['USD'],
  },
  payoutDelayDays: 30,
  firstYearFeeWaiverMinor: 9_500,
  downgradeProductId: 'issuer-no-fee-card',
  requirements: [{ key: 'issuerBonusHistory', label: 'No bonus in the issuer lookback period' }],
};

describe('acquisition offer and application schemas', () => {
  it('accepts versioned offer terms and user-entered eligibility facts', () => {
    expect(parseRewardAcquisitionOffer(offer)).toEqual(offer);
    expect(
      parseRewardAcquisitionProfile({
        productId: 'travel-card',
        offerId: offer.id,
        applicationStatus: 'planned',
        ownershipStatus: 'not_owned',
        issuerFacts: { issuerBonusHistory: false, annualFeeAccepted: true },
        bonusStatus: 'unknown',
        hardInquiryAccepted: true,
      }),
    ).toEqual({
      productId: 'travel-card',
      offerId: offer.id,
      applicationStatus: 'planned',
      ownershipStatus: 'not_owned',
      issuerFacts: { issuerBonusHistory: false, annualFeeAccepted: true },
      bonusStatus: 'unknown',
      hardInquiryAccepted: true,
    });
  });

  it('rejects reversed dates and overlapping qualification categories', () => {
    expect(() =>
      parseRewardAcquisitionOffer({
        ...offer,
        effectiveTo: '2025-12-31',
        qualification: {
          rewardCategoryIds: ['travel'],
          excludedRewardCategoryIds: ['travel'],
        },
      }),
    ).toThrow(/effectiveTo|both included and excluded/i);
  });

  it('rejects malformed application dates and unknown status values', () => {
    expect(() =>
      parseRewardAcquisitionProfile({
        productId: 'travel-card',
        applicationStatus: 'approved',
        ownershipStatus: 'owned',
        applicationDate: 'not-a-date',
        issuerFacts: {},
        bonusStatus: 'unknown',
      }),
    ).toThrow();
  });
});
