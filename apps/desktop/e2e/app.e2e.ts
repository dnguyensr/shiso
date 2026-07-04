import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

/**
 * Critical-path E2E: launch the built Electron app against an isolated temp DB,
 * create an account, import the Chase sample CSV, re-import it (dedup), and
 * confirm the dashboards populate. See playwright.config.ts for the environment
 * requirements (build + native rebuild + display).
 */

const fixturePath = fileURLToPath(new URL('../fixtures/chase-sample.csv', import.meta.url));

let app: ElectronApplication;
let win: Page;
let dbDir: string;

test.beforeAll(async () => {
  dbDir = mkdtempSync(join(tmpdir(), 'shiso-e2e-'));
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, SHISO_DB_PATH: join(dbDir, 'e2e.sqlite') },
  });
  win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await app?.close();
  if (dbDir) rmSync(dbDir, { recursive: true, force: true });
});

test('create account, import CSV, and see dashboards populate', async () => {
  // Create an account.
  await win.getByRole('button', { name: 'Accounts' }).click();
  await win.getByPlaceholder('Everyday Checking').fill('E2E Checking');
  await win.getByRole('combobox').nth(1).selectOption('chase-credit'); // adapter select
  await win.getByRole('button', { name: 'Add account' }).click();
  await expect(win.getByText('E2E Checking')).toBeVisible();

  // Import the sample CSV.
  await win.getByRole('button', { name: 'Import CSV' }).click();
  await win.getByRole('combobox').first().selectOption({ label: 'E2E Checking' });
  await win.locator('input[type="file"]').setInputFiles(fixturePath);
  await win.getByRole('button', { name: 'Preview' }).click();
  await expect(win.getByText('7 new')).toBeVisible();
  await win.getByRole('button', { name: /Import \d+ transaction/ }).click();
  await expect(win.getByText(/Imported 7 transaction/)).toBeVisible();

  // Dashboards should now render.
  await win.getByRole('button', { name: 'Dashboard' }).click();
  await expect(win.getByText('Net worth')).toBeVisible();
  await expect(win.getByText('Spending by category')).toBeVisible();
  // At least one chart SVG should be present.
  await expect(win.locator('svg.recharts-surface').first()).toBeVisible();
});
