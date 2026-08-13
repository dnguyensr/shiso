import {
  BUILTIN_REWARD_CATALOG,
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  findRewardCatalogReviewDue,
  findRewardRelationshipCatalogReviewDue,
} from '../dist/index.js';

const asOf = process.env.CATALOG_AS_OF ?? new Date().toISOString().slice(0, 10);
const configuredMaxAge = Number(process.env.CATALOG_MAX_SOURCE_AGE_DAYS ?? 365);
const maxAgeDays =
  Number.isInteger(configuredMaxAge) && configuredMaxAge >= 0 ? configuredMaxAge : 365;
const options = { asOf, maxAgeDays };
const due = [
  ...findRewardCatalogReviewDue(BUILTIN_REWARD_CATALOG, options),
  ...findRewardRelationshipCatalogReviewDue(BUILTIN_REWARD_RELATIONSHIP_PROGRAMS, options),
];

console.log(`Reward catalog reviews due (${asOf}; max age ${maxAgeDays} days)`);
if (due.length === 0) {
  console.log('No reviews due.');
} else {
  console.table(
    due.map((item) => ({
      catalog: item.catalogKind,
      entry: item.displayName,
      version: item.versionId,
      lastReviewed: item.lastReviewedAt?.slice(0, 10) ?? 'none',
      ageDays: item.ageDays ?? 'unknown',
      reason: item.reason,
    })),
  );
}

if (process.env.CATALOG_FAIL_ON_DUE === '1' && due.length > 0) process.exitCode = 1;
