import { defineConfig } from 'vitest/config';

/**
 * Backend/integration tests for the desktop package. These run in plain Node
 * (not Electron), so better-sqlite3 loads its Node prebuilt binary and the full
 * main-process stack (DB + backend + @shiso/core) is exercised without a GUI.
 * The Electron end-to-end layer lives separately under e2e/ (Playwright).
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    exclude: ['node_modules', 'out', 'e2e/**'],
  },
});
