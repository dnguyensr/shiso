import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import {
  addTransaction,
  createAccount,
  goto,
  labeled,
  launchApp,
  previewImport,
  setRunGoal,
  setSpendSource,
  type AppHandle,
} from './helpers.js';

/**
 * Critical-path E2E: launch the built Electron app against an isolated temp DB,
 * create an account, import the Chase sample CSV, re-import it (dedup), and
 * confirm the dashboards populate. See playwright.config.ts for the environment
 * requirements (build + native rebuild + display).
 *
 * The tests in this file intentionally share one app and build on each other's
 * data — it is a single long user journey. Independent flows belong in their
 * own spec file so they get a clean database (see helpers.launchApp).
 */

let handle: AppHandle;
let app: ElectronApplication;
let win: Page;
let dbDir: string;

test.beforeAll(async () => {
  handle = await launchApp();
  ({ app, win, dbDir } = handle);
});

test.afterAll(async () => {
  await handle?.close();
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
  await createAccount(win, {
    name: 'E2E Checking',
    adapterId: 'chase-credit',
    starting: '1000.00',
    startingDate: '2024-01-15',
  });

  await previewImport(win, { account: 'E2E Checking', file: 'chase-sample.csv' });
  await expect(win.getByText('7 new')).toBeVisible();
  await win.getByTestId('import-commit').click();
  await expect(win.getByText(/Imported 7 transaction/)).toBeVisible();

  // Dashboards should now render.
  await goto(win, 'dashboard');
  await expect(win.getByRole('heading', { name: 'Net worth over time' })).toBeVisible();
  await expect(win.getByText('Spending by category')).toBeVisible();
  // At least one chart SVG should be present.
  await expect(win.locator('svg.recharts-surface').first()).toBeVisible();
});

test('maps a credit card and exposes the accessible baseline optimizer workflow', async () => {
  await createAccount(win, { name: 'E2E Cash Card', type: 'credit_card' });

  await goto(win, 'rewards');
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
  await goto(win, 'rewards');
  await setRunGoal(win, 'Compare another catalog card');

  // Fidelity's 2% depends on a redemption path, so it carries the marker while
  // the unconditional Active Cash 2% does not.
  const fidelityNote = win.getByTestId('product-requirements-fidelity-rewards-visa-signature');
  await expect(fidelityNote).toBeVisible();
  await expect(fidelityNote).toHaveAccessibleName(/additional requirements/i);
  await expect(win.getByTestId('product-requirements-wells-fargo-active-cash')).toHaveCount(0);

  await fidelityNote.focus();
  // The same label also appears in the Prerequisites section, so scope the
  // assertion to the tooltip's own list item rather than matching page-wide.
  await expect(
    win
      .getByRole('listitem')
      .filter({ hasText: 'Eligible Fidelity account open for reward deposits' }),
  ).toBeVisible();
});

test('exposes reward-readiness explanations and local threshold controls', async () => {
  await goto(win, 'rewards');
  await expect(win.getByRole('heading', { name: 'Reward-readiness inputs' })).toBeVisible();
  await expect(win.getByText(/same local evaluator state as reward runs/i)).toBeVisible();

  await goto(win, 'settings');
  await expect(win.getByRole('heading', { name: 'Reward-readiness alerts' })).toBeVisible();
  await expect(win.getByLabel('Reward election alert lead days')).toHaveValue('14');
  await expect(win.getByLabel('Reward cap near threshold percent')).toHaveValue('90');
  await win.getByTestId('save-reward-alert-preferences').click();
});

test('builds a separate prospective reward-spend scenario', async () => {
  await goto(win, 'rewards');
  await setSpendSource(win, 'Prospective scenario');
  await expect(win.getByTestId('prospective-planning')).toBeVisible();
  await expect(
    win.getByText(/historical ledger rows are not mixed into this scenario/i),
  ).toBeVisible();
  await win.getByTestId('build-prospective-projection').click();
  await expect(win.getByText(/Projection: .* dated items/)).toBeVisible();

  // The spend source persists for the life of the page; leaving it on
  // "prospective" hides the historical workflow every later test needs.
  await setSpendSource(win, 'Historical ledger');
  await expect(win.getByTestId('prospective-planning')).toHaveCount(0);
});

test('imports and reconciles a local issuer reward statement without rewriting catalog state', async () => {
  await goto(win, 'rewards');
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
  await goto(win, 'rewards');
  await expect(win.getByText('Relationship and account-specific rewards')).toBeVisible();
  await expect(
    win.getByText(/Relationship balances and offer details stay on this device/),
  ).toBeVisible();
  await expect(
    win.getByText(/not a recommendation to move money or increase assets/),
  ).toBeVisible();

  // 'Relationship program JSON' further down is a textarea, so match on the
  // combobox role — the label text alone is ambiguous between the two.
  await win
    .getByRole('combobox', { name: /^Relationship program/ })
    .selectOption('bank-of-america-bofa-rewards');
  await win.getByLabel('Evidence method').selectOption('manual_balance');
  await win.getByLabel('Qualifying balance ($)').fill('30000.00');
  await win.getByLabel('Measurement date').fill('2026-08-13');
  await win.getByRole('button', { name: 'Save relationship evidence' }).click();

  // The save must actually succeed — a failed mutation invalidates the shared
  // query cache and leaves the whole Rewards page in a loading/error state.
  await expect(win.getByText(/saveRelationshipProfile|Error:/)).toHaveCount(0);

  const profile = win.getByLabel('Relationship profile for optimizer run');
  await expect(profile.locator('option')).toHaveCount(2);
  await profile.selectOption({ index: 1 });
  await win.getByText('Maintain this relationship in the comparison scenario').click();

  // The provenance note lives inside the collapsed "Advanced local terms entry"
  // disclosure, so it is present but hidden until the summary is opened.
  await win.getByText('Advanced local terms entry').click();
  await expect(win.getByText(/User-supplied provenance remains visible in results/)).toBeVisible();
});

test('adds a capped custom legacy card from the optimizer UI', async () => {
  await goto(win, 'rewards');
  await win.getByPlaceholder('Legacy Bank').fill('E2E Legacy Bank');
  await win.getByPlaceholder('Legacy Cash Card').fill('E2E Legacy Cash Card');
  await labeled(win, 'Catch-all rate (%)').fill('3');
  await labeled(win, 'Annual fee ($)').fill('49');
  await labeled(win, 'Cap spend ($, optional)').fill('50');
  await labeled(win, 'Cap period', 'select').selectOption('calendar_month');
  await win.getByRole('button', { name: 'Add custom card' }).click();
  await expect(win.getByText('Add a future terms version')).toBeVisible();
  await expect(win.getByLabel(/Custom card/)).toHaveValue(/custom-/);
});

test('creates and removes a reward-category mapping override', async () => {
  await goto(win, 'rewards');
  await expect(win.getByText('Reward-category mapping overrides')).toBeVisible();
  await win.getByLabel('Reward category override match value').fill('Amazon grocery delivery');
  await win.getByLabel('Reward category override category').selectOption('groceries');
  await win.getByRole('button', { name: 'Save override' }).click();
  const overrideRow = win.getByRole('row').filter({ hasText: 'amazon grocery delivery' });
  await expect(overrideRow).toBeVisible();
  await expect(overrideRow.getByRole('cell', { name: 'Groceries', exact: true })).toBeVisible();
  // Scope the Delete to this row — other sections on the page have their own.
  await overrideRow.getByRole('button', { name: 'Delete' }).click();
  await expect(win.getByText('No overrides yet.')).toBeVisible();
});

test('creates and removes an effective-dated category election', async () => {
  await goto(win, 'rewards');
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
  await addTransaction(win, {
    account: 'E2E Cash Card',
    date: '2026-08-09',
    amount: '-100.00',
    description: 'E2E optimizer purchase',
  });
  await expect(win.getByText('E2E optimizer purchase')).toBeVisible();

  await goto(win, 'rewards');
  await setRunGoal(win, 'Compare another catalog card');
  // Exact: the conditional-rate tooltips also say "Answer these under Prerequisites".
  await expect(win.getByText('Prerequisites', { exact: true })).toBeVisible();
  // Scope to the candidate list: product names also appear in <select> options
  // elsewhere on the page. Keep only a card with unanswered prerequisites, since
  // an unconditional card would win the routing and hide the provisional notice.
  const candidates = win.getByText('Candidate cards').locator('..').getByRole('checkbox');
  for (const box of await candidates.all()) await box.uncheck();
  await win.getByRole('checkbox', { name: /Fidelity Rewards Visa Signature/ }).check();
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
  await goto(win, 'rewards');
  await setRunGoal(win, 'Optimize current mapped cards');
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
  await goto(win, 'transactions');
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

  await previewImport(win, { account: 'E2E Checking', file: 'chase-sample.csv' });
  await expect(win.getByText('7 duplicate')).toBeVisible();
  await expect(win.getByTestId('import-commit')).toBeDisabled();
});

test('import a brokerage CSV and see holdings + realized gains in Investments', async () => {
  await createAccount(win, {
    name: 'E2E Brokerage',
    type: 'investment',
    adapterId: 'schwab-brokerage',
  });

  // Import the Schwab brokerage sample (4 rows: buy, sell, dividend, reinvest).
  await previewImport(win, {
    account: 'E2E Brokerage',
    file: 'schwab-brokerage-sample.csv',
    adapterId: 'schwab-brokerage',
  });
  await expect(win.getByText('4 new')).toBeVisible();
  await win.getByTestId('import-commit').click();
  await expect(win.getByText(/Imported 4 transaction/)).toBeVisible();

  // Investments view should surface the open holding and the realized sale.
  await goto(win, 'investments');
  await expect(win.getByTestId('holding-row-XYZ')).toBeVisible();
  await expect(win.getByTestId('holding-row-ABC')).toBeVisible();
  await expect(win.getByTestId('realized-row-XYZ')).toBeVisible();
});

test('dated net worth retains prior history across date and account filters', async () => {
  await goto(win, 'dashboard');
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
  await previewImport(win, {
    account: 'E2E Brokerage',
    file: 'schwab-brokerage-validation-sample.csv',
    adapterId: 'schwab-brokerage',
  });

  await expect(win.getByText('1 error(s)')).toBeVisible();
  await expect(win.getByText('2 warning(s)')).toBeVisible();
  await expect(win.getByText(/Invalid sell action/i)).toBeVisible();
  await expect(win.getByText(/Unknown brokerage action/i)).toBeVisible();
  await expect(win.getByText(/Stock split imported/i)).toBeVisible();

  await win.getByRole('button', { name: /Import 3 transaction/ }).click();
  await expect(win.getByText(/Imported 3 transaction.*1 row.*2 warning/i)).toBeVisible();
});

test('import and undo a positions snapshot with visible valuation provenance', async () => {
  await previewImport(win, {
    mode: 'positions',
    account: 'E2E Brokerage',
    file: 'schwab-positions-sample.csv',
    adapterId: 'schwab-positions',
    effectiveDate: '2024-03-31',
  });
  await expect(win.getByText('2 holdings')).toBeVisible();
  await expect(win.getByText('Complete account value')).toBeVisible();
  await expect(win.getByText(/Account total/)).toContainText('$1,293.84');
  await win.getByRole('button', { name: /Save 2-holding snapshot/ }).click();
  await expect(win.getByText(/Saved a 2-holding positions snapshot/)).toBeVisible();

  await goto(win, 'investments');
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

  await goto(win, 'settings');
  await win.getByTestId('data-export').click();
  await expect(win.getByTestId('data-status')).toContainText('Backup saved');

  const bundle = JSON.parse(readFileSync(backupPath, 'utf8')) as Record<string, unknown>;
  expect(bundle.version).toBe(19);
  expect(bundle.accounts).toBeInstanceOf(Array);
  expect(bundle).not.toHaveProperty('settings');

  await goto(win, 'accounts');
  await win.getByTestId('account-name').fill('Temporary after backup');
  await win.getByTestId('account-submit').click();
  await expect(win.getByText('Temporary after backup')).toBeVisible();

  await app.evaluate(({ dialog }, filePath) => {
    Object.defineProperty(dialog, 'showOpenDialog', {
      configurable: true,
      value: async () => ({ canceled: false, filePaths: [filePath] }),
    });
  }, backupPath);
  await goto(win, 'settings');
  win.once('dialog', (dialog) => dialog.accept());
  await win.getByTestId('data-import').click();
  await expect(win.getByTestId('data-status')).toContainText('Restored from');

  await goto(win, 'accounts');
  await expect(win.getByText('Temporary after backup')).toHaveCount(0);
  await expect(win.getByText('E2E Checking')).toBeVisible();
  await expect(win.getByText('E2E Brokerage')).toBeVisible();
});
