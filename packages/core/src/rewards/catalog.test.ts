import { describe, expect, it } from 'vitest';
import {
  assertValidRewardCatalog,
  BUILTIN_REWARD_CATALOG,
  findRewardCatalogReviewDue,
  validateRewardCatalog,
  type RewardCatalogProduct,
} from './catalog.js';

describe('reward catalog validation', () => {
  it('accepts the shipped starter catalog', () => {
    expect(validateRewardCatalog(BUILTIN_REWARD_CATALOG)).toEqual([]);
    expect(() => assertValidRewardCatalog(BUILTIN_REWARD_CATALOG)).not.toThrow();
    expect(BUILTIN_REWARD_CATALOG.map((product) => product.id)).toContain(
      'amex-blue-cash-everyday',
    );
    expect(
      BUILTIN_REWARD_CATALOG.find((product) => product.id === 'us-bank-cash-plus')?.versions[0]
        ?.activationWorkflows?.[0]?.electionKeys,
    ).toEqual([
      'us-bank-cash-plus-quarterly-five-percent',
      'us-bank-cash-plus-quarterly-two-percent',
    ]);
    expect(
      BUILTIN_REWARD_CATALOG.find((product) => product.id === 'chase-freedom-unlimited')
        ?.versions[0]?.acquisitionOffers,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          minimumSpendMinor: 50_000,
          spendWindowDays: 90,
          bonus: { rewardCurrencyId: 'cash-usd', units: { numerator: 20_000, denominator: 1 } },
        }),
      ]),
    );
  });

  it('flags overlapping versions and broken rule links', () => {
    const product = BUILTIN_REWARD_CATALOG[0]!;
    const version = product.versions[0]!;
    const broken: RewardCatalogProduct = {
      ...product,
      versions: [
        version,
        {
          ...version,
          id: `${version.id}-next`,
          effectiveFrom: '2026-06-01',
          baseRuleId: 'broken-base',
          rules: [
            {
              ...version.rules[0]!,
              id: 'broken-base',
              kind: 'fallback',
              fallbackRuleId: 'missing-fallback',
              earnRate: { numerator: 1, denominator: 0 },
            },
          ],
        },
      ],
    };

    const issues = validateRewardCatalog([broken]);
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'OVERLAPPING_VERSIONS',
        'INVALID_BASE_RULE_KIND',
        'UNKNOWN_FALLBACK_RULE',
        'INVALID_RATIO',
      ]),
    );
    expect(() => assertValidRewardCatalog([broken])).toThrow('validation failed');
  });

  it('reports stale sources as warnings when a freshness policy is supplied', () => {
    const issues = validateRewardCatalog(BUILTIN_REWARD_CATALOG, {
      asOf: '2027-08-09',
      maxSourceAgeDays: 30,
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((item) => item.code === 'STALE_SOURCE')).toBe(true);
    expect(issues.every((item) => item.severity === 'warning')).toBe(true);
    expect(() =>
      assertValidRewardCatalog(BUILTIN_REWARD_CATALOG, {
        asOf: '2027-08-09',
        maxSourceAgeDays: 30,
      }),
    ).not.toThrow();
  });

  it('validates category rule IDs and election scope', () => {
    const product = BUILTIN_REWARD_CATALOG[0]!;
    const version = product.versions[0]!;
    const categoryVersion = {
      ...version,
      id: `${version.id}-category`,
      rules: [
        {
          ...version.rules[0]!,
          id: 'category-bonus',
          scope: 'reward_categories' as const,
          categoryIds: ['groceries', 'groceries'] as const,
          electionKey: 'quarterly-bonus',
        },
        {
          ...version.rules[0]!,
          id: 'invalid-election',
          electionKey: 'not-category-scoped',
        },
      ],
      baseRuleId: 'category-bonus',
    };
    const issues = validateRewardCatalog([{ ...product, versions: [categoryVersion] }]);
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining(['INVALID_CATEGORY_RULE']),
    );
    expect(issues.some((item) => item.message.includes('repeats reward category'))).toBe(true);
    expect(issues.some((item) => item.message.includes('not category-scoped'))).toBe(true);
  });

  it('validates activation workflow references and metadata', () => {
    const product = BUILTIN_REWARD_CATALOG.find((item) => item.id === 'paypal-debit-card')!;
    const version = product.versions[0]!;
    const broken = {
      ...version,
      id: `${version.id}-activation-broken`,
      activationWorkflows: [
        {
          id: 'broken-workflow',
          label: 'Broken workflow',
          electionKeys: ['missing-election', 'missing-election'],
          cadence: 'monthly' as const,
          activationWindowDays: -1,
          helpUrl: 'http://example.test/help',
        },
      ],
    };
    const issues = validateRewardCatalog([{ ...product, versions: [broken] }]);
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'INVALID_ACTIVATION_WORKFLOW',
        'UNKNOWN_ACTIVATION_ELECTION',
        'UNSAFE_ACTIVATION_URL',
      ]),
    );
  });

  it('validates redemption option references and currency alignment', () => {
    const product = BUILTIN_REWARD_CATALOG[0]!;
    const version = product.versions[0]!;
    const broken = {
      ...version,
      id: `${version.id}-redemption-broken`,
      redemptionOptions: [
        {
          id: 'cash-option',
          label: 'Cash',
          kind: 'cash' as const,
          rewardCurrencyId: 'cash-usd',
          value: { numerator: 1, denominator: 0 },
        },
        {
          id: 'cash-option',
          label: 'Duplicate cash',
          kind: 'cash' as const,
          rewardCurrencyId: 'cash-usd',
          value: { numerator: 1, denominator: 1 },
        },
      ],
      rules: [
        {
          ...version.rules[0]!,
          redemptionOptionId: 'missing-option',
        },
      ],
    };
    const issues = validateRewardCatalog([{ ...product, versions: [broken] }]);
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'INVALID_REDEMPTION_OPTION',
        'DUPLICATE_REDEMPTION_OPTION_ID',
        'UNKNOWN_REDEMPTION_OPTION',
      ]),
    );
  });

  it('validates transfer ratios, dated bonuses, and redemption increments', () => {
    const product = BUILTIN_REWARD_CATALOG[0]!;
    const version = product.versions[0]!;
    const broken = {
      ...version,
      id: `${version.id}-transfer-broken`,
      redemptionOptions: [
        {
          id: 'transfer-option',
          label: 'Transfer option',
          kind: 'travel_portal' as const,
          rewardCurrencyId: version.rules[0]!.rewardCurrencyId,
          value: { numerator: 1, denominator: 1 },
          minimumRedemptionUnits: { numerator: 1, denominator: 0 },
          transfer: {
            partnerId: 'airline',
            partnerName: 'Example Airline',
            destinationCurrencyId: 'airline-miles',
            ratio: { numerator: 0, denominator: 1 },
            minimumTransferUnits: { numerator: 1, denominator: 0 },
            expirationDays: -1,
            bonuses: [
              {
                id: 'duplicate',
                label: 'First',
                effectiveFrom: '2026-07-01',
                effectiveTo: '2026-06-30',
                bonusRate: { numerator: -1, denominator: 1 },
              },
              {
                id: 'duplicate',
                label: 'Second',
                effectiveFrom: '2026-07-01',
                bonusRate: { numerator: 1, denominator: 1 },
              },
            ],
          },
        },
      ],
      rules: [
        {
          ...version.rules[0]!,
          redemptionOptionId: 'transfer-option',
        },
      ],
    };
    const issues = validateRewardCatalog([{ ...product, versions: [broken] }]);
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining(['INVALID_TRANSFER_TERMS', 'DUPLICATE_TRANSFER_BONUS_ID']),
    );
  });

  it('validates versioned acquisition offers and qualification rules', () => {
    const product = BUILTIN_REWARD_CATALOG[0]!;
    const version = product.versions[0]!;
    const broken = {
      ...version,
      id: `${version.id}-acquisition-broken`,
      acquisitionOffers: [
        {
          id: 'welcome-offer',
          label: 'Welcome offer',
          status: 'available' as const,
          effectiveFrom: '2026-01-01',
          effectiveTo: '2025-12-31',
          minimumSpendMinor: 0,
          spendWindowDays: 0,
          qualification: {
            rewardCategoryIds: ['travel'] as const,
            excludedRewardCategoryIds: ['travel'] as const,
          },
          requirements: [
            { key: 'history', label: 'History' },
            { key: 'history', label: 'Duplicate history' },
          ],
        },
        {
          id: 'welcome-offer',
          label: 'Duplicate offer',
          status: 'available' as const,
          effectiveFrom: '2026-01-01',
          minimumSpendMinor: 100,
          spendWindowDays: 30,
        },
      ],
    };
    const issues = validateRewardCatalog([{ ...product, versions: [broken] }]);
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining(['DUPLICATE_ACQUISITION_OFFER_ID', 'INVALID_ACQUISITION_OFFER']),
    );
  });

  it('lists versions due for review and distinguishes missing sources', () => {
    const product = BUILTIN_REWARD_CATALOG[0]!;
    const version = product.versions[0]!;
    const due = findRewardCatalogReviewDue(
      [
        {
          ...product,
          versions: [
            {
              ...version,
              id: `${version.id}-stale`,
              sources: [
                {
                  ...version.sources![0]!,
                  reviewedAt: '2025-01-01T00:00:00Z',
                },
              ],
            },
            { ...version, id: `${version.id}-missing`, sources: [] },
          ],
        },
      ],
      { asOf: '2026-08-09', maxAgeDays: 30 },
    );
    expect(due.map((item) => item.reason)).toEqual(['missing_source', 'stale']);
    expect(due.find((item) => item.reason === 'stale')?.ageDays).toBeGreaterThan(500);
  });

  it('rejects invalid foreign transaction fee terms', () => {
    const product = BUILTIN_REWARD_CATALOG[0]!;
    const version = product.versions[0]!;
    const issues = validateRewardCatalog([
      {
        ...product,
        versions: [
          {
            ...version,
            foreignTransactionFee: {
              id: 'invalid-foreign-fee',
              label: 'Invalid foreign fee',
              rate: { numerator: 0, denominator: 100 },
              basis: 'settled_amount',
              rounding: 'nearest',
              refundPolicy: 'unknown',
            },
          },
        ],
      },
    ]);
    expect(issues.map((item) => item.code)).toContain('INVALID_FOREIGN_TRANSACTION_FEE');
  });
});
