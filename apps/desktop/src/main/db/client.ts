import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';
import { MIGRATIONS } from './migrations.js';
import { seedIfEmpty } from './seed.js';

export type DB = BetterSQLite3Database<typeof schema>;

export interface ShisoDb {
  db: DB;
  sqlite: Database.Database;
  close: () => void;
}

/** Apply any migrations newer than the DB's stored user_version, in a transaction. */
function runMigrations(sqlite: Database.Database): void {
  const current = sqlite.pragma('user_version', { simple: true }) as number;
  const pending = MIGRATIONS.filter((m) => m.version > current).sort((a, b) => a.version - b.version);
  for (const migration of pending) {
    const tx = sqlite.transaction(() => {
      sqlite.exec(migration.sql);
      sqlite.pragma(`user_version = ${migration.version}`);
    });
    tx();
  }
}

/**
 * Open (or create) the SQLite database at `filePath`, apply migrations, seed
 * defaults on first run, and return a Drizzle instance. Works in plain Node
 * (tests, headless smoke) as well as in the Electron main process.
 */
export function openDatabase(filePath: string): ShisoDb {
  const sqlite = new Database(filePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');

  runMigrations(sqlite);

  const db = drizzle(sqlite, { schema });
  seedIfEmpty(db);

  return {
    db,
    sqlite,
    close: () => sqlite.close(),
  };
}
