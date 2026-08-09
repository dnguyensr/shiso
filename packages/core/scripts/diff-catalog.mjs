import { BUILTIN_REWARD_CATALOG, diffRewardProductVersions } from '../dist/index.js';

const [productSelector, beforeId, afterId] = process.argv.slice(2);
if (!productSelector) {
  console.error(
    'Usage: pnpm catalog:diff <product-id-or-slug> [before-version-id] [after-version-id]',
  );
  process.exitCode = 1;
} else {
  const product = BUILTIN_REWARD_CATALOG.find(
    (item) => item.id === productSelector || item.slug === productSelector,
  );
  if (!product) {
    console.error(`Unknown reward product: ${productSelector}`);
    process.exitCode = 1;
  } else {
    const before = beforeId
      ? product.versions.find((version) => version.id === beforeId)
      : product.versions[0];
    const after = afterId
      ? product.versions.find((version) => version.id === afterId)
      : product.versions.at(-1);
    if (!before || !after) {
      console.error(`Could not resolve versions for ${product.id}`);
      process.exitCode = 1;
    } else {
      const changes = diffRewardProductVersions(before, after);
      console.log(`${product.issuer} · ${product.slug}`);
      console.log(`${before.id} → ${after.id}`);
      if (changes.length === 0) console.log('No semantic changes.');
      else console.table(changes);
    }
  }
}
