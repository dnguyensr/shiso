import { sql } from 'drizzle-orm';
import { BUILTIN_ADAPTERS, DEFAULT_CATEGORIES } from '@shiso/core';
import type { DB } from './client.js';
import { adapters, categories } from './schema.js';

/**
 * Populate a fresh database with the default category tree and built-in
 * adapters. Idempotent-ish: only seeds when the respective table is empty, so
 * user edits are never overwritten on subsequent launches.
 */
export function seedIfEmpty(db: DB): void {
  seedCategories(db);
  seedAdapters(db);
}

function seedCategories(db: DB): void {
  const count = db.select({ count: sql<number>`count(*)` }).from(categories).get()?.count ?? 0;
  if (count > 0) return;

  // Insert parents first so children can resolve parent ids by name.
  const nameToId = new Map<string, number>();
  for (const cat of DEFAULT_CATEGORIES) {
    const parentId = cat.parent ? nameToId.get(cat.parent) ?? null : null;
    const [row] = db
      .insert(categories)
      .values({ name: cat.name, kind: cat.kind, parentId })
      .returning({ id: categories.id })
      .all();
    nameToId.set(cat.name, row!.id);
  }
}

function seedAdapters(db: DB): void {
  // Upsert built-ins on every launch so newly shipped adapters appear in
  // existing databases. Keyed by id; user-created adapters (different ids) are
  // untouched. Built-ins are read-only defaults, so overwriting them is safe.
  for (const adapter of BUILTIN_ADAPTERS) {
    db.insert(adapters)
      .values({ id: adapter.id, name: adapter.name, builtin: true, config: adapter.config })
      .onConflictDoUpdate({
        target: adapters.id,
        set: { name: adapter.name, builtin: true, config: adapter.config },
      })
      .run();
  }
}
