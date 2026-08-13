import type { RewardProductVersion, RewardRelationshipProgramVersion } from './types.js';

export type RewardCatalogChangeKind = 'added' | 'removed' | 'changed';

export interface RewardCatalogChange {
  path: string;
  kind: RewardCatalogChangeKind;
  before?: unknown;
  after?: unknown;
}

/**
 * Compare two terms versions without treating generated IDs and review
 * timestamps as economic changes. Array order is retained because rule order
 * and source ordering are part of the authored catalog record.
 */
function diffVersions(before: object, after: object): readonly RewardCatalogChange[] {
  const changes: RewardCatalogChange[] = [];
  const ignoredFields = new Set([
    'id',
    'productId',
    'programId',
    'recordedAt',
    'supersedesVersionId',
  ]);

  const visitMissing = (value: unknown, path: string, kind: 'added' | 'removed'): void => {
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index++)
        visitMissing(value[index], `${path}[${index}]`, kind);
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const key of Object.keys(value).sort()) {
        if (!ignoredFields.has(key))
          visitMissing(
            (value as Record<string, unknown>)[key],
            path ? `${path}.${key}` : key,
            kind,
          );
      }
      return;
    }
    changes.push(kind === 'added' ? { path, kind, after: value } : { path, kind, before: value });
  };

  const visit = (left: unknown, right: unknown, path: string): void => {
    if (Object.is(left, right)) return;
    if (left === undefined) {
      visitMissing(right, path, 'added');
      return;
    }
    if (right === undefined) {
      visitMissing(left, path, 'removed');
      return;
    }
    if (Array.isArray(left) || Array.isArray(right)) {
      if (!Array.isArray(left) || !Array.isArray(right)) {
        changes.push({ path, kind: 'changed', before: left, after: right });
        return;
      }
      const count = Math.max(left.length, right.length);
      for (let index = 0; index < count; index++) {
        visit(left[index], right[index], `${path}[${index}]`);
      }
      return;
    }
    if (left !== null && right !== null && typeof left === 'object' && typeof right === 'object') {
      const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
      for (const key of [...keys].sort()) {
        if (ignoredFields.has(key)) continue;
        visit(
          (left as Record<string, unknown>)[key],
          (right as Record<string, unknown>)[key],
          path ? `${path}.${key}` : key,
        );
      }
      return;
    }
    changes.push({ path, kind: 'changed', before: left, after: right });
  };

  visit(before, after, '');
  return changes;
}

export function diffRewardProductVersions(
  before: RewardProductVersion,
  after: RewardProductVersion,
): readonly RewardCatalogChange[] {
  return diffVersions(before, after);
}

/** Compare immutable issuer-relationship versions while ignoring identity metadata. */
export function diffRewardRelationshipProgramVersions(
  before: RewardRelationshipProgramVersion,
  after: RewardRelationshipProgramVersion,
): readonly RewardCatalogChange[] {
  return diffVersions(before, after);
}
