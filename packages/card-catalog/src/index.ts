import {
  assertValidRewardCatalog,
  BUILTIN_REWARD_CATALOG,
  findRewardCatalogReviewDue,
  validateRewardCatalog,
} from '@shiso/core';
import type { RewardCatalogIssue, RewardCatalogProduct, RewardCatalogReviewDue } from '@shiso/core';

/** The reviewed, offline catalog shipped with this app release. */
export const REWARD_CATALOG: readonly RewardCatalogProduct[] = BUILTIN_REWARD_CATALOG;

/** Release policy shared by CI and catalog review commands. */
export const CATALOG_RELEASE_POLICY = {
  maxSourceAgeDays: 365,
} as const;

export interface CatalogReleaseReport {
  asOf: string;
  issues: readonly RewardCatalogIssue[];
  due: readonly RewardCatalogReviewDue[];
  releaseReady: boolean;
}

export function reviewCatalogRelease(asOf: string): CatalogReleaseReport {
  const issues = validateRewardCatalog(REWARD_CATALOG, {
    asOf,
    maxSourceAgeDays: CATALOG_RELEASE_POLICY.maxSourceAgeDays,
  });
  const due = findRewardCatalogReviewDue(REWARD_CATALOG, {
    asOf,
    maxAgeDays: CATALOG_RELEASE_POLICY.maxSourceAgeDays,
  });
  return {
    asOf,
    issues,
    due,
    releaseReady: issues.every((issue) => issue.severity !== 'error') && due.length === 0,
  };
}

export { assertValidRewardCatalog, findRewardCatalogReviewDue, validateRewardCatalog };
export type { RewardCatalogIssue, RewardCatalogProduct, RewardCatalogReviewDue };
