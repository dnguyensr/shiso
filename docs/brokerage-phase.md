# Brokerage / Investments Phase — Design Notes

Status: **planned, not started.** Captures scope decisions so the phase can be
picked up cleanly. Decided with the user: value holdings **offline** (realized
gains from transaction history + a positions snapshot for current value), and
give investments a **dedicated view** (positions, dates, cost basis) rather than
forcing them into the cash-only dashboards.

## The governing constraint

Shiso is offline by design → **no live market prices.** That splits investment
features into "computable from the CSV alone" vs. "needs prices," which drives
what's feasible:

| Tier | Needs | Feasible? |
| --- | --- | --- |
| Realized gains / losses (buy→sell), cost basis, dividends, interest, fees | Transaction history only | ✅ Yes, fully offline |
| Current holdings (shares) & unrealized value | A **positions snapshot** CSV (Fidelity/Schwab both export one) | ✅ Yes, offline, snapshot-based |
| Daily marks / unrealized trend over time | Historical prices | ⚠️ Opt-in online fetch only (breaks pure-offline) — deferred |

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

## Open questions to resolve when starting

- Model investment transactions as a `transactions` subtype vs. a separate
  table? (Leaning: separate `investment_transactions` + keep the cash leg in
  `transactions` for cash-flow continuity.)
- Wash-sale handling — out of scope for v1? (Leaning: yes, defer.)
- Multi-currency securities — defer; single base currency first.
