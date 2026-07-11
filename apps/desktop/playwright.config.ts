import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests that drive the real Electron app (create account -> import
 * CSV -> dashboard). These require the app to be BUILT (`pnpm build`) and the
 * better-sqlite3 native module rebuilt for Electron's ABI
 * (`pnpm --filter @shiso/desktop run rebuild:electron`), plus a display. The
 * rebuild fetches a prebuilt binary (no compiler needed); switch back with
 * `run rebuild:node` before running Vitest/smoke, which need the Node ABI.
 * Unit/integration coverage (Vitest) is the layer that runs everywhere.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
});
