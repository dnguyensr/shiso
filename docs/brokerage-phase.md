# Brokerage / Investments Phase — Design Notes

Status: **positions phase implemented (2026-07-17).** Captures scope decisions so the
phase can be picked up cleanly. Decided with the user: value holdings **offline**
(realized gains from transaction history + a positions snapshot for current
value), and give investments a **dedicated view** (positions, dates, cost basis)
rather than forcing them into the cash-only dashboards.

## Implementation status

Done (offline core + opt-in live prices):

- ✅ **Adapter/parser extension** — captures action/symbol/quantity/price/fees; an
  action taxonomy normalizes raw strings. Quantities in integer micro-shares.
- ✅ **Tables** — `securities` + `investment_transactions` (migration v8; 1:1 with
  the cash leg). Export bundle v6.
- ✅ **Cost-basis engine** (core, pure) — FIFO/LIFO/average, per-disposal realized
  gains with short/long term, oversell/unknown-basis warnings; income helper.
- ✅ **Investment report + view** — `getInvestmentReport`, per-account cost-basis
  method (migration v9), dedicated **Investments** view (💹).
- ✅ **BYOK live prices** — `PriceProvider` + Twelve Data impl, device-local API key
  in a `settings` table (migration v10; excluded from backups), `securities` mark
  cache, `refreshPrices`, market-value/unrealized in the report, Settings key entry
  + how-to instructions, Investments refresh button.
- ✅ **Positions snapshots** — migration v11 stores dated snapshot headers and
  security rows; Fidelity/Schwab previews capture holdings, cash, and account
  totals; imports are atomic and independently undoable.
- ✅ **Snapshot valuation** — latest dated quantities are authoritative, newer
  live marks override snapshot values, securities-only exports remain visibly
  incomplete, and complete values feed net worth/goals/alerts.
- ✅ **Portable backup + UI** — export bundle v8 preserves snapshots and immutable
  import identity (v7 introduced snapshots; v1–6 restore them empty), while Import
  and Investments expose provenance, history, and undo.
- ✅ **Action-aware import validation** — malformed buy/reinvest/sell rows are
  blocked before persistence; malformed CSV, unknown actions, splits, and share
  transfers remain visible with exact source-line errors or warnings.

Production-validation pending: built-in Fidelity and Schwab column mappings pass
the repository fixtures and Electron E2E, but still need a final pass against
user-supplied current exports (see the coverage note below). Vanguard / E*TRADE
adapters follow as configuration once those shapes are proven.

Deferred (follow-ups): the **daily-price trend series** (`daily_prices` +
`getDailyHistory` + trend chart — only the latest mark is cached); **EOD
auto-settle / on-launch stale-refresh / 15-min debounce** (only manual refresh
is wired); **specific-lot** cost-basis method; **splits & share transfers**
(flagged, not applied); zero-cash corporate actions.

## The governing constraint

Shiso is offline by design → **no live market prices.** That splits investment
features into "computable from the CSV alone" vs. "needs prices," which drives
what's feasible:

| Tier | Needs | Feasible? |
| --- | --- | --- |
| Realized gains / losses (buy→sell), cost basis, dividends, interest, fees | Transaction history only | ✅ Yes, fully offline |
| Current holdings (shares) & unrealized value | A **positions snapshot** CSV (Fidelity/Schwab both export one) | ✅ Yes, offline, snapshot-based |
| Daily marks / unrealized trend over time | Historical prices | ⚠️ Opt-in online fetch only (breaks pure-offline) — via BYOK price provider (see below) |

## Cost basis (the "FIFO/LIFO" ask)

Realized P/L is a pure function of the buy/sell history — no market data. Support
a per-account **cost-basis method**: FIFO (default), LIFO, average cost, and
specific-lot (manual). Compute by maintaining open tax **lots**:

- Buy/reinvest → open a lot (qty, per-share basis incl. commissions/fees, date).
- Sell → consume lots per the method; emit a realized-gain record (proceeds −
  basis, holding period short/long from lot open date).
- Splits → adjust open-lot quantities/basis. Transfers in → lot with carried or
  unknown basis (flag for user).

## What must change in the codebase

The adapter model currently **discards** symbol/quantity/price/action and keeps
only the cash `Amount`. This phase needs:

1. **Adapter extension** — capture `action`, `symbol`, `quantity`, `price`,
   `fees` columns (new optional column mappings + an "action taxonomy" mapping
   raw strings like "YOU BOUGHT"/"DIVIDEND RECEIVED" → normalized action types).
   Add a second adapter kind for **positions/holdings** exports.
2. **New tables** — `securities` (symbol, name), `investment_transactions` (or
   extend `transactions` with a subtype + investment fields), `lots` (open tax
   lots), `realized_gains`, `holdings_snapshots` (from positions imports).
3. **Analytics** — realized-gain report, income (dividends/interest), holdings
   value from latest snapshot; net worth uses snapshot value for brokerage
   accounts when available, else running cash.
4. **Dedicated Investments view** — holdings table (symbol, qty, cost basis,
   current value from snapshot, unrealized), realized-gains history with dates,
   dividend/income summary, cost-basis-method selector per account.

Existing cash dashboards keep working: dividends/interest already flow in as
income, fees as expense.

## Data sources already validated

Both brokerages we support expose two exports: a **transaction history** CSV
(already adapted: `schwab-brokerage`, `fidelity-brokerage`) and a **positions**
CSV snapshot (e.g. Fidelity's 16-column holdings file). The positions importer is
the Tier-2 unlock.

### Positions-importer brokerage coverage

The positions snapshot is **not** Fidelity-exclusive — it's the same
adapter-pattern config play as the transaction adapters, so once the `positions`
adapter kind exists, adding a brokerage is a column-mapping entry, not new code.
All top-5 US brokerages except Robinhood expose a clean positions CSV
(symbol, quantity, current value, cost basis — the Tier-2 essentials, offline, no
price API needed). Rollout order, chosen to pressure-test the parser early:

1. **Fidelity + Schwab** — validate the `positions` adapter kind + column
   mapping. (Schwab has a preamble line + trailing account-total rows to skip.)
2. **Vanguard** — include early: its export is often **two sections in one file**
   (positions block + transactions block), forcing multi-section parsing we'd
   rather design in now than retrofit.
3. **E*TRADE** (Morgan Stanley) — cheap config once the shape is proven.
4. **Robinhood — deferred.** No first-class positions CSV (statements are PDF;
   CSV export is limited), so it doesn't fit the CSV-adapter pipeline.

Caveat: mappings must be derived from **real sample files** per institution
(as the transaction adapters were), not assumed shapes.

## Live prices via BYOK (opt-in, EOD-focused)

Keeps the offline snapshot default; layers an **optional** online price fetch the
user powers with **their own API key** (bring-your-own-key). No cloud or auth on
Shiso's side — the key lives in local settings alongside the SQLite file.

**Scope: end-of-day, not real-time.** Shiso needs a latest mark per holding
(current unrealized value) and a daily price series (unrealized trend line) —
neither wants intraday streaming. So the fetch is a **once-a-day EOD settle plus
a manual on-demand refresh button**, never a live ticker.

**Default provider: Twelve Data.** Free tier is 800 calls/day with a **batch
quote endpoint** (~120 symbols/call), so a whole portfolio refreshes in one or
two calls — a large portfolio still fits the free budget. Its free equity data is
**~15-min delayed**, which sets the on-demand cadence below. (Alpha Vantage's
25 calls/day is the trap: one refresh of a mid-size portfolio exhausts the day.)

**On-demand refresh, gated on the 15-min delay:**
- **During market hours** — a manual refresh pulls the batch quote (≈15-min
  delayed) and updates the *provisional* mark. Debounce refreshes to no more than
  once per ~15 min per symbol (matching the data's own staleness) so repeated
  clicks don't burn the call budget or churn identical numbers.
- **After close** — one EOD settle finalizes each security's daily close into the
  price series (the trend line's canonical point); the provisional intraday mark
  is superseded by the official close.
- **On launch / stale** — if the last stored mark is from a prior trading day,
  offer (don't force) a refresh; offline or no key → fall back silently to the
  positions-snapshot value.

**Provider abstraction.** Wrap all of this behind a `PriceProvider` interface
(`getQuotes(symbols)` → batched, `getDailyHistory(symbol, range)`), mirroring the
CSV-adapter pattern, with Twelve Data as the first impl. Free tiers get re-tiered
or discontinued regularly, so the adapter layer avoids lock-in and lets a user
swap in Finnhub/Alpha Vantage with their own key.

**Storage / config.** New Settings field "Market data API key" (link to the
provider's free signup), an opt-in toggle (default off → pure-offline unchanged),
and a per-security cache of the latest mark + a `daily_prices` series (date,
close, source) feeding the trend. Flag symbols the provider can't resolve
(foreign exchanges, delisted, funds) on the `securities` row.

## Open questions — resolved

- ✅ Investment transactions live in a **separate `investment_transactions`
  table**, 1:1 with the cash leg in `transactions` (cash-flow analytics unchanged).
- ✅ Wash-sale handling — **deferred** (out of scope for v1).
- ✅ Multi-currency securities — **deferred**; single base currency (USD) first.
  Prices are fetched/stored in the security's native currency without conversion.
