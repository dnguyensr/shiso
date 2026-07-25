# Shiso Remediation Plan

Status: **active — Phase 1 implemented; Phases 2–4 pending.** This is the decision-complete execution plan
for findings captured in [state-review-2026-07-12.md](./state-review-2026-07-12.md).
Brokerage design context and deferred investment work remain in
[brokerage-phase.md](./brokerage-phase.md).

## Governing decisions

- A dated starting balance is the account's **closing balance on that date**.
- Transactions posted on or before that date do not change the seed; later
  transactions do.
- No history is inferred for an account before its dated starting balance.
- An undated starting balance retains the legacy behavior of preceding imported
  transaction history.
- A positions snapshot date defaults to the user's local current date, but the
  user must confirm or change it before import.
- Positions imports never create cash-ledger transactions.
- Signed brokerage cash amounts remain authoritative for realized basis/proceeds;
  per-share price is optional.
- Correctness, brokerage completion, and green release gates precede new features.

## Phase 1 — Financial correctness

Status: **implemented 2026-07-17.** Core and backend regression coverage verifies
dated closing-balance semantics, pre-range history, continuous inactive months,
staggered account seed dates, goal balances, and low-balance alerts.

### Implementation

Extend the core net-worth account seed with an optional effective date. For a
dated seed, begin the account's known history at that date and apply only later
transactions. For an undated seed, preserve the current opening-balance behavior.

Change the backend net-worth data flow so the date filter controls returned chart
points, not the history required to calculate them:

1. Select the requested accounts and load their required transactions through the
   filter's end date.
2. Calculate balances from each account's valid seed and transaction history.
3. Produce continuous end-of-month points, carrying balances through months with
   no activity.
4. Restrict the completed series to the requested display range.
5. Exclude an account from points before its dated seed rather than treating it as
   a zero-dollar known account.

Apply the same dated-seed rule to current balances used by goals and alerts so the
dashboard, goals, alerts, and account calculations cannot disagree.

### Public interface changes

- Add `startingBalanceDate?: string | null` to the core net-worth account seed.
- Keep the existing net-worth result shape; no renderer contract change is needed.

### Acceptance tests

- A closing balance on January 15 ignores transactions dated January 15 or earlier
  and applies a January 16 transaction.
- Imported history before a dated seed is not double-counted.
- An account has no inferred points before its seed date.
- An undated legacy account produces its existing balances.
- A “last month” filter includes all earlier activity in its opening balance.
- A month with no transactions carries the preceding balance.
- Multiple accounts with different seed dates combine only when each becomes known.
- Goals and low-balance alerts use the same dated balance as net worth.

### Completion gate

Core and backend regression tests pass, and manually comparing an all-time chart
with an overlapping filtered chart yields identical balances for shared months.

## Phase 2 — Positions-snapshot completion

Status: **implemented 2026-07-17; real-export mapping validation remains.** The
schema/API/UI, valuation rules, backup v8 compatibility, backend coverage, and
Electron import/undo E2E are complete. Fidelity and Schwab mappings still need a
final pass against user-supplied production exports before the completion gate is
fully closed.

### Persistence and migration

Add a migration with two related tables:

- A snapshot header containing account, adapter, source filename, confirmed
  effective date, import timestamp, optional captured cash value, optional exported
  account total, and whether the snapshot is complete or securities-only.
- Snapshot items containing snapshot, security, quantity in micro-shares, optional
  per-share price, optional market value, and optional total cost basis.

Deleting an account cascades through its snapshots. Deleting a snapshot cascades
through its items. Securities remain shared reference data.

### Adapter and parser model

Represent adapters as a discriminated union of `transactions` and `positions`
configurations in the shared adapter catalog. Seed the existing Fidelity and Schwab
positions configurations through the same catalog and keep custom transaction
adapters backward compatible.

Extend positions parsing to distinguish:

- Security rows.
- Brokerage cash rows.
- Exported account-total rows.
- Footer, disclaimer, and subtotal rows that can be skipped safely.

If an export contains neither cash nor a reliable account total, mark the snapshot
as securities-only and show that limitation in preview and investment reporting.
Validate built-in mappings against real Fidelity and Schwab exports before marking
them production-ready.

### Backend and shared API

Add DTOs for snapshot previews, snapshot headers, and snapshot holdings, plus APIs
to preview, commit, list, and undo positions imports. Requests include account,
positions adapter, CSV text, filename, and the user-confirmed effective date.

Committing a snapshot must:

1. Parse and validate the entire positions file.
2. Upsert authoritative security names.
3. Insert one header and its item rows atomically.
4. Leave the cash transaction ledger and import deduplication state unchanged.

Undo removes only the selected snapshot and its items.

### Valuation behavior

- The latest snapshot on or before the reporting date is authoritative for holding
  quantity.
- A live security mark newer than the snapshot values that quantity when available.
- Otherwise use the snapshot's market value; do not synthesize value when neither
  a mark nor snapshot value exists.
- Use snapshot cost basis for displayed open-position basis when supplied; keep
  realized gains driven by transaction history.
- Investment-account net worth uses the latest snapshot's security value plus its
  captured cash, or its reliable exported account total.
- A securities-only snapshot is labeled incomplete and is not silently presented
  as full account net worth.
- With no snapshot, retain the current cash-ledger fallback and clearly identify it
  as such in the Investments view.

### Import wizard

Let the selected adapter kind choose the transaction or positions preview flow.
For positions, show a required effective-date field defaulted to today, parsed
holdings, captured cash/total, skipped rows, errors, and whether the result is a
complete or securities-only account snapshot.

### Backup compatibility

Version 7 introduced snapshot headers and items; version 8 adds immutable import
identity. Restore versions 1–6 with empty snapshot collections and versions 7–8
with preserved IDs and relationships. Device-local price-provider settings remain
excluded.

### Acceptance tests

- Fidelity and Schwab fixtures preview and commit holdings, names, values, and basis.
- The confirmed date, rather than import time, becomes the effective snapshot date.
- A positions import creates no transactions or transaction import batch.
- A second snapshot becomes authoritative without deleting historical snapshots.
- Undo restores the previous snapshot as authoritative.
- Live marks override only security valuation and preserve captured cash.
- Securities-only snapshots display an incomplete-value warning.
- Investment net worth falls back correctly when no snapshot exists.
- Version 8 round-trips snapshots; versions 1–6 restore with none and version 7
  remains accepted.

### Completion gate

Real Fidelity and Schwab files are validated, positions E2E passes, and investment
net worth can explain whether each value came from an account total, snapshot
holdings, a live mark, or the cash-ledger fallback.

## Phase 3 — Import and investment hardening

Status: **implemented 2026-07-18.** Lot-forming and disposal actions require a
symbol and positive quantity; structural CSV failures retain source lines;
unknown actions, splits, and share-carrying transfers remain importable with
visible warnings. Core, backend, and Electron mixed-file regressions pass.

### Implementation

Translate Papa Parse structural failures into the existing row-error model with
accurate source lines after preamble removal. Add action-aware brokerage validation:

- `buy`, `reinvest`, and `sell` require a non-empty symbol and a positive,
  parseable quantity.
- Price remains optional.
- Dividend, interest, fee, deposit, withdrawal, and other cash-only actions may
  omit quantity.
- Unknown actions remain visible for review rather than being silently treated as
  a supported lot operation.
- Splits and share-carrying transfers remain imported but emit explicit unsupported
  corporate-action warnings until their lot behavior is implemented.

Invalid lot-forming or disposal rows appear in preview errors and are skipped on
commit. A mixed file may still import valid rows, with its skipped count reported.

### Acceptance tests

- Missing, malformed, zero, and negative quantities fail for buy/reinvest/sell.
- Fractional positive quantities retain micro-share precision.
- A buy or sell without a symbol fails.
- A cash dividend without quantity succeeds.
- Malformed quoted CSV produces a structural row error.
- Unknown actions and unsupported corporate actions produce visible warnings.
- Mixed valid and invalid files import only valid rows and report exact counts.

### Completion gate

No supported brokerage action can silently disappear from holdings or realized
gain calculations because a required field parsed as undefined.

## Phase 4 — Release and operational readiness

Status: **in progress; implementation complete.** Onboarding lint, deterministic
Electron E2E, automatic backup/restore safety, shell hardening, sandboxing, and
lazy loading are implemented. All current release commands pass; the remaining
completion work is the broader dated/filter and backup-round-trip E2E coverage
listed below.

### Green release pipeline

- Replace onboarding's side-effect ternaries with ordinary conditionals.
- Make the E2E command build the Electron app and rebuild `better-sqlite3` for the
  Electron ABI before Playwright launches it.
- Run E2E against an isolated temporary database and always clean it up.
- Add E2E scenarios for dated balances, filtered net worth, positions import/undo,
  snapshot valuation, malformed brokerage rows, and backup round trips.
- Require tests, desktop typecheck, lint, production build, smoke, and E2E before a
  release is considered green.

### Backup and restore safety

Status: **implemented 2026-07-18.** Startup creates at most one portable backup
per local day through a temporary-file/atomic-rename write, retains the latest
seven successful daily files, and continues opening the healthy local dataset if
backup creation fails. Manual exports use the same atomic writer.

Create an automatic portable JSON backup after the first successful startup of a
local calendar day. Write to a temporary file and atomically rename it only after
serialization succeeds. Keep the latest seven successful daily backups and exclude
device-local API keys exactly as manual export does.

Before destructive restore, validate the selected bundle's version and table row
shapes. Restore in one database transaction, then run SQLite foreign-key and
integrity checks. Report failure without replacing the active dataset.

Restore validation now rejects unsupported versions, absent current-version table
payloads, unknown or incorrectly typed row fields, and broken references before a
transaction can commit. Device-local settings remain outside both manual and
automatic portable backups.

### Electron and performance hardening

Status: **implemented 2026-07-18.** The renderer is sandboxed, external opening
is limited to HTTP(S), new windows are always denied, and top-level navigation is
limited to the exact packaged or development renderer document. The production
build emits 13 optional-view chunks rather than loading disabled modules on the
initial path.

- Allow external opening only for `https:` and, where required, `http:` URLs.
- Deny unexpected renderer navigation and new-window creation.
- Enable Electron renderer sandboxing if the bundled preload passes the production
  smoke and E2E suites; otherwise record the concrete incompatibility before deferral.
- Lazy-load optional views so disabled or unopened modules are not included in the
  initial renderer path.

### Documentation synchronization

Update README, [feature-roadmap.md](./feature-roadmap.md), and
[brokerage-phase.md](./brokerage-phase.md) after implementation so their “done,”
“in progress,” and deferred sections agree with shipped behavior.

### Acceptance tests

- Every release command exits successfully from a clean checkout.
- Electron E2E launches consistently with the packaged native dependency.
- At most one automatic backup is created per local day and only seven are retained.
- Interrupted backup writes do not replace a valid backup.
- Invalid restores leave the current dataset unchanged.
- Successful restores pass foreign-key and integrity checks.
- Non-HTTP(S) external URLs and renderer navigation are blocked.
- The production build contains separate lazy chunks for optional views.

### Completion gate

All release checks are green, restore failure is demonstrably non-destructive, and
the durable project documentation matches current implementation status.

## Follow-up feature order

Begin only after Phases 1–4 meet their completion gates:

1. Automatic transfer pairing between owned accounts.
2. Statement reconciliation and cleared-state tracking.
3. Recurring-based forward cash-flow forecasting.
4. Saved transaction searches and filters.
5. Splits, share transfers, specific-lot selection, and daily investment history.
6. Optional encrypted backups or database encryption.

Each follow-up should receive its own scoped design note rather than expanding the
remediation phases above.

## Definition of done

- Financial values remain correct across date filters and dated seeds.
- Current investment value is sourced from an explainable positions snapshot or an
  explicitly labeled fallback.
- Malformed investment rows cannot silently alter lot calculations.
- Tests, typecheck, lint, build, smoke, and E2E all pass.
- Backup and restore behavior is atomic, validated, and integrity-checked.
- Project documentation accurately distinguishes implemented, in-progress, and
  optional work.
