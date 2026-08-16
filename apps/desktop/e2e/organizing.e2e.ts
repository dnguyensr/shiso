import { test, expect, type Page } from '@playwright/test';
import { createAccount, goto, importCsv, launchApp, type AppHandle } from './helpers.js';

/**
 * Categories, tags, and rules — the organizing views, none of which had any E2E
 * coverage. Each flow runs its happy path and then the matching unhappy path
 * (duplicate name, empty input, no-op rule), because these views all render a
 * dedicated error region that nothing was exercising.
 */

let handle: AppHandle;
let win: Page;

test.beforeAll(async () => {
  handle = await launchApp();
  win = handle.win;
  await createAccount(win, { name: 'Checking', adapterId: 'chase-credit' });
  await importCsv(win, { account: 'Checking', file: 'chase-sample.csv' });
});

test.afterAll(async () => {
  await handle?.close();
});

test('adds a category, then blocks a duplicate under the same parent', async () => {
  await goto(win, 'categories');
  await win.getByTestId('category-add-open').click();
  await win.getByTestId('category-add-name').fill('Pet Care');
  await win.getByTestId('category-add-kind').selectOption('expense');
  await win.getByTestId('category-add-submit').click();
  await expect(win.getByTestId('category-rows')).toContainText('Pet Care');

  // Same name, same parent -> the submit button becomes the refusal.
  await win.getByTestId('category-add-open').click();
  await win.getByTestId('category-add-name').fill('Pet Care');
  await expect(win.getByTestId('category-add-conflict')).toBeVisible();
  const submit = win.getByTestId('category-add-submit');
  await expect(submit).toHaveText('Duplicate name');
  await expect(submit).toBeDisabled();
  await win.getByRole('button', { name: 'Cancel' }).click();
});

test('adds a tag, rejects a duplicate, and refuses an empty name', async () => {
  await goto(win, 'tags');
  await win.getByTestId('tag-new-name').fill('vacation');
  await win.getByTestId('tag-add').click();
  // Each row renders its name in a rename input, so assert on the value.
  await expect(win.getByLabel('Rename tag vacation')).toHaveValue('vacation');

  await win.getByTestId('tag-new-name').fill('vacation');
  await win.getByTestId('tag-add').click();
  await expect(win.getByTestId('tag-error')).toBeVisible();
  await win.getByRole('button', { name: 'dismiss' }).click();
  await expect(win.getByTestId('tag-error')).toHaveCount(0);

  // Whitespace-only is not a name; the control stays disabled.
  await win.getByTestId('tag-new-name').fill('   ');
  await expect(win.getByTestId('tag-add')).toBeDisabled();
});

test('creates a rule that matches imported rows and applies it', async () => {
  await goto(win, 'rules');
  await win.getByTestId('rule-desc-mode').selectOption('contains');
  await win.getByTestId('rule-desc').fill('SAFEWAY');
  // The live counter proves the matcher hits real rows before anything is saved.
  await expect(win.getByTestId('rule-test-count')).toContainText('3');

  await win.getByTestId('rule-category').selectOption({ index: 1 });
  await win.getByTestId('rule-submit').click();
  await expect(win.getByTestId('rule-rows')).toContainText('SAFEWAY');

  await win.getByTestId('rules-apply').click();
  await expect(win.getByTestId('rules-applied')).toBeVisible();
});

test('will not save a rule with an empty matcher', async () => {
  await goto(win, 'rules');
  await win.getByTestId('rule-desc-mode').selectOption('contains');
  await win.getByTestId('rule-desc').fill('');
  await expect(win.getByTestId('rule-submit')).toBeDisabled();
});

test('sets a budget amount and reflects it in the month total', async () => {
  await goto(win, 'categories');
  await win.getByTestId('category-add-open').click();
  await win.getByTestId('category-add-name').fill('Fuel');
  await win.getByTestId('category-add-submit').click();
  await expect(win.getByTestId('category-rows')).toContainText('Fuel');

  // Budget rows are a CSS grid of divs keyed by category id, not a table, so
  // resolve the id rather than trying to locate the row by its label text.
  const fuelId = await win.evaluate(async () => {
    const found = (await window.shiso.listCategories()).find((c) => c.name === 'Fuel');
    if (!found) throw new Error('Fuel category was not created');
    return found.id;
  });

  await goto(win, 'budgets');
  await win.getByTestId('budget-month').fill('2024-01');
  const input = win.getByTestId(`budget-input-${fuelId}`);
  await input.fill('150');
  await input.blur();
  await expect(win.getByText('Budgeted').locator('..')).toContainText('$150.00');
});

test('creates a goal and a bill from their modals', async () => {
  await goto(win, 'goals');
  await win.getByTestId('goal-new').click();
  await win.getByTestId('goal-name').fill('Emergency fund');
  await win.getByTestId('goal-target').fill('5000');
  await win.getByTestId('goal-date').fill('2026-12-31');
  // A goal must be linked to at least one account or submit stays disabled.
  await win.getByTestId(/^goal-account-/).first().check();
  await win.getByTestId('goal-submit').click();
  await expect(win.getByTestId('goal-modal')).not.toBeVisible();
  await expect(win.getByText('Emergency fund')).toBeVisible();

  await goto(win, 'bills');
  await win.getByTestId('bill-new').click();
  await win.getByTestId('bill-name').fill('Rent');
  await win.getByTestId('bill-amount').fill('1500');
  await win.getByTestId('bill-cadence').selectOption('monthly');
  await win.getByTestId('bill-anchor').fill('2024-01-28');
  await win.getByTestId('bill-submit').click();
  await expect(win.getByTestId('bill-modal')).not.toBeVisible();
  await expect(win.getByText('Rent')).toBeVisible();
});

test('renders the remaining optional modules without crashing', async () => {
  // Cheap smoke pass over views with no dedicated flow yet — enough to catch a
  // render-time throw, which is how most regressions in these show up.
  for (const view of ['reports', 'recurring', 'merchants', 'alerts', 'review'] as const) {
    await goto(win, view);
    await expect(win.locator('h1, h2').first()).toBeVisible();
  }
});
