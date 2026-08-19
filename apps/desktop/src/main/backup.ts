import { randomUUID } from 'node:crypto';
import { access, mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { getTableColumns } from 'drizzle-orm';
import {
  accounts,
  adapters,
  attachments,
  bills,
  budgets,
  categories,
  goals,
  holdingSnapshotItems,
  holdingSnapshots,
  importBatches,
  investmentTransactions,
  accountProductLinks,
  accountRewardProfiles,
  accountAcquisitionProfiles,
  rewardRelationshipProfiles,
  rewardRelationshipProgramVersions,
  rewardRelationshipProfileAccounts,
  rewardRelationshipBalanceSamples,
  rewardAccountTermsRecords,
  rewardAccountOffers,
  rewardAccountOfferStates,
  rewardForeignTransactionEvidence,
  rewardFxRateAssumptions,
  rewardStatementImports,
  rewardStatementPeriods,
  rewardStatementLines,
  rewardStatementReconciliations,
  rewardRenewalPlans,
  alertDismissals,
  balanceAssertions,
  catalogSources,
  optimizerRuns,
  paymentProducts,
  paymentProductVersions,
  productCosts,
  productVersionSources,
  rewardCaps,
  rewardCurrencies,
  rewardCategoryOverrides,
  rewardCategoryElections,
  rewardRules,
  rules,
  securities,
  tags,
  transactionImportIdentities,
  transactionSplits,
  transactionTags,
  transactions,
} from './db/schema.js';
import type { ExportBundle } from '../shared/api.js';

/**
 * Version stamped on every bundle this build writes, and the single source of
 * truth for it — `backend.exportData` imports this rather than keeping its own
 * copy. It used to declare a duplicate constant, and bumping only one of the
 * two made `createDailyBackup` reject the very bundles the app produced.
 *
 * 18 adds import_batches.content_hash / holding_snapshots.content_hash. Both
 * carry a NOT NULL DEFAULT '', so older bundles that omit them still restore.
 * 19 adds balance_assertions; bundles at 18 and below restore it empty.
 */
export const EXPORT_VERSION = 19;
export const SUPPORTED_IMPORT_VERSIONS = new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
]);

type BundleTable = Exclude<keyof ExportBundle, 'version' | 'exportedAt'>;
type ColumnShape = {
  dataType: string;
  notNull: boolean;
  hasDefault: boolean;
  primary: boolean;
};

const BUNDLE_TABLES = [
  ['accounts', accounts, 1],
  ['adapters', adapters, 1],
  ['categories', categories, 1],
  ['importBatches', importBatches, 1],
  ['transactions', transactions, 1],
  ['transactionSplits', transactionSplits, 2],
  ['rules', rules, 1],
  ['budgets', budgets, 1],
  ['goals', goals, 3],
  ['bills', bills, 4],
  ['tags', tags, 1],
  ['transactionTags', transactionTags, 1],
  ['attachments', attachments, 5],
  ['securities', securities, 6],
  ['investmentTransactions', investmentTransactions, 6],
  ['holdingSnapshots', holdingSnapshots, 7],
  ['holdingSnapshotItems', holdingSnapshotItems, 7],
  ['transactionImportIdentities', transactionImportIdentities, 8],
  ['paymentProducts', paymentProducts, 9],
  ['paymentProductVersions', paymentProductVersions, 9],
  ['rewardCurrencies', rewardCurrencies, 9],
  ['rewardCaps', rewardCaps, 9],
  ['rewardRules', rewardRules, 9],
  ['productCosts', productCosts, 9],
  ['catalogSources', catalogSources, 9],
  ['productVersionSources', productVersionSources, 9],
  ['accountProductLinks', accountProductLinks, 9],
  ['accountRewardProfiles', accountRewardProfiles, 9],
  ['accountAcquisitionProfiles', accountAcquisitionProfiles, 12],
  ['rewardRelationshipProfiles', rewardRelationshipProfiles, 13],
  ['rewardRelationshipProgramVersions', rewardRelationshipProgramVersions, 13],
  ['rewardRelationshipProfileAccounts', rewardRelationshipProfileAccounts, 13],
  ['rewardRelationshipBalanceSamples', rewardRelationshipBalanceSamples, 13],
  ['rewardAccountTermsRecords', rewardAccountTermsRecords, 13],
  ['rewardAccountOffers', rewardAccountOffers, 13],
  ['rewardAccountOfferStates', rewardAccountOfferStates, 13],
  ['rewardForeignTransactionEvidence', rewardForeignTransactionEvidence, 14],
  ['rewardFxRateAssumptions', rewardFxRateAssumptions, 14],
  ['rewardStatementImports', rewardStatementImports, 15],
  ['rewardStatementPeriods', rewardStatementPeriods, 15],
  ['rewardStatementLines', rewardStatementLines, 15],
  ['rewardStatementReconciliations', rewardStatementReconciliations, 15],
  ['rewardRenewalPlans', rewardRenewalPlans, 16],
  ['alertDismissals', alertDismissals, 17],
  ['optimizerRuns', optimizerRuns, 9],
  ['rewardCategoryOverrides', rewardCategoryOverrides, 10],
  ['rewardCategoryElections', rewardCategoryElections, 11],
  ['balanceAssertions', balanceAssertions, 19],
] as const satisfies readonly (readonly [BundleTable, unknown, number])[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function hasExpectedType(value: unknown, dataType: string): boolean {
  if (value === null) return true;
  if (dataType === 'number') return typeof value === 'number' && Number.isSafeInteger(value);
  if (dataType === 'string') return typeof value === 'string';
  if (dataType === 'boolean') return typeof value === 'boolean';
  if (dataType === 'json') return typeof value !== 'undefined';
  return false;
}

/** Validate the complete portable shape before restore can delete a single row. */
export function validateExportBundle(value: unknown): asserts value is ExportBundle {
  if (!isRecord(value)) throw new Error('Invalid backup file: expected a JSON object');
  if (!Number.isInteger(value.version) || !SUPPORTED_IMPORT_VERSIONS.has(value.version as number)) {
    throw new Error(
      `Unsupported backup version: ${String(value.version ?? 'missing')} (expected ${[...SUPPORTED_IMPORT_VERSIONS].join(' or ')})`,
    );
  }
  if (typeof value.exportedAt !== 'string' || !Number.isFinite(Date.parse(value.exportedAt))) {
    throw new Error('Invalid backup file: exportedAt must be an ISO date-time string');
  }

  const version = value.version as number;
  for (const [name, table, introducedIn] of BUNDLE_TABLES) {
    const payload = value[name];
    if (payload === undefined && version < introducedIn) continue;
    if (!Array.isArray(payload)) throw new Error(`Invalid backup file: ${name} must be an array`);

    const columns = getTableColumns(table as never) as Record<string, ColumnShape>;
    for (const [index, row] of payload.entries()) {
      if (!isRecord(row))
        throw new Error(`Invalid backup file: ${name}[${index}] must be an object`);
      for (const key of Object.keys(row)) {
        if (!(key in columns))
          throw new Error(`Invalid backup file: ${name}[${index}].${key} is not recognized`);
      }
      for (const [key, column] of Object.entries(columns)) {
        const present = Object.prototype.hasOwnProperty.call(row, key);
        if (!present && (column.primary || (column.notNull && !column.hasDefault))) {
          throw new Error(`Invalid backup file: ${name}[${index}].${key} is required`);
        }
        if (present) {
          const field = row[key];
          if (field === null && column.notNull) {
            throw new Error(`Invalid backup file: ${name}[${index}].${key} cannot be null`);
          }
          if (!hasExpectedType(field, column.dataType)) {
            throw new Error(`Invalid backup file: ${name}[${index}].${key} has the wrong type`);
          }
        }
      }
    }
  }
}

export interface BackupFileSystem {
  access(path: string): Promise<void>;
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  readdir(path: string): Promise<string[]>;
  rename(oldPath: string, newPath: string): Promise<void>;
  unlink(path: string): Promise<void>;
  writeFile(path: string, data: string, encoding: 'utf8'): Promise<void>;
}

const nodeFileSystem: BackupFileSystem = { access, mkdir, readdir, rename, unlink, writeFile };

export async function writeJsonAtomically(
  targetPath: string,
  value: unknown,
  fileSystem: BackupFileSystem = nodeFileSystem,
): Promise<void> {
  await fileSystem.mkdir(dirname(targetPath), { recursive: true });
  const temporaryPath = join(
    dirname(targetPath),
    `.${basename(targetPath)}.${process.pid}.${randomUUID()}.tmp`,
  );
  try {
    await fileSystem.writeFile(temporaryPath, JSON.stringify(value, null, 2), 'utf8');
    await fileSystem.rename(temporaryPath, targetPath);
  } catch (error) {
    await fileSystem.unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

export function localDateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface DailyBackupResult {
  created: boolean;
  path: string;
}

export async function createDailyBackup(options: {
  directory: string;
  exportData: () => Promise<ExportBundle>;
  now?: Date;
  retain?: number;
  fileSystem?: BackupFileSystem;
}): Promise<DailyBackupResult> {
  const {
    directory,
    exportData,
    now = new Date(),
    retain = 7,
    fileSystem = nodeFileSystem,
  } = options;
  const targetPath = join(directory, `shiso-backup-${localDateStamp(now)}.json`);
  await fileSystem.mkdir(directory, { recursive: true });
  const pruneExpired = async (): Promise<void> => {
    const backupNames = (await fileSystem.readdir(directory))
      .filter((name) => /^shiso-backup-\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .sort()
      .reverse();
    for (const expired of backupNames.slice(Math.max(1, retain))) {
      await fileSystem.unlink(join(directory, expired));
    }
  };
  try {
    await fileSystem.access(targetPath);
    await pruneExpired();
    return { created: false, path: targetPath };
  } catch {
    // No successful backup exists for this local calendar day yet.
  }

  const bundle = await exportData();
  if (bundle.version !== EXPORT_VERSION)
    throw new Error(`Cannot write automatic backup version ${bundle.version}`);
  await writeJsonAtomically(targetPath, bundle, fileSystem);
  await pruneExpired();
  return { created: true, path: targetPath };
}
