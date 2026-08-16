import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';

/**
 * Shared E2E plumbing. Every spec file drives the real Electron app, and each
 * one gets its *own* app instance and temp database via `launchApp` so specs
 * stay independent — a failure in one file can't cascade into the next, and a
 * single test can be run in isolation with `-g`.
 *
 * Prefer these helpers over inlining flows. The repeated account/import blocks
 * they replace had drifted apart (one used placeholders and combobox indexes,
 * another used testids for the identical form), which is exactly how a UI
 * tweak turns into a scatter of unrelated-looking failures.
 */

export interface AppHandle {
  app: ElectronApplication;
  win: Page;
  /** Directory holding this instance's SQLite file; removed by `close`. */
  dbDir: string;
  close: () => Promise<void>;
}

export const fixture = (name: string): string =>
  fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

/** Launch the built app against an isolated temp DB and dismiss first-run setup. */
export async function launchApp(): Promise<AppHandle> {
  const dbDir = mkdtempSync(join(tmpdir(), 'shiso-e2e-'));
  const launchEnv = { ...process.env };
  // IDEs and Node-based Electron tooling may set this for their own subprocesses.
  // A real Electron launch must not inherit it or Chromium flags are rejected as
  // unknown Node options before Playwright can connect.
  delete launchEnv.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    args: ['.'],
    env: {
      ...launchEnv,
      SHISO_DB_PATH: join(dbDir, 'e2e.sqlite'),
      SHISO_USER_DATA_PATH: join(dbDir, 'user-data'),
    },
  });
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  // A fresh profile opens the first-run setup wizard, which overlays the app.
  // Skip it ("show everything") so every module/tab stays visible for the flow.
  const skip = win.getByTestId('onboard-skip');
  if (await skip.isVisible().catch(() => false)) await skip.click();

  return {
    app,
    win,
    dbDir,
    close: async () => {
      await app.close().catch(() => undefined);
      rmSync(dbDir, { recursive: true, force: true });
    },
  };
}

export type ViewId =
  | 'dashboard'
  | 'transactions'
  | 'accounts'
  | 'import'
  | 'settings'
  | 'budgets'
  | 'goals'
  | 'bills'
  | 'categories'
  | 'tags'
  | 'rules'
  | 'review'
  | 'alerts'
  | 'reports'
  | 'recurring'
  | 'merchants'
  | 'investments'
  | 'adapters'
  | 'rewards';

export const goto = (win: Page, view: ViewId) => win.getByTestId(`nav-${view}`).click();

export interface AccountSpec {
  name: string;
  type?: 'checking' | 'savings' | 'credit_card' | 'investment' | 'cash' | 'loan';
  /** Adapter id to bind, e.g. 'chase-credit'. Omit to leave the default. */
  adapterId?: string;
  /** Starting balance in dollars, e.g. '1000.00'. */
  starting?: string;
  startingDate?: string;
}

/** Create an account from the Accounts view and wait for it to appear. */
export async function createAccount(win: Page, spec: AccountSpec): Promise<void> {
  await goto(win, 'accounts');
  await win.getByTestId('account-name').fill(spec.name);
  if (spec.type) await win.getByTestId('account-type').selectOption(spec.type);
  if (spec.adapterId) await win.getByTestId('account-adapter').selectOption(spec.adapterId);
  if (spec.starting) await win.getByTestId('account-starting').fill(spec.starting);
  if (spec.startingDate) await win.getByTestId('account-starting-date').fill(spec.startingDate);
  await win.getByTestId('account-submit').click();
  await expect(win.getByText(spec.name, { exact: true }).first()).toBeVisible();
}

export interface ImportSpec {
  /** Account name as shown in the import account picker. */
  account: string;
  /** Fixture filename under apps/desktop/fixtures. */
  file: string;
  adapterId?: string;
  /** 'positions' switches to the snapshot tab first. */
  mode?: 'transactions' | 'positions';
  /** Statement date, positions mode only. */
  effectiveDate?: string;
}

/**
 * Fill the import form and click Preview, leaving the result on screen.
 *
 * The mode tab is always set, never assumed: the wizard keeps whichever tab was
 * last used, and the account picker lists only investment accounts in positions
 * mode — so inheriting a stale tab makes the account selection silently hang.
 */
export async function previewImport(win: Page, spec: ImportSpec): Promise<void> {
  await goto(win, 'import');
  // By testid, not button name: the nav rail also has a 'Transactions' button.
  await win.getByTestId(`import-mode-${spec.mode ?? 'transactions'}`).click();
  await win.getByTestId('import-account').selectOption({ label: spec.account });
  if (spec.adapterId) await win.getByTestId('import-adapter').selectOption(spec.adapterId);
  if (spec.effectiveDate) await win.locator('input[type="date"]').fill(spec.effectiveDate);
  await win.getByTestId('import-file').setInputFiles(fixture(spec.file));
  await win.getByTestId('import-preview').click();
}

/** Preview, then commit, then assert the confirmation banner appeared. */
export async function importCsv(win: Page, spec: ImportSpec): Promise<void> {
  await previewImport(win, spec);
  await win.getByTestId('import-commit').click();
  await expect(win.getByTestId('import-committed')).toBeVisible();
}

export interface TxnSpec {
  account: string;
  date: string;
  /** Dollars, negative for spending, e.g. '-100.00'. */
  amount: string;
  description: string;
}

/** Hand-enter a transaction from the Transactions view. */
export async function addTransaction(win: Page, spec: TxnSpec): Promise<void> {
  await goto(win, 'transactions');
  await win.getByTestId('txn-add').click();
  await win.getByTestId('txn-form-account').selectOption({ label: spec.account });
  await win.getByTestId('txn-form-date').fill(spec.date);
  await win.getByTestId('txn-form-amount').fill(spec.amount);
  await win.getByTestId('txn-form-description').fill(spec.description);
  await win.getByTestId('txn-form-submit').click();
  await expect(win.getByTestId('txn-modal')).not.toBeVisible();
}

/**
 * Rewards has two independent radio axes — the spend source and the run goal —
 * and both persist for the life of the page. A test that assumes the default
 * silently inherits whatever the previous one selected, so tests that depend on
 * either must set it rather than hope. Selecting by the radio's own label text
 * keeps this readable; the controls carry no testids.
 */
export const setSpendSource = (win: Page, source: 'Historical ledger' | 'Prospective scenario') =>
  win.locator('label').filter({ hasText: source }).first().locator('input[type="radio"]').check();

export const setRunGoal = (
  win: Page,
  goal: 'Optimize current mapped cards' | 'Compare another catalog card' | 'Optimize an acquisition offer',
) => win.locator('label').filter({ hasText: goal }).first().locator('input[type="radio"]').check();

/**
 * The input inside the `<label>` whose text contains `label`. Several Rewards
 * controls have no testid and no accessible association, so this replaces the
 * five-line locator chains that were repeated across those specs.
 */
export const labeled = (win: Page, label: string, control: 'input' | 'select' = 'input') =>
  win.locator('label').filter({ hasText: label }).first().locator(control);
