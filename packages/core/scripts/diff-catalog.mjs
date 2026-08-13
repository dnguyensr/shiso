import {
  BUILTIN_REWARD_CATALOG,
  BUILTIN_REWARD_RELATIONSHIP_PROGRAMS,
  diffRewardProductVersions,
  diffRewardRelationshipProgramVersions,
} from '../dist/index.js';

const [selector, beforeId, afterId] = process.argv.slice(2);
if (!selector) {
  console.error(
    'Usage: pnpm catalog:diff <product-or-relationship-id-or-slug> [before-version-id] [after-version-id]',
  );
  process.exitCode = 1;
} else {
  const product = BUILTIN_REWARD_CATALOG.find(
    (item) => item.id === selector || item.slug === selector,
  );
  const relationship = BUILTIN_REWARD_RELATIONSHIP_PROGRAMS.find(
    (item) => item.id === selector || item.slug === selector,
  );
  const entry = product ?? relationship;
  if (!entry) {
    console.error(`Unknown reward product or relationship program: ${selector}`);
    process.exitCode = 1;
  } else {
    const before = beforeId
      ? entry.versions.find((version) => version.id === beforeId)
      : entry.versions[0];
    const after = afterId
      ? entry.versions.find((version) => version.id === afterId)
      : entry.versions.at(-1);
    if (!before || !after) {
      console.error(`Could not resolve versions for ${entry.id}`);
      process.exitCode = 1;
    } else {
      const changes = product
        ? diffRewardProductVersions(before, after)
        : diffRewardRelationshipProgramVersions(before, after);
      console.log(`${entry.issuer} - ${entry.slug}`);
      console.log(`${before.id} -> ${after.id}`);
      if (changes.length === 0) console.log('No semantic changes.');
      else console.table(changes);
    }
  }
}
