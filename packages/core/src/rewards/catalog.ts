import type { RewardProductVersion } from './types.js';

export interface RewardCatalogProduct {
  id: string;
  issuer: string;
  slug: string;
  productKind: 'credit_card' | 'debit_card';
  versions: readonly RewardProductVersion[];
}

const reviewDate = '2026-08-09T00:00:00Z';
const catalogDate = '2026-08-09';

const chaseFreedomUnlimited: RewardCatalogProduct = {
  id: 'chase-freedom-unlimited',
  issuer: 'Chase',
  slug: 'chase-freedom-unlimited',
  productKind: 'credit_card',
  versions: [
    {
      id: 'chase-freedom-unlimited-v2026-08-09',
      productId: 'chase-freedom-unlimited',
      displayName: 'Chase Freedom Unlimited',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: catalogDate,
      recordedAt: reviewDate,
      baseRuleId: 'chase-freedom-unlimited-v2026-08-09-base',
      rules: [
        {
          id: 'chase-freedom-unlimited-v2026-08-09-base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 200 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      sources: [
        {
          id: 'chase-freedom-unlimited-page-2026-08-09',
          url: 'https://creditcards.chase.com/cash-back-credit-cards/freedom/unlimited',
          title: 'Chase Freedom Unlimited product page',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Base catch-all rate only; category and portal bonuses are intentionally deferred from Phase 1.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const wellsFargoActiveCash: RewardCatalogProduct = {
  id: 'wells-fargo-active-cash',
  issuer: 'Wells Fargo',
  slug: 'wells-fargo-active-cash',
  productKind: 'credit_card',
  versions: [
    {
      id: 'wells-fargo-active-cash-v2026-08-09',
      productId: 'wells-fargo-active-cash',
      displayName: 'Wells Fargo Active Cash',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: catalogDate,
      recordedAt: reviewDate,
      baseRuleId: 'wells-fargo-active-cash-v2026-08-09-base',
      rules: [
        {
          id: 'wells-fargo-active-cash-v2026-08-09-base',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 2, denominator: 100 },
          rewardCurrencyId: 'cash-usd',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      sources: [
        {
          id: 'wells-fargo-active-cash-terms-2026-08-09',
          url: 'https://www.wellsfargo.com/credit-cards/active-cash/terms/?tabularIndicator=N',
          title: 'Wells Fargo Active Cash terms and conditions',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Terms describe two cents per dollar on net purchases; issuer exclusions and rounding are retained for later refinement.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

const robinhoodGold: RewardCatalogProduct = {
  id: 'robinhood-gold-card',
  issuer: 'Robinhood',
  slug: 'robinhood-gold-card',
  productKind: 'credit_card',
  versions: [
    {
      id: 'robinhood-gold-card-v2026-08-09',
      productId: 'robinhood-gold-card',
      displayName: 'Robinhood Gold Card',
      productKind: 'credit_card',
      status: 'active',
      currency: 'USD',
      effectiveFrom: catalogDate,
      recordedAt: reviewDate,
      baseRuleId: 'robinhood-gold-card-v2026-08-09-gold',
      rules: [
        {
          id: 'robinhood-gold-card-v2026-08-09-gold',
          kind: 'base',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 100 },
          rewardCurrencyId: 'robinhood-points',
          redemptionValue: { numerator: 1, denominator: 1 },
          requirements: [
            {
              key: 'robinhoodGoldActive',
              label: 'Robinhood Gold membership active',
              expected: true,
            },
            {
              key: 'redemptionMethod',
              label: 'Brokerage cash-back redemption selected',
              expected: 'brokerage_cashback',
            },
          ],
          fallbackRuleId: 'robinhood-gold-card-v2026-08-09-standard',
        },
        {
          id: 'robinhood-gold-card-v2026-08-09-standard',
          kind: 'fallback',
          scope: 'all_eligible_purchases',
          earnRate: { numerator: 3, denominator: 200 },
          rewardCurrencyId: 'robinhood-points',
          redemptionValue: { numerator: 1, denominator: 1 },
        },
      ],
      costs: [
        {
          id: 'robinhood-gold-card-v2026-08-09-membership',
          kind: 'membership',
          cadence: 'annual',
          amountMinor: 5_000,
          label: 'Robinhood Gold annual membership',
          required: true,
        },
      ],
      sources: [
        {
          id: 'robinhood-gold-card-reward-terms-2026-08-09',
          url: 'https://api.robinhood.com/creditcard/legal/reward-terms',
          title: 'Robinhood Gold Card Rewards Program Rules',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes:
            'Three points per dollar for Gold members and 1.5 points per dollar otherwise; base model values brokerage cash back at one cent per point.',
        },
        {
          id: 'robinhood-gold-membership-2026-08-09',
          url: 'https://robinhood.com/us/en/support/articles/gold-overview/',
          title: 'What is Robinhood Gold?',
          retrievedAt: reviewDate,
          reviewedAt: reviewDate,
          notes: 'Annual Gold membership is $50; the card requires Gold membership.',
        },
      ],
      dataQuality: 'partial',
    },
  ],
};

/**
 * Starter catalog for the baseline engine. Entries are intentionally marked
 * partial until issuer exclusions, rounding, and effective dates have been
 * reviewed into a release-ready catalog record.
 */
export const BUILTIN_REWARD_CATALOG: readonly RewardCatalogProduct[] = [
  chaseFreedomUnlimited,
  wellsFargoActiveCash,
  robinhoodGold,
];
