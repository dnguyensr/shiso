import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type ShisoDb } from '../src/main/db/client.js';
import { createBackend } from '../src/main/backend.js';
import { EXPORT_VERSION } from '../src/main/backup.js';
import type { ShisoApi } from '../src/shared/api.js';

describe('credit-card rewards backend', () => {
  let handle: ShisoDb;
  let backend: ShisoApi;

  beforeEach(() => {
    handle = openDatabase(':memory:');
    backend = createBackend(handle.db);
  });

  afterEach(() => {
    vi.useRealTimers();
    handle.close();
  });

  it('lists the starter catalog and round-trips an account mapping', async () => {
    const products = await backend.listRewardProducts();
    expect(products.map((product) => product.id)).toEqual([
      'amex-blue-cash-everyday',
      'bank-of-america-unlimited-cash-rewards',
      'chase-freedom-unlimited',
      'fidelity-rewards-visa-signature',
      'paypal-debit-card',
      'robinhood-gold-card',
      'us-bank-cash-plus',
      'wells-fargo-active-cash',
    ]);
    const account = await backend.createAccount({ name: 'Cash card', type: 'credit_card' });
    const link = await backend.setAccountProductLink(account.id, {
      productId: 'wells-fargo-active-cash',
      pinnedVersionId: 'wells-fargo-active-cash-v2026-08-09',
      openedDate: '2025-01-01',
      label: 'Primary catch-all',
    });
    expect(link.product?.versions[0]?.id).toBe('wells-fargo-active-cash-v2026-08-09');
    expect((await backend.getAccountProductLink(account.id))?.label).toBe('Primary catch-all');
    await backend.deleteAccountProductLink(account.id);
    expect(await backend.getAccountProductLink(account.id)).toBeNull();
  });

  it('runs the Blue Cash Everyday category caps through the backend catalog', async () => {
    const account = await backend.createAccount({ name: 'Everyday card', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'amex-blue-cash-everyday' });
    for (const [description, amount] of [
      ['Whole Foods Market', -700_000],
      ['Shell', -700_000],
      ['Target.com', -700_000],
      ['Local Restaurant', -100_000],
    ] as const) {
      await backend.createTransaction({
        accountId: account.id,
        postedDate: '2026-08-10',
        amount,
        description,
      });
    }

    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-01-01',
      observationTo: '2026-12-31',
      projectionFrom: '2026-01-01',
      projectionTo: '2026-12-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      includeCosts: false,
    });
    expect(run.result.portfolio.grossRewardMinor).toBe(58_000);
    expect(run.result.preview.items.map((item) => item.rewardCategory?.categoryId)).toEqual(
      expect.arrayContaining(['groceries', 'gas', 'online_retail', 'dining']),
    );
  });

  it('maps a debit-card selectable template and routes selected-category spend', async () => {
    // Selection status is relative to today, so pin it inside the election window.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-08-15T12:00:00Z') });
    const account = await backend.createAccount({ name: 'PayPal balance', type: 'debit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'paypal-debit-card' });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-10',
      amount: -10_000,
      description: 'Whole Foods Market',
    });
    await backend.saveRewardCategoryElection({
      key: 'paypal-monthly-category',
      effectiveFrom: '2026-08-01',
      effectiveTo: '2026-08-31',
      categoryIds: ['groceries'],
      maxSelections: 1,
    });

    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-08-01',
      observationTo: '2026-08-31',
      projectionFrom: '2026-08-01',
      projectionTo: '2026-08-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      includeCosts: false,
    });
    expect(run.result.preview.items[0]?.rewardCategory?.categoryId).toBe('groceries');
    expect(run.result.portfolio.grossRewardMinor).toBe(500);
    expect(run.result.portfolio.allocations[0]).toMatchObject({
      productId: 'paypal-debit-card',
      rewardCategoryId: 'groceries',
    });
    expect(run.result.selectionRequirements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          electionKey: 'paypal-monthly-category',
          effectiveFrom: '2026-08-01',
          status: 'active',
          selectedCategoryIds: ['groceries'],
        }),
      ]),
    );
  });

  it('previews ledger spend and persists a current-card optimizer run', async () => {
    const account = await backend.createAccount({ name: 'Cash card', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'wells-fargo-active-cash' });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-10',
      amount: -10_000,
      description: 'Grocery store',
    });
    const payment = await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-11',
      amount: -2_000,
      description: 'Card payment',
    });
    const preview = await backend.previewRewardSpend({
      from: '2026-08-01',
      to: '2026-08-31',
      accountIds: [account.id],
    });
    expect(preview.totalEligibleMinor).toBe(10_000);
    expect(preview.excludedMinor).toBe(2_000);
    expect(preview.items.find((item) => item.reason?.includes('payment'))?.eligibility).toBe(
      'excluded',
    );
    const overridden = await backend.previewRewardSpend({
      from: '2026-08-01',
      to: '2026-08-31',
      accountIds: [account.id],
      eligibilityOverrides: { [payment.id]: 'eligible' },
    });
    expect(overridden.totalEligibleMinor).toBe(12_000);
    expect(overridden.items.find((item) => item.id === String(payment.id))?.reason).toBe(
      'Manually marked eligible',
    );

    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-08-01',
      observationTo: '2026-08-31',
      projectionFrom: '2026-08-01',
      projectionTo: '2026-08-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      label: 'January baseline',
    });
    expect(run.engineVersion).toBe('rewards-valuation-v1');
    expect(run.result.portfolio.netRewardMinor).toBe(200);
    expect((await backend.listRewardOptimizerRuns()).map((item) => item.id)).toContain(run.id);
    expect((await backend.getRewardOptimizerRun(run.id))?.result.portfolio.grossRewardMinor).toBe(
      200,
    );
  });

  it('builds a prospective projection without ledger rows and preserves sensitivity inputs', async () => {
    const account = await backend.createAccount({ name: 'Prospective card', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'wells-fargo-active-cash' });
    const projection = await backend.previewRewardProjection({
      from: '2026-09-01',
      to: '2026-09-30',
      budgets: [
        {
          id: 'budget:groceries:2026-09',
          month: '2026-09',
          amountMinor: 10_000,
          categoryName: 'Groceries',
          rewardCategoryId: 'groceries',
          rewardCategoryConfidenceBps: 9_400,
          accountId: account.id,
        },
      ],
      recurring: [
        {
          id: 'recurring:unknown',
          label: 'Variable merchant',
          cadence: 'monthly',
          intervalDays: 30,
          amountMinor: 5_000,
          nextDate: '2026-09-15',
          accountId: account.id,
        },
      ],
    });
    expect(projection.items).toHaveLength(2);
    expect(projection.totalMinor).toBe(15_000);
    expect(projection.warnings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'unknown-category' })]),
    );

    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2020-01-01',
      observationTo: '2020-01-31',
      projectionFrom: '2026-09-01',
      projectionTo: '2026-09-30',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      spendMode: 'prospective',
      projectionSnapshot: [...projection.items],
      projectionWarningsSnapshot: [...projection.warnings],
      includeCosts: false,
    });
    expect(run.result.projection?.items.map((item) => item.id)).toEqual(
      projection.items.map((item) => item.id),
    );
    expect(run.result.preview.items.every((item) => item.id.startsWith('projection:'))).toBe(true);
    expect(run.result.projectionSensitivity).toMatchObject({
      uncertainItemCount: 1,
      uncertainAmountMinor: 5_000,
    });
    expect(run.result.portfolio.eligibleSpendMinor).toBe(10_000);
    expect(run.result.projection?.warnings.length).toBeGreaterThan(0);

    const rerun = await backend.rerunRewardOptimizerRun(run.id, '2026-08-12');
    expect(rerun.result.projection?.totalMinor).toBe(15_000);
    const bundle = await backend.exportData();
    const savedProjectionRequest = (
      bundle.optimizerRuns?.find((row) => (row as { id?: number }).id === run.id) as {
        request?: { spendMode?: string; projectionSnapshot?: unknown[] };
      }
    )?.request;
    expect(savedProjectionRequest).toMatchObject({
      spendMode: 'prospective',
      projectionSnapshot: expect.any(Array),
    });
    await backend.deleteRewardOptimizerRun(run.id);
    await backend.importData(bundle);
    expect((await backend.getRewardOptimizerRun(run.id))?.result.projection?.totalMinor).toBe(
      15_000,
    );
  });

  it('persists foreign evidence and FX assumptions, then replays their immutable snapshots', async () => {
    const account = await backend.createAccount({
      name: 'Euro cash card',
      type: 'credit_card',
      currency: 'EUR',
    });
    await backend.setAccountProductLink(account.id, { productId: 'wells-fargo-active-cash' });
    const transaction = await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-10',
      amount: -10_000,
      description: 'Foreign market purchase',
    });
    const evidence = await backend.saveRewardForeignSpendEvidence({
      transactionId: transaction.id,
      details: {
        status: 'foreign',
        provenance: 'user_supplied',
        originalAmountMinor: 10_000,
        originalCurrency: 'EUR',
      },
      notes: 'Statement settlement evidence',
    });
    const fx = await backend.saveRewardFxRateAssumption({
      assumption: {
        id: 'eur-usd-2026-08-10',
        sourceCurrency: 'EUR',
        targetCurrency: 'USD',
        rate: { numerator: 11, denominator: 10 },
        rounding: 'nearest',
        effectiveFrom: '2026-08-01',
        effectiveTo: '2026-08-31',
        observedAt: '2026-08-10',
        provenance: 'user_supplied',
      },
    });
    expect((await backend.listRewardForeignSpendEvidence(account.id))[0]).toMatchObject({
      transactionId: transaction.id,
      details: { status: 'foreign', originalCurrency: 'EUR' },
      notes: 'Statement settlement evidence',
    });
    expect((await backend.listRewardFxRateAssumptions())[0]).toMatchObject({
      recordId: fx.recordId,
      assumption: { id: 'eur-usd-2026-08-10', sourceCurrency: 'EUR', targetCurrency: 'USD' },
    });

    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-08-01',
      observationTo: '2026-08-31',
      projectionFrom: '2026-08-01',
      projectionTo: '2026-08-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      includeCosts: false,
    });
    expect(run.result.foreign?.evidence).toHaveLength(1);
    expect(run.result.foreign?.fxRates[0]?.id).toBe('eur-usd-2026-08-10');
    expect(run.result.portfolio.currencyConversions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          spendItemId: String(transaction.id),
          sourceCurrency: 'EUR',
          settlementCurrency: 'USD',
          settledAmountMinor: 11_000,
        }),
      ]),
    );

    await backend.deleteRewardForeignSpendEvidence(transaction.id);
    await backend.deleteRewardFxRateAssumption(fx.recordId);
    expect(await backend.listRewardForeignSpendEvidence(account.id)).toEqual([]);
    expect(await backend.listRewardFxRateAssumptions()).toEqual([]);

    const replay = await backend.rerunRewardOptimizerRun(run.id, '2026-08-10');
    expect(replay.result.foreign?.evidence).toHaveLength(1);
    expect(replay.result.foreign?.fxRates[0]?.id).toBe('eur-usd-2026-08-10');
    expect(replay.result.portfolio.currencyConversions).toEqual(
      expect.arrayContaining([expect.objectContaining({ settledAmountMinor: 11_000 })]),
    );

    const currentState = await backend.rerunRewardOptimizerRun(run.id, '2026-08-10', true);
    expect(currentState.result.foreign?.evidence).toEqual([]);
    expect(currentState.result.foreign?.fxRates).toEqual([]);
    expect(currentState.result.portfolio.currencyConversions ?? []).toEqual([]);
    expect(currentState.result.portfolio.warnings[0]?.code).toBe('MISSING_FX_RATE');

    await backend.importData(await backend.exportData());
    const bundle = await backend.exportData();
    expect(bundle.rewardForeignTransactionEvidence).toEqual([]);
    expect(bundle.rewardFxRateAssumptions).toEqual([]);
    await backend.importData({
      ...bundle,
      rewardForeignTransactionEvidence: [
        {
          id: evidence.id,
          originalAmountMinor: evidence.details.originalAmountMinor,
          originalCurrency: evidence.details.originalCurrency,
          transactionId: transaction.id,
          status: evidence.details.status,
          provenance: evidence.details.provenance,
          notes: evidence.notes,
          updatedAt: evidence.updatedAt,
        },
      ],
      rewardFxRateAssumptions: [
        {
          id: fx.recordId,
          assumptionId: fx.assumption.id,
          sourceCurrency: fx.assumption.sourceCurrency,
          targetCurrency: fx.assumption.targetCurrency,
          rateNumerator: fx.assumption.rate.numerator,
          rateDenominator: fx.assumption.rate.denominator,
          rounding: fx.assumption.rounding,
          effectiveFrom: fx.assumption.effectiveFrom,
          effectiveTo: fx.assumption.effectiveTo ?? null,
          observedAt: fx.assumption.observedAt,
          provenance: fx.assumption.provenance,
          updatedAt: fx.updatedAt,
        },
      ],
    });
    expect(await backend.listRewardForeignSpendEvidence(account.id)).toHaveLength(1);
    expect(await backend.listRewardFxRateAssumptions()).toHaveLength(1);
  });

  it('reports incremental value when comparing one other card', async () => {
    const account = await backend.createAccount({ name: 'Cash card', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'wells-fargo-active-cash' });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-09',
      amount: -10_000,
      description: 'Everyday purchase',
    });
    const run = await backend.runRewardOptimizer({
      goal: 'one_other_card',
      observationFrom: '2026-08-01',
      observationTo: '2026-08-31',
      projectionFrom: '2026-08-01',
      projectionTo: '2026-08-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      candidateProductIds: ['robinhood-gold-card'],
      factsByProduct: {
        'robinhood-gold-card': {
          robinhoodGoldActive: true,
          redemptionMethod: 'brokerage_cashback',
        },
      },
      includeCosts: false,
    });
    expect(run.result.baselinePortfolio?.netRewardMinor).toBe(200);
    expect(run.result.portfolio.netRewardMinor).toBeGreaterThan(200);
    expect(run.result.incrementalNetRewardMinor).toBeGreaterThan(0);
    expect(run.result.factsByProduct?.['robinhood-gold-card']).toEqual({
      robinhoodGoldActive: true,
      redemptionMethod: 'brokerage_cashback',
    });
    expect((await backend.getRewardOptimizerRun(run.id))?.result.factsByProduct).toEqual(
      run.result.factsByProduct,
    );
  });

  it('runs and snapshots an acquisition goal with offer and eligibility facts', async () => {
    const account = await backend.createAccount({ name: 'Current cash card', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'wells-fargo-active-cash' });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-10',
      amount: -60_000,
      description: 'Acquisition test purchase',
    });
    const offerId = 'chase-freedom-unlimited-welcome-2026-08-09';
    const profile = await backend.saveRewardAcquisitionProfile({
      accountId: account.id,
      productId: 'chase-freedom-unlimited',
      offerId,
      applicationStatus: 'planned',
      ownershipStatus: 'not_owned',
      applicationDate: '2026-08-10',
      issuerFacts: { chaseFreedomUnlimitedBonusWithin24Months: false },
      bonusStatus: 'unknown',
      hardInquiryAccepted: true,
    });
    const run = await backend.runRewardOptimizer({
      goal: 'acquisition',
      acquisitionGoal: 'maximize_first_year_value',
      observationFrom: '2026-08-01',
      observationTo: '2026-08-31',
      projectionFrom: '2026-08-01',
      projectionTo: '2026-08-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      candidateProductIds: ['chase-freedom-unlimited'],
      acquisitionOfferIds: { 'chase-freedom-unlimited': offerId },
      acquisitionProfileIds: [profile.id],
      acquisitionApplicationDate: '2026-08-10',
      includeCosts: false,
    });
    expect(run.engineVersion).toBe('rewards-acquisition-v1');
    expect(run.result.acquisition).toMatchObject({
      goal: 'maximize_first_year_value',
      candidateProductIds: ['chase-freedom-unlimited'],
      candidateOfferIds: { 'chase-freedom-unlimited': offerId },
      profiles: [expect.objectContaining({ id: profile.id, offerId })],
    });
    expect(run.result.acquisition?.selected[0]?.evaluation).toMatchObject({
      offerId,
      qualifyingSpendMinor: 60_000,
      minimumSpendRemainingMinor: 0,
      bonusValueMinor: 20_000,
    });
    expect(run.result.acquisition?.firstYearGainMinor).toBeGreaterThan(0);
    await backend.deleteRewardAcquisitionProfile(profile.id);
    const rerun = await backend.rerunRewardOptimizerRun(run.id, '2026-08-10');
    expect(rerun.result.acquisition?.profiles[0]?.id).toBe(profile.id);
  });

  it('persists effective-dated valuation profiles and snapshots selected versus cash-floor value', async () => {
    const account = await backend.createAccount({
      name: 'Travel valuation card',
      type: 'credit_card',
    });
    await backend.setAccountProductLink(account.id, { productId: 'robinhood-gold-card' });
    const optionId = 'robinhood-gold-card-v2026-08-09-brokerage-cashback';
    const profile = await backend.saveRewardValuationProfile({
      accountId: account.id,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      valuations: { [optionId]: { numerator: 2, denominator: 1 } },
    });
    expect(profile).toMatchObject({
      accountId: account.id,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      valuations: { [optionId]: { numerator: 2, denominator: 1 } },
    });
    expect(await backend.listRewardValuationProfiles(account.id)).toHaveLength(1);
    await expect(
      backend.saveRewardValuationProfile({
        accountId: account.id,
        validFrom: '2026-06-01',
        valuations: { [optionId]: { numerator: 1, denominator: 1 } },
      }),
    ).rejects.toThrow(/overlaps/i);
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-10',
      amount: -10_000,
      description: 'Travel purchase',
    });

    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-08-01',
      observationTo: '2026-08-31',
      projectionFrom: '2026-08-01',
      projectionTo: '2026-08-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      valuationProfileIds: [profile.id],
      factsByProduct: {
        'robinhood-gold-card': {
          robinhoodGoldActive: true,
          redemptionMethod: 'brokerage_cashback',
        },
      },
      includeCosts: false,
    });
    expect(run.result.portfolio.netRewardMinor).toBe(600);
    expect(run.result.cashFloorPortfolio?.netRewardMinor).toBe(300);
    expect(run.result.valuationProfiles).toEqual([
      expect.objectContaining({
        id: profile.id,
        valuations: { [optionId]: { numerator: 2, denominator: 1 } },
      }),
    ]);
    expect(run.result.valuationApplications).toEqual([
      expect.objectContaining({
        redemptionOptionId: optionId,
        source: 'profile',
        value: { numerator: 2, denominator: 1 },
      }),
    ]);
    expect(
      (await backend.getRewardOptimizerRun(run.id))?.result.cashFloorPortfolio?.netRewardMinor,
    ).toBe(300);
    const bundle = await backend.exportData();
    expect(bundle.accountRewardProfiles).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: profile.id, accountId: account.id })]),
    );
    await backend.deleteRewardValuationProfile(profile.id);
    expect(await backend.listRewardValuationProfiles(account.id)).toHaveLength(0);
    await backend.importData(bundle);
    expect(await backend.listRewardValuationProfiles(account.id)).toHaveLength(1);
  });

  it('persists redemption allowlists and reports constrained transfer choices', async () => {
    const account = await backend.createAccount({
      name: 'Constrained redemption card',
      type: 'credit_card',
    });
    await backend.setAccountProductLink(account.id, { productId: 'robinhood-gold-card' });
    const profile = await backend.saveRewardValuationProfile({
      accountId: account.id,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      valuations: {},
      allowedRedemptionOptionIds: ['cash-only-option'],
    });
    expect(profile.allowedRedemptionOptionIds).toEqual(['cash-only-option']);
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-10',
      amount: -10_000,
      description: 'Constrained purchase',
    });

    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-08-01',
      observationTo: '2026-08-31',
      projectionFrom: '2026-08-01',
      projectionTo: '2026-08-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      valuationProfileIds: [profile.id],
      factsByProduct: {
        'robinhood-gold-card': {
          robinhoodGoldActive: true,
          redemptionMethod: 'brokerage_cashback',
        },
      },
      includeCosts: false,
    });
    expect(run.result.portfolio.grossRewardMinor).toBe(0);
    expect(run.result.portfolio.status).toBe('provisional');
    expect(run.result.portfolio.warnings.map((warning) => warning.code)).toContain(
      'REDEMPTION_CONSTRAINT',
    );
    expect(run.result.cashFloorPortfolio?.grossRewardMinor).toBe(300);
    expect(run.result.valuationProfiles).toEqual([
      expect.objectContaining({
        id: profile.id,
        allowedRedemptionOptionIds: ['cash-only-option'],
      }),
    ]);
    expect(run.result.valuationApplications).toEqual([]);
  });

  it('persists category overrides, applies precedence, and round-trips them in backups', async () => {
    const merchantOverride = await backend.saveRewardCategoryOverride({
      scope: 'merchant',
      matchValue: ' Amazon Grocery Delivery ',
      rewardCategoryId: 'online_retail',
      confidenceBps: 8_700,
    });
    expect(merchantOverride).toMatchObject({
      scope: 'merchant',
      matchValue: 'amazon grocery delivery',
      rewardCategoryId: 'online_retail',
      confidenceBps: 8_700,
      enabled: true,
    });

    const updated = await backend.saveRewardCategoryOverride({
      scope: 'merchant',
      matchValue: 'amazon grocery delivery',
      rewardCategoryId: 'groceries',
    });
    expect(updated.id).toBe(merchantOverride.id);
    expect(updated.rewardCategoryId).toBe('groceries');
    expect(updated.confidenceBps).toBe(10_000);

    // Persisted MCC mappings have higher precedence than merchant mappings.
    await backend.saveRewardCategoryOverride({
      scope: 'mcc',
      matchValue: '5411',
      rewardCategoryId: 'travel',
    });
    const resolved = await backend.resolveRewardCategory({
      merchant: 'Amazon Grocery Delivery',
      mcc: '5411-00',
    });
    expect(resolved).toMatchObject({
      categoryId: 'travel',
      source: 'override',
      confidenceBps: 10_000,
      ambiguous: false,
    });

    const listed = await backend.listRewardCategoryOverrides();
    expect(listed).toHaveLength(2);
    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(bundle.rewardCategoryOverrides).toHaveLength(2);

    await backend.deleteRewardCategoryOverride(updated.id);
    expect(await backend.listRewardCategoryOverrides()).toHaveLength(1);
    await backend.importData(bundle);
    expect(await backend.listRewardCategoryOverrides()).toHaveLength(2);
    expect(
      (await backend.resolveRewardCategory({ merchant: 'Amazon Grocery Delivery' })).categoryId,
    ).toBe('groceries');
  });

  it('rejects invalid category override input before writing it', async () => {
    await expect(
      backend.saveRewardCategoryOverride({
        scope: 'merchant',
        matchValue: 'Whole Foods',
        rewardCategoryId: 'not-a-category' as never,
      }),
    ).rejects.toThrow(/unknown reward category/i);
    await expect(
      backend.saveRewardCategoryOverride({
        scope: 'merchant',
        matchValue: 'Whole Foods',
        rewardCategoryId: 'groceries',
        confidenceBps: 10_001,
      }),
    ).rejects.toThrow(/confidence/i);
    await expect(
      backend.saveRewardCategoryOverride({
        scope: 'merchant',
        matchValue: '   ',
        rewardCategoryId: 'groceries',
      }),
    ).rejects.toThrow(/match value/i);
  });

  it('persists effective-dated elections and includes category evidence in previews', async () => {
    const account = await backend.createAccount({ name: 'Category card', type: 'credit_card' });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-06-15',
      amount: -12_500,
      description: 'Whole Foods Market',
    });
    const preview = await backend.previewRewardSpend({
      from: '2026-06-01',
      to: '2026-06-30',
      accountIds: [account.id],
    });
    expect(preview.items[0]?.rewardCategory).toMatchObject({
      categoryId: 'groceries',
      source: 'merchant',
      ambiguous: false,
    });

    const election = await backend.saveRewardCategoryElection({
      key: 'quarterly-bonus',
      effectiveFrom: '2026-04-01',
      effectiveTo: '2026-06-30',
      categoryIds: ['groceries'],
      maxSelections: 1,
    });
    expect(election).toMatchObject({
      key: 'quarterly-bonus',
      effectiveFrom: '2026-04-01',
      effectiveTo: '2026-06-30',
      categoryIds: ['groceries'],
      maxSelections: 1,
    });
    expect(await backend.listRewardCategoryElections()).toHaveLength(1);
    await expect(
      backend.saveRewardCategoryElection({
        key: 'quarterly-bonus',
        effectiveFrom: '2026-06-15',
        categoryIds: ['dining'],
      }),
    ).rejects.toThrow(/overlaps/i);

    await backend.setAccountProductLink(account.id, { productId: 'wells-fargo-active-cash' });
    await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-06-01',
      observationTo: '2026-06-30',
      projectionFrom: '2026-06-01',
      projectionTo: '2026-06-30',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      includeCosts: false,
    });
    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(bundle.rewardCategoryElections).toHaveLength(1);
    const savedRequest = (
      bundle.optimizerRuns?.[0] as { request?: { categoryElections?: unknown[] } }
    )?.request;
    expect(savedRequest?.categoryElections).toHaveLength(1);
    await backend.deleteRewardCategoryElection(election.id);
    await backend.importData(bundle);
    expect(await backend.listRewardCategoryElections()).toHaveLength(1);
  });

  it('can archive, rerun, and delete an immutable saved run', async () => {
    const account = await backend.createAccount({ name: 'History card', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'wells-fargo-active-cash' });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-08-09',
      amount: -10_000,
      description: 'History purchase',
    });
    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-08-01',
      observationTo: '2026-08-31',
      projectionFrom: '2026-08-01',
      projectionTo: '2026-08-31',
      termsAsOf: '2026-08-09',
      accountIds: [account.id],
      label: 'Original terms',
    });

    const archived = await backend.updateRewardOptimizerRun(run.id, { archived: true });
    expect(archived.archived).toBe(true);
    expect(archived.result).toEqual(run.result);

    const rerun = await backend.rerunRewardOptimizerRun(run.id, '2026-08-10');
    expect(rerun.id).not.toBe(run.id);
    expect(rerun.label).toBe('Original terms (rerun)');
    expect(rerun.termsAsOf).toBe('2026-08-10');
    expect(rerun.result.portfolio.netRewardMinor).toBe(run.result.portfolio.netRewardMinor);

    await backend.deleteRewardOptimizerRun(run.id);
    expect(await backend.getRewardOptimizerRun(run.id)).toBeNull();
    expect(await backend.getRewardOptimizerRun(rerun.id)).not.toBeNull();
  });

  it('persists and snapshots relationship terms, account overrides, and retention offers', async () => {
    const card = await backend.createAccount({ name: 'Relationship card', type: 'credit_card' });
    const checking = await backend.createAccount({
      name: 'Relationship checking',
      type: 'checking',
    });
    const custom = await backend.createCustomRewardProduct({
      issuer: 'Local Fixture Bank',
      displayName: 'Relationship Cash Card',
      effectiveFrom: '2026-01-01',
      baselineRateBps: 200,
    });
    await backend.setAccountProductLink(card.id, {
      productId: custom.id,
      openedDate: '2025-04-17',
    });
    await backend.createTransaction({
      accountId: card.id,
      postedDate: '2026-06-15',
      amount: -10_000,
      description: 'Relationship purchase',
    });
    const version = custom.versions[0]!;
    const rule = version.rules[0]!;
    await backend.createRewardRelationshipProgramVersion({
      id: 'local-relationship-v1',
      programId: 'local-relationship',
      displayName: 'Local relationship program',
      effectiveFrom: '2026-01-01',
      recordedAt: '2026-01-01T00:00:00Z',
      region: 'US',
      currency: 'USD',
      ownershipScope: 'individual',
      qualifyingAccountKinds: ['checking'],
      measurementPolicy: { method: 'current_balance' },
      tiers: [
        { id: 'base', label: 'Base', minimumBalanceMinor: 0, benefits: [] },
        {
          id: 'boosted',
          label: 'Boosted',
          minimumBalanceMinor: 100_000,
          benefits: [
            {
              id: 'double-base',
              kind: 'reward_multiplier',
              productId: custom.id,
              priority: 1,
              ruleIds: [rule.id],
              multiplier: { numerator: 2, denominator: 1 },
            },
          ],
        },
      ],
      dataQuality: 'user_supplied',
    });
    const profile = await backend.saveRewardRelationshipProfile({
      profile: {
        id: 'local-profile',
        programId: 'local-relationship',
        programVersionId: 'local-relationship-v1',
        effectiveFrom: '2026-01-01',
        ownershipScope: 'individual',
        evidenceMode: 'linked_accounts',
        accountIds: [checking.id],
        balanceSamples: [
          {
            accountId: checking.id,
            accountKind: 'checking',
            currency: 'USD',
            date: '2026-06-01',
            balanceMinor: 200_000,
          },
        ],
      },
    });
    await backend.createRewardAccountTerms({
      id: 'card-terms-v1',
      accountId: card.id,
      productId: custom.id,
      effectiveFrom: '2026-01-01',
      observedAt: '2026-01-02T00:00:00Z',
      recordedAt: '2026-01-02T00:00:00Z',
      provenance: 'user_supplied',
      accountOpenedDate: '2025-04-17',
      overrides: [
        {
          id: 'three-percent',
          kind: 'rule_earn_rate',
          ruleId: rule.id,
          earnRate: { numerator: 3, denominator: 100 },
          provenance: 'user_supplied',
          observedAt: '2026-01-02T00:00:00Z',
          effectiveFrom: '2026-01-01',
        },
      ],
    });
    await backend.createRewardAccountOffer({
      id: 'retention-credit',
      accountId: card.id,
      productId: custom.id,
      kind: 'retention',
      label: 'Retention credit',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
      windowAnchor: 'effective_from',
      spendWindowDays: 365,
      minimumSpendMinor: 10_000,
      payout: { kind: 'statement_credit', amountMinor: 5_000 },
      acceptanceRequired: false,
      activationRequired: false,
      stackingGroupId: 'retention',
      stacking: 'stackable',
      spendPolicy: 'exclusive',
      priority: 1,
      provenance: 'user_supplied',
      observedAt: '2026-01-02T00:00:00Z',
    });
    await backend.saveRewardAccountOfferState({
      offerId: 'retention-credit',
      accountId: card.id,
      received: 'yes',
      accepted: 'unknown',
      activated: 'unknown',
      payoutStatus: 'not_received',
    });

    const run = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-01-01',
      observationTo: '2026-12-31',
      projectionFrom: '2026-01-01',
      projectionTo: '2026-12-31',
      termsAsOf: '9999-12-31',
      accountIds: [card.id],
      relationshipProfileIds: [profile.id],
      maintainRelationship: true,
      accountOfferIds: ['retention-credit'],
      includeCosts: false,
    });
    expect(run.engineVersion).toBe('relationship-rewards-v1');
    expect(run.result.portfolio.grossRewardMinor).toBe(600);
    expect(run.result.relationship).toMatchObject({
      maintained: true,
      engineVersion: 'relationship-rewards-v1',
    });
    expect(run.result.relationship?.evaluations[0]?.tierTimeline[0]?.tierId).toBe('boosted');
    expect(run.result.accountPrograms?.terms[0]?.id).toBe('card-terms-v1');
    expect(run.result.accountPrograms?.offerEvaluations[0]?.payoutValueMinor).toBe(5_000);

    await backend.deleteRewardRelationshipProfile(profile.id);
    await backend.saveRewardAccountOfferState({
      offerId: 'retention-credit',
      accountId: card.id,
      received: 'yes',
      accepted: 'unknown',
      activated: 'unknown',
      payoutStatus: 'received',
      payoutReceivedDate: '2026-07-01',
    });
    const rerun = await backend.rerunRewardOptimizerRun(run.id, '9999-12-31');
    expect(rerun.id).not.toBe(run.id);
    expect(rerun.result.portfolio.grossRewardMinor).toBe(600);
    expect(rerun.result.accountPrograms?.offerEvaluations[0]?.status).not.toBe('paid');
    await expect(backend.rerunRewardOptimizerRun(run.id, '9999-12-31', true)).rejects.toThrow(
      /relationship profiles no longer exist/i,
    );
    expect((await backend.getRewardOptimizerRun(run.id))?.result).toEqual(run.result);

    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(bundle.rewardRelationshipProgramVersions).toHaveLength(1);
    expect(bundle.rewardAccountTermsRecords).toHaveLength(1);
    expect(bundle.rewardAccountOffers).toHaveLength(1);
    expect(bundle.rewardAccountOfferStates).toHaveLength(1);
    await backend.deleteAccount(card.id);
    expect(await backend.getAccountProductLink(card.id)).toBeNull();
    expect(await backend.listRewardAccountTerms(card.id)).toHaveLength(0);
    expect(await backend.listRewardAccountOffers(card.id)).toHaveLength(0);
    expect(await backend.getRewardOptimizerRun(run.id)).not.toBeNull();
    await backend.importData(bundle);
    expect(await backend.listRewardAccountTerms(card.id)).toHaveLength(1);
    expect((await backend.listRewardAccountOffers(card.id))[0]?.state?.payoutStatus).toBe(
      'received',
    );
    expect(await backend.getRewardOptimizerRun(run.id)).not.toBeNull();

    await backend.deleteAccount(checking.id);
  });

  it('creates a custom legacy product and preserves appended terms versions', async () => {
    const custom = await backend.createCustomRewardProduct({
      issuer: 'Legacy Bank',
      displayName: 'Legacy Cash Card',
      effectiveFrom: '2026-01-01',
      baselineRateBps: 250,
      annualFeeMinor: 1_000,
      capAmountMinor: 5_000,
      capPeriod: 'calendar_month',
    });
    expect(custom.origin).toBe('user_custom');
    expect(custom.versions).toHaveLength(1);
    expect(custom.versions[0]?.rules[0]?.cap?.period).toBe('calendar_month');
    const updated = await backend.createCustomRewardProductVersion(custom.id, {
      displayName: 'Legacy Cash Card (2027 terms)',
      effectiveFrom: '2027-01-01',
      baselineRateBps: 300,
    });
    expect(updated.versions).toHaveLength(2);
    expect(
      updated.versions.find((version) => version.effectiveFrom === '2026-01-01')?.effectiveTo,
    ).toBe('2026-12-31');
    await expect(
      backend.createCustomRewardProductVersion(custom.id, {
        displayName: 'Overlapping terms',
        effectiveFrom: '2026-12-01',
        baselineRateBps: 300,
      }),
    ).rejects.toThrow('overlaps');
    const account = await backend.createAccount({ name: 'Legacy card', type: 'credit_card' });
    const pinned = updated.versions.find((version) => version.effectiveFrom === '2027-01-01');
    await backend.setAccountProductLink(account.id, {
      productId: custom.id,
    });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-12-31',
      amount: -4_000,
      description: 'Legacy purchase before terms change',
    });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2027-01-05',
      amount: -10_000,
      description: 'Legacy purchase',
    });
    const timelineRun = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2026-12-01',
      observationTo: '2027-01-31',
      projectionFrom: '2026-12-01',
      projectionTo: '2027-01-31',
      termsAsOf: '2027-01-31',
      accountIds: [account.id],
      includeCosts: false,
    });
    expect(timelineRun.result.portfolio.netRewardMinor).toBe(400);
    expect(timelineRun.result.evaluatedVersionIds).toEqual(
      expect.arrayContaining(updated.versions.map((version) => version.id)),
    );

    await backend.setAccountProductLink(account.id, {
      productId: custom.id,
      pinnedVersionId: pinned?.id,
    });
    const pinnedRun = await backend.runRewardOptimizer({
      goal: 'current_cards',
      observationFrom: '2027-01-01',
      observationTo: '2027-01-31',
      projectionFrom: '2027-01-01',
      projectionTo: '2027-01-31',
      termsAsOf: '2027-01-31',
      accountIds: [account.id],
      includeCosts: false,
    });
    expect(pinnedRun.result.portfolio.netRewardMinor).toBe(300);
  });

  it('persists versioned acquisition offers and application eligibility profiles', async () => {
    const offer = {
      id: 'welcome-2026',
      label: 'Welcome offer',
      status: 'available' as const,
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
      minimumSpendMinor: 300_000,
      spendWindowDays: 90,
      bonus: {
        rewardCurrencyId: 'cash-usd',
        units: { numerator: 75_000, denominator: 1 },
      },
      firstYearFeeWaiverMinor: 9_500,
      requirements: [{ key: 'issuerBonusHistory', label: 'No recent issuer bonus' }],
    };
    const product = await backend.createCustomRewardProduct({
      issuer: 'Acquisition Bank',
      displayName: 'Welcome Card',
      effectiveFrom: '2026-01-01',
      baselineRateBps: 200,
      acquisitionOffers: [offer],
    });
    expect(product.versions[0]?.acquisitionOffers).toEqual([offer]);
    const account = await backend.createAccount({ name: 'Welcome card', type: 'credit_card' });
    const profile = await backend.saveRewardAcquisitionProfile({
      accountId: account.id,
      productId: product.id,
      offerId: offer.id,
      applicationStatus: 'planned',
      ownershipStatus: 'not_owned',
      issuerFacts: { issuerBonusHistory: false },
      bonusStatus: 'unknown',
      hardInquiryAccepted: true,
      notes: 'Review before applying',
    });
    expect(profile).toMatchObject({
      accountId: account.id,
      productId: product.id,
      offerId: offer.id,
      applicationStatus: 'planned',
      issuerFacts: { issuerBonusHistory: false },
      hardInquiryAccepted: true,
    });
    expect(await backend.listRewardAcquisitionProfiles(account.id)).toHaveLength(1);
    expect(await backend.listRewardAcquisitionProfiles()).toHaveLength(1);
    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(bundle.accountAcquisitionProfiles).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: profile.id, productId: product.id })]),
    );
    await backend.deleteRewardAcquisitionProfile(profile.id);
    expect(await backend.listRewardAcquisitionProfiles()).toHaveLength(0);
    await backend.importData(bundle);
    expect(await backend.listRewardAcquisitionProfiles(account.id)).toHaveLength(1);
  });

  it('supports a custom legacy debit-card product', async () => {
    const product = await backend.createCustomRewardProduct({
      issuer: 'Legacy Wallet',
      displayName: 'Legacy Debit Rewards',
      productKind: 'debit_card',
      effectiveFrom: '2026-01-01',
      baselineRateBps: 100,
    });
    expect(product.productKind).toBe('debit_card');
    const account = await backend.createAccount({ name: 'Legacy debit', type: 'debit_card' });
    await backend.setAccountProductLink(account.id, { productId: product.id });
    expect((await backend.getAccountProductLink(account.id))?.product?.productKind).toBe(
      'debit_card',
    );
  });

  it('imports issuer statement rows once, preserves raw data, and reconciles without mutating runs', async () => {
    const account = await backend.createAccount({ name: 'Statement account', type: 'credit_card' });
    const input = {
      importKey: 'issuer:statement-account:2026-01',
      issuer: 'Example issuer',
      accountId: account.id,
      productId: 'unknown-issuer-product',
      rawRows: [{ statementLine: 'earn' }, { statementLine: 'reverse' }],
      periods: [
        {
          issuer: 'Example issuer',
          accountId: account.id,
          productId: 'unknown-issuer-product',
          periodKey: '2026-01',
          periodFrom: '2026-01-01',
          periodTo: '2026-01-31',
          statementDate: '2026-01-31',
          currency: 'USD',
          status: 'complete' as const,
        },
      ],
      lines: [
        {
          lineId: 'earn-1',
          periodKey: '2026-01',
          postedDate: '2026-01-10',
          kind: 'earned' as const,
          rewardCurrencyId: 'cash-usd',
          units: { numerator: 100, denominator: 1 },
          valueMinor: 100,
          sourceRowHash: 'hash-earn',
          mappingStatus: 'mapped' as const,
          raw: { statementLine: 'earn' },
        },
        {
          lineId: 'reverse-1',
          periodKey: '2026-01',
          postedDate: '2026-01-20',
          kind: 'reversal' as const,
          rewardCurrencyId: 'cash-usd',
          units: { numerator: 20, denominator: 1 },
          valueMinor: -20,
          sourceRowHash: 'hash-reverse',
          mappingStatus: 'mapped' as const,
          raw: { statementLine: 'reverse' },
        },
      ],
    };
    const first = await backend.importRewardStatement(input);
    const duplicate = await backend.importRewardStatement(input);
    expect(duplicate.id).toBe(first.id);
    expect(first.rawRows).toEqual(input.rawRows);
    expect(first.lines).toHaveLength(2);

    const reconciliation = await backend.reconcileRewardStatement({
      periodId: first.periods[0]!.id,
      estimatedUnits: { numerator: 80, denominator: 1 },
      estimatedValueMinor: 80,
      valueKnown: true,
    });
    expect(reconciliation.status).toBe('matched');
    expect(reconciliation.result.actualUnits).toEqual({ numerator: 80, denominator: 1 });
    expect(reconciliation.result.valueVarianceMinor).toBe(0);
    expect(await backend.listRewardStatementReconciliations(first.periods[0]!.id)).toHaveLength(1);
    expect(await backend.listRewardStatementImports(account.id)).toHaveLength(1);

    await backend.deleteRewardStatementImport(first.id);
    expect(await backend.listRewardStatementImports(account.id)).toHaveLength(0);
    expect(await backend.listRewardStatementPeriods(account.id)).toHaveLength(0);
  });

  it('keeps unmapped statement currencies out of mapped reconciliation totals', async () => {
    const account = await backend.createAccount({
      name: 'Unmapped statement',
      type: 'credit_card',
    });
    await expect(
      backend.importRewardStatement({
        importKey: 'issuer:unmapped:2026-01',
        issuer: 'Example issuer',
        accountId: account.id,
        rawRows: [{ reward: 'mystery' }],
        periods: [
          {
            issuer: 'Example issuer',
            accountId: account.id,
            periodKey: '2026-01',
            periodFrom: '2026-01-01',
            periodTo: '2026-01-31',
            statementDate: '2026-01-31',
            currency: 'USD',
            status: 'complete' as const,
          },
        ],
        lines: [
          {
            lineId: 'mystery-1',
            periodKey: '2026-01',
            postedDate: '2026-01-02',
            kind: 'earned' as const,
            rewardCurrencyId: 'issuer-points-not-mapped',
            units: { numerator: 1, denominator: 1 },
            sourceRowHash: 'mystery-hash',
            mappingStatus: 'mapped' as const,
            raw: { reward: 'mystery' },
          },
        ],
      }),
    ).rejects.toThrow(/known reward currency/);
  });

  it('compares keep, downgrade, and close scenarios with immutable renewal snapshots', async () => {
    const account = await backend.createAccount({ name: 'Renewal card', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'wells-fargo-active-cash' });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: '2026-03-15',
      amount: -10_000,
      description: 'Renewal groceries',
    });

    const plan = await backend.runRewardRenewal({
      accountId: account.id,
      horizonFrom: '2026-01-01',
      horizonTo: '2026-12-31',
      termsAsOf: '2026-08-09',
      facts: {
        anniversaryDate: '2026-01-01',
        nextFeeDate: '2026-01-01',
        nextFeeMinor: 9_500,
        retentionCreditStatus: 'known',
        retentionCreditMinor: 1_000,
        retentionCreditDate: '2026-01-15',
        forfeitureStatus: 'none',
      },
      scenarios: [
        {
          id: 'keep',
          kind: 'keep',
          label: 'Keep current card',
          feeStatus: 'known',
          feeEvents: [
            { id: 'annual-fee', date: '2026-01-01', amountMinor: 9_500, label: 'Annual fee' },
          ],
          creditStatus: 'known',
          creditMinor: 1_000,
          creditDate: '2026-01-15',
          forfeitureStatus: 'none',
          provenance: 'user_supplied',
        },
        {
          id: 'downgrade',
          kind: 'downgrade',
          label: 'Downgrade to Freedom',
          productId: 'chase-freedom-unlimited',
          switchDate: '2026-07-01',
          feeStatus: 'unknown',
          creditStatus: 'unknown',
          forfeitureStatus: 'unknown',
          provenance: 'user_supplied',
        },
        {
          id: 'close',
          kind: 'close',
          label: 'Close account',
          switchDate: '2026-07-01',
          feeStatus: 'none',
          creditStatus: 'none',
          forfeitureStatus: 'known',
          forfeitureMinor: 500,
          forfeitureDate: '2026-07-01',
          provenance: 'user_supplied',
        },
      ],
      label: 'Renewal test',
    });
    expect(plan.result.scenarios).toHaveLength(3);
    expect(plan.result.baselineScenarioId).toBe('keep');
    expect(plan.result.status).toBe('provisional');
    expect(plan.input.scenarios[0]?.productSnapshot?.productId).toBe('wells-fargo-active-cash');
    expect(plan.input.spendSnapshot).toHaveLength(1);
    expect((await backend.listRewardRenewalPlans(account.id)).map((row) => row.id)).toContain(
      plan.id,
    );

    const rerun = await backend.rerunRewardRenewalPlan(plan.id);
    expect(rerun.id).not.toBe(plan.id);
    expect(rerun.result).toEqual(plan.result);
    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(bundle.rewardRenewalPlans).toHaveLength(2);
    await backend.deleteRewardRenewalPlan(plan.id);
    await backend.importData(bundle);
    expect(await backend.getRewardRenewalPlan(plan.id)).not.toBeNull();
    expect(await backend.getRewardRenewalPlan(rerun.id)).not.toBeNull();
  });
});
