import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

/**
 * Critical-path E2E: launch the built Electron app against an isolated temp DB,
 * create an account, import the Chase sample CSV, re-import it (dedup), and
 * confirm the dashboards populate. See playwright.config.ts for the environment
 * requirements (build + native rebuild + display).
 */

const fixturePath = fileURLToPath(new URL('../fixtures/chase-sample.csv', import.meta.url));
const brokerageFixture = fileURLToPath(
  new URL('../fixtures/schwab-brokerage-sample.csv', import.meta.url),
);
const positionsFixture = fileURLToPath(
  new URL('../fixtures/schwab-positions-sample.csv', import.meta.url),
);
const validationFixture = fileURLToPath(
  new URL('../fixtures/schwab-brokerage-validation-sample.csv', import.meta.url),
);

let app: ElectronApplication;
let win: Page;
let dbDir: string;

test.beforeAll(async () => {
  dbDir = mkdtempSync(join(tmpdir(), 'shiso-e2e-'));
  const launchEnv = { ...process.env };
  // IDEs and Node-based Electron tooling may set this for their own subprocesses.
  // A real Electron launch must not inherit it or Chromium flags are rejected as
  // unknown Node options before Playwright can connect.
  delete launchEnv.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    args: ['.'],
    env: {
      ...launchEnv,
      SHISO_DB_PATH: join(dbDir, 'e2e.sqlite'),
      SHISO_USER_DATA_PATH: join(dbDir, 'user-data'),
    },
  });
  win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  // A fresh profile opens the first-run setup wizard, which overlays the app.
  // Skip it ("show everything") so every module/tab stays visible for the flow.
  const skip = win.getByTestId('onboard-skip');
  if (await skip.isVisible().catch(() => false)) await skip.click();
});

test.afterAll(async () => {
  await app?.close();
  if (dbDir) rmSync(dbDir, { recursive: true, force: true });
});

test('runs the preload in a sandbox with renderer navigation guards', async () => {
  const security = await app.evaluate(({ BrowserWindow }) => {
    const webContents = BrowserWindow.getAllWindows()[0]?.webContents;
    const inspectable = webContents as typeof webContents & {
      getLastWebPreferences: () => { sandbox?: boolean };
    };
    return {
      preferences: inspectable?.getLastWebPreferences(),
      navigationGuards: webContents?.listenerCount('will-navigate'),
      redirectGuards: webContents?.listenerCount('will-redirect'),
    };
  });
  const preferences = security.preferences;
  expect(preferences?.sandbox).toBe(true);
  expect(security.navigationGuards).toBeGreaterThan(0);
  expect(security.redirectGuards).toBeGreaterThan(0);
  expect(await win.evaluate(() => typeof window.shiso.listAccounts)).toBe('function');
});

test('create account, import CSV, and see dashboards populate', async () => {
  // Create an account.
  await win.getByRole('button', { name: 'Accounts' }).click();
  await win.getByPlaceholder('Everyday Checking').fill('E2E Checking');
  await win.getByRole('combobox').nth(1).selectOption('chase-credit'); // adapter select
  await win.getByTestId('account-starting').fill('1000.00');
  await win.getByTestId('account-starting-date').fill('2024-01-15');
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
  await expect(win.getByRole('heading', { name: 'Net worth over time' })).toBeVisible();
  await expect(win.getByText('Spending by category')).toBeVisible();
  // At least one chart SVG should be present.
  await expect(win.locator('svg.recharts-surface').first()).toBeVisible();
});

test('maps a credit card and exposes the accessible baseline optimizer workflow', async () => {
  await win.getByTestId('nav-accounts').click();
  await win.getByTestId('account-name').fill('E2E Cash Card');
  await win.getByTestId('account-type').selectOption('credit_card');
  await win.getByTestId('account-submit').click();
  await expect(win.getByText('E2E Cash Card')).toBeVisible();

  await win.getByTestId('nav-rewards').click();
  await expect(win.getByRole('heading', { name: 'Card optimizer' })).toBeVisible();
  await expect(win.getByText('Run a baseline optimizer')).toBeVisible();
  await expect(win.getByText('Add a custom or legacy card')).toBeVisible();
  await expect(win.getByRole('button', { name: 'Preview spending' })).toBeVisible();
  await expect(win.getByRole('button', { name: 'Run optimizer' })).toBeVisible();

  const product = win.getByLabel('Reward product for E2E Cash Card');
  await product.selectOption('wells-fargo-active-cash');
  await win.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(product).toHaveValue('wells-fargo-active-cash');
});

test('marks conditional headline rates with a keyboard-reachable footnote', async () => {
  await win.getByTestId('nav-rewards').click();
  await win.getByLabel('Compare another catalog card').check();

  // Fidelity's 2% depends on a redemption path, so it carries the marker while
  // the unconditional Active Cash 2% does not.
  const fidelityNote = win.getByTestId('product-requirements-fidelity-rewards-visa-signature');
  await expect(fidelityNote).toBeVisible();
  await expect(fidelityNote).toHaveAccessibleName(/additional requirements/i);
  await expect(win.getByTestId('product-requirements-wells-fargo-active-cash')).toHaveCount(0);

  await fidelityNote.focus();
  await expect(win.getByText('Eligible Fidelity account open for reward deposits')).toBeVisible();
});

test('exposes reward-readiness explanations and local threshold controls', async () => {
  await win.getByTestId('nav-rewards').click();
  await expect(win.getByRole('heading', { name: 'Reward-readiness inputs' })).toBeVisible();
  await expect(win.getByText(/same local evaluator state as reward runs/i)).toBeVisible();

  await win.getByTestId('nav-settings').click();
  await expect(win.getByRole('heading', { name: 'Reward-readiness alerts' })).toBeVisible();
  await expect(win.getByLabel('Reward election alert lead days')).toHaveValue('14');
  await expect(win.getByLabel('Reward cap near threshold percent')).toHaveValue('90');
  await win.getByTestId('save-reward-alert-preferences').click();
});

test('builds a separate prospective reward-spend scenario', async () => {
  await win.getByTestId('nav-rewards').click();
  await win.getByText('Prospective scenario', { exact: true }).click();
  await expect(win.getByTestId('prospective-planning')).toBeVisible();
  await expect(
    win.getByText(/historical ledger rows are not mixed into this scenario/i),
  ).toBeVisible();
  await win.getByTestId('build-prospective-projection').click();
  await expect(win.getByText(/Projection: .* dated items/)).toBeVisible();
});

test('imports and reconciles a local issuer reward statement without rewriting catalog state', async () => {
  await win.getByTestId('nav-rewards').click();
  const accountId = await win.evaluate(async () => {
    const account = (await window.shiso.listAccounts()).find((row) => row.name === 'E2E Cash Card');
    if (!account) throw new Error('E2E Cash Card was not created');
    return account.id;
  });
  const statement = {
    importKey: 'e2e:issuer:e2e-cash-card:2026-01',
    issuer: 'E2E Issuer',
    accountId,
    productId: 'wells-fargo-active-cash',
    rawRows: [{ kind: 'earned', source: 'statement' }],
    periods: [
      {
        issuer: 'E2E Issuer',
        accountId,
        productId: 'wells-fargo-active-cash',
        periodKey: '2026-01',
        periodFrom: '2026-01-01',
        periodTo: '2026-01-31',
        statementDate: '2026-01-31',
        currency: 'USD',
        status: 'complete',
      },
    ],
    lines: [
      {
        lineId: 'e2e-earned-1',
        periodKey: '2026-01',
        postedDate: '2026-01-12',
        kind: 'earned',
        rewardCurrencyId: 'cash-usd',
        units: { numerator: 80, denominator: 1 },
        valueMinor: 80,
        sourceRowHash: 'e2e-statement-row-1',
        mappingStatus: 'mapped',
        raw: { kind: 'earned', source: 'statement' },
      },
    ],
  };
  await win.getByLabel('Normalized reward statement JSON').fill(JSON.stringify(statement));
  await win.getByTestId('import-reward-statement').click();
  await expect(win.getByText(/e2e:issuer:e2e-cash-card:2026-01/)).toBeVisible();
  await win.getByLabel('Statement period for reconciliation').selectOption({ index: 1 });
  await win.getByLabel('Estimated reward units JSON').fill('{"numerator":80,"denominator":1}');
  await win.getByTestId('reconcile-reward-statement').click();
  await expect(win.getByText('matched', { exact: true })).toBeVisible();
});

test('configures source-backed relationship evidence with visible privacy boundaries', async () => {
  await win.getByTestId('nav-rewards').click();
  await expect(win.getByText('Relationship and account-specific rewards')).toBeVisible();
  await expect(
    win.getByText(/Relationship balances and offer details stay on this device/),
  ).toBeVisible();
  await expect(
    win.getByText(/not a recommendation to move money or increase assets/),
  ).toBeVisible();

  await win.getByLabel('Relationship program').selectOption('bank-of-america-bofa-rewards');
  await win.getByLabel('Evidence method').selectOption('manual_balance');
  await win.getByLabel('Qualifying balance ($)').fill('30000.00');
  await win.getByLabel('Measurement date').fill('2026-08-13');
  await win.getByRole('button', { name: 'Save relationship evidence' }).click();

  const profile = win.getByLabel('Relationship profile for optimizer run');
  await expect(profile.locator('option')).toHaveCount(2);
  await profile.selectOption({ index: 1 });
  await win.getByText('Maintain this relationship in the comparison scenario').click();
  await expect(win.getByText(/User-supplied provenance remains visible in results/)).toBeVisible();
});

test('adds a capped custom legacy card from the optimizer UI', async () => {
  await win.getByTestId('nav-rewards').click();
  await win.getByPlaceholder('Legacy Bank').fill('E2E Legacy Bank');
  await win.getByPlaceholder('Legacy Cash Card').fill('E2E Legacy Cash Card');
  await win
    .locator('label')
    .filter({ hasText: 'Catch-all rate (%)' })
    .first()
    .locator('input')
    .fill('3');
  await win
    .locator('label')
    .filter({ hasText: 'Annual fee ($)' })
    .first()
    .locator('input')
    .fill('49');
  await win
    .locator('label')
    .filter({ hasText: 'Cap spend ($, optional)' })
    .first()
    .locator('input')
    .fill('50');
  await win
    .locator('label')
    .filter({ hasText: 'Cap period' })
    .first()
    .locator('select')
    .selectOption('calendar_month');
  await win.getByRole('button', { name: 'Add custom card' }).click();
  await expect(win.getByText('Add a future terms version')).toBeVisible();
  await expect(win.getByLabel(/Custom card/)).toHaveValue(/custom-/);
});

test('creates and removes a reward-category mapping override', async () => {
  await win.getByTestId('nav-rewards').click();
  await expect(win.getByText('Reward-category mapping overrides')).toBeVisible();
  await win.getByLabel('Reward category override match value').fill('Amazon grocery delivery');
  await win.getByLabel('Reward category override category').selectOption('groceries');
  await win.getByRole('button', { name: 'Save override' }).click();
  await expect(win.getByText('amazon grocery delivery')).toBeVisible();
  await expect(win.getByRole('cell', { name: 'Groceries', exact: true })).toBeVisible();
  await win.getByRole('button', { name: 'Delete' }).click();
  await expect(win.getByText('No overrides yet.')).toBeVisible();
});

test('creates and removes an effective-dated category election', async () => {
  await win.getByTestId('nav-rewards').click();
  await win.getByLabel('Category election key').fill('e2e-quarterly-bonus');
  await win.getByLabel('Category election effective from').fill('2026-01-01');
  await win.getByLabel('Category election effective to').fill('2026-03-31');
  await win.getByLabel('Category election max selections').fill('2');
  await win
    .getByLabel('Category election selected categories')
    .selectOption(['groceries', 'dining']);
  await win.getByRole('button', { name: 'Save election' }).click();
  const electionRow = win.getByRole('row').filter({ hasText: 'e2e-quarterly-bonus' });
  await expect(electionRow).toContainText('Groceries, Dining');
  await electionRow.getByRole('button', { name: 'Delete' }).click();
  await expect(win.getByText('No elections saved.')).toBeVisible();
});

test('previews spend, compares another card, and reruns a saved analysis', async () => {
  await win.getByTestId('nav-transactions').click();
  await win.getByTestId('txn-add').click();
  await win.getByTestId('txn-form-account').selectOption({ label: 'E2E Cash Card' });
  await win.getByTestId('txn-form-date').fill('2026-08-09');
  await win.getByTestId('txn-form-amount').fill('-100.00');
  await win.getByTestId('txn-form-description').fill('E2E optimizer purchase');
  await win.getByTestId('txn-form-submit').click();
  await expect(win.getByText('E2E optimizer purchase')).toBeVisible();

  await win.getByTestId('nav-rewards').click();
  await win.getByText('Compare another catalog card', { exact: true }).click();
  await expect(win.getByText('Prerequisites')).toBeVisible();
  await win
    .locator('label')
    .filter({ hasText: 'Chase Freedom Unlimited' })
    .getByRole('checkbox')
    .uncheck();
  await win
    .locator('label')
    .filter({ hasText: 'Wells Fargo Active Cash' })
    .getByRole('checkbox')
    .uncheck();
  await win.getByRole('button', { name: 'Preview spending' }).click();
  const eligibleMetric = win.getByText('Eligible spend').locator('..');
  await expect(eligibleMetric).toContainText('$100.00');

  await win.getByRole('button', { name: 'Run optimizer' }).click();
  await expect(win.getByText(/Candidate .* vs current baseline/)).toBeVisible();
  await expect(win.getByText(/Some results are provisional:/)).toBeVisible();
  const firstRerun = win.getByTestId(/reward-rerun-/).first();
  await expect(firstRerun).toBeVisible();
  await firstRerun.click();
  await expect(win.getByText(/Terms versions applied:/)).toBeVisible();
  await expect(win.getByTestId(/reward-rerun-/)).toHaveCount(2);
});

test('captures foreign-spend evidence and local FX assumptions in the Rewards workflow', async () => {
  await win.getByTestId('nav-rewards').click();
  await win.getByText('Optimize current mapped cards', { exact: true }).click();
  await win.getByRole('button', { name: 'Preview spending' }).click();

  await win.getByLabel('Foreign transaction evidence').selectOption({ index: 1 });
  await win.getByLabel('Original amount').fill('100.00');
  await win.getByLabel('Original currency').fill('EUR');
  await win.getByRole('button', { name: 'Save transaction evidence' }).click();
  await expect(win.getByText(/Transaction .*: foreign/)).toBeVisible();

  await win.getByLabel('Source currency').fill('EUR');
  await win.getByLabel('Target currency').fill('USD');
  await win.getByLabel('Rate numerator').fill('1');
  await win.getByLabel('Rate denominator').fill('1');
  await win.getByRole('button', { name: 'Save FX assumption' }).click();
  await expect(win.getByText(/EUR → USD: 1/)).toBeVisible();

  await win.getByRole('button', { name: 'Run optimizer' }).click();
  await expect(win.getByTestId('reward-foreign-summary')).toContainText(
    'Foreign-spend evidence and conversion',
  );
});

test('editing an imported row preserves its original CSV dedup identity', async () => {
  await win.getByTestId('nav-transactions').click();
  await win.getByTestId('txn-search').fill('SHELL OIL 555');
  const shellRow = win.getByRole('row').filter({ hasText: 'SHELL OIL 555' });
  await shellRow.getByRole('button', { name: 'edit' }).click();
  await win.getByTestId('txn-form-date').fill('2024-01-11');
  await win.getByTestId('txn-form-amount').fill('-50.00');
  await win.getByTestId('txn-form-description').fill('CORRECTED SHELL OIL');
  await win.getByTestId('txn-form-submit').click();
  await expect(win.getByTestId('txn-modal')).not.toBeVisible();
  await win.getByTestId('txn-search').fill('CORRECTED SHELL OIL');
  await expect(win.getByText('CORRECTED SHELL OIL')).toBeVisible();

  await win.getByRole('button', { name: 'Import CSV' }).click();
  await win.getByTestId('import-account').selectOption({ label: 'E2E Checking' });
  await win.locator('input[type="file"]').setInputFiles(fixturePath);
  await win.getByRole('button', { name: 'Preview' }).click();
  await expect(win.getByText('7 duplicate')).toBeVisible();
  await expect(win.getByTestId('import-commit')).toBeDisabled();
});

test('import a brokerage CSV and see holdings + realized gains in Investments', async () => {
  // Create an investment account bound to the Schwab brokerage adapter.
  await win.getByRole('button', { name: 'Accounts' }).click();
  await win.getByTestId('account-name').fill('E2E Brokerage');
  await win.getByTestId('account-type').selectOption('investment');
  await win.getByRole('combobox').nth(1).selectOption('schwab-brokerage'); // adapter select
  await win.getByTestId('account-submit').click();
  await expect(win.getByText('E2E Brokerage')).toBeVisible();

  // Import the Schwab brokerage sample (4 rows: buy, sell, dividend, reinvest).
  await win.getByRole('button', { name: 'Import CSV' }).click();
  await win.getByRole('combobox').first().selectOption({ label: 'E2E Brokerage' });
  await win.getByTestId('import-adapter').selectOption('schwab-brokerage');
  await win.locator('input[type="file"]').setInputFiles(brokerageFixture);
  await win.getByRole('button', { name: 'Preview' }).click();
  await expect(win.getByText('4 new')).toBeVisible();
  await win.getByRole('button', { name: /Import \d+ transaction/ }).click();
  await expect(win.getByText(/Imported 4 transaction/)).toBeVisible();

  // Investments view should surface the open holding and the realized sale.
  await win.getByRole('button', { name: 'Investments' }).click();
  await expect(win.getByTestId('holding-row-XYZ')).toBeVisible();
  await expect(win.getByTestId('holding-row-ABC')).toBeVisible();
  await expect(win.getByTestId('realized-row-XYZ')).toBeVisible();
});

test('dated net worth retains prior history across date and account filters', async () => {
  await win.getByTestId('nav-dashboard').click();
  await win
    .getByTestId('account-filter')
    .getByRole('button', { name: 'E2E Checking', exact: true })
    .click();
  await win.getByTestId('date-preset').selectOption('custom');
  await win.getByTestId('date-from').fill('2024-02-01');
  await win.getByTestId('date-to').fill('2024-02-29');

  await expect(win.getByTestId('stat-income')).toContainText('$3,200.00');
  await expect(win.getByTestId('stat-spending')).toContainText('$73.40');
  await expect(win.getByTestId('stat-net')).toContainText('$3,126.60');
  // The Jan 15 seed is a closing balance; Jan 28 activity is carried into the
  // February-only display range, while earlier January imports remain excluded.
  await expect(win.getByTestId('stat-networth')).toContainText('$2,626.60');

  await win.getByTestId('reset-filter').click();
});

test('blocks invalid lot rows and keeps unsupported brokerage actions visible', async () => {
  await win.getByRole('button', { name: 'Import CSV' }).click();
  await win.getByTestId('import-account').selectOption({ label: 'E2E Brokerage' });
  await win.getByTestId('import-adapter').selectOption('schwab-brokerage');
  await win.locator('input[type="file"]').setInputFiles(validationFixture);
  await win.getByRole('button', { name: 'Preview' }).click();

  await expect(win.getByText('1 error(s)')).toBeVisible();
  await expect(win.getByText('2 warning(s)')).toBeVisible();
  await expect(win.getByText(/Invalid sell action/i)).toBeVisible();
  await expect(win.getByText(/Unknown brokerage action/i)).toBeVisible();
  await expect(win.getByText(/Stock split imported/i)).toBeVisible();

  await win.getByRole('button', { name: /Import 3 transaction/ }).click();
  await expect(win.getByText(/Imported 3 transaction.*1 row.*2 warning/i)).toBeVisible();
});

test('import and undo a positions snapshot with visible valuation provenance', async () => {
  await win.getByRole('button', { name: 'Import CSV' }).click();
  await win.getByRole('button', { name: 'Positions snapshot' }).click();
  await win.getByTestId('import-account').selectOption({ label: 'E2E Brokerage' });
  await win.getByTestId('import-adapter').selectOption('schwab-positions');
  await win.locator('input[type="date"]').fill('2024-03-31');
  await win.locator('input[type="file"]').setInputFiles(positionsFixture);
  await win.getByRole('button', { name: 'Preview' }).click();
  await expect(win.getByText('2 holdings')).toBeVisible();
  await expect(win.getByText('Complete account value')).toBeVisible();
  await expect(win.getByText(/Account total/)).toContainText('$1,293.84');
  await win.getByRole('button', { name: /Save 2-holding snapshot/ }).click();
  await expect(win.getByText(/Saved a 2-holding positions snapshot/)).toBeVisible();

  await win.getByRole('button', { name: 'Investments' }).click();
  await win.getByTestId('inv-account-select').selectOption({ label: 'E2E Brokerage' });
  await expect(win.getByText('Brokerage total')).toBeVisible();
  await expect(win.getByText(/snapshot · 2024-03-31/i).first()).toBeVisible();

  win.once('dialog', (dialog) => dialog.accept());
  await win.getByRole('button', { name: 'Undo' }).click();
  await expect(win.getByText(/no positions snapshot/i)).toBeVisible();
});

test('exports, mutates, and restores a portable backup through Settings', async () => {
  const backupPath = join(dbDir, 'portable-e2e-backup.json');
  await app.evaluate(({ dialog }, filePath) => {
    Object.defineProperty(dialog, 'showSaveDialog', {
      configurable: true,
      value: async () => ({ canceled: false, filePath }),
    });
  }, backupPath);

  await win.getByTestId('nav-settings').click();
  await win.getByTestId('data-export').click();
  await expect(win.getByTestId('data-status')).toContainText('Backup saved');

  const bundle = JSON.parse(readFileSync(backupPath, 'utf8')) as Record<string, unknown>;
  expect(bundle.version).toBe(17);
  expect(bundle.accounts).toBeInstanceOf(Array);
  expect(bundle).not.toHaveProperty('settings');

  await win.getByTestId('nav-accounts').click();
  await win.getByTestId('account-name').fill('Temporary after backup');
  await win.getByTestId('account-submit').click();
  await expect(win.getByText('Temporary after backup')).toBeVisible();

  await app.evaluate(({ dialog }, filePath) => {
    Object.defineProperty(dialog, 'showOpenDialog', {
      configurable: true,
      value: async () => ({ canceled: false, filePaths: [filePath] }),
    });
  }, backupPath);
  await win.getByTestId('nav-settings').click();
  win.once('dialog', (dialog) => dialog.accept());
  await win.getByTestId('data-import').click();
  await expect(win.getByTestId('data-status')).toContainText('Restored from');

  await win.getByTestId('nav-accounts').click();
  await expect(win.getByText('Temporary after backup')).toHaveCount(0);
  await expect(win.getByText('E2E Checking')).toBeVisible();
  await expect(win.getByText('E2E Brokerage')).toBeVisible();
});
