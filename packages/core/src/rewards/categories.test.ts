import { describe, expect, it } from 'vitest';
import { REWARD_CATEGORIES, resolveRewardCategory } from './categories.js';
import { parseRewardCategoryElection } from './types.js';

describe('reward category taxonomy', () => {
  it('keeps stable unique IDs distinct from budgeting categories', () => {
    const ids = REWARD_CATEGORIES.map((category) => category.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('groceries');
    expect(ids).toContain('other');
  });

  it('prefers an explicit user override over every inferred signal', () => {
    expect(
      resolveRewardCategory({
        override: 'travel',
        categoryName: 'Groceries',
        merchant: 'Whole Foods',
        mcc: '5411',
      }),
    ).toMatchObject({
      categoryId: 'travel',
      confidenceBps: 10_000,
      source: 'override',
      ambiguous: false,
    });
  });

  it('uses MCC evidence when a transaction has no useful text', () => {
    expect(resolveRewardCategory({ mcc: '5812' })).toMatchObject({
      categoryId: 'dining',
      source: 'mcc',
      confidenceBps: 9_700,
      ambiguous: false,
    });
  });

  it('covers additional travel, home, and charity MCC evidence', () => {
    expect(resolveRewardCategory({ mcc: '7011' })).toMatchObject({
      categoryId: 'travel',
      source: 'mcc',
      ambiguous: false,
    });
    expect(resolveRewardCategory({ mcc: '5251' })).toMatchObject({
      categoryId: 'home_improvement',
      source: 'mcc',
      ambiguous: false,
    });
    expect(resolveRewardCategory({ mcc: '8398' })).toMatchObject({
      categoryId: 'charity',
      source: 'mcc',
      ambiguous: false,
    });
  });

  it('recognizes expanded online retail merchant evidence', () => {
    expect(resolveRewardCategory({ merchant: 'Target.com' })).toMatchObject({
      categoryId: 'online_retail',
      source: 'merchant',
      ambiguous: false,
    });
  });

  it('combines budget category, merchant, and description evidence deterministically', () => {
    const result = resolveRewardCategory({
      categoryName: 'Dining out',
      merchant: 'Local Restaurant',
      description: 'Dinner',
    });
    expect(result.categoryId).toBe('dining');
    expect(result.source).toBe('budget_category');
    expect(result.evidence[0]).toContain('merchant');
    expect(result.ambiguous).toBe(false);
  });

  it('maps recurring digital providers to streaming from merchant text', () => {
    expect(resolveRewardCategory({ merchant: 'NETFLIX.COM' })).toMatchObject({
      categoryId: 'streaming',
      source: 'merchant',
      ambiguous: false,
    });
  });

  it('maps apparel evidence for selectable-category cards', () => {
    expect(resolveRewardCategory({ categoryName: 'Clothing', merchant: 'Nike' })).toMatchObject({
      categoryId: 'apparel',
      source: 'budget_category',
      ambiguous: false,
    });
  });

  it('fails closed as ambiguous when no signal is available', () => {
    expect(resolveRewardCategory({ description: 'UNKNOWN XYZ 123' })).toMatchObject({
      categoryId: 'other',
      source: 'unknown',
      confidenceBps: 0,
      ambiguous: true,
    });
  });

  it('marks close competing signals for review instead of inventing certainty', () => {
    const result = resolveRewardCategory({ merchant: 'Amazon grocery delivery' });
    expect(result.categoryId).toBe('groceries');
    expect(result.candidates.map((candidate) => candidate.categoryId)).toEqual(
      expect.arrayContaining(['groceries', 'online_retail']),
    );
    expect(result.ambiguous).toBe(true);
  });

  it('validates effective-dated election ranges and selection limits', () => {
    expect(
      parseRewardCategoryElection({
        key: 'quarterly-bonus',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-03-31',
        categoryIds: ['groceries'],
        maxSelections: 1,
      }),
    ).toMatchObject({ key: 'quarterly-bonus', categoryIds: ['groceries'] });
    expect(() =>
      parseRewardCategoryElection({
        key: 'invalid',
        effectiveFrom: '2026-04-01',
        effectiveTo: '2026-03-31',
        categoryIds: ['groceries', 'groceries'],
        maxSelections: 1,
      }),
    ).toThrow();
  });
});
