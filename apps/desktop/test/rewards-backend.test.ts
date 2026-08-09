import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type ShisoDb } from '../src/main/db/client.js';
import { createBackend } from '../src/main/backend.js';
import type { ShisoApi } from '../src/shared/api.js';

describe('credit-card rewards backend', () => {
  let handle: ShisoDb;
  let backend: ShisoApi;

  beforeEach(() => {
    handle = openDatabase(':memory:');
    backend = createBackend(handle.db);
  });

  afterEach(() => handle.close());

  it('lists the starter catalog and round-trips an account mapping', async () => {
    const products = await backend.listRewardProducts();
    expect(products.map((product) => product.id)).toEqual([
      'chase-freedom-unlimited',
      'robinhood-gold-card',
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
    expect(run.engineVersion).toBe('rewards-baseline-v2-timeline');
    expect(run.result.portfolio.netRewardMinor).toBe(200);
    expect((await backend.listRewardOptimizerRuns()).map((item) => item.id)).toContain(run.id);
    expect((await backend.getRewardOptimizerRun(run.id))?.result.portfolio.grossRewardMinor).toBe(
      200,
    );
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
});
