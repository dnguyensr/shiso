import { describe, expect, it } from 'vitest';
import { GOLDEN_REWARD_FIXTURES } from './fixtures.js';
import { BUILTIN_REWARD_CATALOG, BUILTIN_REWARD_RELATIONSHIP_PROGRAMS } from './catalog.js';
import { optimizeCatchAllPortfolioTimeline } from './evaluate.js';

describe('baseline optimizer performance guard', () => {
  it('routes a representative 10k-item history within the Phase 1 budget', () => {
    const version = GOLDEN_REWARD_FIXTURES.find(
      (fixture) => fixture.id === 'unlimited-2-percent',
    )!.product;
    const spend = Array.from({ length: 10_000 }, (_, index) => ({
      id: `history-${index}`,
      date: '2026-06-15',
      amountMinor: 1_000,
      currency: 'USD',
      eligibility: 'eligible' as const,
    }));

    const started = performance.now();
    const result = optimizeCatchAllPortfolioTimeline(
      [{ productId: 'benchmark-card', versions: [version] }],
      spend,
      {
        period: { from: '2026-01-01', to: '2026-12-31' },
        includeCosts: false,
        costTreatment: 'full',
      },
    );
    const elapsedMs = performance.now() - started;

    console.info(
      `baseline optimizer benchmark: ${spend.length} items in ${elapsedMs.toFixed(1)}ms`,
    );
    expect(result.allocations).toHaveLength(spend.length);
    // This is a regression guard, not a machine-specific benchmark target. A
    // five-second ceiling leaves ample room for slower CI workers while catching
    // accidental quadratic work in the common single-card path.
    expect(elapsedMs).toBeLessThan(5_000);
  });

  it('keeps relationship-adjusted 10k-item evaluation within the release budget', () => {
    const version = BUILTIN_REWARD_CATALOG.find(
      (item) => item.id === 'bank-of-america-unlimited-cash-rewards',
    )!.versions[0]!;
    const program = {
      ...BUILTIN_REWARD_RELATIONSHIP_PROGRAMS[0]!.versions[0]!,
      measurementPolicy: { method: 'current_balance' as const },
    };
    const spend = Array.from({ length: 10_000 }, (_, index) => ({
      id: `relationship-history-${index}`,
      date: '2026-08-13',
      amountMinor: 1_000,
      currency: 'USD',
      eligibility: 'eligible' as const,
    }));
    const started = performance.now();
    const result = optimizeCatchAllPortfolioTimeline(
      [{ productId: version.productId, versions: [version] }],
      spend,
      {
        period: { from: '2026-08-13', to: '2026-08-13' },
        relationship: {
          programVersions: [program],
          profile: {
            id: 'relationship-benchmark',
            programId: program.programId,
            effectiveFrom: '2026-05-27',
            ownershipScope: 'individual',
            evidenceMode: 'linked_accounts',
            accountIds: [1],
            balanceSamples: [
              {
                accountId: 1,
                accountKind: 'checking',
                currency: 'USD',
                date: '2026-08-13',
                balanceMinor: 100_000_000,
              },
            ],
          },
        },
      },
    );
    const elapsedMs = performance.now() - started;
    console.info(
      `relationship optimizer benchmark: ${spend.length} items in ${elapsedMs.toFixed(1)}ms`,
    );
    expect(result.allocations).toHaveLength(spend.length);
    expect(result.relationships?.[0]).toMatchObject({ status: 'eligible' });
    expect(elapsedMs).toBeLessThan(5_000);
  });
});
