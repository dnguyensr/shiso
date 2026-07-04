import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests that drive the real Electron app (create account -> import
 * CSV -> dashboard). These require the app to be BUILT (`pnpm build`) and the
 * better-sqlite3 native module rebuilt for Electron (`pnpm rebuild`), plus a
 * display. That means they run on a dev machine or in CI with a C++ toolchain +
 * xvfb — not in a headless/no-compiler sandbox. Unit/integration coverage
 * (Vitest) is the layer that runs everywhere.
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
