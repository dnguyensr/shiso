import {
  assertValidRewardRelationshipCatalog,
  assertValidRewardCatalog,
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  BUILTIN_REWARD_CATALOG,
  findRewardCatalogReviewDue,
  findRewardRelationshipCatalogReviewDue,
  validateRewardCatalog,
  validateRewardRelationshipCatalog,
} from '@shiso/core';
import type {
  RewardCatalogIssue,
  RewardCatalogProduct,
  RewardCatalogReviewDue,
  RewardRelationshipCatalogProgram,
} from '@shiso/core';

/** The reviewed, offline catalog shipped with this app release. */
export const REWARD_CATALOG: readonly RewardCatalogProduct[] = BUILTIN_REWARD_CATALOG;

/** Reviewed relationship programs remain a separate issuer-wide catalog timeline. */
export const REWARD_RELATIONSHIP_PROGRAMS: readonly RewardRelationshipCatalogProgram[] =
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS;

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
  const relationshipIssues = validateRewardRelationshipCatalog(
    REWARD_RELATIONSHIP_PROGRAMS,
    REWARD_CATALOG,
    {
      asOf,
      maxSourceAgeDays: CATALOG_RELEASE_POLICY.maxSourceAgeDays,
    },
  );
  const reviewOptions = {
    asOf,
    maxAgeDays: CATALOG_RELEASE_POLICY.maxSourceAgeDays,
  };
  const due = [
    ...findRewardCatalogReviewDue(REWARD_CATALOG, reviewOptions),
    ...findRewardRelationshipCatalogReviewDue(REWARD_RELATIONSHIP_PROGRAMS, reviewOptions),
  ];
  return {
    asOf,
    issues: [...issues, ...relationshipIssues],
    due,
    releaseReady:
      [...issues, ...relationshipIssues].every((issue) => issue.severity !== 'error') &&
      due.length === 0,
  };
}

export {
  assertValidRewardCatalog,
  assertValidRewardRelationshipCatalog,
  findRewardCatalogReviewDue,
  findRewardRelationshipCatalogReviewDue,
  validateRewardCatalog,
  validateRewardRelationshipCatalog,
};
export type {
  RewardCatalogIssue,
  RewardCatalogProduct,
  RewardCatalogReviewDue,
  RewardRelationshipCatalogProgram,
};
