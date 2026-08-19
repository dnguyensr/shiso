import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDailyBackup,
  validateExportBundle,
  writeJsonAtomically,
  EXPORT_VERSION,
  type BackupFileSystem,
} from '../src/main/backup.js';
import type { ExportBundle } from '../src/shared/api.js';

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'shiso-backup-test-'));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const emptyBundle = (exportedAt: string): ExportBundle => ({
  version: EXPORT_VERSION,
  exportedAt,
  balanceAssertions: [],
  accounts: [],
  adapters: [],
  categories: [],
  securities: [],
  investmentTransactions: [],
  holdingSnapshots: [],
  holdingSnapshotItems: [],
  importBatches: [],
  transactions: [],
  transactionImportIdentities: [],
  transactionSplits: [],
  rules: [],
  budgets: [],
  goals: [],
  bills: [],
  tags: [],
  transactionTags: [],
  attachments: [],
  paymentProducts: [],
  paymentProductVersions: [],
  rewardCurrencies: [],
  rewardCaps: [],
  rewardRules: [],
  productCosts: [],
  catalogSources: [],
  productVersionSources: [],
  accountProductLinks: [],
  accountRewardProfiles: [],
  accountAcquisitionProfiles: [],
  rewardRelationshipProfiles: [],
  rewardRelationshipProgramVersions: [],
  rewardRelationshipProfileAccounts: [],
  rewardRelationshipBalanceSamples: [],
  rewardAccountTermsRecords: [],
  rewardAccountOffers: [],
  rewardAccountOfferStates: [],
  rewardForeignTransactionEvidence: [],
  rewardFxRateAssumptions: [],
  rewardStatementImports: [],
  rewardStatementPeriods: [],
  rewardStatementLines: [],
  rewardStatementReconciliations: [],
  rewardRenewalPlans: [],
  alertDismissals: [],
  optimizerRuns: [],
  rewardCategoryOverrides: [],
  rewardCategoryElections: [],
});

const realFileSystem: BackupFileSystem = { access, mkdir, readdir, rename, unlink, writeFile };

describe('automatic backups', () => {
  it('accepts legacy bundle versions with only tables available at that version', () => {
    const introducedIn: Record<string, number> = {
      transactionSplits: 2,
      goals: 3,
      bills: 4,
      attachments: 5,
      securities: 6,
      investmentTransactions: 6,
      holdingSnapshots: 7,
      holdingSnapshotItems: 7,
      transactionImportIdentities: 8,
      paymentProducts: 9,
      paymentProductVersions: 9,
      rewardCurrencies: 9,
      rewardCaps: 9,
      rewardRules: 9,
      productCosts: 9,
      catalogSources: 9,
      productVersionSources: 9,
      accountProductLinks: 9,
      accountRewardProfiles: 9,
      accountAcquisitionProfiles: 12,
      rewardRelationshipProfiles: 13,
      rewardRelationshipProgramVersions: 13,
      rewardRelationshipProfileAccounts: 13,
      rewardRelationshipBalanceSamples: 13,
      rewardAccountTermsRecords: 13,
      rewardAccountOffers: 13,
      rewardAccountOfferStates: 13,
      rewardForeignTransactionEvidence: 14,
      rewardFxRateAssumptions: 14,
      rewardStatementImports: 15,
      rewardStatementPeriods: 15,
      rewardStatementLines: 15,
      rewardStatementReconciliations: 15,
      rewardRenewalPlans: 16,
      alertDismissals: 17,
      optimizerRuns: 9,
      rewardCategoryOverrides: 10,
      rewardCategoryElections: 11,
    };
    // 18 introduced no new tables — only content_hash columns, which carry a
    // default and so are optional on restore.
    for (let version = 1; version <= 18; version++) {
      const legacy = {
        ...emptyBundle(`2026-08-${String(version).padStart(2, '0')}`),
        version,
      } as Record<string, unknown>;
      for (const [table, introduced] of Object.entries(introducedIn)) {
        if (version < introduced) delete legacy[table];
      }
      expect(() => validateExportBundle(legacy)).not.toThrow();
    }
  });

  it('creates at most one backup per local calendar day', async () => {
    const directory = await temporaryDirectory();
    let exports = 0;
    const exportData = async () => {
      exports += 1;
      return emptyBundle('2024-05-06T12:00:00.000Z');
    };

    const first = await createDailyBackup({ directory, exportData, now: new Date(2024, 4, 6, 8) });
    const second = await createDailyBackup({
      directory,
      exportData,
      now: new Date(2024, 4, 6, 20),
    });

    expect(first.created).toBe(true);
    expect(second).toEqual({ created: false, path: first.path });
    expect(exports).toBe(1);
    expect(JSON.parse(await readFile(first.path, 'utf8'))).toEqual(
      emptyBundle('2024-05-06T12:00:00.000Z'),
    );
  });

  it('retains only the seven newest successful daily backups', async () => {
    const directory = await temporaryDirectory();
    for (let day = 1; day <= 9; day += 1) {
      await createDailyBackup({
        directory,
        exportData: async () =>
          emptyBundle(`2024-06-${String(day).padStart(2, '0')}T12:00:00.000Z`),
        now: new Date(2024, 5, day, 12),
      });
    }

    expect((await readdir(directory)).sort()).toEqual([
      'shiso-backup-2024-06-03.json',
      'shiso-backup-2024-06-04.json',
      'shiso-backup-2024-06-05.json',
      'shiso-backup-2024-06-06.json',
      'shiso-backup-2024-06-07.json',
      'shiso-backup-2024-06-08.json',
      'shiso-backup-2024-06-09.json',
    ]);

    // Cleanup is also retried on a later startup when today's backup already exists.
    await writeFile(join(directory, 'shiso-backup-2024-06-01.json'), '{}', 'utf8');
    let exports = 0;
    await createDailyBackup({
      directory,
      exportData: async () => {
        exports += 1;
        return emptyBundle('2024-06-09T20:00:00.000Z');
      },
      now: new Date(2024, 5, 9, 20),
    });
    expect(exports).toBe(0);
    expect(await readdir(directory)).not.toContain('shiso-backup-2024-06-01.json');
  });

  it('does not replace a valid file when an atomic rename is interrupted', async () => {
    const directory = await temporaryDirectory();
    const target = join(directory, 'backup.json');
    await writeFile(target, '{"valid":true}', 'utf8');
    const interrupted: BackupFileSystem = {
      ...realFileSystem,
      rename: async () => {
        throw new Error('simulated interruption');
      },
    };

    await expect(writeJsonAtomically(target, { valid: false }, interrupted)).rejects.toThrow(
      /interruption/,
    );
    expect(await readFile(target, 'utf8')).toBe('{"valid":true}');
    expect(await readdir(directory)).toEqual(['backup.json']);
  });
});
