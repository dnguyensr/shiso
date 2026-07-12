/**
 * Headless end-to-end smoke test of the backend: open an in-memory DB, seed it,
 * create an account, import a CSV, re-import it (expecting dedup), and run every
 * dashboard analytic. Runs in plain Node (no Electron), so it's a fast check
 * that the whole main-process stack is wired correctly.
 *
 *   pnpm --filter @shiso/desktop smoke
 */
import assert from 'node:assert';
import { openDatabase } from '../src/main/db/client.js';
import { createBackend } from '../src/main/backend.js';

const CSV = [
  'Transaction Date,Post Date,Description,Category,Type,Amount,Balance',
  '01/03/2024,01/04/2024,PAYROLL ACME INC,Income,Payment,3200.00,3200.00',
  '01/05/2024,01/06/2024,SAFEWAY #123,Groceries,Sale,-84.20,3115.80',
  '01/09/2024,01/10/2024,SHELL OIL 555,Gas,Sale,-45.10,3070.70',
  '01/15/2024,01/16/2024,SAFEWAY #123,Groceries,Sale,-51.75,3018.95',
  '01/28/2024,01/29/2024,RENT MGMT CO,Housing,ACH,-1500.00,1518.95',
  '02/03/2024,02/04/2024,PAYROLL ACME INC,Income,Payment,3200.00,4718.95',
  '02/06/2024,02/07/2024,SAFEWAY #123,Groceries,Sale,-73.40,4645.55',
].join('\n');

async function main() {
  const { db, close } = openDatabase(':memory:');
  const backend = createBackend(db);

  const account = await backend.createAccount({
    name: 'Everyday Checking',
    institution: 'Chase',
    type: 'checking',
    adapterId: 'chase-credit',
    startingBalance: 0,
  });
  console.log('created account', account.id, account.name);

  // Preview
  const preview = await backend.previewImport({
    accountId: account.id,
    adapterId: 'chase-credit',
    csvText: CSV,
    filename: 'chase-jan-feb.csv',
  });
  console.log('preview counts:', preview.counts, 'errors:', preview.errors.length);
  assert.equal(preview.counts.new, 7, 'expected 7 new rows on first preview');
  assert.equal(preview.errors.length, 0, 'expected no parse errors');

  // Commit
  const first = await backend.commitImport({
    accountId: account.id,
    adapterId: 'chase-credit',
    csvText: CSV,
    filename: 'chase-jan-feb.csv',
  });
  console.log('first import:', first);
  assert.equal(first.inserted, 7, 'expected 7 inserted');

  // Re-import the exact same file -> everything is a duplicate
  const second = await backend.commitImport({
    accountId: account.id,
    adapterId: 'chase-credit',
    csvText: CSV,
    filename: 'chase-jan-feb.csv',
  });
  console.log('re-import:', second);
  assert.equal(second.inserted, 0, 'expected 0 inserted on re-import');
  assert.equal(second.duplicates, 7, 'expected 7 duplicates on re-import');

  // A rule + apply
  const grocery = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
  await backend.createRule({ matcher: { descriptionContains: 'safeway' }, categoryId: grocery.id });
  const applied = await backend.applyRules();
  console.log('rules applied to', applied, 'transactions');
  assert.equal(applied, 3, 'expected 3 Safeway transactions categorized');

  // Analytics
  const spending = await backend.spendingByCategory({});
  console.log('spending by category:', spending);
  const groceriesTotal = spending.find((s) => s.categoryName === 'Groceries')?.total ?? 0;
  assert.equal(groceriesTotal, 8420 + 5175 + 7340, 'grocery total mismatch');

  const cashflow = await backend.cashFlow({});
  console.log('cash flow:', cashflow);
  assert.equal(cashflow.length, 2, 'expected Jan + Feb');
  assert.equal(cashflow[0]!.income, 320000, 'Jan income mismatch');

  const networth = await backend.netWorth({});
  console.log('net worth:', networth);
  // End of Feb balance = sum of all txns (starting balance 0).
  const totalNet = networth[networth.length - 1]!.total;
  assert.equal(totalNet, 320000 - 8420 - 4510 - 5175 - 150000 + 320000 - 7340, 'net worth mismatch');

  const budgetsBefore = await backend.budgetProgress('2024-01');
  assert.equal(budgetsBefore.length, 0, 'no budgets set yet');
  await backend.setBudget(grocery.id, '2024-01', 10000);
  const budgets = await backend.budgetProgress('2024-01');
  console.log('budget progress:', budgets);
  assert.equal(budgets[0]!.actual, 8420 + 5175, 'Jan grocery spend mismatch');
  assert.equal(budgets[0]!.over, true, 'Jan groceries (135.95) should be over the 100.00 budget');
  assert.equal(budgets[0]!.remaining, 10000 - (8420 + 5175), 'remaining mismatch');

  // Goals: baseline = the account's balance right now; progress from the ledger.
  const balance = 320000 - 8420 - 4510 - 5175 - 150000 + 320000 - 7340;
  const goal = await backend.createGoal({
    name: 'Emergency fund',
    accountIds: [account.id],
    targetAmount: balance + 100000,
  });
  console.log('goal:', goal.name, goal.currentAmount, '/', goal.targetAmount);
  assert.equal(goal.baselineAmount, balance, 'goal baseline mismatch');
  assert.equal(goal.progress, 0, 'fresh goal should be at 0');
  await backend.createTransaction({
    accountId: account.id,
    postedDate: '2024-03-01',
    amount: 50000,
    description: 'transfer to savings buffer',
  });
  const [tracked] = await backend.listGoals();
  assert.equal(tracked!.currentAmount, balance + 50000, 'goal current mismatch');
  assert.equal(tracked!.progress, 0.5, 'goal should be halfway');

  // Bills: a merchant-linked bill picks up its payment from the ledger.
  const today = new Date().toISOString().slice(0, 10);
  const bill = await backend.createBill({
    name: 'Electricity',
    merchant: 'City Power',
    amount: 9500,
    cadence: 'monthly',
    anchorDate: today,
  });
  assert.equal(bill.paid, false, 'new bill should be unpaid');
  await backend.createTransaction({
    accountId: account.id,
    postedDate: today,
    amount: -9500,
    description: 'CITY POWER UTILITY',
    merchant: 'City Power',
  });
  const [trackedBill] = await backend.listBills();
  console.log('bill:', trackedBill!.name, 'due', trackedBill!.dueDate, 'paid:', trackedBill!.paid);
  assert.equal(trackedBill!.paid, true, 'bill should be marked paid by the matching transaction');
  assert.equal(trackedBill!.paidDate, today, 'bill paid date mismatch');

  // 12. Alerts — the feed computes against today, so this historical fixture is all
  // clear; assert it runs and returns a well-formed (ranked) array.
  const alerts = await backend.listAlerts();
  console.log('alerts:', alerts.map((a) => `${a.severity}:${a.kind}:${a.title}`));
  assert.ok(Array.isArray(alerts), 'listAlerts should return an array');

  // 13. Attachments — attach a tiny file to a transaction and read it back.
  const someTxn = (await backend.listTransactions({ limit: 1 })).rows[0]!;
  const data = Buffer.from('receipt bytes').toString('base64');
  const attachment = await backend.addAttachment(someTxn.id, { filename: 'receipt.txt', mimeType: 'text/plain', data });
  const readBack = await backend.readAttachment(attachment.id);
  console.log('attachment:', attachment.filename, attachment.size, 'bytes; readable:', readBack?.data === data);
  assert.equal(readBack?.data, data, 'attachment should read back identically');
  assert.equal(
    (await backend.listTransactions({ limit: 1000 })).rows.find((r) => r.id === someTxn.id)?.attachmentCount,
    1,
    'transaction should report one attachment',
  );

  close();
  console.log('\n✅ smoke test passed');
}

main().catch((err) => {
  console.error('\n❌ smoke test failed:', err);
  process.exit(1);
});
