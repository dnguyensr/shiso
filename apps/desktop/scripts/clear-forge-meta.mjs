// Clears @electron/rebuild's skip marker for better-sqlite3.
//
// @electron/rebuild writes `build/Release/.forge-meta` to record that it already
// rebuilt a module for the Electron ABI, and skips on subsequent runs if the
// marker matches. But `rebuild:node` (`pnpm rebuild better-sqlite3`) swaps the
// actual `.node` back to the Node ABI *without* touching that marker — so the
// next `rebuild:electron` sees the stale marker, no-ops, and leaves the wrong
// (Node) binary in place. Removing the marker first forces a real rebuild.
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

try {
  const root = dirname(require.resolve('better-sqlite3/package.json'));
  const marker = join(root, 'build', 'Release', '.forge-meta');
  rmSync(marker, { force: true });
  console.log('cleared native rebuild marker:', marker);
} catch (err) {
  // Non-fatal: if it isn't there, the rebuild will run anyway.
  console.warn('could not clear native rebuild marker:', err instanceof Error ? err.message : err);
}
