# Feature Roadmap — Mint/Monarch parity (non-sync)

Status: **backlog / prioritization.** A survey of features Mint had or Monarch has
that Shiso does not yet implement, **excluding anything that depends on data
syncing** (Plaid/aggregation, live balances). Prioritized for Shiso's governing
constraint: a **local-only, offline Electron app** — no cloud, no auth, no live
external data. Data stays in a local SQLite file.

Investment/brokerage features are tracked separately in [brokerage-phase.md](./brokerage-phase.md).

---

## What Shiso already has

- **Accounts** — manual, 7 types (checking/savings/credit_card/cash/investment/loan/other), starting balance
- **CSV import** — per-institution adapters (built-in + custom adapter editor + inference), dedup, near-duplicate review queue with merge
- **Transactions** — list with filters (account/date/category/search/needs-review), category assignment, transfer flag, notes
- **Categorization** — hierarchical categories (income/expense/transfer kinds), rules engine (matchers, priority, dry-run test, apply, auto-make-rule)
- **Budgets** — per-category monthly targets, copy-from-month, progress bars
- **Dashboard** — spending by category (pie), cash flow (bar), net worth over time (area), budget progress
- **Data** — full export/import bundle
- ⚠️ **Tags** — `tags` + `transaction_tags` tables and export fields exist, but there is **no API method and no UI**. Half-built.

---

## Gap list (non-sync features from Mint / Monarch)

### Transaction management
- **Manual transaction entry** — no `createTransaction`; the app is import-only. Can't record a cash purchase by hand.
- **Full transaction editing** — can set category/transfer/notes but not amount, date, description, or account of an existing row.
- **Split transactions** — one purchase across multiple categories (a Costco run split into Groceries + Household).
- **Bulk edit** — select many transactions and recategorize / tag / mark-transfer at once.
- **Tags UI/API** — finish the half-built tags feature (assign, filter, report by tag).
- **Attachments / receipts** — attach an image or PDF to a transaction.
- **Saved searches / saved filters.**

### Planning
- **Goals** — savings goals and debt-payoff goals with target amount/date and progress.
- **Bills & reminders** — track upcoming/recurring bills, due dates, a bill calendar (manual-tracking side, not sync).
- **Recurring transaction detection** — auto-detect subscriptions/recurring merchants and forecast upcoming ones.
- **Alerts / notifications** — over-budget, large transaction, low balance, bill due, unusual spending.

### Budgets (beyond current basic model)
- **Rollover budgets** — carry unspent/overspent into next month.
- **Category-group budgets** — budget a whole group, not just leaf categories.
- **Income-based / "left to budget"** — Monarch-style allocate-your-income view.

### Reports & analytics
- **Merchant / payee view** — normalize merchants and report spend by merchant (Shiso only has free-text description + `normalizedDescription`).
- **Sankey / income breakdown** — Monarch's signature cash-flow Sankey.
- **Trends & comparisons** — spending over time, month-over-month / year-over-year, income trends, per-category time series.
- **Investments** — holdings, allocation, performance (see [brokerage-phase.md](./brokerage-phase.md)).

### Other
- **Multi-currency conversion** — a `currency` field exists per account but amounts aren't converted/consolidated into a base currency.
- **Custom / configurable dashboard** — rearrange or choose widgets.

---

## Prioritization for a local-only app

Ranked by (user value) × (fit with offline/local-only) × (groundwork already present).
Anything needing external/live data is degraded offline and therefore deprioritized
or deferred.

### Tier 1 — Foundational, high value, groundwork exists, fully offline

1. **Manual transaction entry + full editing.** The biggest gap. Import-only means
   cash spending and corrections are impossible. This is also the data-model
   prerequisite for splits and bulk edit. Low external risk, pure local.
2. **Split transactions.** Builds directly on #1. High everyday value (warehouse
   stores, combined bills). Needs a child-transaction or split-line model.
3. **Finish tags (API + UI).** Tables and export fields already exist — this is the
   cheapest win on the board. Assign, filter, and report by tag.
4. **Bulk edit.** Select-many → recategorize / tag / mark-transfer. Small once
   editing (#1) exists; large quality-of-life gain after a fresh import.

### Tier 2 — High value, pure computation on local history

5. ✅ **Merchant normalization + merchant view.** *Done.* `deriveMerchant` (core) cleans
   each description into a merchant, stored on `transactions.merchant` (migration v3,
   backfilled on startup), populated on import + manual entry and user-overridable in the
   edit modal. New `spendingByMerchant` analytics + a **Merchants** view (spend + count per
   merchant, drill-through to filtered transactions). Sharpens recurring detection next.
6. ✅ **Recurring transaction detection.** *Done.* `detectRecurring` (core) groups by
   merchant, finds a dominant cadence (weekly→yearly) in the day-gaps, reports the typical
   amount + predicted next date, flags variable bills and price changes. Backend
   `listRecurring` (non-transfer, merchant-bearing rows) + a **Recurring** view (est.
   monthly spend, due-soon highlighting, price-change badge, drill-through to the merchant).
7. ✅ **Reports & trends.** *Done.* A **Reports** view: period-vs-previous comparison tiles
   (income/spending/net, `previousRange` equal-length window), a cash-flow **Sankey**
   (income sources → total → expense categories + savings), income-by-source donut, and a
   "biggest spending changes" table. New core `incomeByCategory` + `previousRange`; charts use
   the dataviz skill's **validated** categorical palette (in `components/palette.ts`) — the old
   Dashboard palette failed CVD/chroma checks and is a candidate to migrate onto this next.
8. ✅ **Budget improvements — rollover + category-group budgets.** *Done.* `budgetProgress`
   is now group-aware (a budget on a parent counts its whole subtree via a descendants map)
   and rollover-aware (a `rollover` flag, migration v4; unspent/overspent balances carry
   forward as `carryIn`, compounding the effective budget). The Budgets view shows the
   expense tree indented, a per-row roll toggle, and a "rolled" carry badge; the Dashboard
   panel picks up subtree actuals + effective budgets for free.

### Tier 3 — Valuable but bigger, or partial offline fit

9.  **Goals** (savings / debt payoff). Local-friendly, but progress relies on our
    snapshot-based net worth; design needed for how a goal tracks against accounts.
10. **Bills & reminders.** Manual bill tracking works offline; best paired with
    recurring detection (#6).
11. **Alerts / notifications.** Electron can fire native notifications, but they only
    fire while the app is open — value is capped without a background service.
12. **Attachments / receipts.** Straightforward local file storage; niche.
13. **Custom / configurable dashboard.** Nice-to-have; do it once there are more
    widgets worth arranging.

### Deferred — poor fit for offline-only (needs external/live data)

- **Multi-currency conversion** — needs FX rates; only meaningful with an online
  rate fetch. Store currency now, convert later behind an opt-in fetch.
- **Live investment prices / unrealized trend** — deferred per [brokerage-phase.md](./brokerage-phase.md).
- **Credit-score monitoring, collaboration/households** — inherently cloud/external; out of scope for a local-only app.

---

## Suggested first slice

**Tier 1 as one connected effort:** land manual entry + full editing (#1), then
splits (#2), and finish tags (#3) in parallel since it's independent. That turns
Shiso from an import-only viewer into a fully editable ledger and unblocks most of
Tier 2.
