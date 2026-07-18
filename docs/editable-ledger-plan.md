# Editable Ledger — Implementation Plan (Tier 1 slice)

Status: **implemented.** The first slice from [feature-roadmap.md](./feature-roadmap.md):
turn Shiso from an import-only viewer into a fully editable ledger. Three features,
sequenced so each unblocks the next; **tags run in parallel** since they're independent.

1. ✅ **Manual transaction entry + full editing** (foundational) — incl. bulk edit/delete.
2. ✅ **Split transactions** (builds on #1's data model).
3. ✅ **Tags** (parallel — finished the half-built tables; inline + a dedicated Tags view).

Delivered via migration v2 (`transactions.source`, `transaction_splits`), export bundle
v2 with v1 back-compat, and the backend/renderer changes described below. Verified with
143 unit/integration tests, plus typecheck/build/lint. Not yet driven through the live
Electron GUI (Playwright E2E is CI-only) — a reasonable follow-up.

## Architecture facts this plan relies on

- **IPC is fully generic.** Adding a backend method = extend `ShisoApi` + `API_METHODS`
  in [src/shared/api.ts](../apps/desktop/src/shared/api.ts), implement it in
  [backend.ts](../apps/desktop/src/main/backend.ts), and add it to the returned object.
  The preload bridge and renderer `api` object build from `API_METHODS` automatically —
  **no preload/ipc edits needed.**
- **Analytics is pure and centralized.** Every dashboard consumes `AnalyticsTxn[]` produced
  by `toAnalyticsTxns` in the backend. Splits are injected there (expand one row into its
  lines), so `spendingByCategory` / `cashFlowByMonth` / `netWorthOverTime` / `budgetProgress`
  need **no changes** — split lines sum to the parent, so net worth is unaffected.
- **Dedup uses `uniq_txn_account_hash` (accountId, contentHash).** Manual/edited rows must
  not collide with it (two identical cash coffees on one day are both valid) — see the
  salting decision below.
- **Backend is headless** and covered by [backend.test.ts](../apps/desktop/test/backend.test.ts);
  every change here is unit-testable without Electron.

---

## Phase 1 — Manual entry + full editing

### Schema (migration v2)
- Add `transactions.source TEXT NOT NULL DEFAULT 'import'` (`'import' | 'manual'`). Lets us
  distinguish hand-entered rows and drive salting/dedup behavior.
- No other table change for this phase.

### Dedup / contentHash decision

> Superseded 2026-07-18: migration v12 now preserves an immutable import
> fingerprint and origin account separately from the editable row hash. The
> salted-hash behavior below remains correct for manual rows and collision-free
> editing, but imported rows no longer opt out of future re-import matching.
Manual and edited rows must never trip the unique content-hash index. Decision:
**salt the content hash for non-import rows.** `contentHash` for a manual/edited row
becomes `fnv1a64(date|amount|normDesc|<nonce>)` where the nonce is the row's own id (or a
uuid on create). Consequences, and why they're acceptable:
- Duplicate manual entries are allowed (intended — you really did buy two coffees).
- An edited imported row no longer participates in re-import dedup. Acceptable: once a user
  hand-edits a row, treating it as authoritative is the right call.

### Core (`packages/core`)
- No new logic strictly required — `contentHash` / `normalizeDescription` already exist.
  Optionally add a `saltedContentHash(...)` helper next to `contentHash` for clarity + a test.

### Backend API (new methods on `ShisoApi`)
```ts
createTransaction(input: CreateTxnInput): Promise<TransactionDTO>;
updateTransaction(id: number, patch: UpdateTxnInput): Promise<TransactionDTO>;
deleteTransaction(id: number): Promise<void>;
bulkUpdateTransactions(ids: number[], patch: BulkTxnPatch): Promise<number>; // categorize/transfer many
```
- `CreateTxnInput`: `{ accountId, postedDate, amount, description, categoryId?, isTransfer?, notes? }`.
  Compute `normalizedDescription` + salted `contentHash`; `source='manual'`, `importBatchId=null`,
  `externalId=null`. If `categoryId` omitted, run `categorize(...)` against active rules (same as import).
- `updateTransaction`: patch any of amount/date/description/accountId/categoryId/isTransfer/notes.
  If amount/date/description change, recompute `normalizedDescription` and (salted) `contentHash`.
- `bulkUpdateTransactions`: one transaction, loop — sets category and/or transfer for many ids
  (delivers the roadmap's "bulk edit" cheaply on top of editing).

### Renderer
- **Add/Edit modal** on [Transactions.tsx](../apps/desktop/src/renderer/src/views/Transactions.tsx):
  account, date, amount (signed; reuse `parseAmountToMinor`), description, category, transfer, notes.
  "Add transaction" button in the page header; row click / edit icon opens the same modal populated.
- **Row actions**: edit + delete (delete behind a confirm).
- **Bulk edit**: a leading **checkbox column** in the table; selecting rows reveals an action bar
  with **Categorize… / Mark transfer / Delete** (bulk delete confirmed). Header checkbox toggles
  select-all-on-page.
- `onSuccess: qc.invalidateQueries()` — the existing pattern refreshes lists + dashboard.

### Tests (`backend.test.ts`)
- create → appears in `listTransactions`; omitted category gets rule-categorized.
- two identical manual creates both persist (salting works).
- update amount/date recomputes hash; row still fetchable; analytics reflect new amount.
- delete removes the row; bulk update touches exactly the selected ids.

---

## Phase 2 — Split transactions

### Data model decision: dedicated `transaction_splits` table (overlay)
Chosen over child-rows so the bank line keeps its invariants (balance, dedup, external id).
The parent stays the real transaction; splits reallocate its amount across categories.

Migration v2 (same migration as Phase 1):
```sql
CREATE TABLE transaction_splits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  amount INTEGER NOT NULL,          -- signed minor units; splits sum to the parent amount
  notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_split_txn ON transaction_splits(transaction_id);
```
**Invariant:** `sum(splits.amount) === transactions.amount`. Enforced in the backend
(`setTransactionSplits` validates before writing). A row with ≥1 split is "split"; its own
`category_id` is ignored by analytics.

### Analytics injection (the key move)
In `toAnalyticsTxns`, replace each split parent with one `AnalyticsTxn` per split line
(same date/account/isTransfer; `categoryId` + `amount` + `kind` from the split). Because
lines sum to the parent, `netWorthOverTime` is unchanged and `spendingByCategory` /
`cashFlowByMonth` / `budgetProgress` automatically attribute to the right categories.
**No `packages/core` changes.**

### Backend API
```ts
setTransactionSplits(txnId: number, splits: { categoryId: number | null; amount: number; notes?: string }[]): Promise<void>;
clearTransactionSplits(txnId: number): Promise<void>;
listTransactionSplits(txnId: number): Promise<SplitDTO[]>;
```
- `TransactionDTO` gains `splitCount: number` (computed via a grouped join in `listTransactions`)
  so the list can render a "Split" affordance without an N+1.

### Renderer
- In the edit modal, a **"Split"** panel: add lines (category + amount), live remainder indicator,
  save disabled until lines sum to the transaction amount.
- Transactions list: split rows show a **Split** badge; category cell shows "Split (n)" instead of the
  single-category dropdown; expanding the row lists the lines.

### Tests
- setTransactionSplits rejects when lines don't sum to the parent.
- a split txn contributes to each split category in `spendingByCategory`; net worth unchanged.
- clearing splits restores single-category behavior; deleting the parent cascades splits.

---

## Phase 3 — Tags (parallel)

Tables `tags` / `transaction_tags` already exist and are already in the export bundle — this
is wiring, not schema.

### Backend API
```ts
listTags(): Promise<TagDTO[]>;
createTag(name: string): Promise<TagDTO>;
renameTag(id: number, name: string): Promise<TagDTO>;
deleteTag(id: number): Promise<void>;
setTransactionTags(txnId: number, tagIds: number[]): Promise<void>;
```
- `TransactionDTO` gains `tags: TagDTO[]`.
- `TxnQuery` gains `tagId?: number` → filter via a join in `listTransactions`.

### Renderer
- **Inline:** tag chips on each transaction row; a tag multi-select in the edit modal; a tag filter
  in the filter bar.
- **Dedicated Tags view:** a nav view listing tags with usage counts, plus rename/delete. Follows
  the existing view + `queryState` patterns.

### Tests
- create/rename/dedupe by unique name; setTransactionTags is idempotent; tagId filter narrows results;
  deleting a tag cascades its `transaction_tags`.

---

## Cross-cutting: export bundle & migration

- Bump `EXPORT_VERSION` 1 → **2**; add `transactionSplits` to `ExportBundle`, and to the
  wipe/insert order in `importData` (splits after transactions).
- **Back-compat:** accept v1 bundles — treat a missing `transactionSplits`/`source` as empty/default
  rather than rejecting, so existing backups still restore.
- One migration object `{ version: 2, name: 'editable-ledger', sql: ... }` appended to `MIGRATIONS`
  covers `source` + `transaction_splits`.

## Suggested sequencing

1. Migration v2 + `source` column + export version bump (small, unblocks everything).
2. Phase 1 backend + tests → Phase 1 UI.
3. Phase 2 backend + analytics injection + tests → Phase 2 UI.
4. Phase 3 (tags) — can start any time after step 1, in parallel with 2–3.

## Resolved decisions

- **Hash collisions → salting.** Manual/edited rows salt their content hash (per the Phase 1
  dedup decision above); no friendly-error path.
- **Bulk actions → checkbox column.** The transactions table gets a leading **checkbox column**;
  selecting rows reveals an action bar with **Categorize… / Mark transfer / Delete** (bulk delete
  is in scope, behind a confirm).
- **Tags → both surfaces.** Inline management (chips on rows + multi-select in the edit modal)
  **and** a dedicated **Tags view** for rename/delete/usage counts.
Ye
