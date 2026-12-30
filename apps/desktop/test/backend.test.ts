import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openDatabase, type ShisoDb } from '../src/main/db/client.js';
import { createBackend } from '../src/main/backend.js';
import { EXPORT_VERSION, SUPPORTED_IMPORT_VERSIONS } from '../src/main/backup.js';
import {
  holdingSnapshotItems,
  holdingSnapshots,
  investmentTransactions,
  securities,
  transactionImportIdentities,
  transactions,
} from '../src/main/db/schema.js';
import type { PriceProviderFactory } from '../src/main/prices/types.js';
import type { ExportBundle, ShisoApi } from '../src/shared/api.js';

/** A price provider that returns canned quotes (null = unresolved) — no network. */
const fakeFactory =
  (quotes: Record<string, number | null>, asOf = '2024-04-01T20:00:00Z'): PriceProviderFactory =>
  () => ({
    id: 'fake',
    async getQuotes(symbols) {
      const m = new Map<string, { symbol: string; price: number; asOf: string } | null>();
      for (const s of symbols) {
        const v = quotes[s];
        m.set(s, v == null ? null : { symbol: s, price: v, asOf });
      }
      return m;
    },
  });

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
    {
      file: 'fidelity-brokerage-sample.csv',
      adapter: 'fidelity-brokerage',
      expectNew: 3,
      minErrors: 1,
    },
    { file: 'schwab-brokerage-sample.csv', adapter: 'schwab-brokerage', expectNew: 4 },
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

/**
 * Institutions hand out the same export under whatever name the browser picked
 * — `activity.csv`, `activity (1).csv`. The filename can never be the identity,
 * so these pin the content-hash behavior for both import paths.
 */
describe('re-importing the same file under a different name', () => {
  const CSV = () => fixture('chase-sample.csv');

  it('reports the earlier import of an identical file and still dedups its rows', async () => {
    const acct = await account('chase-credit');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: CSV(),
      filename: 'activity.csv',
    });

    const preview = await backend.previewImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: CSV(),
      filename: 'activity (1).csv',
    });
    expect(preview.counts).toEqual({ new: 0, duplicate: 7, review: 0 });
    expect(preview.fileMatch).toMatchObject({
      accountId: acct.id,
      filename: 'activity.csv',
      sameAccount: true,
    });

    const result = await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: CSV(),
      filename: 'activity (1).csv',
    });
    expect(result).toMatchObject({ batchId: null, inserted: 0, duplicates: 7 });
    expect(await backend.listImportBatches(acct.id)).toHaveLength(1);
  });

  it('matches a re-download that differs only in line endings or a BOM', async () => {
    const acct = await account('chase-credit');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: CSV(),
      filename: 'activity.csv',
    });

    const bom = String.fromCharCode(0xfeff);
    const reencoded = `${bom}${CSV().replace(/\n/g, '\r\n')}\r\n`;
    const preview = await backend.previewImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: reencoded,
      filename: 'activity-again.csv',
    });
    expect(preview.fileMatch).toMatchObject({ filename: 'activity.csv', sameAccount: true });
  });

  /**
   * The case row-level dedup structurally cannot catch: dedup is scoped per
   * account, so a misfiled export looks entirely new and would double-count.
   */
  it('flags a file previously imported into a different account', async () => {
    const first = await backend.createAccount({
      name: 'Everyday Checking',
      adapterId: 'chase-credit',
      type: 'checking',
    });
    const second = await backend.createAccount({
      name: 'Second Checking',
      adapterId: 'chase-credit',
      type: 'checking',
    });
    await backend.commitImport({
      accountId: first.id,
      adapterId: 'chase-credit',
      csvText: CSV(),
      filename: 'activity.csv',
    });

    const preview = await backend.previewImport({
      accountId: second.id,
      adapterId: 'chase-credit',
      csvText: CSV(),
      filename: 'activity-copy.csv',
    });
    // Every row is genuinely new for this account — the warning is the only signal.
    expect(preview.counts.new).toBe(7);
    expect(preview.fileMatch).toMatchObject({
      accountId: first.id,
      accountName: 'Everyday Checking',
      filename: 'activity.csv',
      sameAccount: false,
    });
  });

  it('leaves fileMatch null for a genuinely new file', async () => {
    const acct = await account('chase-credit');
    const preview = await backend.previewImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: CSV(),
      filename: 'activity.csv',
    });
    expect(preview.fileMatch).toBeNull();
  });
});

describe('investment import (brokerage phase step 2)', () => {
  const importSchwab = async () => {
    const acct = await backend.createAccount({
      name: 'brokerage',
      adapterId: 'schwab-brokerage',
      type: 'investment',
    });
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'schwab-brokerage',
      csvText: fixture('schwab-brokerage-sample.csv'),
      filename: 'schwab.csv',
    });
    return acct;
  };

  const legsWithSymbol = () =>
    handle.db
      .select({
        action: investmentTransactions.action,
        rawAction: investmentTransactions.rawAction,
        quantity: investmentTransactions.quantity,
        price: investmentTransactions.price,
        fees: investmentTransactions.fees,
        symbol: securities.symbol,
      })
      .from(investmentTransactions)
      .leftJoin(securities, eq(investmentTransactions.securityId, securities.id))
      .all();

  it('persists securities and investment_transactions from a brokerage import', async () => {
    await importSchwab();

    expect(
      handle.db
        .select()
        .from(securities)
        .all()
        .map((s) => s.symbol)
        .sort(),
    ).toEqual(['ABC', 'XYZ']);

    const legs = legsWithSymbol();
    expect(legs).toHaveLength(4);

    const buy = legs.find((l) => l.action === 'buy')!;
    expect(buy.symbol).toBe('XYZ');
    expect(buy.rawAction).toBe('Buy');
    expect(buy.quantity).toBe(10_000_000); // 10 shares in micro-shares
    expect(buy.price).toBe(5000); // $50.00 in cents
    expect(buy.fees).toBe(0);

    // Reinvest keeps its fractional quantity; dividend is a cash-only leg.
    const reinvest = legs.find((l) => l.action === 'reinvest')!;
    expect(reinvest.symbol).toBe('ABC');
    expect(reinvest.quantity).toBe(246_000); // 0.246 shares

    const div = legs.find((l) => l.action === 'dividend')!;
    expect(div.symbol).toBe('ABC');
    expect(div.quantity).toBeNull();
    expect(div.price).toBeNull();
  });

  it('skips invalid lot actions while preserving visible unsupported-action warnings', async () => {
    const acct = await backend.createAccount({
      name: 'validated brokerage',
      adapterId: 'schwab-brokerage',
      type: 'investment',
    });
    const request = {
      accountId: acct.id,
      adapterId: 'schwab-brokerage',
      filename: 'mixed.csv',
      csvText: [
        '"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"',
        '"03/18/2024","Buy","ABC","VALID BUY","10","$50.00","","-$500.00"',
        '"03/19/2024","Sell","ABC","INVALID SELL","","$60.00","","$300.00"',
        '"03/20/2024","MERGER EXCHANGE","ABC","UNKNOWN ACTION","","","","$0.00"',
        '"03/21/2024","Stock Split","ABC","UNSUPPORTED SPLIT","2","","","$0.00"',
      ].join('\n'),
    };

    const preview = await backend.previewImport(request);
    expect(preview.counts.new).toBe(3);
    expect(preview.errors).toEqual([
      expect.objectContaining({
        sourceLine: 3,
        reason: expect.stringMatching(/invalid sell.*quantity/i),
      }),
    ]);
    expect(preview.warnings).toEqual([
      expect.objectContaining({
        sourceLine: 4,
        reason: expect.stringMatching(/unknown brokerage action/i),
      }),
      expect.objectContaining({
        sourceLine: 5,
        reason: expect.stringMatching(/split.*not yet supported/i),
      }),
    ]);

    const result = await backend.commitImport(request);
    expect(result).toMatchObject({ inserted: 3, errors: 1, warnings: 2 });
    expect((await backend.listTransactions({ accountIds: [acct.id], limit: 10 })).total).toBe(3);
    expect((await backend.getInvestmentReport(acct.id)).realized).toEqual([]);
  });

  it('cascades investment_transactions away on undoImport but keeps securities', async () => {
    const acct = await importSchwab();
    const [batch] = await backend.listImportBatches(acct.id);
    await backend.undoImport(batch!.id);
    expect(handle.db.select().from(investmentTransactions).all()).toHaveLength(0);
    expect(handle.db.select().from(securities).all().length).toBeGreaterThan(0);
  });

  it('round-trips securities and investment_transactions through export/import', async () => {
    await importSchwab();
    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(bundle.securities).toHaveLength(2);
    expect(bundle.investmentTransactions).toHaveLength(4);

    const fresh = openDatabase(':memory:');
    try {
      const freshBackend = createBackend(fresh.db);
      await freshBackend.importData(bundle);
      expect(fresh.db.select().from(securities).all()).toHaveLength(2);
      expect(fresh.db.select().from(investmentTransactions).all()).toHaveLength(4);
    } finally {
      fresh.close();
    }
  });

  it('computes an investment report (holdings, realized gains, income) from imported history', async () => {
    const acct = await importSchwab();
    const report = await backend.getInvestmentReport(acct.id, 'fifo');

    expect(report.method).toBe('fifo');
    expect(report.warnings).toEqual([expect.stringMatching(/no positions snapshot/i)]);

    // XYZ: bought 10 @ $500 basis, sold 5 for $299.95 -> 5 shares left, basis $250.
    // ABC: reinvested 0.246 shares @ $12.34 -> a small open position.
    // No prices fetched yet -> market fields null, unresolved false.
    const noPrice = {
      lastPrice: null,
      lastPriceAt: null,
      marketValue: null,
      unrealized: null,
      unresolved: false,
      valuationSource: 'ledger',
      snapshotDate: null,
    };
    expect(report.holdings).toEqual([
      { symbol: 'ABC', name: '', quantity: 246_000, basis: 1234, ...noPrice },
      { symbol: 'XYZ', name: '', quantity: 5_000_000, basis: 25000, ...noPrice },
    ]);

    expect(report.realized).toHaveLength(1);
    expect(report.realized[0]).toMatchObject({
      symbol: 'XYZ',
      soldDate: '2024-03-25',
      quantity: 5_000_000,
      proceeds: 29995,
      basis: 25000,
      gain: 4995,
      term: 'short',
    });

    // Cash Dividend counts as income; the reinvest is treated as a purchase.
    expect(report.income).toEqual({ dividends: 1234, interest: 0, fees: 0 });
  });

  it('scopes the investment report to an account and spans all when omitted', async () => {
    await importSchwab();
    const cash = await backend.createAccount({
      name: 'cash',
      adapterId: 'chase-credit',
      type: 'credit_card',
    });
    await backend.commitImport({
      accountId: cash.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });

    const cashReport = await backend.getInvestmentReport(cash.id);
    expect(cashReport.holdings).toHaveLength(0);
    expect(cashReport.realized).toHaveLength(0);

    const all = await backend.getInvestmentReport();
    expect(all.holdings.map((h) => h.symbol)).toEqual(['ABC', 'XYZ']);
  });

  it('previews, saves, values, lists, and undoes a complete positions snapshot', async () => {
    const acct = await importSchwab();
    expect((await backend.listPositionsAdapters()).map((adapter) => adapter.id)).toEqual([
      'fidelity-positions',
      'schwab-positions',
    ]);
    const request = {
      accountId: acct.id,
      adapterId: 'schwab-positions',
      csvText: fixture('schwab-positions-sample.csv'),
      filename: 'schwab-positions.csv',
      effectiveDate: '2024-03-31',
    };
    const preview = await backend.previewPositionsImport(request);
    expect(preview.errors).toEqual([]);
    expect(preview.holdings.map((holding) => holding.symbol)).toEqual(['ABC', 'XYZ']);
    expect(preview.cashValue).toBe(21_234);
    expect(preview.accountTotal).toBe(129_384);
    expect(preview.completeness).toBe('complete');

    const result = await backend.commitPositionsImport(request);
    expect(result.inserted).toBe(2);
    expect(handle.db.select().from(holdingSnapshots).all()).toHaveLength(1);
    expect(handle.db.select().from(holdingSnapshotItems).all()).toHaveLength(2);

    const [snapshot] = await backend.listHoldingSnapshots(acct.id);
    expect(snapshot).toMatchObject({
      id: result.snapshotId,
      accountName: 'brokerage',
      effectiveDate: '2024-03-31',
      completeness: 'complete',
      holdingCount: 2,
    });
    expect(
      (await backend.listSnapshotHoldings(result.snapshotId)).map((holding) => holding.symbol),
    ).toEqual(['ABC', 'XYZ']);

    const report = await backend.getInvestmentReport(acct.id);
    expect(report.accountValue).toBe(129_384);
    expect(report.accountValueSource).toBe('snapshot_total');
    expect(report.warnings).toEqual([]);
    expect(report.holdings).toEqual([
      expect.objectContaining({
        symbol: 'ABC',
        quantity: 15_000_000,
        basis: 75_000,
        marketValue: 78_150,
        valuationSource: 'snapshot',
        snapshotDate: '2024-03-31',
      }),
      expect.objectContaining({
        symbol: 'XYZ',
        quantity: 5_000_000,
        basis: 35_000,
        marketValue: 30_000,
        valuationSource: 'snapshot',
        snapshotDate: '2024-03-31',
      }),
    ]);
    expect((await backend.netWorth({ from: '2024-03-01', to: '2024-03-31' })).at(-1)?.total).toBe(
      129_384,
    );

    await backend.undoHoldingSnapshot(result.snapshotId);
    expect(handle.db.select().from(holdingSnapshots).all()).toHaveLength(0);
    expect(handle.db.select().from(holdingSnapshotItems).all()).toHaveLength(0);
  });

  it('labels a securities-only snapshot without treating it as full net worth', async () => {
    const acct = await importSchwab();
    const before = (await backend.netWorth({ from: '2024-03-01', to: '2024-03-31' })).at(-1)?.total;
    await backend.commitPositionsImport({
      accountId: acct.id,
      adapterId: 'fidelity-positions',
      csvText: fixture('fidelity-positions-sample.csv'),
      filename: 'fidelity.csv',
      effectiveDate: '2024-03-31',
    });
    const report = await backend.getInvestmentReport(acct.id);
    expect(report.accountValue).toBeNull();
    expect(report.warnings).toEqual([expect.stringMatching(/securities only/i)]);
    expect((await backend.netWorth({ from: '2024-03-01', to: '2024-03-31' })).at(-1)?.total).toBe(
      before,
    );
  });

  it('keeps snapshot history and makes undo reveal the previous snapshot', async () => {
    const acct = await importSchwab();
    const baseRequest = {
      accountId: acct.id,
      adapterId: 'schwab-positions',
      csvText: fixture('schwab-positions-sample.csv'),
      filename: 'older.csv',
      effectiveDate: '2024-03-31',
    };
    await backend.commitPositionsImport(baseRequest);
    const newerCsv = baseRequest.csvText
      .replace('"15"', '"20"')
      .replace('$781.50', '$1,042.00')
      .replace('$1,293.84', '$1,554.34');
    const newer = await backend.commitPositionsImport({
      ...baseRequest,
      csvText: newerCsv,
      filename: 'newer.csv',
      effectiveDate: '2024-04-30',
    });
    expect(
      (await backend.listHoldingSnapshots(acct.id)).map((snapshot) => snapshot.filename),
    ).toEqual(['newer.csv', 'older.csv']);
    expect(
      (await backend.getInvestmentReport(acct.id)).holdings.find(
        (holding) => holding.symbol === 'ABC',
      )?.quantity,
    ).toBe(20_000_000);

    await backend.undoHoldingSnapshot(newer.snapshotId);
    expect(
      (await backend.getInvestmentReport(acct.id)).holdings.find(
        (holding) => holding.symbol === 'ABC',
      )?.quantity,
    ).toBe(15_000_000);
  });

  /**
   * Snapshots have no row-level dedup behind them, so before content hashing a
   * renamed re-import silently produced a second snapshot for the same date —
   * which shadowed the first and made Undo appear to do nothing.
   */
  it('reuses the existing snapshot when the same file is saved under a new name', async () => {
    const acct = await importSchwab();
    const request = {
      accountId: acct.id,
      adapterId: 'schwab-positions',
      csvText: fixture('schwab-positions-sample.csv'),
      filename: 'positions.csv',
      effectiveDate: '2024-03-31',
    };
    const first = await backend.commitPositionsImport(request);
    expect(first).toMatchObject({ inserted: 2, duplicate: false });

    const preview = await backend.previewPositionsImport({
      ...request,
      filename: 'positions (1).csv',
    });
    expect(preview.fileMatch).toMatchObject({ filename: 'positions.csv', sameAccount: true });

    const second = await backend.commitPositionsImport({
      ...request,
      filename: 'positions (1).csv',
    });
    expect(second).toMatchObject({ snapshotId: first.snapshotId, inserted: 0, duplicate: true });
    expect(handle.db.select().from(holdingSnapshots).all()).toHaveLength(1);
    expect(handle.db.select().from(holdingSnapshotItems).all()).toHaveLength(2);

    // One undo must fully remove it — no stale twin left behind.
    await backend.undoHoldingSnapshot(first.snapshotId);
    expect(handle.db.select().from(holdingSnapshots).all()).toHaveLength(0);
  });

  it('still accepts a genuinely restated snapshot for the same date', async () => {
    const acct = await importSchwab();
    const base = {
      accountId: acct.id,
      adapterId: 'schwab-positions',
      csvText: fixture('schwab-positions-sample.csv'),
      filename: 'positions.csv',
      effectiveDate: '2024-03-31',
    };
    await backend.commitPositionsImport(base);
    const corrected = await backend.commitPositionsImport({
      ...base,
      csvText: base.csvText.replace('"15"', '"20"'),
      filename: 'positions-corrected.csv',
    });
    expect(corrected.duplicate).toBe(false);
    expect(await backend.listHoldingSnapshots(acct.id)).toHaveLength(2);
  });

  it('refreshes snapshot-only symbols and uses only marks newer than the snapshot', async () => {
    const priced = createBackend(handle.db, {
      priceProviderFactory: fakeFactory({ ABC: 6000, XYZ: 7000 }, '2024-04-01T20:00:00Z'),
    });
    const acct = await priced.createAccount({ name: 'snapshot only', type: 'investment' });
    await priced.commitPositionsImport({
      accountId: acct.id,
      adapterId: 'schwab-positions',
      csvText: fixture('schwab-positions-sample.csv'),
      filename: 'positions.csv',
      effectiveDate: '2024-03-31',
    });
    expect(await priced.listImportBatches(acct.id)).toEqual([]);
    expect((await priced.listTransactions({ accountIds: [acct.id], limit: 10 })).total).toBe(0);
    await priced.setPriceConfig({ enabled: true, provider: 'twelvedata', apiKey: 'key' });
    expect((await priced.refreshPrices(acct.id)).updated).toBe(2);

    const report = await priced.getInvestmentReport(acct.id);
    expect(report.holdings.find((holding) => holding.symbol === 'ABC')).toMatchObject({
      quantity: 15_000_000,
      marketValue: 90_000,
      valuationSource: 'live',
    });
    expect(report.holdings.find((holding) => holding.symbol === 'XYZ')).toMatchObject({
      quantity: 5_000_000,
      marketValue: 35_000,
      valuationSource: 'live',
    });
    expect(report.accountValue).toBe(129_384);
  });

  /**
   * `exportData` once kept its own EXPORT_VERSION copy alongside backup.ts's.
   * Bumping one and not the other made every automatic backup fail at runtime
   * while the mocked unit tests stayed green, so pin them to the same value.
   */
  it('stamps exports with the version createDailyBackup accepts', async () => {
    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(SUPPORTED_IMPORT_VERSIONS.has(bundle.version)).toBe(true);
  });

  it('round-trips positions snapshots through the current backup format', async () => {
    const acct = await importSchwab();
    await backend.commitPositionsImport({
      accountId: acct.id,
      adapterId: 'schwab-positions',
      csvText: fixture('schwab-positions-sample.csv'),
      filename: 'positions.csv',
      effectiveDate: '2024-03-31',
    });
    const bundle = await backend.exportData();
    expect(bundle.holdingSnapshots).toHaveLength(1);
    expect(bundle.holdingSnapshotItems).toHaveLength(2);

    const fresh = openDatabase(':memory:');
    try {
      const freshBackend = createBackend(fresh.db);
      await freshBackend.importData(bundle);
      expect(await freshBackend.listHoldingSnapshots(acct.id)).toHaveLength(1);
      expect(fresh.db.select().from(holdingSnapshotItems).all()).toHaveLength(2);

      const legacy = { ...bundle, version: 6 } as Record<string, unknown>;
      delete legacy.holdingSnapshots;
      delete legacy.holdingSnapshotItems;
      await freshBackend.importData(legacy as unknown as ExportBundle);
      expect(await freshBackend.listHoldingSnapshots(acct.id)).toEqual([]);
    } finally {
      fresh.close();
    }
  });

  it('persists and updates the per-account cost-basis method', async () => {
    const acct = await backend.createAccount({ name: 'a', type: 'investment' });
    expect(acct.costBasisMethod).toBe('fifo'); // default
    const upd = await backend.updateAccount(acct.id, { costBasisMethod: 'average' });
    expect(upd.costBasisMethod).toBe('average');
  });

  it('uses the account stored cost-basis method when none is passed, but an explicit one wins', async () => {
    const acct = await backend.createAccount({
      name: 'brok-lifo',
      adapterId: 'schwab-brokerage',
      type: 'investment',
      costBasisMethod: 'lifo',
    });
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'schwab-brokerage',
      csvText: fixture('schwab-brokerage-sample.csv'),
      filename: 's.csv',
    });
    expect((await backend.getInvestmentReport(acct.id)).method).toBe('lifo');
    expect((await backend.getInvestmentReport(acct.id, 'average')).method).toBe('average');
  });

  it('caches marks via refreshPrices and surfaces market value / unrealized', async () => {
    const priced = createBackend(handle.db, {
      priceProviderFactory: fakeFactory({ XYZ: 15000, ABC: null }),
    });
    const acct = await priced.createAccount({
      name: 'brk',
      adapterId: 'schwab-brokerage',
      type: 'investment',
    });
    await priced.commitImport({
      accountId: acct.id,
      adapterId: 'schwab-brokerage',
      csvText: fixture('schwab-brokerage-sample.csv'),
      filename: 's.csv',
    });
    await priced.setPriceConfig({ enabled: true, provider: 'twelvedata', apiKey: 'key' });

    const result = await priced.refreshPrices(acct.id);
    expect(result.updated).toBe(1); // XYZ priced
    expect(result.unresolved).toEqual(['ABC']); // provider couldn't resolve it
    expect(result.asOf).toBe('2024-04-01T20:00:00Z');

    const report = await priced.getInvestmentReport(acct.id);
    const xyz = report.holdings.find((h) => h.symbol === 'XYZ')!;
    expect(xyz.lastPrice).toBe(15000);
    expect(xyz.marketValue).toBe(75000); // $150 × 5 shares
    expect(xyz.unrealized).toBe(50000); // 75000 − 25000 basis
    const abc = report.holdings.find((h) => h.symbol === 'ABC')!;
    expect(abc.unresolved).toBe(true);
    expect(abc.marketValue).toBeNull();
  });

  it('refuses to refresh when live prices are off or unconfigured', async () => {
    const priced = createBackend(handle.db, { priceProviderFactory: fakeFactory({}) });
    await expect(priced.refreshPrices()).rejects.toThrow(/off|API key/i);
    await priced.setPriceConfig({ enabled: true, provider: 'twelvedata', apiKey: '' });
    await expect(priced.refreshPrices()).rejects.toThrow(/API key/i);
  });

  it('keeps the API key device-local: never in an export bundle, survives a restore', async () => {
    const priced = createBackend(handle.db, { priceProviderFactory: fakeFactory({}) });
    await priced.setPriceConfig({
      enabled: true,
      provider: 'twelvedata',
      apiKey: 'super-secret-key',
    });

    const bundle = await priced.exportData();
    expect((bundle as unknown as Record<string, unknown>).settings).toBeUndefined();
    expect(JSON.stringify(bundle)).not.toContain('super-secret-key');

    // Restoring another dataset must not wipe the local key.
    await priced.importData(bundle);
    expect((await priced.getPriceConfig()).apiKey).toBe('super-secret-key');
  });

  it('creates no investment rows for a cash adapter import', async () => {
    const acct = await backend.createAccount({
      name: 'chk',
      adapterId: 'chase-credit',
      type: 'credit_card',
    });
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });
    expect(handle.db.select().from(investmentTransactions).all()).toHaveLength(0);
    expect(handle.db.select().from(securities).all()).toHaveLength(0);
  });
});

describe('deduplication at the DB level', () => {
  it('re-importing the same file inserts nothing', async () => {
    const acct = await account('chase-credit');
    const req = {
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    };
    const first = await backend.commitImport(req);
    const second = await backend.commitImport(req);
    expect(first.inserted).toBe(7);
    expect(second.inserted).toBe(0);
    expect(second.duplicates).toBe(7);
    const page = await backend.listTransactions({ limit: 1000 });
    expect(page.total).toBe(7);
  });

  it('retains original import identity after editing fields and moving accounts', async () => {
    const origin = await account('generic');
    const destination = await account('generic');
    const request = {
      accountId: origin.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,ORIGINAL STORE,-10.00\n',
      filename: 'original.csv',
    };
    await backend.commitImport(request);
    const [imported] = handle.db.select().from(transactions).all();
    const identity = handle.db.select().from(transactionImportIdentities).get()!;
    expect(identity).toMatchObject({
      transactionId: imported!.id,
      accountId: origin.id,
      fingerprint: imported!.contentHash,
    });
    const originalFingerprint = identity.fingerprint;

    await backend.updateTransaction(imported!.id, {
      accountId: destination.id,
      postedDate: '2024-01-02',
      amount: -1_500,
      description: 'CORRECTED STORE',
    });
    const edited = handle.db
      .select()
      .from(transactions)
      .where(eq(transactions.id, imported!.id))
      .get()!;
    const editedIdentity = handle.db.select().from(transactionImportIdentities).get()!;
    expect(edited.contentHash).not.toBe(imported!.contentHash);
    expect(editedIdentity.fingerprint).toBe(originalFingerprint);
    expect(editedIdentity.accountId).toBe(origin.id);

    const preview = await backend.previewImport(request);
    expect(preview.counts).toEqual({ new: 0, duplicate: 1, review: 0 });
    const result = await backend.commitImport(request);
    expect(result).toMatchObject({ inserted: 0, duplicates: 1 });
    expect((await backend.listTransactions({ limit: 10 })).total).toBe(1);
    expect(
      (await backend.listTransactions({ accountIds: [destination.id], limit: 10 })).rows[0],
    ).toMatchObject({
      description: 'CORRECTED STORE',
      amount: -1_500,
    });
  });

  it('does not let a matching manual row consume an import identity', async () => {
    const acct = await account('generic');
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-01-01',
      amount: -1_000,
      description: 'STORE',
    });
    const result = await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,STORE,-10.00\n',
      filename: 'store.csv',
    });
    expect(result.inserted).toBe(1);
    expect((await backend.listTransactions({ accountIds: [acct.id], limit: 10 })).total).toBe(2);
  });

  it('backfills immutable identities when restoring a version 7 backup', async () => {
    const acct = await account('generic');
    const request = {
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,LEGACY STORE,-10.00\n',
      filename: 'legacy.csv',
    };
    await backend.commitImport(request);
    const current = await backend.exportData();
    const legacy = { ...current, version: 7, transactionImportIdentities: [] };
    expect(current.transactionImportIdentities).toHaveLength(1);

    const fresh = openDatabase(':memory:');
    try {
      const freshBackend = createBackend(fresh.db);
      await freshBackend.importData(current);
      expect(fresh.db.select().from(transactionImportIdentities).all()).toHaveLength(1);
      await freshBackend.importData(legacy);
      const restored = fresh.db.select().from(transactions).get()!;
      expect(fresh.db.select().from(transactionImportIdentities).get()).toMatchObject({
        transactionId: restored.id,
        fingerprint: restored.contentHash,
        accountId: acct.id,
      });
      expect((await freshBackend.commitImport(request)).inserted).toBe(0);
    } finally {
      fresh.close();
    }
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

  it('lists batches per account (most recent first) and undo removes exactly one', async () => {
    const a = await account('generic');
    const b = await account('generic');
    await backend.commitImport({
      accountId: a.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,ONE,-10.00\n',
      filename: 'one.csv',
    });
    const second = await backend.commitImport({
      accountId: a.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-02-01,TWO,-20.00\n2024-02-02,THREE,-30.00\n',
      filename: 'two.csv',
    });
    // A batch on the other account must not show up under account A.
    await backend.commitImport({
      accountId: b.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-03-01,OTHER,-5.00\n',
      filename: 'other.csv',
    });

    const batches = await backend.listImportBatches(a.id);
    expect(batches.map((x) => x.filename)).toEqual(['two.csv', 'one.csv']); // newest first
    expect(batches[0]).toMatchObject({ accountId: a.id, rowCount: 2, adapterId: 'generic' });

    // Undo the second batch: only its two rows (and its batch record) disappear.
    await backend.undoImport(second.batchId!);
    expect((await backend.listImportBatches(a.id)).map((x) => x.filename)).toEqual(['one.csv']);
    expect((await backend.listTransactions({ accountIds: [a.id], limit: 100 })).total).toBe(1);
  });
});

describe('manual transactions', () => {
  const catByName = async (name: string) =>
    (await backend.listCategories()).find((c) => c.name === name)!;

  it('creates a hand-entered transaction and auto-applies rules', async () => {
    const acct = await account('generic');
    const gas = await catByName('Gas & Fuel');
    await backend.createRule({ matcher: { descriptionContains: 'shell' }, categoryId: gas.id });

    const created = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-05-01',
      amount: -3200,
      description: 'SHELL OIL',
    });
    expect(created).toMatchObject({ source: 'manual', amount: -3200, categoryId: gas.id });
    const page = await backend.listTransactions({ limit: 10 });
    expect(page.total).toBe(1);
    expect(page.rows[0]!.source).toBe('manual');
  });

  it('honors an explicit null category (opting out of a matching rule)', async () => {
    const acct = await account('generic');
    const gas = await catByName('Gas & Fuel');
    await backend.createRule({ matcher: { descriptionContains: 'shell' }, categoryId: gas.id });
    const created = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-05-01',
      amount: -3200,
      description: 'SHELL OIL',
      categoryId: null,
    });
    expect(created.categoryId).toBeNull();
  });

  it('permits duplicate manual entries (salted hash bypasses dedup)', async () => {
    const acct = await account('generic');
    const mk = () =>
      backend.createTransaction({
        accountId: acct.id,
        postedDate: '2024-05-01',
        amount: -450,
        description: 'COFFEE',
      });
    await mk();
    await mk();
    expect((await backend.listTransactions({ limit: 10 })).total).toBe(2);
  });

  it('rejects a create for an unknown account', async () => {
    await expect(
      backend.createTransaction({
        accountId: 9999,
        postedDate: '2024-05-01',
        amount: -100,
        description: 'X',
      }),
    ).rejects.toThrow(/account/i);
  });

  it('edits fields; changing amount/date/description re-hashes and stays searchable', async () => {
    const acct = await account('generic');
    const created = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-05-01',
      amount: -1000,
      description: 'OLD',
    });
    const groceries = await catByName('Groceries');
    const updated = await backend.updateTransaction(created.id, {
      postedDate: '2024-05-02',
      amount: -1500,
      description: 'NEW',
      categoryId: groceries.id,
      notes: 'fixed',
    });
    expect(updated).toMatchObject({
      postedDate: '2024-05-02',
      amount: -1500,
      description: 'NEW',
      categoryId: groceries.id,
      notes: 'fixed',
    });
    expect((await backend.listTransactions({ search: 'new', limit: 10 })).total).toBe(1);
  });

  it('editing a row to match another does not violate the dedup index', async () => {
    const acct = await account('generic');
    const a = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-05-01',
      amount: -1000,
      description: 'A',
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-05-01',
      amount: -1000,
      description: 'B',
    });
    // Make A identical to B — salting means no unique (account, hash) collision.
    const updated = await backend.updateTransaction(a.id, { description: 'B' });
    expect(updated.description).toBe('B');
    expect((await backend.listTransactions({ limit: 10 })).total).toBe(2);
  });

  it('rejects an edit for an unknown transaction', async () => {
    await expect(backend.updateTransaction(9999, { amount: -1 })).rejects.toThrow(/transaction/i);
  });

  it('deletes a transaction', async () => {
    const acct = await account('generic');
    const created = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-05-01',
      amount: -100,
      description: 'X',
    });
    await backend.deleteTransaction(created.id);
    expect((await backend.listTransactions({ limit: 10 })).total).toBe(0);
  });

  it('bulk updates category/transfer and bulk deletes', async () => {
    const acct = await account('generic');
    const groceries = await catByName('Groceries');
    const ids: number[] = [];
    for (const d of ['A', 'B', 'C']) {
      const t = await backend.createTransaction({
        accountId: acct.id,
        postedDate: '2024-05-01',
        amount: -100,
        description: d,
      });
      ids.push(t.id);
    }
    const changed = await backend.bulkUpdateTransactions(ids.slice(0, 2), {
      categoryId: groceries.id,
      isTransfer: true,
    });
    expect(changed).toBe(2);
    const rows = (await backend.listTransactions({ limit: 10 })).rows;
    expect(rows.filter((r) => r.categoryId === groceries.id)).toHaveLength(2);
    expect(rows.filter((r) => r.isTransfer)).toHaveLength(2);

    const removed = await backend.bulkDeleteTransactions(ids);
    expect(removed).toBe(3);
    expect((await backend.listTransactions({ limit: 10 })).total).toBe(0);
  });

  it('bulk ops on an empty id list are no-ops', async () => {
    expect(await backend.bulkUpdateTransactions([], { isTransfer: true })).toBe(0);
    expect(await backend.bulkDeleteTransactions([])).toBe(0);
  });
});

describe('transaction splits', () => {
  const catId = async (name: string) =>
    (await backend.listCategories()).find((c) => c.name === name)!.id;

  it('reallocates spending across categories and leaves net worth unchanged', async () => {
    const acct = await backend.createAccount({
      name: 'chk',
      adapterId: 'generic',
      type: 'checking',
      startingBalance: 100000,
    });
    const food = await catId('Food & Dining');
    const groceries = await catId('Groceries');
    const gas = await catId('Gas & Fuel');
    const t = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-06-15',
      amount: -10000,
      description: 'COSTCO',
      categoryId: food,
    });

    // Before splitting, the whole $100 is attributed to the parent category.
    let spend = await backend.spendingByCategory({});
    expect(spend.find((s) => s.categoryId === food)?.total).toBe(10000);

    await backend.setTransactionSplits(t.id, [
      { categoryId: groceries, amount: -6000 },
      { categoryId: gas, amount: -4000 },
    ]);

    spend = await backend.spendingByCategory({});
    expect(spend.find((s) => s.categoryId === food)).toBeUndefined(); // parent category no longer counts
    expect(spend.find((s) => s.categoryId === groceries)?.total).toBe(6000);
    expect(spend.find((s) => s.categoryId === gas)?.total).toBe(4000);

    // Net worth is unaffected: 100000 - 10000 = 90000 (splits sum to the parent).
    const nw = await backend.netWorth({});
    expect(nw[nw.length - 1]!.total).toBe(90000);

    // The list surfaces the split count.
    const row = (await backend.listTransactions({ limit: 10 })).rows.find((r) => r.id === t.id)!;
    expect(row.splitCount).toBe(2);
  });

  it('rejects splits that do not sum to the transaction total', async () => {
    const acct = await account('generic');
    const groceries = await catId('Groceries');
    const t = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-06-15',
      amount: -10000,
      description: 'X',
    });
    await expect(
      backend.setTransactionSplits(t.id, [
        { categoryId: groceries, amount: -6000 },
        { categoryId: null, amount: -3000 },
      ]),
    ).rejects.toThrow(/sum/i);
    // Nothing was written on the rejected call.
    expect(await backend.listTransactionSplits(t.id)).toHaveLength(0);
  });

  it('re-splitting replaces prior lines; clearing restores the parent category', async () => {
    const acct = await account('generic');
    const groceries = await catId('Groceries');
    const gas = await catId('Gas & Fuel');
    const t = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-06-15',
      amount: -10000,
      description: 'X',
      categoryId: groceries,
    });
    await backend.setTransactionSplits(t.id, [
      { categoryId: groceries, amount: -7000 },
      { categoryId: gas, amount: -3000 },
    ]);
    // Re-split with different lines -> old lines are gone, not appended.
    await backend.setTransactionSplits(t.id, [
      { categoryId: groceries, amount: -6000 },
      { categoryId: gas, amount: -4000 },
    ]);
    expect(await backend.listTransactionSplits(t.id)).toHaveLength(2);

    await backend.clearTransactionSplits(t.id);
    expect(await backend.listTransactionSplits(t.id)).toHaveLength(0);
    // The parent's own category is used again once splits are gone.
    const spend = await backend.spendingByCategory({});
    expect(spend.find((s) => s.categoryId === groceries)?.total).toBe(10000);
  });

  it('deleting the parent cascades its splits', async () => {
    const acct = await account('generic');
    const groceries = await catId('Groceries');
    const gas = await catId('Gas & Fuel');
    const t = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-06-15',
      amount: -10000,
      description: 'X',
    });
    await backend.setTransactionSplits(t.id, [
      { categoryId: groceries, amount: -6000 },
      { categoryId: gas, amount: -4000 },
    ]);
    await backend.deleteTransaction(t.id);
    expect(await backend.listTransactionSplits(t.id)).toHaveLength(0);
  });

  it('rejects splits for an unknown transaction', async () => {
    await expect(
      backend.setTransactionSplits(9999, [{ categoryId: null, amount: -1 }]),
    ).rejects.toThrow(/transaction/i);
  });
});

describe('tags', () => {
  async function txn() {
    const acct = await account('generic');
    return backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-07-01',
      amount: -500,
      description: 'X',
    });
  }

  it('creates tags, rejects duplicates, and renames', async () => {
    const t = await backend.createTag('Vacation');
    expect(t).toMatchObject({ name: 'Vacation' });
    await expect(backend.createTag('  vacation  ')).resolves.toMatchObject({ name: 'vacation' }); // case-sensitive, distinct
    await expect(backend.createTag('Vacation')).rejects.toThrow(/exists/i);
    await expect(backend.createTag('   ')).rejects.toThrow(/required/i);

    const renamed = await backend.renameTag(t.id, 'Travel');
    expect(renamed.name).toBe('Travel');
    // Renaming onto an existing name is rejected.
    await backend.createTag('Work');
    await expect(backend.renameTag(t.id, 'Work')).rejects.toThrow(/exists/i);
  });

  it('sets a transaction’s tags (idempotent replace) and surfaces them on the row', async () => {
    const t = await txn();
    const a = await backend.createTag('a');
    const b = await backend.createTag('b');
    await backend.setTransactionTags(t.id, [a.id, b.id, a.id]); // duplicate id ignored
    let row = (await backend.listTransactions({ limit: 10 })).rows.find((r) => r.id === t.id)!;
    expect(row.tags.map((x) => x.name).sort()).toEqual(['a', 'b']);

    // Replacing the set removes the old tags.
    await backend.setTransactionTags(t.id, [b.id]);
    row = (await backend.listTransactions({ limit: 10 })).rows.find((r) => r.id === t.id)!;
    expect(row.tags.map((x) => x.name)).toEqual(['b']);
  });

  it('reports usage counts and filters transactions by tag', async () => {
    const acct = await account('generic');
    const t1 = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-07-01',
      amount: -100,
      description: 'ONE',
    });
    const t2 = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-07-02',
      amount: -200,
      description: 'TWO',
    });
    const travel = await backend.createTag('travel');
    const unused = await backend.createTag('unused');
    await backend.setTransactionTags(t1.id, [travel.id]);
    await backend.setTransactionTags(t2.id, [travel.id]);

    const tags = await backend.listTags();
    expect(tags.find((x) => x.id === travel.id)!.count).toBe(2);
    expect(tags.find((x) => x.id === unused.id)!.count).toBe(0);

    const filtered = await backend.listTransactions({ tagId: travel.id, limit: 10 });
    expect(filtered.total).toBe(2);
    const none = await backend.listTransactions({ tagId: unused.id, limit: 10 });
    expect(none.total).toBe(0);
  });

  it('deleting a tag removes it from its transactions', async () => {
    const t = await txn();
    const tag = await backend.createTag('temp');
    await backend.setTransactionTags(t.id, [tag.id]);
    await backend.deleteTag(tag.id);
    const row = (await backend.listTransactions({ limit: 10 })).rows.find((r) => r.id === t.id)!;
    expect(row.tags).toHaveLength(0);
    expect(await backend.listTags()).toHaveLength(0);
  });

  it('rejects setting tags on an unknown transaction', async () => {
    await expect(backend.setTransactionTags(9999, [])).rejects.toThrow(/transaction/i);
  });
});

describe('merchants', () => {
  it('derives a merchant for each imported transaction', async () => {
    const acct = await account('chase-credit');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });
    const rows = (await backend.listTransactions({ limit: 100 })).rows;
    expect(rows.filter((r) => r.merchant === 'Safeway')).toHaveLength(3);
    expect(rows.some((r) => r.merchant === 'Shell Oil')).toBe(true);
    expect(rows.some((r) => r.merchant === 'Rent Mgmt Co')).toBe(true);
  });

  it('groups spend by merchant with counts, descending, excluding income', async () => {
    const acct = await account('chase-credit');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });
    const byMerchant = await backend.spendingByMerchant({});

    const safeway = byMerchant.find((m) => m.merchant === 'Safeway')!;
    expect(safeway).toMatchObject({ count: 3, total: 8420 + 5175 + 7340 });
    // Rent is the biggest single expense, so it sorts first.
    expect(byMerchant[0]!.merchant).toBe('Rent Mgmt Co');
    // The income row (PAYROLL ACME INC, positive, uncategorized) is excluded.
    expect(byMerchant.some((m) => m.merchant.startsWith('Payroll'))).toBe(false);
  });

  it('filters transactions by merchant', async () => {
    const acct = await account('chase-credit');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });
    const page = await backend.listTransactions({ merchant: 'Safeway', limit: 10 });
    expect(page.total).toBe(3);
    expect(page.rows.every((r) => r.merchant === 'Safeway')).toBe(true);
  });

  it('derives on manual entry, honors an override, and re-derives on description edit', async () => {
    const acct = await account('generic');
    const t = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-07-01',
      amount: -1000,
      description: 'SHELL OIL 555',
    });
    expect(t.merchant).toBe('Shell Oil');

    const overridden = await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-07-01',
      amount: -1000,
      description: 'SHELL OIL 555',
      merchant: 'Shell',
    });
    expect(overridden.merchant).toBe('Shell');

    // Editing the description re-derives the merchant.
    const edited = await backend.updateTransaction(t.id, { description: 'SAFEWAY #123' });
    expect(edited.merchant).toBe('Safeway');
    // An explicit merchant on edit wins; clearing it re-derives from the current description.
    expect((await backend.updateTransaction(t.id, { merchant: 'Custom Co' })).merchant).toBe(
      'Custom Co',
    );
    expect((await backend.updateTransaction(t.id, { merchant: '' })).merchant).toBe('Safeway');
  });
});

describe('recurring', () => {
  it('detects a monthly recurring merchant from manual entries', async () => {
    const acct = await account('generic');
    for (const d of ['2024-01-10', '2024-02-10', '2024-03-10', '2024-04-10']) {
      await backend.createTransaction({
        accountId: acct.id,
        postedDate: d,
        amount: -1549,
        description: 'NETFLIX.COM',
      });
    }
    const recurring = await backend.listRecurring();
    const netflix = recurring.find((r) => r.merchant === 'Netflix.com')!;
    expect(netflix).toMatchObject({ cadence: 'monthly', occurrences: 4, amountVaries: false });
    expect(netflix.nextDate.startsWith('2024-05')).toBe(true);
  });

  it('excludes transfers from recurring detection', async () => {
    const acct = await account('generic');
    for (const d of ['2024-01-10', '2024-02-10', '2024-03-10']) {
      const t = await backend.createTransaction({
        accountId: acct.id,
        postedDate: d,
        amount: -50000,
        description: 'MOVE TO SAVINGS',
      });
      await backend.setTransactionTransfer(t.id, true);
    }
    expect(await backend.listRecurring()).toHaveLength(0);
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
    await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries.id,
    });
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

describe('budgets', () => {
  async function groceriesId() {
    return (await backend.listCategories()).find((c) => c.name === 'Groceries')!.id;
  }

  it('set / list / delete round-trip', async () => {
    const cat = await groceriesId();
    expect(await backend.listBudgets('2024-02')).toHaveLength(0);

    await backend.setBudget(cat, '2024-02', 50000);
    const listed = await backend.listBudgets('2024-02');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ categoryId: cat, amount: 50000, categoryName: 'Groceries' });

    // setBudget on the same (category, month) updates rather than duplicating.
    await backend.setBudget(cat, '2024-02', 60000);
    const after = await backend.listBudgets('2024-02');
    expect(after).toHaveLength(1);
    expect(after[0]!.amount).toBe(60000);

    await backend.deleteBudget(cat, '2024-02');
    expect(await backend.listBudgets('2024-02')).toHaveLength(0);
  });

  it('copyBudgets clones targets into a new month and upserts collisions', async () => {
    const cats = await backend.listCategories();
    const groceries = cats.find((c) => c.name === 'Groceries')!.id;
    const gas = cats.find((c) => c.name === 'Gas & Fuel')!.id;
    await backend.setBudget(groceries, '2024-01', 40000);
    await backend.setBudget(gas, '2024-01', 15000);
    // Pre-existing target in the destination month should be overwritten by the copy.
    await backend.setBudget(groceries, '2024-02', 99999);

    const copied = await backend.copyBudgets('2024-01', '2024-02');
    expect(copied).toBe(2);
    const feb = await backend.listBudgets('2024-02');
    expect(feb).toHaveLength(2);
    expect(feb.find((b) => b.categoryId === groceries)!.amount).toBe(40000);
    expect(feb.find((b) => b.categoryId === gas)!.amount).toBe(15000);

    // Copying from an empty month is a no-op.
    expect(await backend.copyBudgets('2023-12', '2024-03')).toBe(0);
  });

  it('a group budget on a parent category aggregates its whole subtree', async () => {
    const acct = await account('generic');
    const cats = await backend.listCategories();
    const food = cats.find((c) => c.name === 'Food & Dining')!;
    const groceries = cats.find((c) => c.name === 'Groceries')!;
    const restaurants = cats.find((c) => c.name === 'Restaurants')!;
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-02-05',
      amount: -4000,
      description: 'A',
      categoryId: groceries.id,
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-02-06',
      amount: -3000,
      description: 'B',
      categoryId: restaurants.id,
    });

    await backend.setBudget(food.id, '2024-02', 10000);
    const row = (await backend.budgetProgress('2024-02')).find((p) => p.categoryId === food.id)!;
    expect(row.actual).toBe(7000); // groceries 4000 + restaurants 3000 across the subtree
    expect(row.budget).toBe(10000);
    expect(row.remaining).toBe(3000);
  });

  it('rollover carries the unspent balance into later months', async () => {
    const acct = await account('generic');
    const groceries = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
    // Jan: budget 100.00 (rollover), spend 60.00 -> 40.00 leftover.
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-01-10',
      amount: -6000,
      description: 'Jan',
      categoryId: groceries.id,
    });
    await backend.setBudget(groceries.id, '2024-01', 10000, true);
    // Feb: budget 100.00 (rollover), spend 30.00.
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-02-10',
      amount: -3000,
      description: 'Feb',
      categoryId: groceries.id,
    });
    await backend.setBudget(groceries.id, '2024-02', 10000, true);

    const feb = (await backend.budgetProgress('2024-02')).find(
      (p) => p.categoryId === groceries.id,
    )!;
    expect(feb).toMatchObject({
      carryIn: 4000,
      baseBudget: 10000,
      budget: 14000,
      actual: 3000,
      remaining: 11000,
      rollover: true,
    });
  });

  it('does not carry when rollover is off', async () => {
    const acct = await account('generic');
    const groceries = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-01-10',
      amount: -6000,
      description: 'Jan',
      categoryId: groceries.id,
    });
    await backend.setBudget(groceries.id, '2024-01', 10000, false);
    await backend.setBudget(groceries.id, '2024-02', 10000, false);
    const feb = (await backend.budgetProgress('2024-02')).find(
      (p) => p.categoryId === groceries.id,
    )!;
    expect(feb).toMatchObject({ carryIn: 0, budget: 10000 });
  });

  it('progress counts only the target month, not adjacent months', async () => {
    const acct = await account('generic');
    const cat = await groceriesId();
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText:
        'Date,Description,Amount\n2024-01-31,SAFEWAY,-30.00\n2024-02-05,SAFEWAY,-45.00\n2024-03-01,SAFEWAY,-70.00\n',
      filename: 'g.csv',
    });
    await backend.createRule({ matcher: { descriptionContains: 'safeway' }, categoryId: cat });
    await backend.applyRules();
    await backend.setBudget(cat, '2024-02', 10000);

    const progress = await backend.budgetProgress('2024-02');
    const row = progress.find((p) => p.categoryId === cat)!;
    // Only the Feb 5 ($45) row counts — Jan 31 and Mar 1 are excluded.
    expect(row.actual).toBe(4500);
    expect(row.budget).toBe(10000);
    expect(row.remaining).toBe(5500);
    expect(row.over).toBe(false);
  });
});

describe('goals', () => {
  it("captures the linked accounts' balance as the baseline and tracks progress", async () => {
    const acct = await backend.createAccount({
      name: 'Savings',
      type: 'savings',
      startingBalance: 100_000,
    });
    const goal = await backend.createGoal({
      name: 'Emergency fund',
      accountIds: [acct.id],
      targetAmount: 200_000,
    });
    expect(goal.baselineAmount).toBe(100_000);
    expect(goal.currentAmount).toBe(100_000);
    expect(goal.progress).toBe(0);
    expect(goal.amountRemaining).toBe(100_000);

    // Money lands in the account -> the goal moves.
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-06-01',
      amount: 50_000,
      description: 'transfer in',
    });
    let [g] = await backend.listGoals();
    expect(g!.currentAmount).toBe(150_000);
    expect(g!.progress).toBeCloseTo(0.5);

    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-07-01',
      amount: 60_000,
      description: 'transfer in',
    });
    [g] = await backend.listGoals();
    expect(g!.complete).toBe(true);
    expect(g!.progress).toBe(1);
    expect(g!.onTrack).toBe(true);
  });

  it('handles a debt-payoff goal climbing from a negative balance toward zero', async () => {
    const loan = await backend.createAccount({
      name: 'Car loan',
      type: 'loan',
      startingBalance: -500_000,
    });
    await backend.createGoal({
      name: 'Pay off the car',
      kind: 'debt',
      accountIds: [loan.id],
      targetAmount: 0,
    });
    await backend.createTransaction({
      accountId: loan.id,
      postedDate: '2024-06-01',
      amount: 200_000,
      description: 'payment',
    });
    const [g] = await backend.listGoals();
    expect(g!.kind).toBe('debt');
    expect(g!.currentAmount).toBe(-300_000);
    expect(g!.progress).toBeCloseTo(0.4);
    expect(g!.amountRemaining).toBe(300_000);
  });

  it('sums across multiple linked accounts and drops deleted ones', async () => {
    const a = await backend.createAccount({ name: 'A', startingBalance: 10_000 });
    const b = await backend.createAccount({ name: 'B', startingBalance: 30_000 });
    const goal = await backend.createGoal({
      name: 'House',
      accountIds: [a.id, b.id],
      targetAmount: 100_000,
    });
    expect(goal.baselineAmount).toBe(40_000);
    expect(goal.accountIds).toEqual([a.id, b.id]);

    await backend.deleteAccount(b.id);
    const [g] = await backend.listGoals();
    expect(g!.accountIds).toEqual([a.id]);
    expect(g!.currentAmount).toBe(10_000); // the deleted account no longer counts
  });

  it('updates, archives, and deletes', async () => {
    const acct = await backend.createAccount({ name: 'Chk', startingBalance: 0 });
    const goal = await backend.createGoal({
      name: 'Trip',
      accountIds: [acct.id],
      targetAmount: 50_000,
      targetDate: '2099-06-01',
    });
    expect(goal.targetDate).toBe('2099-06-01');
    expect(goal.monthlyNeeded).not.toBeNull();

    const renamed = await backend.updateGoal(goal.id, {
      name: 'Big trip',
      targetAmount: 80_000,
      targetDate: null,
    });
    expect(renamed).toMatchObject({
      name: 'Big trip',
      targetAmount: 80_000,
      targetDate: null,
      monthlyNeeded: null,
    });

    // Archived goals sort last.
    const other = await backend.createGoal({
      name: 'Another',
      accountIds: [acct.id],
      targetAmount: 10_000,
    });
    await backend.updateGoal(other.id, { archived: true });
    const listed = await backend.listGoals();
    expect(listed.map((g) => g.name)).toEqual(['Big trip', 'Another']);
    expect(listed[1]!.archived).toBe(true);

    await backend.deleteGoal(goal.id);
    await backend.deleteGoal(other.id);
    expect(await backend.listGoals()).toHaveLength(0);
  });

  it('rejects a goal without linked accounts or with an unknown account', async () => {
    await expect(
      backend.createGoal({ name: 'X', accountIds: [], targetAmount: 1 }),
    ).rejects.toThrow(/at least one/i);
    await expect(
      backend.createGoal({ name: 'X', accountIds: [999], targetAmount: 1 }),
    ).rejects.toThrow(/unknown account/i);
    const acct = await backend.createAccount({ name: 'Chk' });
    await expect(
      backend.createGoal({ name: '  ', accountIds: [acct.id], targetAmount: 1 }),
    ).rejects.toThrow(/name/i);
  });

  it('survives an export / import round-trip', async () => {
    const acct = await backend.createAccount({ name: 'Chk', startingBalance: 5_000 });
    await backend.createGoal({
      name: 'Rainy day',
      accountIds: [acct.id],
      targetAmount: 42_000,
      notes: 'keep going',
    });
    const bundle = await backend.exportData();
    expect(bundle.version).toBeGreaterThanOrEqual(3); // goals first shipped in v3 bundles

    await backend.deleteGoal((await backend.listGoals())[0]!.id);
    expect(await backend.listGoals()).toHaveLength(0);

    await backend.importData(bundle);
    const [g] = await backend.listGoals();
    expect(g).toMatchObject({
      name: 'Rainy day',
      targetAmount: 42_000,
      notes: 'keep going',
      accountIds: [acct.id],
    });
  });
});

describe('bills', () => {
  /** ISO date `offset` days from today — bill status is computed against the real clock. */
  const iso = (offset: number) =>
    new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

  it('creates with defaults and validates input', async () => {
    const bill = await backend.createBill({ name: 'Rent', anchorDate: iso(3) });
    expect(bill).toMatchObject({
      name: 'Rent',
      cadence: 'monthly',
      amount: 0,
      autopay: false,
      archived: false,
    });
    expect(bill.dueDate).toBe(iso(3));
    expect(bill.paid).toBeNull(); // no merchant -> no auto-matching

    await expect(backend.createBill({ name: ' ', anchorDate: iso(0) })).rejects.toThrow(/name/i);
    await expect(backend.createBill({ name: 'X', anchorDate: '' })).rejects.toThrow(/due date/i);
    // Amounts are stored positive regardless of input sign.
    const neg = await backend.createBill({ name: 'Neg', anchorDate: iso(0), amount: -5000 });
    expect(neg.amount).toBe(5000);
  });

  it('marks a bill paid when a matching expense lands near the due date', async () => {
    const acct = await backend.createAccount({ name: 'Chk' });
    const bill = await backend.createBill({
      name: 'Rent',
      merchant: 'Rent Mgmt Co',
      amount: 150000,
      anchorDate: iso(2),
    });
    expect(bill.paid).toBe(false);

    await backend.createTransaction({
      accountId: acct.id,
      postedDate: iso(0),
      amount: -150000,
      description: 'RENT MGMT CO PAYMENT',
      merchant: 'Rent Mgmt Co',
    });
    const [after] = await backend.listBills();
    expect(after!.paid).toBe(true);
    expect(after!.paidDate).toBe(iso(0));
    expect(after!.overdue).toBe(false);
  });

  it('flags a recently missed due date as overdue', async () => {
    await backend.createBill({ name: 'Water', merchant: 'City Water', anchorDate: iso(-5) });
    const [b] = await backend.listBills();
    expect(b!.dueDate).toBe(iso(-5));
    expect(b!.overdue).toBe(true);
  });

  it('ignores transfers and income when matching payments', async () => {
    const acct = await backend.createAccount({ name: 'Chk' });
    await backend.createBill({ name: 'Card', merchant: 'Visa', anchorDate: iso(0) });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: iso(0),
      amount: -20000,
      description: 'VISA PAYMENT',
      merchant: 'Visa',
      isTransfer: true,
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: iso(0),
      amount: 20000,
      description: 'VISA REFUND',
      merchant: 'Visa',
    });
    const [b] = await backend.listBills();
    expect(b!.paid).toBe(false);
  });

  it('flags a past one-time bill without a merchant as a reminder', async () => {
    await backend.createBill({ name: 'Registration', cadence: 'once', anchorDate: iso(-10) });
    const [b] = await backend.listBills();
    expect(b!.paid).toBeNull();
    expect(b!.overdue).toBe(true);
  });

  it('sorts overdue first, then by due date, archived last', async () => {
    await backend.createBill({ name: 'Later', anchorDate: iso(20) });
    await backend.createBill({ name: 'Soon', anchorDate: iso(5) });
    await backend.createBill({ name: 'Missed', merchant: 'M', anchorDate: iso(-3) });
    const old = await backend.createBill({ name: 'Old', anchorDate: iso(1) });
    await backend.updateBill(old.id, { archived: true });

    const names = (await backend.listBills()).map((b) => b.name);
    expect(names).toEqual(['Missed', 'Soon', 'Later', 'Old']);
  });

  it('updates fields and survives an export / import round-trip', async () => {
    const bill = await backend.createBill({
      name: 'Web hosting',
      anchorDate: iso(7),
      amount: 1200,
      cadence: 'yearly',
    });
    const updated = await backend.updateBill(bill.id, {
      name: 'Hosting',
      autopay: true,
      notes: 'annual',
    });
    expect(updated).toMatchObject({
      name: 'Hosting',
      autopay: true,
      notes: 'annual',
      cadence: 'yearly',
    });

    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    await backend.deleteBill(bill.id);
    expect(await backend.listBills()).toHaveLength(0);

    await backend.importData(bundle);
    const [restored] = await backend.listBills();
    expect(restored).toMatchObject({
      name: 'Hosting',
      amount: 1200,
      cadence: 'yearly',
      autopay: true,
    });
  });
});

describe('alerts', () => {
  const iso = (offset: number) =>
    new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const thisMonth = new Date().toISOString().slice(0, 7);

  it('surfaces an overdue bill as a critical alert', async () => {
    await backend.createBill({ name: 'Water', merchant: 'City Water', anchorDate: iso(-5) });
    const alerts = await backend.listAlerts();
    const bill = alerts.find((a) => a.kind === 'bill-overdue');
    expect(bill).toMatchObject({ severity: 'critical', title: 'Water' });
  });

  it('surfaces an over-budget category as a warning with the overage', async () => {
    const acct = await backend.createAccount({
      name: 'Chk',
      type: 'checking',
      startingBalance: 100000,
    });
    const dining = await backend.createCategory({ name: 'Dining', kind: 'expense' });
    await backend.setBudget(dining.id, thisMonth, 10000);
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: iso(0),
      amount: -16000,
      description: 'RESTAURANT',
      categoryId: dining.id,
    });

    const over = (await backend.listAlerts()).find((a) => a.kind === 'budget-over');
    expect(over).toMatchObject({ severity: 'warning', title: 'Dining', amount: 6000 });
  });

  it('surfaces a negative spendable balance but never a credit card', async () => {
    await backend.createAccount({ name: 'Overdrawn', type: 'checking', startingBalance: -2500 });
    await backend.createAccount({ name: 'Visa', type: 'credit_card', startingBalance: -500000 });

    const alerts = await backend.listAlerts();
    const low = alerts.filter((a) => a.kind === 'low-balance');
    expect(low).toHaveLength(1);
    expect(low[0]).toMatchObject({ title: 'Overdrawn', amount: -2500 });
  });

  it('surfaces an upcoming reward-category activation reminder', async () => {
    await backend.saveRewardCategoryElection({
      key: 'paypal-monthly-category',
      effectiveFrom: iso(3),
      effectiveTo: iso(30),
      categoryIds: ['groceries'],
      maxSelections: 1,
    });
    const reminder = (await backend.listAlerts()).find(
      (alert) => alert.kind === 'reward-election-due',
    );
    expect(reminder).toMatchObject({ severity: 'warning', days: 3 });
  });

  it('surfaces a missing current selectable-card election', async () => {
    const account = await backend.createAccount({ name: 'Cash+', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'us-bank-cash-plus' });
    const missing = (await backend.listAlerts()).find(
      (alert) => alert.kind === 'reward-selection-missing',
    );
    expect(missing).toMatchObject({
      severity: 'warning',
      title: 'U.S. Bank Cash+: U.S. Bank Cash+ quarterly category selection',
    });
  });

  it('surfaces evaluator-backed cap readiness, persists dismissal, and restores it from backup', async () => {
    const account = await backend.createAccount({ name: 'Cap card', type: 'credit_card' });
    await backend.setAccountProductLink(account.id, { productId: 'amex-blue-cash-everyday' });
    await backend.createTransaction({
      accountId: account.id,
      postedDate: iso(0),
      amount: -540_000,
      description: 'Whole Foods Market',
    });
    const cap = (await backend.listAlerts()).find((alert) => alert.kind === 'reward-cap-near');
    expect(cap).toMatchObject({
      severity: 'info',
      title: 'Cap card: Blue Cash Everyday Card reward cap',
      amount: 60_000,
      evidenceDate: iso(0),
    });
    expect(cap?.reason).toContain('cap');
    await backend.dismissAlert(cap!.id);
    expect((await backend.listAlerts()).some((alert) => alert.id === cap!.id)).toBe(false);
    expect((await backend.listAlertDismissals()).map((row) => row.alertId)).toContain(cap!.id);
    await backend.restoreAlert(cap!.id);
    expect((await backend.listAlerts()).some((alert) => alert.id === cap!.id)).toBe(true);
    await backend.dismissAlert(cap!.id);
    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(bundle.alertDismissals).toEqual(
      expect.arrayContaining([expect.objectContaining({ alertId: cap!.id })]),
    );
    await backend.importData({ ...bundle, alertDismissals: [] });
    expect(await backend.listAlertDismissals()).toEqual([]);
    await backend.importData(bundle);
    expect((await backend.listAlertDismissals()).map((row) => row.alertId)).toContain(cap!.id);
    expect((await backend.listAlerts()).some((alert) => alert.id === cap!.id)).toBe(false);
  });

  it('stores explicit local reward-readiness alert preferences', async () => {
    expect(await backend.getAlertPreferences()).toEqual({
      rewardElectionDueDays: 14,
      rewardCapNearFraction: 0.9,
    });
    expect(
      await backend.saveAlertPreferences({ rewardElectionDueDays: 30, rewardCapNearFraction: 0.8 }),
    ).toEqual({ rewardElectionDueDays: 30, rewardCapNearFraction: 0.8 });
    await expect(backend.saveAlertPreferences({ rewardCapNearFraction: 1.1 })).rejects.toThrow(
      /threshold/i,
    );
  });

  it('returns nothing when all is well', async () => {
    await backend.createAccount({ name: 'Chk', type: 'checking', startingBalance: 500000 });
    expect(await backend.listAlerts()).toEqual([]);
  });
});

describe('attachments', () => {
  // "hello" in base64 — 5 bytes decoded.
  const HELLO = Buffer.from('hello').toString('base64');

  async function txn() {
    const acct = await backend.createAccount({ name: 'Chk' });
    return backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-01-01',
      amount: -1000,
      description: 'LUNCH',
    });
  }

  it('adds, lists, reads, and counts attachments', async () => {
    const t = await txn();
    const added = await backend.addAttachment(t.id, {
      filename: 'receipt.png',
      mimeType: 'image/png',
      data: HELLO,
    });
    expect(added).toMatchObject({
      transactionId: t.id,
      filename: 'receipt.png',
      mimeType: 'image/png',
      size: 5,
    });

    const list = await backend.listAttachments(t.id);
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('data'); // metadata only

    const full = await backend.readAttachment(added.id);
    expect(full!.data).toBe(HELLO);

    // The transaction list reflects the attachment count.
    const [row] = (await backend.listTransactions({ limit: 10 })).rows.filter((r) => r.id === t.id);
    expect(row!.attachmentCount).toBe(1);
  });

  it('deletes an attachment and updates the count', async () => {
    const t = await txn();
    const a = await backend.addAttachment(t.id, { filename: 'a.pdf', data: HELLO });
    await backend.deleteAttachment(a.id);
    expect(await backend.listAttachments(t.id)).toHaveLength(0);
    expect(await backend.readAttachment(a.id)).toBeNull();
  });

  it('cascades away when its transaction is deleted', async () => {
    const t = await txn();
    const a = await backend.addAttachment(t.id, { filename: 'a.png', data: HELLO });
    await backend.deleteTransaction(t.id);
    expect(await backend.readAttachment(a.id)).toBeNull();
  });

  it('validates input', async () => {
    const t = await txn();
    await expect(backend.addAttachment(t.id, { filename: ' ', data: HELLO })).rejects.toThrow(
      /filename/i,
    );
    await expect(backend.addAttachment(t.id, { filename: 'x', data: '' })).rejects.toThrow(
      /empty/i,
    );
    await expect(backend.addAttachment(999, { filename: 'x', data: HELLO })).rejects.toThrow(
      /unknown transaction/i,
    );
  });

  it('survives an export / import round-trip', async () => {
    const t = await txn();
    await backend.addAttachment(t.id, {
      filename: 'receipt.png',
      mimeType: 'image/png',
      data: HELLO,
    });
    const bundle = await backend.exportData();
    expect(bundle.version).toBe(EXPORT_VERSION);
    expect(bundle.attachments).toHaveLength(1);

    await backend.importData(bundle);
    const restored = await backend.listAttachments(t.id);
    expect(restored).toHaveLength(1);
    const full = await backend.readAttachment(restored[0]!.id);
    expect(full!.data).toBe(HELLO);
  });
});

describe('data export / import', () => {
  it('round-trips the whole dataset (export -> mutate -> import restores identically)', async () => {
    const acct = await backend.createAccount({
      name: 'Chk',
      adapterId: 'generic',
      type: 'checking',
      startingBalance: 1000,
    });
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,SAFEWAY,-40.00\n2024-01-02,PAYCHECK,1500.00\n',
      filename: 'x.csv',
    });
    const groceries = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
    await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries.id,
    });
    await backend.applyRules();
    await backend.setBudget(groceries.id, '2024-01', 20000);

    const bundle = await backend.exportData();
    const accountsBefore = await backend.listAccounts();
    const txnsBefore = (await backend.listTransactions({ limit: 100 })).rows;
    const rulesBefore = await backend.listRules();
    const budgetsBefore = await backend.listBudgets('2024-01');

    // Destroy some state (cascades transactions + import batches away).
    await backend.deleteAccount(acct.id);
    expect((await backend.listTransactions({ limit: 100 })).total).toBe(0);

    // Restore from the bundle.
    await backend.importData(bundle);
    expect(await backend.listAccounts()).toEqual(accountsBefore);
    expect((await backend.listTransactions({ limit: 100 })).rows).toEqual(txnsBefore);
    expect(await backend.listRules()).toEqual(rulesBefore);
    expect(await backend.listBudgets('2024-01')).toEqual(budgetsBefore);

    // A re-export equals the original (ignoring the timestamp) — a true round-trip.
    const after = await backend.exportData();
    expect(after.accounts).toEqual(bundle.accounts);
    expect(after.categories).toEqual(bundle.categories);
    expect(after.transactions).toEqual(bundle.transactions);
    expect(after.rules).toEqual(bundle.rules);
    expect(after.budgets).toEqual(bundle.budgets);
    expect(handle.sqlite.pragma('foreign_key_check')).toEqual([]);
    expect(handle.sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
  });

  it('rejects malformed table payloads before changing the active dataset', async () => {
    const acct = await backend.createAccount({ name: 'Keep me', type: 'checking' });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-02-01',
      amount: -1234,
      description: 'Existing row',
    });
    const before = await backend.exportData();

    const missingTable = { ...before, accounts: undefined } as unknown as ExportBundle;
    await expect(backend.importData(missingTable)).rejects.toThrow(/accounts must be an array/i);

    const wrongRowType = {
      ...before,
      transactions: (before.transactions as Record<string, unknown>[]).map((row) => ({
        ...row,
        amount: '12.34',
      })),
    } as ExportBundle;
    await expect(backend.importData(wrongRowType)).rejects.toThrow(
      /transactions\[0\]\.amount has the wrong type/i,
    );

    const after = await backend.exportData();
    expect({ ...after, exportedAt: before.exportedAt }).toEqual(before);
  });

  it('rolls back a structurally valid restore that violates referential integrity', async () => {
    const acct = await backend.createAccount({ name: 'Still here', type: 'checking' });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-03-01',
      amount: 500,
      description: 'Protected row',
    });
    const before = await backend.exportData();
    const dangling = {
      ...before,
      transactions: (before.transactions as Record<string, unknown>[]).map((row) => ({
        ...row,
        accountId: 999_999,
      })),
    } as ExportBundle;

    await expect(backend.importData(dangling)).rejects.toThrow(/foreign key/i);
    const after = await backend.exportData();
    expect({ ...after, exportedAt: before.exportedAt }).toEqual(before);
  });

  it('rejects a bundle with an unsupported version', async () => {
    await expect(
      backend.importData({ version: 99 } as unknown as Parameters<typeof backend.importData>[0]),
    ).rejects.toThrow(/version/i);
  });
});

describe('accounts', () => {
  it('edits an account with a partial patch, leaving other fields intact', async () => {
    const acct = await backend.createAccount({
      name: 'Old',
      institution: 'Chase',
      type: 'checking',
      adapterId: 'generic',
      startingBalance: 1000,
    });

    const updated = await backend.updateAccount(acct.id, {
      name: 'New Name',
      type: 'savings',
      startingBalance: 250000,
      startingBalanceDate: '2024-01-01',
    });
    expect(updated).toMatchObject({
      id: acct.id,
      name: 'New Name',
      type: 'savings',
      startingBalance: 250000,
      startingBalanceDate: '2024-01-01',
      institution: 'Chase', // untouched
      adapterId: 'generic', // untouched
    });

    // The change is persisted, not just returned.
    const listed = (await backend.listAccounts()).find((a) => a.id === acct.id)!;
    expect(listed.name).toBe('New Name');
    expect(listed.startingBalance).toBe(250000);
  });
});

describe('account balances', () => {
  const today = () => new Date().toISOString().slice(0, 10);

  /** Post a manual transaction directly, bypassing import/dedup. */
  const post = (accountId: number, postedDate: string, amount: number) =>
    backend.createTransaction({ accountId, postedDate, amount, description: 'x' });

  it('reports the starting balance when there is no activity', async () => {
    const acct = await backend.createAccount({ name: 'Fresh', startingBalance: 50_000 });
    const listed = (await backend.listAccounts()).find((a) => a.id === acct.id)!;
    expect(listed.balance).toBe(50_000);
    expect(listed.transactionCount).toBe(0);
    expect(listed.lastTransactionDate).toBeNull();
    expect(listed.balanceAsOf).toBe(today());
  });

  it('adds transactions to the starting balance', async () => {
    const acct = await backend.createAccount({ name: 'Main', startingBalance: 100_000 });
    await post(acct.id, '2024-01-05', -25_000);
    await post(acct.id, '2024-01-09', 5_000);

    const listed = (await backend.listAccounts()).find((a) => a.id === acct.id)!;
    expect(listed.balance).toBe(80_000);
    expect(listed.transactionCount).toBe(2);
    expect(listed.lastTransactionDate).toBe('2024-01-09');
  });

  it('treats a dated starting balance as a closing balance', async () => {
    const acct = await backend.createAccount({
      name: 'Seeded',
      startingBalance: 100_000,
      startingBalanceDate: '2024-02-01',
    });
    // Already inside the seed — must not be applied again.
    await post(acct.id, '2024-01-20', -99_999);
    await post(acct.id, '2024-02-01', -99_999);
    // After the seed — counts.
    await post(acct.id, '2024-02-02', -10_000);

    const listed = (await backend.listAccounts()).find((a) => a.id === acct.id)!;
    expect(listed.balance).toBe(90_000);
  });

  it('returns a fresh balance from createAccount and updateAccount', async () => {
    const created = await backend.createAccount({ name: 'A', startingBalance: 7_000 });
    expect(created.balance).toBe(7_000);

    await post(created.id, '2024-03-01', -2_000);
    const updated = await backend.updateAccount(created.id, { name: 'B' });
    expect(updated.balance).toBe(5_000);
  });

  it('classifies each account by class and liquidity tier', async () => {
    await backend.createAccount({ name: 'Wallet', type: 'cash' });
    await backend.createAccount({ name: 'Checking', type: 'checking' });
    await backend.createAccount({ name: 'Savings', type: 'savings' });
    await backend.createAccount({ name: 'Card', type: 'credit_card' });

    const byName = new Map((await backend.listAccounts()).map((a) => [a.name, a]));
    expect(byName.get('Wallet')).toMatchObject({ accountClass: 'cash', liquidityTier: 'on_hand' });
    expect(byName.get('Checking')).toMatchObject({
      accountClass: 'cash',
      liquidityTier: 'available',
    });
    expect(byName.get('Savings')).toMatchObject({ accountClass: 'cash', liquidityTier: 'near' });
    expect(byName.get('Card')).toMatchObject({ accountClass: 'credit', liquidityTier: null });
  });

  it('summarizes cash on hand and keeps credit out of it', async () => {
    const checking = await backend.createAccount({ name: 'Checking', startingBalance: 800_000 });
    const card = await backend.createAccount({ name: 'Card', type: 'credit_card' });
    await post(card.id, '2024-01-02', -600_000);

    const summary = await backend.balanceSummary();
    expect(summary.currencies).toEqual(['USD']);
    const usd = summary.byCurrency.USD!;
    expect(usd.cashOnHand).toBe(800_000);
    expect(usd.credit).toBe(-600_000);
    expect(usd.netWorth).toBe(200_000);
    expect(checking.currency).toBe('USD');
  });

  it('never adds one currency to another', async () => {
    await backend.createAccount({ name: 'US', currency: 'USD', startingBalance: 100_000 });
    await backend.createAccount({ name: 'JP', currency: 'JPY', startingBalance: 40_000 });

    const summary = await backend.balanceSummary();
    expect(summary.currencies).toEqual(['JPY', 'USD']);
    expect(summary.byCurrency.USD!.cashOnHand).toBe(100_000);
    expect(summary.byCurrency.JPY!.cashOnHand).toBe(40_000);
  });

  it('returns a daily balance history carried through inactive days', async () => {
    const acct = await backend.createAccount({
      name: 'History',
      startingBalance: 100_000,
      startingBalanceDate: '2024-01-01',
    });
    await post(acct.id, '2024-01-03', -40_000);

    const points = await backend.accountBalanceHistory(acct.id, {
      from: '2024-01-01',
      to: '2024-01-05',
    });
    expect(points).toEqual([
      { date: '2024-01-01', balance: 100_000 },
      { date: '2024-01-02', balance: 100_000 },
      { date: '2024-01-03', balance: 60_000 },
      { date: '2024-01-04', balance: 60_000 },
      { date: '2024-01-05', balance: 60_000 },
    ]);
  });

  it('rejects history for an unknown account', async () => {
    await expect(backend.accountBalanceHistory(9999)).rejects.toThrow(/Unknown account/);
  });

  it('computes a running balance for a single-account query', async () => {
    const acct = await backend.createAccount({ name: 'Register', startingBalance: 100_000 });
    await post(acct.id, '2024-01-02', -10_000);
    await post(acct.id, '2024-01-03', -5_000);
    await post(acct.id, '2024-01-04', 20_000);

    const page = await backend.listTransactions({ accountIds: [acct.id] });
    expect(page.registerScoped).toBe(true);
    // Rows come back newest-first; the balance is the balance *after* each row.
    const byDate = new Map(page.rows.map((r) => [r.postedDate, r.runningBalance]));
    expect(byDate.get('2024-01-02')).toBe(90_000);
    expect(byDate.get('2024-01-03')).toBe(85_000);
    expect(byDate.get('2024-01-04')).toBe(105_000);
  });

  it('continues the running balance correctly onto a second page', async () => {
    const acct = await backend.createAccount({ name: 'Paged', startingBalance: 0 });
    for (let day = 1; day <= 5; day++) {
      await post(acct.id, `2024-01-0${day}`, 1_000);
    }
    // Newest-first, so page 2 holds the two oldest rows.
    const page2 = await backend.listTransactions({ accountIds: [acct.id], limit: 3, offset: 3 });
    const byDate = new Map(page2.rows.map((r) => [r.postedDate, r.runningBalance]));
    expect(byDate.get('2024-01-02')).toBe(2_000);
    expect(byDate.get('2024-01-01')).toBe(1_000);
  });

  it('excludes rows already inside a dated starting balance', async () => {
    const acct = await backend.createAccount({
      name: 'Seeded register',
      startingBalance: 50_000,
      startingBalanceDate: '2024-02-01',
    });
    await post(acct.id, '2024-01-15', -1_000); // inside the seed
    await post(acct.id, '2024-02-02', -2_000);

    const page = await backend.listTransactions({ accountIds: [acct.id] });
    const byDate = new Map(page.rows.map((r) => [r.postedDate, r.runningBalance]));
    expect(byDate.get('2024-02-02')).toBe(48_000);
    // A row the seed already accounts for has no running balance of its own.
    expect(byDate.get('2024-01-15')).toBeNull();
  });

  it('withholds the running balance when the query spans accounts', async () => {
    const a = await backend.createAccount({ name: 'A' });
    const b = await backend.createAccount({ name: 'B' });
    await post(a.id, '2024-01-02', -1_000);
    await post(b.id, '2024-01-02', -1_000);

    const all = await backend.listTransactions({});
    expect(all.registerScoped).toBe(false);
    expect(all.rows.every((r) => r.runningBalance === null)).toBe(true);

    const two = await backend.listTransactions({ accountIds: [a.id, b.id] });
    expect(two.registerScoped).toBe(false);
  });

  it('withholds the running balance when a filter hides rows', async () => {
    const acct = await backend.createAccount({ name: 'Filtered', startingBalance: 10_000 });
    await post(acct.id, '2024-01-02', -1_000);
    await post(acct.id, '2024-01-03', -2_000);
    const cats = await backend.listCategories();
    const groceries = cats.find((c) => c.name === 'Groceries')!;

    // A category filter shows a subset, so a balance column would not reconcile
    // with the amounts beside it.
    const filtered = await backend.listTransactions({
      accountIds: [acct.id],
      categoryId: groceries.id,
    });
    expect(filtered.registerScoped).toBe(false);

    const searched = await backend.listTransactions({ accountIds: [acct.id], search: 'x' });
    expect(searched.registerScoped).toBe(false);
  });

  it('still reports a running balance under a date filter', async () => {
    const acct = await backend.createAccount({ name: 'Dated', startingBalance: 10_000 });
    await post(acct.id, '2024-01-02', -1_000);
    await post(acct.id, '2024-02-02', -2_000);

    // A date range narrows the window but every balance shown is still true.
    const page = await backend.listTransactions({ accountIds: [acct.id], from: '2024-02-01' });
    expect(page.registerScoped).toBe(true);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]!.runningBalance).toBe(7_000);
  });

  it('keeps each account independent in the batch balance pass (regression)', async () => {
    const a = await backend.createAccount({ name: 'A', startingBalance: 10_000 });
    await backend.createAccount({ name: 'B', startingBalance: 20_000 });
    await post(a.id, '2024-01-02', -5_000);

    const byName = new Map((await backend.listAccounts()).map((x) => [x.name, x]));
    expect(byName.get('A')!.balance).toBe(5_000);
    expect(byName.get('B')!.balance).toBe(20_000);
  });
});

describe('reconciliation', () => {
  const post = (accountId: number, postedDate: string, amount: number) =>
    backend.createTransaction({ accountId, postedDate, amount, description: 'x' });

  it('records an assertion that matches the ledger', async () => {
    const acct = await backend.createAccount({ name: 'Bank', startingBalance: 100_000 });
    await post(acct.id, '2024-01-02', -10_000);

    const result = await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-01-31',
      assertedBalance: 90_000,
    });
    expect(result.status).toBe('balanced');
    expect(result.delta).toBe(0);
    expect(result.assertion.adjustmentTxnId).toBeNull();
  });

  it('measures a gap without changing anything when no adjustment is asked for', async () => {
    const acct = await backend.createAccount({ name: 'Bank', startingBalance: 100_000 });

    const result = await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-01-31',
      assertedBalance: 82_000,
    });
    expect(result.status).toBe('over');
    expect(result.delta).toBe(-18_000);
    expect(result.assertion.adjustmentTxnId).toBeNull();

    // The ledger is untouched — an assertion is evidence, not a correction.
    const listed = (await backend.listAccounts()).find((a) => a.id === acct.id)!;
    expect(listed.balance).toBe(100_000);
  });

  it('files a bank adjustment as a transfer so it never distorts spending', async () => {
    const acct = await backend.createAccount({
      name: 'Bank',
      type: 'checking',
      startingBalance: 100_000,
    });

    const result = await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-01-31',
      assertedBalance: 82_000,
      createAdjustment: true,
    });
    expect(result.assertion.adjustmentTxnId).not.toBeNull();

    const page = await backend.listTransactions({ accountIds: [acct.id] });
    const adj = page.rows.find((r) => r.id === result.assertion.adjustmentTxnId)!;
    expect(adj.amount).toBe(-18_000);
    expect(adj.isTransfer).toBe(true);
    expect(adj.source).toBe('manual');

    const cats = await backend.listCategories();
    expect(cats.find((c) => c.id === adj.categoryId)).toMatchObject({
      name: 'Adjustment',
      kind: 'transfer',
    });

    // The ledger now agrees with reality.
    const listed = (await backend.listAccounts()).find((a) => a.id === acct.id)!;
    expect(listed.balance).toBe(82_000);
  });

  it('files a wallet shortfall as real spending, not a transfer', async () => {
    const wallet = await backend.createAccount({
      name: 'Wallet',
      type: 'cash',
      startingBalance: 22_000,
    });

    // Counted $40 against a ledger saying $220 — $180 of cash really was spent.
    const result = await backend.reconcileAccount({
      accountId: wallet.id,
      asOfDate: '2024-01-31',
      assertedBalance: 4_000,
      createAdjustment: true,
    });
    expect(result.delta).toBe(-18_000);

    const page = await backend.listTransactions({ accountIds: [wallet.id] });
    const adj = page.rows.find((r) => r.id === result.assertion.adjustmentTxnId)!;
    expect(adj.isTransfer).toBe(false);

    const cats = await backend.listCategories();
    expect(cats.find((c) => c.id === adj.categoryId)).toMatchObject({
      name: 'Cash spending',
      kind: 'expense',
    });
  });

  it('files a wallet surplus as income', async () => {
    const wallet = await backend.createAccount({
      name: 'Wallet',
      type: 'cash',
      startingBalance: 4_000,
    });
    const result = await backend.reconcileAccount({
      accountId: wallet.id,
      asOfDate: '2024-01-31',
      assertedBalance: 22_000,
      createAdjustment: true,
    });
    expect(result.delta).toBe(18_000);

    const cats = await backend.listCategories();
    const page = await backend.listTransactions({ accountIds: [wallet.id] });
    const adj = page.rows.find((r) => r.id === result.assertion.adjustmentTxnId)!;
    expect(cats.find((c) => c.id === adj.categoryId)).toMatchObject({
      name: 'Cash income',
      kind: 'income',
    });
  });

  it('reuses a category it already created rather than making twins', async () => {
    const acct = await backend.createAccount({ name: 'Bank', startingBalance: 100_000 });
    const before = (await backend.listCategories()).length;

    await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-01-31',
      assertedBalance: 90_000,
      createAdjustment: true,
    });
    const after = (await backend.listCategories()).length;
    expect(after).toBe(before + 1);

    await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-02-28',
      assertedBalance: 80_000,
      createAdjustment: true,
    });
    expect((await backend.listCategories()).length).toBe(after);
  });

  it('does not hijack a same-named category of a different kind', async () => {
    const acct = await backend.createAccount({ name: 'Bank', startingBalance: 100_000 });
    // A user who already has an *expense* "Adjustment" must keep it separate
    // from the transfer-kind one reconciliation needs.
    const mine = await backend.createCategory({ name: 'Adjustment', kind: 'expense' });

    const result = await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-01-31',
      assertedBalance: 90_000,
      createAdjustment: true,
    });
    const page = await backend.listTransactions({ accountIds: [acct.id] });
    const adj = page.rows.find((r) => r.id === result.assertion.adjustmentTxnId)!;
    expect(adj.categoryId).not.toBe(mine.id);

    const cats = await backend.listCategories();
    expect(cats.find((c) => c.id === adj.categoryId)!.kind).toBe('transfer');
  });

  it('honours an explicit category override', async () => {
    const wallet = await backend.createAccount({
      name: 'Wallet',
      type: 'cash',
      startingBalance: 10_000,
    });
    const cats = await backend.listCategories();
    const groceries = cats.find((c) => c.name === 'Groceries')!;

    const result = await backend.reconcileAccount({
      accountId: wallet.id,
      asOfDate: '2024-01-31',
      assertedBalance: 6_000,
      createAdjustment: true,
      categoryId: groceries.id,
    });
    const page = await backend.listTransactions({ accountIds: [wallet.id] });
    const adj = page.rows.find((r) => r.id === result.assertion.adjustmentTxnId)!;
    expect(adj.categoryId).toBe(groceries.id);
  });

  it('keeps assertions append-only, newest first', async () => {
    const acct = await backend.createAccount({ name: 'Bank', startingBalance: 100_000 });
    await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-01-31',
      assertedBalance: 90_000,
    });
    await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-02-29',
      assertedBalance: 80_000,
    });

    const history = await backend.listBalanceAssertions(acct.id);
    expect(history).toHaveLength(2);
    expect(history[0]!.asOfDate).toBe('2024-02-29');
    expect(history[1]!.asOfDate).toBe('2024-01-31');
  });

  it('rejects an unknown account', async () => {
    await expect(
      backend.reconcileAccount({ accountId: 9999, asOfDate: '2024-01-31', assertedBalance: 0 }),
    ).rejects.toThrow(/Unknown account/);
  });

  it('raises a drift alert for an unresolved gap, and clears it once adjusted', async () => {
    const acct = await backend.createAccount({ name: 'Drifty', startingBalance: 100_000 });
    await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-01-31',
      assertedBalance: 82_000,
    });

    const drift = (await backend.listAlerts()).filter((a) => a.kind === 'balance-drift');
    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({ title: 'Drifty', amount: -18_000, date: '2024-01-31' });

    // A newer record that closes the gap supersedes the older one.
    await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-02-29',
      assertedBalance: 82_000,
      createAdjustment: true,
    });
    expect((await backend.listAlerts()).filter((a) => a.kind === 'balance-drift')).toHaveLength(0);
  });

  it('stays quiet when the newest record agrees', async () => {
    const acct = await backend.createAccount({ name: 'Tidy', startingBalance: 100_000 });
    await backend.reconcileAccount({
      accountId: acct.id,
      asOfDate: '2024-01-31',
      assertedBalance: 100_000,
    });
    expect((await backend.listAlerts()).filter((a) => a.kind === 'balance-drift')).toHaveLength(0);
  });
});

describe('balance check on import', () => {
  it("turns the CSV's own balance column into an assertion", async () => {
    // BofA's fixture carries a "Running Bal." column; its newest row is
    // 03/09/2024 closing at 2,400.70.
    const acct = await backend.createAccount({
      name: 'BofA',
      adapterId: 'bofa-bank',
      type: 'checking',
      startingBalance: 0,
    });
    const result = await backend.commitImport({
      accountId: acct.id,
      adapterId: 'bofa-bank',
      csvText: fixture('bofa-bank-sample.csv'),
      filename: 'bofa-bank-sample.csv',
    });

    expect(result.balanceCheck).not.toBeNull();
    expect(result.balanceCheck).toMatchObject({
      asOfDate: '2024-03-09',
      assertedBalance: 240_070,
      source: 'csv_balance_column',
    });
    // Starting balance was 0, so the ledger is short by the opening balance the
    // statement implies — exactly the drift this is meant to surface.
    expect(result.balanceCheck!.computedBalance).toBe(140_070);
    expect(result.balanceCheck!.status).toBe('short');
    // Evidence only: importing never silently adjusts the ledger.
    expect(result.balanceCheck!.adjustmentTxnId).toBeNull();
  });

  it('agrees when the starting balance is right', async () => {
    const acct = await backend.createAccount({
      name: 'BofA',
      adapterId: 'bofa-bank',
      startingBalance: 100_000, // the statement's opening balance
    });
    const result = await backend.commitImport({
      accountId: acct.id,
      adapterId: 'bofa-bank',
      csvText: fixture('bofa-bank-sample.csv'),
      filename: 'bofa-bank-sample.csv',
    });
    expect(result.balanceCheck!.status).toBe('balanced');
    expect(result.balanceCheck!.delta).toBe(0);
  });

  it('says nothing when the file has no balance column', async () => {
    const acct = await backend.createAccount({ name: 'Chase', adapterId: 'chase-credit' });
    const result = await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'chase-sample.csv',
    });
    expect(result.balanceCheck ?? null).toBeNull();
  });

  it('does not stack identical evidence when the same file is re-imported', async () => {
    const acct = await backend.createAccount({ name: 'BofA', adapterId: 'bofa-bank' });
    const req = {
      accountId: acct.id,
      adapterId: 'bofa-bank',
      csvText: fixture('bofa-bank-sample.csv'),
      filename: 'bofa-bank-sample.csv',
    };
    await backend.commitImport(req);
    const second = await backend.commitImport({ ...req, filename: 'bofa-bank-sample (1).csv' });

    expect(second.balanceCheck ?? null).toBeNull();
    expect(await backend.listBalanceAssertions(acct.id)).toHaveLength(1);
  });
});

describe('review queue', () => {
  // Import a base row, then a same date+amount row with a different description,
  // which the deduper flags for review.
  async function seedReview() {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,STORE A,-10.00\n',
      filename: 'a.csv',
    });
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,STORE B,-10.00\n',
      filename: 'b.csv',
    });
    return acct;
  }

  it('pairs each flagged row with the existing row it resembles', async () => {
    await seedReview();
    expect(await backend.reviewCount()).toBe(1);
    const queue = await backend.listReviewQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0]!.transaction.description).toBe('STORE B');
    expect(queue[0]!.matches).toHaveLength(1);
    expect(queue[0]!.matches[0]!.description).toBe('STORE A');
  });

  it('keep clears the flag; count reflects the change', async () => {
    await seedReview();
    const item = (await backend.listReviewQueue())[0]!;
    await backend.resolveReview(item.transaction.id, true);
    expect(await backend.reviewCount()).toBe(0);
    expect(await backend.listReviewQueue()).toHaveLength(0);
    // The row is still present, just no longer flagged.
    expect((await backend.listTransactions({ limit: 10 })).total).toBe(2);
  });

  it('discard deletes the flagged row', async () => {
    await seedReview();
    const item = (await backend.listReviewQueue())[0]!;
    await backend.resolveReview(item.transaction.id, false);
    expect(await backend.reviewCount()).toBe(0);
    expect((await backend.listTransactions({ limit: 10 })).total).toBe(1);
    expect((await backend.listTransactions({ limit: 10 })).rows[0]!.description).toBe('STORE A');
  });

  it('merge enriches the kept row and removes the duplicate', async () => {
    const acct = await seedReview();
    const item = (await backend.listReviewQueue())[0]!;
    const target = item.matches[0]!;
    // Give the flagged row a category the target lacks, to prove it carries over.
    const groceries = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
    await backend.setTransactionCategory(item.transaction.id, groceries.id);

    await backend.mergeReview(item.transaction.id, target.id);
    expect(await backend.reviewCount()).toBe(0);
    const rows = (await backend.listTransactions({ limit: 10 })).rows;
    expect(rows).toHaveLength(1); // the duplicate is gone
    const kept = rows[0]!;
    expect(kept.id).toBe(target.id);
    expect(kept.categoryId).toBe(groceries.id); // carried over
    expect(kept.notes).toContain('alt: STORE B'); // alternate description noted
    expect(
      handle.db
        .select()
        .from(transactionImportIdentities)
        .where(eq(transactionImportIdentities.transactionId, target.id))
        .all(),
    ).toHaveLength(2);
    for (const [description, filename] of [
      ['STORE A', 'a.csv'],
      ['STORE B', 'b.csv'],
    ] as const) {
      expect(
        await backend.commitImport({
          accountId: acct.id,
          adapterId: 'generic',
          csvText: `Date,Description,Amount\n2024-01-01,${description},-10.00\n`,
          filename,
        }),
      ).toMatchObject({ inserted: 0, duplicates: 1 });
    }
  });
});

describe('adapters', () => {
  const userAdapter = (id: string) => ({
    id,
    name: 'My Bank',
    builtin: false,
    config: {
      columns: { date: 'Date', description: 'Description' },
      amount: { kind: 'signed', column: 'Amount' },
      dateFormat: 'YYYY-MM-DD',
    },
  });

  it('save -> list -> import round-trip for a user adapter', async () => {
    const saved = await backend.saveAdapter(userAdapter('my-bank'));
    expect(saved.builtin).toBe(false);
    expect((await backend.listAdapters()).some((a) => a.id === 'my-bank')).toBe(true);

    const acct = await backend.createAccount({
      name: 'chk',
      adapterId: 'my-bank',
      type: 'checking',
    });
    const res = await backend.commitImport({
      accountId: acct.id,
      adapterId: 'my-bank',
      csvText: 'Date,Description,Amount\n2024-01-01,COFFEE,-4.50\n',
      filename: 'x.csv',
    });
    expect(res.inserted).toBe(1);
  });

  it('rejects an invalid config', async () => {
    await expect(
      backend.saveAdapter({
        id: 'broken',
        name: 'Broken',
        builtin: false,
        config: { columns: {} },
      }),
    ).rejects.toThrow();
    expect((await backend.listAdapters()).some((a) => a.id === 'broken')).toBe(false);
  });

  it('refuses to overwrite or delete a built-in', async () => {
    const builtin = (await backend.listAdapters()).find((a) => a.builtin)!;
    await expect(backend.saveAdapter({ ...builtin, builtin: false })).rejects.toThrow(/built-in/i);
    await expect(backend.deleteAdapter(builtin.id)).rejects.toThrow(/built-in/i);
    // Still present and still marked builtin.
    expect((await backend.listAdapters()).find((a) => a.id === builtin.id)!.builtin).toBe(true);
  });

  it('deletes a user adapter', async () => {
    await backend.saveAdapter(userAdapter('temp'));
    await backend.deleteAdapter('temp');
    expect((await backend.listAdapters()).some((a) => a.id === 'temp')).toBe(false);
    // Deleting a non-existent id is a no-op.
    await expect(backend.deleteAdapter('temp')).resolves.toBeUndefined();
  });
});

describe('rules management', () => {
  // Two transactions; "SAFEWAY GAS" matches both a 'safeway' and a 'gas' rule.
  async function seed() {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText:
        'Date,Description,Amount\n2024-01-01,SUPER SAFEWAY STORE,-40.00\n2024-01-02,SAFEWAY GAS,-30.00\n',
      filename: 'g.csv',
    });
    const cats = await backend.listCategories();
    return {
      acct,
      groceries: cats.find((c) => c.name === 'Groceries')!.id,
      gas: cats.find((c) => c.name === 'Gas & Fuel')!.id,
    };
  }

  const gasTxn = async () =>
    (await backend.listTransactions({ search: 'safeway gas', limit: 10 })).rows[0]!;

  it('reorder changes which rule wins the overlap', async () => {
    const { groceries, gas } = await seed();
    const grocRule = await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries,
    });
    const gasRule = await backend.createRule({
      matcher: { descriptionContains: 'gas' },
      categoryId: gas,
    });

    // Created in order -> grocery rule has the lower priority, so it wins.
    await backend.applyRules();
    expect((await gasTxn()).categoryId).toBe(groceries);

    // Put the gas rule first, reset the row, re-apply: now gas wins.
    await backend.reorderRules([gasRule.id, grocRule.id]);
    await backend.setTransactionCategory((await gasTxn()).id, null);
    await backend.applyRules();
    expect((await gasTxn()).categoryId).toBe(gas);
  });

  it('toggle disables a rule so it stops categorizing', async () => {
    const { groceries } = await seed();
    const rule = await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries,
    });
    await backend.toggleRule(rule.id, false);
    expect(await backend.applyRules()).toBe(0);
    expect((await backend.listRules())[0]!.enabled).toBe(false);

    await backend.toggleRule(rule.id, true);
    expect(await backend.applyRules()).toBe(2); // both safeway rows now categorized
  });

  it('update changes matcher + category; delete removes the rule', async () => {
    const { groceries, gas } = await seed();
    const rule = await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries,
    });

    // Narrow the matcher to only the gas row and point it at Gas & Fuel.
    await backend.updateRule(rule.id, {
      matcher: { descriptionContains: 'safeway gas' },
      categoryId: gas,
    });
    await backend.applyRules();
    expect((await gasTxn()).categoryId).toBe(gas);
    // The grocery-only row went untouched by the narrowed rule.
    const store = (await backend.listTransactions({ search: 'super safeway', limit: 10 })).rows[0]!;
    expect(store.categoryId).toBeNull();

    await backend.deleteRule(rule.id);
    expect(await backend.listRules()).toHaveLength(0);
  });

  it('update rejects an empty matcher', async () => {
    const { groceries } = await seed();
    const rule = await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries,
    });
    await expect(backend.updateRule(rule.id, { matcher: {} })).rejects.toThrow();
  });

  it('testRule counts matching transactions without mutating anything', async () => {
    await seed();
    expect(await backend.testRule({ descriptionContains: 'safeway' })).toBe(2);
    expect(await backend.testRule({ descriptionContains: 'gas' })).toBe(1);
    expect(await backend.testRule({ amountMin: -3500 })).toBe(1); // only the -30.00 row is >= -35.00
    // A dry run categorizes nothing.
    expect((await backend.listTransactions({ categoryId: null, limit: 10 })).total).toBe(2);
  });
});

describe('categories', () => {
  const byName = async (name: string) =>
    (await backend.listCategories()).find((c) => c.name === name)!;

  it('create / rename / re-kind / reparent round-trip', async () => {
    const food = await byName('Food & Dining');
    const created = await backend.createCategory({ name: 'Pet Care', kind: 'expense' });
    expect(created).toMatchObject({ name: 'Pet Care', kind: 'expense', parentId: null });

    // Rename + change kind, then nest under an existing parent.
    await backend.updateCategory(created.id, { name: 'Pets', kind: 'income' });
    await backend.updateCategory(created.id, { parentId: food.id });
    const after = await byName('Pets');
    expect(after).toMatchObject({ name: 'Pets', kind: 'income', parentId: food.id });

    // Detach back to the root.
    await backend.updateCategory(created.id, { parentId: null });
    expect((await byName('Pets')).parentId).toBeNull();
  });

  it('rejects a reparent that would create a cycle', async () => {
    const food = await byName('Food & Dining');
    const groceries = await byName('Groceries'); // child of Food & Dining
    await expect(backend.updateCategory(food.id, { parentId: groceries.id })).rejects.toThrow(
      /cycle/i,
    );
    // The tree is unchanged after the rejected update.
    expect((await byName('Food & Dining')).parentId).toBeNull();
  });

  it('rejects an unknown parent', async () => {
    const groceries = await byName('Groceries');
    await expect(backend.updateCategory(groceries.id, { parentId: 999999 })).rejects.toThrow(
      /parent/i,
    );
  });

  it('blocks an exact duplicate but allows the same name under a different parent', async () => {
    const food = await byName('Food & Dining');
    // "Groceries" already exists under Food & Dining -> exact duplicate, blocked.
    await expect(backend.createCategory({ name: 'groceries', parentId: food.id })).rejects.toThrow(
      /already exists/i,
    );
    // Same name at the root is only "similar" -> allowed.
    const rootGroceries = await backend.createCategory({ name: 'Groceries', parentId: null });
    expect(rootGroceries).toMatchObject({ name: 'Groceries', parentId: null });
  });

  it('blocks a rename that collides with a sibling', async () => {
    const restaurants = await byName('Restaurants'); // sibling of Groceries under Food & Dining
    await expect(backend.updateCategory(restaurants.id, { name: 'Groceries' })).rejects.toThrow(
      /already exists/i,
    );
    // Renaming to its own name is fine (self is ignored).
    await expect(
      backend.updateCategory(restaurants.id, { name: 'Restaurants' }),
    ).resolves.toMatchObject({
      name: 'Restaurants',
    });
  });

  it('delete reassigns transactions to the parent, then to Uncategorized at the root', async () => {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,SAFEWAY,-40.00\n',
      filename: 'g.csv',
    });
    const food = await byName('Food & Dining');
    const groceries = await byName('Groceries');
    const txn = (await backend.listTransactions({ limit: 10 })).rows[0]!;
    await backend.setTransactionCategory(txn.id, groceries.id);

    // Deleting a child moves its transactions up to the parent.
    await backend.deleteCategory(groceries.id);
    expect((await backend.listTransactions({ limit: 10 })).rows[0]!.categoryId).toBe(food.id);

    // Deleting a root sends its transactions to Uncategorized (null).
    await backend.deleteCategory(food.id);
    expect((await backend.listTransactions({ limit: 10 })).rows[0]!.categoryId).toBeNull();
  });

  it("delete promotes children to the deleted category's parent", async () => {
    const food = await byName('Food & Dining'); // root, has Groceries/Restaurants/Coffee Shops
    await backend.deleteCategory(food.id);
    // Former children become top-level rather than dangling under a missing id.
    const restaurants = await byName('Restaurants');
    expect(restaurants.parentId).toBeNull();
    expect((await backend.listCategories()).some((c) => c.name === 'Food & Dining')).toBe(false);
  });

  it('delete cascades budgets and rules that referenced the category', async () => {
    const groceries = await byName('Groceries');
    await backend.setBudget(groceries.id, '2024-02', 50000);
    await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries.id,
    });
    expect(await backend.listBudgets('2024-02')).toHaveLength(1);
    expect(await backend.listRules()).toHaveLength(1);

    await backend.deleteCategory(groceries.id);
    expect(await backend.listBudgets('2024-02')).toHaveLength(0);
    expect(await backend.listRules()).toHaveLength(0);
  });
});

describe('analytics', () => {
  it('computes spending, cash flow, and net worth from imported data', async () => {
    const acct = await backend.createAccount({
      name: 'chk',
      adapterId: 'chase-credit',
      type: 'checking',
      startingBalance: 0,
    });
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'chase-credit',
      csvText: fixture('chase-sample.csv'),
      filename: 'c.csv',
    });
    const groceries = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
    await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries.id,
    });
    await backend.applyRules();

    const spending = await backend.spendingByCategory({});
    expect(spending.find((s) => s.categoryName === 'Groceries')?.total).toBe(8420 + 5175 + 7340);

    const cashflow = await backend.cashFlow({});
    expect(cashflow.map((m) => m.month)).toEqual(['2024-01', '2024-02']);
    expect(cashflow[0]!.income).toBe(320000);

    // Income side: the two PAYROLL rows are uncategorized income (positive amounts).
    const income = await backend.incomeByCategory({});
    expect(income).toEqual([{ categoryId: null, categoryName: 'Uncategorized', total: 640000 }]);

    const networth = await backend.netWorth({});
    const last = networth[networth.length - 1]!;
    expect(last.total).toBe(320000 - 8420 - 4510 - 5175 - 150000 + 320000 - 7340);
  });

  it('keeps pre-range history in a filtered net-worth opening balance', async () => {
    const acct = await backend.createAccount({
      name: 'Savings',
      type: 'savings',
      startingBalance: 100_000,
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-01-10',
      amount: 10_000,
      description: 'Jan',
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-02-10',
      amount: 20_000,
      description: 'Feb',
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-03-10',
      amount: 30_000,
      description: 'Mar',
    });

    const all = await backend.netWorth({});
    const marchOnly = await backend.netWorth({ from: '2024-03-01', to: '2024-03-31' });

    expect(all.find((p) => p.month === '2024-03')!.total).toBe(160_000);
    expect(marchOnly).toEqual([
      { month: '2024-03', perAccount: { [acct.id]: 160_000 }, total: 160_000 },
    ]);
  });

  it('uses dated closing-balance semantics consistently for net worth, goals, and alerts', async () => {
    const acct = await backend.createAccount({
      name: 'Dated checking',
      type: 'checking',
      startingBalance: 1_000,
      startingBalanceDate: '2024-01-15',
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-01-14',
      amount: -5_000,
      description: 'Before seed',
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-01-15',
      amount: 5_000,
      description: 'On seed date',
    });
    await backend.createTransaction({
      accountId: acct.id,
      postedDate: '2024-01-16',
      amount: -2_000,
      description: 'After seed',
    });

    const networth = await backend.netWorth({});
    expect(networth).toEqual([
      { month: '2024-01', perAccount: { [acct.id]: -1_000 }, total: -1_000 },
    ]);

    const goal = await backend.createGoal({
      name: 'Recover',
      accountIds: [acct.id],
      targetAmount: 10_000,
    });
    expect(goal.baselineAmount).toBe(-1_000);
    expect(goal.currentAmount).toBe(-1_000);

    const low = (await backend.listAlerts()).find((a) => a.kind === 'low-balance');
    expect(low).toMatchObject({ title: 'Dated checking', amount: -1_000 });
  });

  it('does not treat a future dated seed as a known current balance', async () => {
    await backend.createAccount({
      name: 'Future account',
      type: 'checking',
      startingBalance: -50_000,
      startingBalanceDate: '2099-01-01',
    });

    expect(await backend.netWorth({ to: '2026-12-31' })).toEqual([]);
    expect((await backend.listAlerts()).some((a) => a.title === 'Future account')).toBe(false);
  });

  it('filters spending and cash flow by date range and account subset', async () => {
    const a = await backend.createAccount({ name: 'A', adapterId: 'generic', type: 'checking' });
    const b = await backend.createAccount({ name: 'B', adapterId: 'generic', type: 'checking' });
    await backend.commitImport({
      accountId: a.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-15,GROCERY,-40.00\n2024-02-10,GROCERY,-25.00\n',
      filename: 'a.csv',
    });
    await backend.commitImport({
      accountId: b.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-20,GAS,-30.00\n',
      filename: 'b.csv',
    });

    // Whole dataset: 40 + 25 + 30 = 95.00 of spending.
    const all = await backend.spendingByCategory({});
    expect(all.reduce((s, r) => s + r.total, 0)).toBe(9500);

    // Date range excludes the January rows -> only the $25 Feb grocery.
    const feb = await backend.spendingByCategory({ from: '2024-02-01' });
    expect(feb.reduce((s, r) => s + r.total, 0)).toBe(2500);

    // Account subset: only account A -> 40 + 25 = 65.00.
    const onlyA = await backend.spendingByCategory({ accountIds: [a.id] });
    expect(onlyA.reduce((s, r) => s + r.total, 0)).toBe(6500);

    // Combined date + account: account A in Feb -> 25.00.
    const aFeb = await backend.spendingByCategory({ accountIds: [a.id], from: '2024-02-01' });
    expect(aFeb.reduce((s, r) => s + r.total, 0)).toBe(2500);

    // Cash flow honors the account subset too (account B: one $30 January expense).
    const cfB = await backend.cashFlow({ accountIds: [b.id] });
    expect(cfB).toHaveLength(1);
    expect(cfB[0]!.month).toBe('2024-01');
    expect(cfB[0]!.expense).toBe(3000);
  });

  it('listTransactions distinguishes uncategorized from a specific category', async () => {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText: 'Date,Description,Amount\n2024-01-01,SAFEWAY,-40.00\n2024-01-02,MYSTERY,-10.00\n',
      filename: 'g.csv',
    });
    const groceries = (await backend.listCategories()).find((c) => c.name === 'Groceries')!;
    await backend.createRule({
      matcher: { descriptionContains: 'safeway' },
      categoryId: groceries.id,
    });
    await backend.applyRules();

    // Undefined -> everything; null -> only the still-uncategorized row; id -> that category.
    expect((await backend.listTransactions({ limit: 10 })).total).toBe(2);
    const uncat = await backend.listTransactions({ categoryId: null, limit: 10 });
    expect(uncat.rows).toHaveLength(1);
    expect(uncat.rows[0]!.description).toBe('MYSTERY');
    const cat = await backend.listTransactions({ categoryId: groceries.id, limit: 10 });
    expect(cat.rows).toHaveLength(1);
    expect(cat.rows[0]!.description).toBe('SAFEWAY');
  });

  it('nets a refund against spending in the same expense category (can go negative)', async () => {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText:
        'Date,Description,Amount\n2024-01-01,STORE PURCHASE,-50.00\n2024-01-10,STORE REFUND,80.00\n',
      filename: 'r.csv',
    });
    const shopping = (await backend.listCategories()).find((c) => c.name === 'Shopping')!;
    await backend.createRule({
      matcher: { descriptionContains: 'store' },
      categoryId: shopping.id,
    });
    await backend.applyRules();

    // 50 spent - 80 refunded = -30 net spend.
    const spending = await backend.spendingByCategory({});
    expect(spending.find((s) => s.categoryId === shopping.id)!.total).toBe(-3000);

    // Budget "actual" reflects the net; over-refunded is under budget.
    await backend.setBudget(shopping.id, '2024-01', 10000);
    const progress = await backend.budgetProgress('2024-01');
    expect(progress.find((p) => p.categoryId === shopping.id)!.actual).toBe(-3000);

    // The refund reduces expense in cash flow rather than inflating income.
    const cashflow = await backend.cashFlow({});
    expect(cashflow[0]!).toMatchObject({ month: '2024-01', income: 0, expense: -3000 });
  });

  it('excludes transfers from spending and cash flow', async () => {
    const acct = await account('generic');
    await backend.commitImport({
      accountId: acct.id,
      adapterId: 'generic',
      csvText:
        'Date,Description,Amount\n2024-01-01,MOVE TO SAVINGS,-500.00\n2024-01-02,GROCERY,-40.00\n',
      filename: 'g.csv',
    });
    const transfer = (await backend.listTransactions({ search: 'savings', limit: 10 })).rows[0]!;
    await backend.setTransactionTransfer(transfer.id, true);

    const cashflow = await backend.cashFlow({});
    expect(cashflow[0]!.expense).toBe(4000); // only the $40 grocery, transfer excluded
  });
});
