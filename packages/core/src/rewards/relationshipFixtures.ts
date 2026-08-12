import type { RewardCatalogProduct, RewardRelationshipCatalogProgram } from './catalog.js';

const recordedAt = '2026-08-11T00:00:00Z';

export interface RewardRelationshipGoldenFixture {
  id: string;
  products: readonly RewardCatalogProduct[];
  program: RewardRelationshipCatalogProgram;
  expectedTierIds: readonly string[];
  expectedBenefitKinds: readonly string[];
}

/** Synthetic contract fixtures only; these are not issuer claims or shipped recommendations. */
export const GOLDEN_RELATIONSHIP_PROGRAM_FIXTURES: readonly RewardRelationshipGoldenFixture[] = [
  {
    id: 'synthetic-multi-tier-reward-and-fee-benefits',
    products: [
      {
        id: 'synthetic-relationship-card',
        issuer: 'Fixture Bank',
        slug: 'synthetic-relationship-card',
        productKind: 'credit_card',
        versions: [
          {
            id: 'synthetic-relationship-card-v2026',
            productId: 'synthetic-relationship-card',
            displayName: 'Synthetic Relationship Card',
            productKind: 'credit_card',
            status: 'active',
            currency: 'USD',
            effectiveFrom: '2026-01-01',
            recordedAt,
            baseRuleId: 'synthetic-relationship-card-v2026-base',
            rules: [
              {
                id: 'synthetic-relationship-card-v2026-base',
                kind: 'base',
                scope: 'all_eligible_purchases',
                earnRate: { numerator: 2, denominator: 100 },
                rewardCurrencyId: 'cash-usd',
                redemptionValue: { numerator: 1, denominator: 1 },
              },
            ],
            costs: [
              {
                id: 'synthetic-relationship-card-v2026-annual-fee',
                kind: 'annual_fee',
                cadence: 'annual',
                amountMinor: 9_500,
                label: 'Synthetic annual fee',
                required: true,
              },
            ],
            sources: [
              {
                id: 'synthetic-relationship-card-source',
                url: 'https://example.test/synthetic-card-terms',
                title: 'Synthetic card fixture terms',
                retrievedAt: recordedAt,
                reviewedAt: recordedAt,
              },
            ],
            dataQuality: 'user_supplied',
          },
        ],
      },
    ],
    program: {
      id: 'synthetic-preferred-relationship',
      issuer: 'Fixture Bank',
      slug: 'synthetic-preferred-relationship',
      versions: [
        {
          id: 'synthetic-preferred-relationship-v2026',
          programId: 'synthetic-preferred-relationship',
          displayName: 'Synthetic Preferred Relationship',
          effectiveFrom: '2026-01-01',
          recordedAt,
          region: 'US',
          currency: 'USD',
          ownershipScope: 'individual',
          qualifyingAccountKinds: ['checking', 'savings', 'investment'],
          measurementPolicy: { method: 'monthly_average', lookbackMonths: 3 },
          tiers: [
            {
              id: 'preferred',
              label: 'Preferred',
              minimumBalanceMinor: 1_000_000,
              benefits: [
                {
                  id: 'preferred-reward-multiplier',
                  kind: 'reward_multiplier',
                  productId: 'synthetic-relationship-card',
                  ruleIds: ['synthetic-relationship-card-v2026-base'],
                  multiplier: { numerator: 5, denominator: 4 },
                  priority: 10,
                },
              ],
            },
            {
              id: 'premium',
              label: 'Premium',
              minimumBalanceMinor: 5_000_000,
              benefits: [
                {
                  id: 'premium-reward-addition',
                  kind: 'reward_rate_addition',
                  productId: 'synthetic-relationship-card',
                  ruleIds: ['synthetic-relationship-card-v2026-base'],
                  rewardCurrencyId: 'cash-usd',
                  rate: { numerator: 1, denominator: 100 },
                  priority: 10,
                },
                {
                  id: 'premium-fee-waiver',
                  kind: 'fee_waiver',
                  productId: 'synthetic-relationship-card',
                  costIds: ['synthetic-relationship-card-v2026-annual-fee'],
                  qualificationTiming: 'period_end',
                  priority: 20,
                },
              ],
            },
          ],
          sources: [
            {
              id: 'synthetic-relationship-program-source',
              url: 'https://example.test/synthetic-relationship-terms',
              title: 'Synthetic relationship fixture terms',
              retrievedAt: recordedAt,
              reviewedAt: recordedAt,
            },
          ],
          dataQuality: 'user_supplied',
        },
      ],
    },
    expectedTierIds: ['preferred', 'premium'],
    expectedBenefitKinds: ['reward_multiplier', 'reward_rate_addition', 'fee_waiver'],
  },
];
