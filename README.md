# Shiso

Local-first, open-source personal finance dashboards — a spiritual successor to
Mint. Your data never leaves your machine: import CSV exports from your banks,
Shiso deduplicates and categorizes the transactions, and renders dashboards for
spending, net worth, cash flow, and budgets.

Brokerage imports additionally validate lot-forming actions before persistence:
invalid buys, reinvestments, and sales are skipped with source-line errors, while
unknown actions and unsupported corporate actions stay visible as warnings.

> Status: active development. Core ledger, import, budgeting, planning, reporting,
> investment transaction and positions-snapshot workflows are implemented;
> release hardening is complete, while mixed-currency and ledger-scale correctness
> work remains in progress.

## Why

Mint was shut down and there's no great open-source, privacy-respecting
replacement for its dashboards. Shiso runs entirely locally as a desktop app —
no cloud, no login, no bank-sync APIs. You feed it CSVs, it gives you the charts.

## Architecture

Monorepo (pnpm workspaces), TypeScript end-to-end:

| Package                          | What it is                                                                                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/core`](packages/core) | Framework-agnostic domain logic: CSV parsing, per-institution adapters, dedup, the categorization rules engine, and dashboard analytics. Pure functions over typed data — unit-tested without Electron. |
| [`apps/desktop`](apps/desktop)   | Electron app (via `electron-vite`): `src/main` (Node backend + SQLite), `src/preload` (typed IPC bridge), `src/renderer` (React + Vite + Tailwind UI).                                                  |

Data lives in a single local SQLite file in the OS app-data directory, accessed
through Drizzle ORM. The React renderer talks to the Node backend over typed
Electron IPC — there is no HTTP server.

## Institution CSV support

Shiso ships declarative **adapters** for common US export formats (in
[`packages/core/src/adapters/builtin.ts`](packages/core/src/adapters/builtin.ts)).
Each account is assigned an adapter; unknown formats can be mapped in-app.

| Institution      | Adapter id(s)                              | Format notes                                                                                                  |
| ---------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Chase            | `chase-bank`, `chase-credit`               | Signed `Amount`; credit export includes a `Category` hint                                                     |
| Bank of America  | `bofa-bank`, `bofa-credit`                 | Bank export has a summary **preamble** before the `…,Running Bal.` header (skipped via `headerContains`)      |
| Wells Fargo      | `wells-fargo`                              | **No header row** — columns mapped by index (`Date, Amount, *, Check#, Description`)                          |
| Citi             | `citi-credit`                              | Separate `Debit`/`Credit` columns                                                                             |
| American Express | `amex`                                     | Charges exported positive → inverted so spending is negative                                                  |
| Charles Schwab   | `schwab-brokerage`, `schwab-positions`     | Transaction history plus positions snapshots with cash/account-total capture                                  |
| Fidelity         | `fidelity-brokerage`, `fidelity-positions` | Transaction history plus positions snapshots; exports without explicit cash/total are labeled securities-only |
| Generic          | `generic`, `generic-debit-credit`          | Fallbacks for simple exports                                                                                  |

Synthetic sample files for several of these live in
[`apps/desktop/fixtures/`](apps/desktop/fixtures). Formats are best-effort from
public documentation and real samples. Brokerage transaction adapters drive cost
basis and realized gains; positions adapters provide authoritative current
quantities and snapshot values. If your export differs, report the headers before
relying on the built-in mapping.

## Getting started

Requires Node.js >= 24 and pnpm.

```bash
pnpm install
pnpm dev          # launch the desktop app in dev mode
pnpm test         # run unit + backend-integration tests
pnpm build        # build all packages
pnpm lint         # eslint
pnpm --filter @shiso/desktop test:e2e  # builds, switches native ABI, runs Electron E2E, restores Node ABI
```

### Native module: switching between Node and Electron (`better-sqlite3`)

`better-sqlite3` is a native addon, and there is **one** compiled binary that can
match only **one** runtime ABI at a time:

| Runtime                                                               | Uses the binary         | ABI (`NODE_MODULE_VERSION`) |
| --------------------------------------------------------------------- | ----------------------- | --------------------------- |
| **The app** (`pnpm dev`, Playwright E2E)                              | Electron's bundled Node | Electron 33 → **130**       |
| **Tests / smoke** (`pnpm test`, `pnpm --filter @shiso/desktop smoke`) | your system Node        | Node 24 → **137**           |

If you see `Error: … was compiled against a different Node.js version using
NODE_MODULE_VERSION 137 … requires 130` (or the reverse), the binary is built for
the wrong runtime. Rebuild it for the one you want — both rebuilds **download a
prebuilt binary** (no C++ toolchain needed):

```bash
# → to run the app (Electron ABI):
pnpm --filter @shiso/desktop run rebuild:electron

# → to run tests / smoke (Node ABI):
pnpm --filter @shiso/desktop run rebuild:node
```

So a typical loop is: `run rebuild:electron` → `pnpm dev`; then `run rebuild:node`
→ `pnpm test`; and back again. Note that **`pnpm install` and `pnpm test` leave
the binary in the Node ABI** (they run the default install script), so rebuild for
Electron again before launching the app.

> Use `run rebuild:electron` — a bare `pnpm … rebuild` invokes pnpm's _built-in_
> rebuild command (Node ABI) instead of the script, which is the opposite of what
> you want when targeting Electron.

For a production build and manual launch, run the Electron build from the
repository root, then launch the generated app from `apps/desktop`:

```powershell
pnpm.cmd --filter @shiso/desktop run rebuild:electron
pnpm.cmd --filter @shiso/desktop build
Set-Location apps/desktop
npx.cmd electron .
```

After closing the app, restore the Node ABI before running Node-based tests:

```powershell
Set-Location ../..
pnpm.cmd --filter @shiso/desktop run rebuild:node
```

On Windows PowerShell, use `pnpm.cmd` if execution policy blocks the
`pnpm.ps1` shim.

## License

[MIT](LICENSE)
