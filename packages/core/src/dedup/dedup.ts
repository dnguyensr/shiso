import type { ParsedTransaction } from '../types.js';

/**
 * Existing transaction fingerprints for one account, loaded from the DB. Used to
 * classify incoming rows so re-imports of overlapping date ranges don't create
 * duplicates. The context is mutated as a batch is processed so that rows
 * duplicated *within* a single CSV are also caught.
 */
export interface DedupContext {
  /** Institution-provided unique ids already stored. */
  externalIds: Set<string>;
  /** Content hashes already stored (for rows lacking an external id). */
  contentHashes: Set<string>;
  /** `${date}|${amount}` -> normalized descriptions already seen, for near-dup detection. */
  dateAmount: Map<string, Set<string>>;
}

export type DedupStatus = 'new' | 'duplicate' | 'review';

export interface DedupDecision {
  transaction: ParsedTransaction;
  status: DedupStatus;
  reason: string;
}

export function createDedupContext(existing: {
  externalIds?: Iterable<string>;
  contentHashes?: Iterable<string>;
  dateAmountPairs?: Iterable<{ date: string; amount: number; normalizedDescription: string }>;
}): DedupContext {
  const ctx: DedupContext = {
    externalIds: new Set(existing.externalIds ?? []),
    contentHashes: new Set(existing.contentHashes ?? []),
    dateAmount: new Map(),
  };
  for (const p of existing.dateAmountPairs ?? []) {
    addDateAmount(ctx, p.date, p.amount, p.normalizedDescription);
  }
  return ctx;
}

function dateAmountKey(date: string, amount: number): string {
  return `${date}|${amount}`;
}

function addDateAmount(ctx: DedupContext, date: string, amount: number, normalizedDescription: string): void {
  const key = dateAmountKey(date, amount);
  let set = ctx.dateAmount.get(key);
  if (!set) {
    set = new Set();
    ctx.dateAmount.set(key, set);
  }
  set.add(normalizedDescription);
}

/**
 * Classify incoming transactions against existing fingerprints.
 *
 * Resolution order per row:
 *   1. Institution external id already present            -> duplicate
 *   2. Exact content hash already present                 -> duplicate
 *   3. Same (date, amount) but different description       -> review (near-dup)
 *   4. Otherwise                                           -> new
 *
 * `new` and `review` rows are folded into the context so later rows in the same
 * batch dedup against them.
 */
export function classifyTransactions(
  incoming: readonly ParsedTransaction[],
  ctx: DedupContext,
): DedupDecision[] {
  const decisions: DedupDecision[] = [];

  for (const tx of incoming) {
    let status: DedupStatus;
    let reason: string;

    if (tx.externalId && ctx.externalIds.has(tx.externalId)) {
      status = 'duplicate';
      reason = 'Matched an existing institution transaction id';
    } else if (ctx.contentHashes.has(tx.contentHash)) {
      status = 'duplicate';
      reason = 'Identical date, amount, and description already imported';
    } else {
      const key = dateAmountKey(tx.postedDate, tx.amount);
      const seen = ctx.dateAmount.get(key);
      if (seen && seen.size > 0 && !seen.has(tx.normalizedDescription)) {
        status = 'review';
        reason = 'Same date and amount as an existing transaction, different description';
      } else {
        status = 'new';
        reason = 'No matching fingerprint found';
      }
    }

    decisions.push({ transaction: tx, status, reason });

    // Fold non-duplicate rows into the context for intra-batch dedup.
    if (status !== 'duplicate') {
      if (tx.externalId) ctx.externalIds.add(tx.externalId);
      ctx.contentHashes.add(tx.contentHash);
      addDateAmount(ctx, tx.postedDate, tx.amount, tx.normalizedDescription);
    }
  }

  return decisions;
}
