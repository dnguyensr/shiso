# Shiso

Local-first, open-source personal finance dashboards — a spiritual successor to
Mint. Your data never leaves your machine: import CSV exports from your banks,
Shiso deduplicates and categorizes the transactions, and renders dashboards for
spending, net worth, cash flow, and budgets.

> Status: early development (Phase 0 scaffold).

## Why

Mint was shut down and there's no great open-source, privacy-respecting
replacement for its dashboards. Shiso runs entirely locally as a desktop app —
no cloud, no login, no bank-sync APIs. You feed it CSVs, it gives you the charts.

## Architecture

Monorepo (pnpm workspaces), TypeScript end-to-end:

| Package | What it is |
| --- | --- |
| [`packages/core`](packages/core) | Framework-agnostic domain logic: CSV parsing, per-institution adapters, dedup, the categorization rules engine, and dashboard analytics. Pure functions over typed data — unit-tested without Electron. |
| [`apps/desktop`](apps/desktop) | Electron app (via `electron-vite`): `src/main` (Node backend + SQLite), `src/preload` (typed IPC bridge), `src/renderer` (React + Vite + Tailwind UI). |

Data lives in a single local SQLite file in the OS app-data directory, accessed
through Drizzle ORM. The React renderer talks to the Node backend over typed
Electron IPC — there is no HTTP server.

## Institution CSV support

Shiso ships declarative **adapters** for common US export formats (in
[`packages/core/src/adapters/builtin.ts`](packages/core/src/adapters/builtin.ts)).
Each account is assigned an adapter; unknown formats can be mapped in-app.

| Institution | Adapter id(s) | Format notes |
| --- | --- | --- |
| Chase | `chase-bank`, `chase-credit` | Signed `Amount`; credit export includes a `Category` hint |
| Bank of America | `bofa-bank`, `bofa-credit` | Bank export has a summary **preamble** before the `…,Running Bal.` header (skipped via `headerContains`) |
| Wells Fargo | `wells-fargo` | **No header row** — columns mapped by index (`Date, Amount, *, Check#, Description`) |
| Citi | `citi-credit` | Separate `Debit`/`Credit` columns |
| American Express | `amex` | Charges exported positive → inverted so spending is negative |
| Charles Schwab | `schwab-brokerage` | Preamble before `"Date","Action",…,"Amount"`; `Action` used as description |
| Fidelity | `fidelity-brokerage` | Preamble/footer around `Run Date,…,Amount ($),Cash Balance ($)` |
| Generic | `generic`, `generic-debit-credit` | Fallbacks for simple exports |

Synthetic sample files for several of these live in
[`apps/desktop/fixtures/`](apps/desktop/fixtures). Formats are best-effort from
public documentation and real samples — brokerage adapters capture the **cash
amount** only (no investment lot/holding detail in v1). If your export differs,
clone the closest adapter in-app and adjust the column mapping.

## Getting started

Requires Node.js >= 20 and pnpm.

```bash
pnpm install
pnpm dev          # launch the desktop app in dev mode
pnpm test         # run unit tests (core)
pnpm build        # build all packages
```

## License

MIT
