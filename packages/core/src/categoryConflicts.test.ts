import { describe, expect, it } from 'vitest';
import { findCategoryConflict, editDistance, type NamedCategory } from './categoryConflicts.js';

const cats: NamedCategory[] = [
  { id: 1, parentId: null, name: 'Food & Dining' },
  { id: 2, parentId: 1, name: 'Groceries' },
  { id: 3, parentId: 1, name: 'Restaurants' },
  { id: 4, parentId: null, name: 'Shopping' },
];

describe('editDistance', () => {
  it('measures single edits', () => {
    expect(editDistance('groceries', 'groceries')).toBe(0);
    expect(editDistance('grocerie', 'groceries')).toBe(1);
    expect(editDistance('groceries', 'grocerys')).toBe(2);
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });
});

describe('findCategoryConflict', () => {
  it('flags a same-parent same-name (case/space-insensitive) as a duplicate', () => {
    const c = findCategoryConflict(cats, { name: '  groceries ', parentId: 1 });
    expect(c).toMatchObject({ type: 'duplicate', id: 2 });
  });

  it('treats the same name under a different parent as similar, not duplicate', () => {
    const c = findCategoryConflict(cats, { name: 'Groceries', parentId: null });
    expect(c).toMatchObject({ type: 'similar', id: 2 });
  });

  it('flags a near-typo sibling as similar', () => {
    // "Grocerie" is one edit from the sibling "Groceries".
    const c = findCategoryConflict(cats, { name: 'Grocerie', parentId: 1 });
    expect(c).toMatchObject({ type: 'similar', id: 2 });
  });

  it('returns null for a genuinely new name', () => {
    expect(findCategoryConflict(cats, { name: 'Pet Care', parentId: null })).toBeNull();
    expect(findCategoryConflict(cats, { name: 'Coffee', parentId: 1 })).toBeNull();
  });

  it('does not flag short lookalikes as similar (length guard)', () => {
    expect(findCategoryConflict([{ id: 9, parentId: null, name: 'Gas' }], { name: 'Bus', parentId: null })).toBeNull();
  });

  it('ignores the category itself when renaming (ignoreId)', () => {
    // Renaming Groceries to its own name is not a conflict.
    expect(findCategoryConflict(cats, { name: 'Groceries', parentId: 1 }, 2)).toBeNull();
  });

  it('an empty name never conflicts', () => {
    expect(findCategoryConflict(cats, { name: '   ', parentId: 1 })).toBeNull();
  });
});
