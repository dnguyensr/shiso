import { describe, expect, it } from 'vitest';
import { GOLDEN_REWARD_FIXTURES } from './fixtures.js';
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
});
