import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type ShisoDb } from '../src/main/db/client.js';
import { createBackend } from '../src/main/backend.js';
import type { ShisoApi } from '../src/shared/api.js';

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)), 'utf8');

let handle: ShisoDb;
let backend: ShisoApi;

beforeEach(() => {
  handle = openDatabase(':memory:');
  backend = createBackend(handle.db);
});

afterEach(() => {
  handle.close();
});

async function account(adapterId: string) {
  return backend.createAccount({ name: `acct-${adapterId}`, adapterId, type: 'checking' });
}

/**
 * Every committed sample fixture must round-trip through its real adapter with
 * the expected number of new transactions. This is the cheap regression net for
 * the adapters: it would have caught the adapter-id rename churn.
 */
describe('fixture round-trips', () => {
  const cases: { file: string; adapter: string; expectNew: number; minErrors?: number }[] = [
    { file: 'chase-sample.csv', adapter: 'chase-credit', expectNew: 7 },
    { file: 'wells-fargo-sample.csv', adapter: 'wells-fargo', expectNew: 4 },
    { file: 'citi-sample.csv', adapter: 'citi-credit', expectNew: 4 },
    { file: 'bofa-bank-sample.csv', adapter: 'bofa-bank', expectNew: 3 },
    // Brokerage export has a trailing disclaimer line -> surfaced as >=1 error, not dropped silently.
    { file: 'fidelity-brokerage-sample.csv', adapter: 'fidelity-brokerage', expectNew: 3, minErrors: 1 },
  ];

  for (const c of cases) {
    it(`${c.file} -> ${c.adapter}`, async () => {
      const acct = await account(c.adapter);
      const preview = await backend.previewImport({
        accountId: acct.id,
        adapterId: c.adapter,
        csvText: fixture(c.file),
        filename: c.file,
      });
      expect(preview.counts.new).toBe(c.expectNew);
      if (c.minErrors) expect(preview.errors.length).toBeGreaterThanOrEqual(c.minErrors);
      else expect(preview.errors.length).toBe(0);

      const result = await backend.commitImport({
        accountId: acct.id,
        adapterId: c.adapter,
        csvText: fixture(c.file),
        filename: c.file,
      });
      expect(result.inserted).toBe(c.expectNew);
    });
  }
});

describe('deduplication at the DB level', () => {
  it('re-importing the same file inserts nothing', async () => {
    const acct = await account('chase-credit');
    const req = { accountId: acct.id, adapterId: 'chase-credit', csvText: fixture('chase-sample.csv'), filename: 'c.csv' };
    const first = await backend.commitImport(req);
    const second = await backend.commitImport(req);
    expect(first.inserted).toBe(7);
    expect(second.inserted).toBe(0);
    expect(second.duplicates).toBe(7);
    const page = await backend.listTransactions({ limit: 1000 });
    expect(page.total).toBe(7);
  });

  it('flags a same date+amount, different description row for review', async () => {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,STORE A,-10.00\n',
      filename: 'a.csv',
    });
    const res = await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,STORE B,-10.00\n',
      filename: 'b.csv',
    });
    expect(res.inserted).toBe(1);
    expect(res.review).toBe(1);
    const review = await backend.listTransactions({ needsReview: true, limit: 10 });
    expect(review.rows).toHaveLength(1);

    // Keeping clears the review flag; discarding deletes.
    await backend.resolveReview(review.rows[0]!.id, true);
    expect((await backend.listTransactions({ needsReview: true, limit: 10 })).rows).toHaveLength(0);
  });
});

describe('import undo', () => {
  it('removes exactly the batch it created', async () => {
    const acct = await account('chase-credit');
    const result = await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });
    expect((await backend.listTransactions({ limit: 1000 })).total).toBe(7);
    await backend.undoImport(result.batchId!);
    expect((await backend.listTransactions({ limit: 1000 })).total).toBe(0);
  });
});

describe('rules', () => {
  it('applies rules to uncategorized transactions', async () => {
    const acct = await account('chase-credit');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });
    const groceries = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
    await backend.createRule({ matcher: { descriptionContains: 'safeway' }, categoryId: groceries.id });
    const applied = await backend.applyRules();
    expect(applied).toBe(3);
  });

  it('recategorizing with makeRule creates a reusable rule', async () => {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,SHELL OIL 555,-45.10\n',
      filename: 'g.csv',
    });
    const txn = (await backend.listTransactions({ limit: 10 })).rows[0]!;
    const gas = (await backend.listCategories()).find((c) => c.name === 'Gas & Fuel')!;
    const before = (await backend.listRules()).length;
    await backend.setTransactionCategory(txn.id, gas.id, true);
    expect((await backend.listRules()).length).toBe(before + 1);
  });
});

describe('analytics', () => {
  it('computes spending, cash flow, and net worth from imported data', async () => {
    const acct = await backend.createAccount({ name: 'chk', adapterId: 'chase-credit', type: 'checking', startingBalance: 0 });
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });
    const groceries = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
    await backend.createRule({ matcher: { descriptionContains: 'safeway' }, categoryId: groceries.id });
    await backend.applyRules();

    const spending = await backend.spendingByCategory({});
    expect(spending.find((s) => s.categoryName === 'Groceries')?.total).toBe(8420 + 5175 + 7340);

    const cashflow = await backend.cashFlow({});
    expect(cashflow.map((m) => m.month)).toEqual(['2024-01', '2024-02']);
    expect(cashflow[0]!.income).toBe(320000);

    const networth = await backend.netWorth({});
    const last = networth[networth.length - 1]!;
    expect(last.total).toBe(320000 - 8420 - 4510 - 5175 - 150000 + 320000 - 7340);
  });

  it('excludes transfers from spending and cash flow', async () => {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,MOVE TO SAVINGS,-500.00\n2024-01-02,GROCERY,-40.00\n',
      filename: 'g.csv',
    });
    const transfer = (await backend.listTransactions({ search: 'savings', limit: 10 })).rows[0]!;
    await backend.setTransactionTransfer(transfer.id, true);

    const cashflow = await backend.cashFlow({});
    expect(cashflow[0]!.expense).toBe(4000); // only the $40 grocery, transfer excluded
  });
});
