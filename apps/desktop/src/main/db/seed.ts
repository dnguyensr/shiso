import { sql } from 'drizzle-orm';
import {
  assertValidRewardCatalog,
  BUILTIN_ADAPTERS,
  BUILTIN_REWARD_CATALOG,
  DEFAULT_CATEGORIES,
  fnv1a64,
} from '@shiso/core';
import type { DB } from './client.js';
import {
  adapters,
  catalogSources,
  categories,
  paymentProducts,
  paymentProductVersions,
  productCosts,
  productVersionSources,
  rewardCaps,
  rewardCurrencies,
  rewardRules,
} from './schema.js';

/**
 * Populate a fresh database with the default category tree and built-in
 * adapters. Idempotent-ish: only seeds when the respective table is empty, so
 * user edits are never overwritten on subsequent launches.
 */
export function seedIfEmpty(db: DB): void {
  seedCategories(db);
  seedAdapters(db);
  seedRewardCatalog(db);
}

function seedCategories(db: DB): void {
  const count =
    db
      .select({ count: sql<number>`count(*)` })
      .from(categories)
      .get()?.count ?? 0;
  if (count > 0) return;

  // Insert parents first so children can resolve parent ids by name.
  const nameToId = new Map<string, number>();
  for (const cat of DEFAULT_CATEGORIES) {
    const parentId = cat.parent ? (nameToId.get(cat.parent) ?? null) : null;
    const [row] = db
      .insert(categories)
      .values({ name: cat.name, kind: cat.kind, parentId })
      .returning({ id: categories.id })
      .all();
    nameToId.set(cat.name, row!.id);
  }
}

function seedAdapters(db: DB): void {
  // Upsert built-ins on every launch so newly shipped adapters appear in
  // existing databases. Keyed by id; user-created adapters (different ids) are
  // untouched. Built-ins are read-only defaults, so overwriting them is safe.
  for (const adapter of BUILTIN_ADAPTERS) {
    db.insert(adapters)
      .values({ id: adapter.id, name: adapter.name, builtin: true, config: adapter.config })
      .onConflictDoUpdate({
        target: adapters.id,
        set: { name: adapter.name, builtin: true, config: adapter.config },
      })
      .run();
  }
}

/**
 * Insert reviewed catalog facts without ever updating an existing economic
 * version. A future catalog release gets a new version id/content hash; user
 * mappings and saved runs therefore keep pointing at the same terms forever.
 */
function seedRewardCatalog(db: DB): void {
  assertValidRewardCatalog(BUILTIN_REWARD_CATALOG);
  db.insert(rewardCurrencies)
    .values({ id: 'cash-usd', kind: 'cashback', name: 'Cash back' })
    .onConflictDoNothing()
    .run();
  db.insert(rewardCurrencies)
    .values({ id: 'robinhood-points', kind: 'points', name: 'Robinhood Rewards points' })
    .onConflictDoNothing()
    .run();
  db.insert(rewardCurrencies)
    .values({ id: 'paypal-points', kind: 'points', name: 'PayPal Rewards points' })
    .onConflictDoNothing()
    .run();
  db.insert(rewardCurrencies)
    .values({ id: 'fidelity-points', kind: 'points', name: 'Fidelity Rewards points' })
    .onConflictDoNothing()
    .run();

  for (const catalogProduct of BUILTIN_REWARD_CATALOG) {
    db.insert(paymentProducts)
      .values({
        id: catalogProduct.id,
        issuer: catalogProduct.issuer,
        slug: catalogProduct.slug,
        productKind: catalogProduct.productKind,
        origin: 'builtin',
      })
      .onConflictDoNothing()
      .run();

    for (const version of catalogProduct.versions) {
      const contentHash = fnv1a64(JSON.stringify(version));
      db.insert(paymentProductVersions)
        .values({
          id: version.id,
          productId: version.productId,
          variantId: version.variantId ?? null,
          displayName: version.displayName,
          productKind: version.productKind,
          status: version.status,
          currency: version.currency,
          effectiveFrom: version.effectiveFrom,
          effectiveTo: version.effectiveTo ?? null,
          recordedAt: version.recordedAt,
          supersedesVersionId: version.supersedesVersionId ?? null,
          baseRuleId: version.baseRuleId,
          calculation: version.calculation ?? {
            granularity: 'per_transaction',
            rounding: 'nearest',
          },
          dataQuality: version.dataQuality ?? 'verified',
          contentHash,
        })
        .onConflictDoNothing()
        .run();

      for (const rule of version.rules) {
        if (rule.cap) {
          db.insert(rewardCaps)
            .values({
              id: rule.cap.id,
              productVersionId: version.id,
              metric: rule.cap.metric,
              amountMinor: rule.cap.amountMinor,
              period: rule.cap.period,
              anchorDate: rule.cap.anchorDate ?? null,
              sharedPoolId: rule.cap.sharedPoolId ?? null,
              splitTransactions: rule.cap.splitTransactions,
            })
            .onConflictDoNothing()
            .run();
        }
        db.insert(rewardRules)
          .values({
            id: rule.id,
            productVersionId: version.id,
            kind: rule.kind,
            scope: rule.scope,
            earnRateNumerator: rule.earnRate.numerator,
            earnRateDenominator: rule.earnRate.denominator,
            rewardCurrencyId: rule.rewardCurrencyId,
            redemptionNumerator: rule.redemptionValue.numerator,
            redemptionDenominator: rule.redemptionValue.denominator,
            capId: rule.cap?.id ?? null,
            requirements: rule.requirements ?? [],
            fallbackRuleId: rule.fallbackRuleId ?? null,
          })
          .onConflictDoNothing()
          .run();
      }

      for (const cost of version.costs ?? []) {
        db.insert(productCosts)
          .values({
            id: cost.id,
            productVersionId: version.id,
            kind: cost.kind,
            cadence: cost.cadence,
            amountMinor: cost.amountMinor,
            label: cost.label,
            required: cost.required,
          })
          .onConflictDoNothing()
          .run();
      }

      for (const source of version.sources ?? []) {
        db.insert(catalogSources)
          .values({
            id: source.id,
            url: source.url,
            title: source.title,
            retrievedAt: source.retrievedAt,
            reviewedAt: source.reviewedAt,
            notes: source.notes ?? null,
          })
          .onConflictDoNothing()
          .run();
        db.insert(productVersionSources)
          .values({ productVersionId: version.id, sourceId: source.id })
          .onConflictDoNothing()
          .run();
      }
    }
  }
}
