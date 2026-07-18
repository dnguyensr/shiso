import { spawnSync } from 'node:child_process';

const pnpmCli = process.env.npm_execpath;
if (!pnpmCli) throw new Error('test-e2e.mjs must be run through pnpm');

function pnpm(args) {
  return spawnSync(process.execPath, [pnpmCli, ...args], {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
  }).status ?? 1;
}

let status = 0;
try {
  status = pnpm(['run', 'rebuild:electron']);
  if (status === 0) status = pnpm(['exec', 'electron-vite', 'build']);
  if (status === 0) status = pnpm(['exec', 'playwright', 'test']);
} finally {
  // Unit tests and the smoke script run under Node, so always put the native
  // dependency back even when build or E2E fails midway.
  const restoreStatus = pnpm(['run', 'rebuild:node']);
  if (status === 0 && restoreStatus !== 0) status = restoreStatus;
}

process.exitCode = status;
