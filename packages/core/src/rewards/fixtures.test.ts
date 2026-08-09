import { describe, expect, it } from 'vitest';
import { evaluateRewardProduct } from './evaluate.js';
import { GOLDEN_REWARD_FIXTURES } from './fixtures.js';
import { parseRewardProductVersion } from './types.js';

describe('Phase 1 golden reward fixtures', () => {
  it('has stable unique IDs and schema-valid product terms', () => {
    const ids = GOLDEN_REWARD_FIXTURES.map((fixture) => fixture.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const fixture of GOLDEN_REWARD_FIXTURES)
      expect(parseRewardProductVersion(fixture.product)).toEqual(fixture.product);
  });

  for (const fixture of GOLDEN_REWARD_FIXTURES) {
    it(fixture.id, () => {
      const result = evaluateRewardProduct(fixture.product, fixture.spend, fixture.context);
      expect({
        status: result.status,
        grossRewardMinor: result.grossRewardMinor,
        netRewardMinor: result.netRewardMinor,
      }).toEqual(fixture.expected);
    });
  }
});
