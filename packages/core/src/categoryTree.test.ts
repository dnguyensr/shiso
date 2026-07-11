import { describe, expect, it } from 'vitest';
import { wouldCreateCycle, orderCategoryTree, type CategoryNode } from './categoryTree.js';

// A small tree:  1 (root) → 2 → 3 ,  4 (root)
const tree: CategoryNode[] = [
  { id: 1, parentId: null },
  { id: 2, parentId: 1 },
  { id: 3, parentId: 2 },
  { id: 4, parentId: null },
];

describe('wouldCreateCycle', () => {
  it('detaching to the root is always safe', () => {
    expect(wouldCreateCycle(tree, 2, null)).toBe(false);
  });

  it('a node cannot be its own parent', () => {
    expect(wouldCreateCycle(tree, 2, 2)).toBe(true);
  });

  it('rejects re-parenting under a direct child', () => {
    expect(wouldCreateCycle(tree, 1, 2)).toBe(true);
  });

  it('rejects re-parenting under a deeper descendant', () => {
    expect(wouldCreateCycle(tree, 1, 3)).toBe(true);
  });

  it('allows re-parenting under an unrelated node', () => {
    expect(wouldCreateCycle(tree, 4, 3)).toBe(false);
    expect(wouldCreateCycle(tree, 3, 4)).toBe(false);
  });

  it('terminates even if the input already contains a cycle', () => {
    const bad: CategoryNode[] = [
      { id: 10, parentId: 11 },
      { id: 11, parentId: 10 },
    ];
    // Re-parenting an unrelated node under a pre-existing cycle must not hang.
    expect(wouldCreateCycle(bad, 99, 10)).toBe(false);
  });
});

describe('orderCategoryTree', () => {
  const named = [
    { id: 1, parentId: null, name: 'Zebra' },
    { id: 2, parentId: 1, name: 'Banana' },
    { id: 3, parentId: 1, name: 'Apple' },
    { id: 4, parentId: null, name: 'Aardvark' },
  ];

  it('orders roots by name, each followed by its children (also by name)', () => {
    const flat = orderCategoryTree(named);
    expect(flat.map((i) => i.node.name)).toEqual(['Aardvark', 'Zebra', 'Apple', 'Banana']);
    expect(flat.map((i) => i.depth)).toEqual([0, 0, 1, 1]);
  });

  it('treats a node with a missing parent as a root rather than dropping it', () => {
    const flat = orderCategoryTree([{ id: 5, parentId: 999, name: 'Orphan' }]);
    expect(flat).toHaveLength(1);
    expect(flat[0]).toMatchObject({ depth: 0, node: { name: 'Orphan' } });
  });
});
