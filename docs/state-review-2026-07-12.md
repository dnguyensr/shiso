# Shiso State Review — 2026-07-12

Status: **review complete.** This document records the state of Shiso as a
local-only Mint alternative, the evidence gathered during the review, and the
work that should be prioritized next. The implementation sequence and acceptance
criteria live in [remediation-plan.md](./remediation-plan.md). Investment-specific
design context remains in [brokerage-phase.md](./brokerage-phase.md).

## Executive assessment

Shiso is already a mature local-only personal-finance application rather than an
early Mint clone. It has a coherent Electron/React/SQLite architecture, a pure and
well-tested core package, and broad coverage of the workflows that remain useful
without account aggregation: editable transactions, CSV import and deduplication,
categories and rules, budgets, goals, bills, alerts, reports, recurring detection,
attachments, configurable dashboards, backups, and an initial investments view.

The next work should emphasize financial correctness and completion of the
already-committed brokerage workflow. Adding more broad feature surface before
those items are resolved would increase the number of screens without improving
the trustworthiness of the balances shown on them.

## Verification evidence

The following checks were run against the local repository on 2026-07-12:

| Check | Result | Evidence |
| --- | --- | --- |
| Unit and backend tests | Passed | 272 tests: 162 core and 110 desktop |
| Desktop TypeScript check | Passed | `pnpm --filter @shiso/desktop typecheck` |
| Production build | Passed | Core and Electron renderer/main/preload bundles built |
| Headless smoke flow | Passed | Account creation, CSV import/dedup, rules, analytics, budget, goal, bill, alerts, and attachment flow |
| Lint | Failed | Two `no-unused-expressions` errors in onboarding toggle handlers |
| Electron E2E | Not verified | The existing Playwright artifact reports `Process failed to launch!` |

The E2E suite must not be described as passing until the Electron launch path is
made deterministic and the suite completes successfully.

## Findings that require remediation

### 1. Net-worth filters can produce incorrect balances

The backend currently applies the requested date range while loading transactions
for net-worth calculation. A range such as “last month” therefore drops all prior
activity that is needed to establish the opening balance, then starts again from
the account's original starting balance. The resulting chart can be internally
consistent while still showing the wrong monetary value.

Net worth must be calculated from the required history through the range end and
only then restricted to the requested display range. Months without activity must
carry the previous balance forward.

Classification: **financial correctness defect.**

### 2. Starting-balance dates are stored but ignored

Accounts expose a “Starting balance — As of date” field, and the date is persisted,
but balance calculations add the starting balance to all imported transactions
regardless of their dates. Importing transactions from before the balance date can
therefore double-count history. The historical chart can also imply that a dated
balance was known before its effective date.

The locked semantic is: a starting balance is the account's **closing balance on
the selected date**. Transactions posted on or before that date do not change that
seed; later transactions do. No balance history should be inferred before the
dated seed. Accounts without a date retain the legacy assumption that the starting
balance precedes imported history.

Classification: **financial correctness defect.**

### 3. The positions-snapshot workflow is incomplete

The core positions parser and representative Fidelity and Schwab configurations
exist, but there is no snapshot persistence model, backend import workflow, import
wizard support, backup coverage, or net-worth integration. Current holdings are
therefore inferred from transaction history, and investment-account net worth can
degrade to brokerage cash activity rather than current portfolio value.

The remaining work must also account for brokerage cash or an exported account
total. Silently summing securities while discarding a cash row would produce a
plausible but incomplete account value.

Classification: **incomplete committed brokerage functionality.** See
[brokerage-phase.md](./brokerage-phase.md).

### 4. Malformed investment fields can be imported silently

Optional numeric investment fields currently become undefined when they cannot be
parsed. For a buy, reinvestment, or sale, a missing or malformed quantity can be
persisted without a row error; the cost-basis engine then has no lot or disposal to
apply. This can understate holdings or omit realized gains without an obvious
failure at import time.

Investment validation must be action-aware. Buys, reinvestments, and sales require
a symbol and a positive, parseable quantity. Price can remain optional because the
signed cash amount is the authoritative basis or proceeds value.

Classification: **import-data correctness defect.**

### 5. Release checks are not fully green

Lint fails because onboarding uses conditional expressions solely for their side
effects. The production build still succeeds, but a release gate should not carry
known lint failures. Separately, the checked-in Playwright failure artifact records
an Electron process launch failure, so the critical UI path is not presently
demonstrated by E2E automation.

Classification: **release-readiness defect.**

### 6. Operational and security hardening remain

Manual portable backup is implemented, but a single local database is still a
meaningful failure point. Automatic rotating backups, structural validation before
restore, and post-restore integrity checks would better match the importance of the
stored data. The Electron shell should also restrict external schemes and unexpected
navigation. Optional views are eagerly imported, contributing to a renderer bundle
of roughly 1.66 MB, so route-level lazy loading is a reasonable polish item.

The README, feature roadmap, and brokerage notes also contain status descriptions
that have drifted as features were implemented.

Classification: **hardening and maintainability work**, below financial correctness
and brokerage completion.

## Optional feature backlog

These additions are valuable but are not prerequisites for trusting the current
ledger and dashboards. They should begin only after the remediation gates in
[remediation-plan.md](./remediation-plan.md) are green.

1. Automatic matching of transfers between owned accounts.
2. Statement reconciliation with cleared status and discrepancy detection.
3. Forward cash-flow forecasting from detected recurring income and expenses.
4. Saved transaction searches and filters.
5. Investment splits, share transfers, specific-lot selection, and daily value history.
6. Optional encrypted backups or database encryption.

## Recommended priority

1. Correct net-worth range and dated starting-balance behavior.
2. Complete positions snapshots and investment-account valuation.
3. Reject malformed investment rows during preview.
4. Restore a green lint and deterministic E2E pipeline.
5. Add durability, Electron, performance, and documentation hardening.
6. Proceed to the optional feature backlog.

