import {
  BUILTIN_REWARD_CATALOG,
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  findRewardCatalogReviewDue,
  findRewardRelationshipCatalogReviewDue,
  validateRewardCatalog,
  validateRewardRelationshipCatalog,
} from '../../core/dist/index.js';

const asOf = process.env.CATALOG_AS_OF ?? new Date().toISOString().slice(0, 10);
const maxSourceAgeDays = 365;
const issues = validateRewardCatalog(BUILTIN_REWARD_CATALOG, {
  asOf,
  maxSourceAgeDays,
});
const relationshipIssues = validateRewardRelationshipCatalog(
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  BUILTIN_REWARD_CATALOG,
  {
    asOf,
    maxSourceAgeDays,
  },
);
const reviewOptions = {
  asOf,
  maxAgeDays: maxSourceAgeDays,
};
const due = [
  ...findRewardCatalogReviewDue(BUILTIN_REWARD_CATALOG, reviewOptions),
  ...findRewardRelationshipCatalogReviewDue(BUILTIN_REWARD_RELATIONSHIP_PROGRAMS, reviewOptions),
];
const report = { issues: [...issues, ...relationshipIssues], due };
const errors = report.issues.filter((issue) => issue.severity === 'error');
const warnings = report.issues.filter((issue) => issue.severity === 'warning');
const releaseReady = errors.length === 0 && due.length === 0;

console.log(`Card catalog release review (${asOf})`);
console.log(
  `Summary: ${report.issues.length} catalog issues, ${report.due.length} reviews due, ` +
    `${errors.length} errors, ${warnings.length} warnings`,
);
for (const issue of report.issues) console.log(`${issue.severity.toUpperCase()}: ${issue.message}`);
for (const due of report.due)
  console.log(
    `DUE: ${due.displayName} (${due.versionId}) — ${due.reason}; ` +
      `last reviewed ${due.lastReviewedAt?.slice(0, 10) ?? 'never'}`,
  );

if (!releaseReady) process.exitCode = 1;
