import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

/**
 * electron-vite drives three builds from one config:
 *   - main    (Node backend + SQLite) -> out/main
 *   - preload (contextBridge)         -> out/preload
 *   - renderer (React + Vite)         -> out/renderer
 *
 * `externalizeDepsPlugin` keeps heavy/native deps (better-sqlite3, drizzle-orm)
 * as runtime requires rather than bundling them. We *exclude* @shiso/core so the
 * workspace source is bundled/transpiled into the main process.
 */
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@shiso/core'] })],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@shiso/core'] })],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: {
      alias: { '@renderer': resolve(__dirname, 'src/renderer/src') },
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/renderer/index.html') },
      },
    },
  },
});
