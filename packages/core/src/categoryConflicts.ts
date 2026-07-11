import type { CategoryNode } from './categoryTree.js';

/**
 * Naming-conflict detection for categories, shared by the add/rename UI (to warn
 * or block before saving) and the backend (to enforce the hard rule). Kept pure
 * and tested so both paths agree on what counts as a duplicate.
 *
 * - **duplicate**: an existing *sibling* (same parent) with the same name,
 *   compared case-/whitespace-insensitively. This is prevented outright — two
 *   categories in the same place with the same name are meaningless.
 * - **similar**: the same name under a *different* parent, or a near-typo of a
 *   sibling. Surfaced as a warning the user can override ("add anyway").
 */

export interface NamedCategory extends CategoryNode {
  name: string;
}

export type CategoryConflictType = 'duplicate' | 'similar';

export interface CategoryConflict {
  type: CategoryConflictType;
  /** The existing category that conflicts. */
  id: number;
  name: string;
  /** Human-readable explanation for the UI. */
  reason: string;
}

const normalizeName = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Classic iterative Levenshtein edit distance (two-row variant). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length]!;
}

/** A near-miss: a small edit distance, guarded by length so short words (Gas/Bus)
 * aren't flagged as similar. */
function isNearName(a: string, b: string): boolean {
  if (a === b) return false;
  if (Math.min(a.length, b.length) < 4) return false;
  const d = editDistance(a, b);
  return d >= 1 && d <= 2;
}

/**
 * Return the strongest naming conflict for a proposed category, or null. Pass
 * `ignoreId` when renaming so a category isn't compared against itself. A
 * same-place exact match wins over a similar match.
 */
export function findCategoryConflict(
  existing: readonly NamedCategory[],
  candidate: { name: string; parentId: number | null },
  ignoreId?: number,
): CategoryConflict | null {
  const target = normalizeName(candidate.name);
  if (!target) return null;
  const others = existing.filter((c) => c.id !== ignoreId);
  const siblings = others.filter((c) => c.parentId === candidate.parentId);

  const duplicate = siblings.find((c) => normalizeName(c.name) === target);
  if (duplicate) {
    return { type: 'duplicate', id: duplicate.id, name: duplicate.name, reason: `"${duplicate.name}" already exists in the same place.` };
  }

  const elsewhere = others.find((c) => normalizeName(c.name) === target);
  if (elsewhere) {
    return { type: 'similar', id: elsewhere.id, name: elsewhere.name, reason: `"${elsewhere.name}" already exists under a different parent.` };
  }

  const near = siblings.find((c) => isNearName(normalizeName(c.name), target));
  if (near) {
    return { type: 'similar', id: near.id, name: near.name, reason: `Very similar to the existing "${near.name}".` };
  }

  return null;
}
