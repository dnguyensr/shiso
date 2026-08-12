import {
  BUILTIN_REWARD_CATALOG,
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  validateRewardCatalog,
  validateRewardRelationshipCatalog,
} from '../dist/index.js';

const asOf = process.env.CATALOG_AS_OF ?? new Date().toISOString().slice(0, 10);
const configuredMaxAge = Number(process.env.CATALOG_MAX_SOURCE_AGE_DAYS ?? 365);
const maxSourceAgeDays =
  Number.isInteger(configuredMaxAge) && configuredMaxAge >= 0 ? configuredMaxAge : 365;

const productIssues = validateRewardCatalog(BUILTIN_REWARD_CATALOG, {
  asOf,
  maxSourceAgeDays,
});
const relationshipIssues = validateRewardRelationshipCatalog(
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  BUILTIN_REWARD_CATALOG,
  { asOf, maxSourceAgeDays },
);
const issues = [...productIssues, ...relationshipIssues];
const versions = BUILTIN_REWARD_CATALOG.flatMap((product) =>
  product.versions.map((version) => ({
    product: `${product.issuer} · ${version.displayName}`,
    version: version.id,
    effective: `${version.effectiveFrom} → ${version.effectiveTo ?? 'open'}`,
    quality: version.dataQuality ?? 'unspecified',
    reviewed:
      version.sources
        ?.map((source) => source.reviewedAt.slice(0, 10))
        .sort()
        .at(-1) ?? 'none',
    sources: version.sources?.length ?? 0,
  })),
);
const relationshipVersions = BUILTIN_REWARD_RELATIONSHIP_PROGRAMS.flatMap((program) =>
  program.versions.map((version) => ({
    product: `${program.issuer} Â· ${version.displayName} (relationship)`,
    version: version.id,
    effective: `${version.effectiveFrom} â†’ ${version.effectiveTo ?? 'open'}`,
    quality: version.dataQuality ?? 'unspecified',
    reviewed:
      version.sources
        ?.map((source) => source.reviewedAt.slice(0, 10))
        .sort()
        .at(-1) ?? 'none',
    sources: version.sources?.length ?? 0,
  })),
);

console.log(`Reward catalog review (${asOf}; source max age ${maxSourceAgeDays} days)`);
console.table([...versions, ...relationshipVersions]);

const errors = issues.filter((item) => item.severity === 'error');
const warnings = issues.filter((item) => item.severity === 'warning');
for (const item of issues) console.log(`${item.severity.toUpperCase()}: ${item.message}`);
console.log(
  `Summary: ${versions.length} product versions, ${relationshipVersions.length} relationship versions, ` +
    `${errors.length} errors, ${warnings.length} warnings`,
);

if (errors.length > 0) process.exitCode = 1;
