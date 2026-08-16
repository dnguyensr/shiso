import { test, expect, type Page } from '@playwright/test';
import { createAccount, goto, importCsv, launchApp, previewImport, type AppHandle } from './helpers.js';

/**
 * Re-importing the same institution export under a different filename.
 * Institutions hand the identical file out as `activity.csv`,
 * `activity (1).csv`, … so identity has to come from the contents. Covers the
 * happy path (a genuinely new file), the graceful-duplicate paths for both
 * transactions and positions snapshots, and the misfiled-account path that
 * per-account row dedup structurally cannot see.
 *
 * `chase-sample-redownload.csv` is a byte-identical copy of `chase-sample.csv`
 * — that is the whole point of it existing.
 */

let handle: AppHandle;
let win: Page;

test.beforeAll(async () => {
  handle = await launchApp();
  win = handle.win;
  await createAccount(win, { name: 'Primary Checking', adapterId: 'chase-credit' });
  await createAccount(win, { name: 'Other Checking', adapterId: 'chase-credit' });
  await createAccount(win, {
    name: 'Brokerage',
    type: 'investment',
    adapterId: 'schwab-brokerage',
  });
});

test.afterAll(async () => {
  await handle?.close();
});

test('a first import of a new file reports no prior match', async () => {
  await previewImport(win, { account: 'Primary Checking', file: 'chase-sample.csv' });
  await expect(win.getByText('7 new')).toBeVisible();
  await expect(win.getByTestId('import-file-match')).toHaveCount(0);

  await win.getByTestId('import-commit').click();
  await expect(win.getByText(/Imported 7 transaction/)).toBeVisible();
});

test('names the earlier import when the same file returns under a new name', async () => {
  await previewImport(win, {
    account: 'Primary Checking',
    file: 'chase-sample-redownload.csv',
  });

  const notice = win.getByTestId('import-file-match');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('already imported this exact file into this account');
  await expect(notice).toContainText('chase-sample.csv');

  // Row-level dedup still does the real work: nothing is importable.
  await expect(win.getByText('7 duplicate')).toBeVisible();
  await expect(win.getByTestId('import-commit')).toBeDisabled();
});

test('warns before the same file lands on the wrong account', async () => {
  await previewImport(win, {
    account: 'Other Checking',
    file: 'chase-sample-redownload.csv',
  });

  const notice = win.getByTestId('import-file-match');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('imported into a different account');
  await expect(notice).toContainText('Primary Checking');

  // Every row looks new here — dedup is per-account — so the warning is the
  // only thing standing between the user and a double-counted month.
  await expect(win.getByText('7 new')).toBeVisible();
  await expect(win.getByTestId('import-commit')).toBeEnabled();
});

test('keeps one snapshot when the same positions file is saved twice', async () => {
  const positions = {
    mode: 'positions',
    account: 'Brokerage',
    adapterId: 'schwab-positions',
    effectiveDate: '2024-03-31',
  } as const;

  await importCsv(win, { ...positions, file: 'schwab-positions-sample.csv' });
  await expect(win.getByText(/Saved a 2-holding positions snapshot/)).toBeVisible();

  await previewImport(win, { ...positions, file: 'schwab-positions-sample.csv' });
  await expect(win.getByTestId('import-file-match')).toContainText(
    'already imported this exact file into this account',
  );
  await win.getByTestId('import-commit').click();
  await expect(win.getByTestId('import-committed')).toContainText(
    'kept the existing snapshot instead of adding a duplicate',
  );

  // Exactly one snapshot, so a single Undo fully clears it rather than
  // uncovering an identical twin.
  const snapshots = await win.evaluate(() => window.shiso.listHoldingSnapshots());
  expect(snapshots.filter((row) => row.effectiveDate === '2024-03-31')).toHaveLength(1);
});

test('reports a header-only export as nothing to import', async () => {
  await previewImport(win, { account: 'Primary Checking', file: 'chase-empty-sample.csv' });
  await expect(win.getByText('0 new')).toBeVisible();
  await expect(win.getByTestId('import-commit')).toBeDisabled();
});

test('surfaces parse errors when a file is read with the wrong adapter', async () => {
  await previewImport(win, {
    account: 'Primary Checking',
    file: 'schwab-positions-sample.csv',
    adapterId: 'chase-credit',
  });
  // The columns don't line up, so nothing should quietly import as valid rows.
  await expect(win.getByTestId('import-commit')).toBeDisabled();
  await goto(win, 'import');
});
