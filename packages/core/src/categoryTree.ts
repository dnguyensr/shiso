import type { CategoryKind } from './types.js';

/** The minimal shape needed to reason about the category hierarchy. */
export interface CategoryNode {
  id: number;
  parentId: number | null;
}

/**
 * True if re-parenting `id` under `newParentId` would create a cycle — i.e.
 * `newParentId` is `id` itself, or any of `id`'s descendants. Detaching to the
 * root (`newParentId === null`) is always safe. Defensive against pre-existing
 * cycles in the input via a `seen` guard so it always terminates.
 */
export function wouldCreateCycle(
  nodes: readonly CategoryNode[],
  id: number,
  newParentId: number | null,
): boolean {
  if (newParentId === null) return false;
  if (newParentId === id) return true;
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId]));
  const seen = new Set<number>();
  let cursor: number | null = newParentId;
  while (cursor !== null) {
    if (cursor === id) return true;
    if (seen.has(cursor)) break; // pre-existing cycle not involving `id`
    seen.add(cursor);
    cursor = parentOf.get(cursor) ?? null;
  }
  return false;
}

/** A node paired with its depth in the flattened tree (0 = root). */
export interface CategoryTreeItem<T> {
  node: T;
  depth: number;
}

/**
 * Flatten a category list into depth-first display order: roots first (sorted by
 * name), each followed immediately by its subtree. A node whose `parentId` points
 * at a missing/unknown category is treated as a root so nothing is dropped. Pure
 * and stable, so the tree view and the parent picker render categories the same
 * way everywhere.
 */
export function orderCategoryTree<T extends CategoryNode & { name: string }>(
  nodes: readonly T[],
): CategoryTreeItem<T>[] {
  const ids = new Set(nodes.map((n) => n.id));
  const childrenOf = new Map<number | null, T[]>();
  for (const node of nodes) {
    // Orphans (parent missing) are grouped under the root bucket (null).
    const key = node.parentId !== null && ids.has(node.parentId) ? node.parentId : null;
    (childrenOf.get(key) ?? childrenOf.set(key, []).get(key)!).push(node);
  }
  for (const list of childrenOf.values()) list.sort((a, b) => a.name.localeCompare(b.name));

  const out: CategoryTreeItem<T>[] = [];
  const walk = (parentKey: number | null, depth: number) => {
    for (const node of childrenOf.get(parentKey) ?? []) {
      out.push({ node, depth });
      walk(node.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// Re-exported for callers that want to keep kind alongside the tree node.
export type { CategoryKind };
