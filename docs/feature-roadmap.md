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
- **Transactions** — fully editable ledger: list with filters (account/date/category/tag/merchant/search/needs-review), manual entry, full editing (amount/date/description/account), splits, bulk edit/delete, category assignment, transfer flag, notes, file attachments (receipts/invoices)
- **Tags** — full API + UI: assign, filter, manage with usage counts
- **Categorization** — hierarchical categories (income/expense/transfer kinds), rules engine (matchers, priority, dry-run test, apply, auto-make-rule)
- **Budgets** — per-category monthly targets (incl. group + rollover budgets), copy-from-month, progress bars
- **Goals** — savings + debt-payoff targets tracked against linked-account balances
- **Bills** — manual bill tracking on a cadence, paid/overdue auto-detected from the ledger, add-from-recurring
- **Alerts** — ranked feed of overdue/due bills, over/near budgets, off-track goals, low balances; nav badge + opt-in native notifications
- **Reports** — merchant view, recurring detection, Sankey/trends/comparisons
- **Investments** — transaction-derived realized gains/income plus dated
  Fidelity/Schwab positions snapshots, optional BYOK latest marks, valuation
  provenance, history, and undo
- **Dashboard** — spending by category (pie), cash flow (bar), net worth over time (area), budget progress
- **Data** — full versioned export/import bundle (v8, including positions snapshots
  and immutable import identity)

---

## Gap list (non-sync features from Mint / Monarch)

### Transaction management
- ✅ **Manual transaction entry** — done (`createTransaction`, source='manual').
- ✅ **Full transaction editing** — done (amount/date/description/account/merchant, hash re-salt).
- ✅ **Split transactions** — done (`transaction_splits` overlay, analytics-aware).
- ✅ **Bulk edit** — done (select-many recategorize / mark-transfer / delete).
- ✅ **Tags UI/API** — done (assign, filter, manage).
- ✅ **Attachments / receipts** — done (attach images/PDFs to a transaction, stored in the DB).
- **Saved searches / saved filters.**

### Planning
- ✅ **Goals** — done (savings + debt-payoff, target amount/date, progress vs. linked accounts).
- ✅ **Bills & reminders** — done (cadence + anchor date, paid/overdue from merchant-matched transactions, recurring suggestions).
- **Recurring transaction detection** — auto-detect subscriptions/recurring merchants and forecast upcoming ones.
- ✅ **Alerts / notifications** — done (overdue/due bills, over/near budgets, off-track goals, low balances; in-app feed + nav badge + opt-in native notifications).

### Budgets (beyond current basic model)
- **Rollover budgets** — carry unspent/overspent into next month.
- **Category-group budgets** — budget a whole group, not just leaf categories.
- **Income-based / "left to budget"** — Monarch-style allocate-your-income view.

### Reports & analytics
- **Merchant / payee view** — normalize merchants and report spend by merchant (Shiso only has free-text description + `normalizedDescription`).
- **Sankey / income breakdown** — Monarch's signature cash-flow Sankey.
- **Trends & comparisons** — spending over time, month-over-month / year-over-year, income trends, per-category time series.
- ✅ **Investment holdings and gains** — snapshot-backed quantities/value,
  cost basis, realized gains, and income are done. Allocation and historical
  performance remain follow-ups (see [brokerage-phase.md](./brokerage-phase.md)).

### Other
- **Multi-currency conversion** — a `currency` field exists per account but amounts aren't converted/consolidated into a base currency.
- **Custom / configurable dashboard** — rearrange or choose widgets.
- ✅ **Modular features / setup wizard** — *Done.* Every non-core view is an optional
  **module** the user shows or hides, so a checking-only user isn't buried in
  Investments/Tags/Rules noise. A FreeTaxUSA-style **first-run wizard** asks which
  account types they have (which *seed* sensible defaults — e.g. an investment
  account turns on Investments) then which features to track, all overridable; a
  **Settings › Features** card toggles them anytime, and "Set up again" re-opens the
  wizard. Core tabs (Dashboard, Transactions, Accounts, Import, Settings) always
  stay. Catalog + hybrid seeding in `renderer/src/modules.ts`; state (`modules`,
  `onboarded`) in the store, reconciled on load and grandfathering existing users
  past the wizard (everything stays on). All 13 optional views are lazy-loaded as
  separate production chunks, so hidden or unopened modules stay off the initial
  renderer path.

---

## Prioritization for a local-only app

Ranked by (user value) × (fit with offline/local-only) × (groundwork already present).
Anything needing external/live data is degraded offline and therefore deprioritized
or deferred.

### Tier 1 — Foundational, high value, groundwork exists, fully offline

1. ✅ **Manual transaction entry + full editing.** *Done.* `createTransaction` /
   `updateTransaction` (any field; edits re-salt the mutable row hash while an
   imported row retains its original dedup fingerprint), `source: 'manual' |
   'import'`, entry + edit modals.
2. ✅ **Split transactions.** *Done.* `transaction_splits` overlay — lines sum to the
   parent amount (net worth unaffected) and override its category in analytics.
3. ✅ **Finish tags (API + UI).** *Done.* Tag CRUD + per-transaction assignment, tag
   filter in the transaction list, Tags management view with usage counts.
4. ✅ **Bulk edit.** *Done.* Select-many → recategorize / mark-transfer / delete.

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

9.  ✅ **Goals** (savings / debt payoff). *Done.* A goal links to one or more accounts
    and captures their combined balance as a fixed **baseline** at creation; progress
    runs from the baseline toward a target balance (a debt goal climbs from a negative
    baseline toward 0, so both kinds share the math — `goalProgress` in core). Reports
    pace needed for a target date, a projected finish from the historical pace, and
    on-track/behind. Goals view with progress cards, archive, and edit modal
    (migration v5, export bundle v3).
10. ✅ **Bills & reminders.** *Done.* A bill is an expected charge on a cadence
    (weekly→yearly or one-time) anchored to a due date — occurrences step from the
    anchor, keeping its day-of-month (`nextDueDate`/`billStatus` in core). Setting a
    merchant auto-matches expense transactions to report **paid / overdue** (payment
    window = half the interval, so a just-missed due date stays flagged before rolling
    forward). Bills view with due-soon/overdue highlighting, est. monthly total,
    autopay badge, and one-click "track as bill" suggestions from detected recurring
    charges (migration v6, export bundle v4).
11. ✅ **Alerts / notifications.** *Done.* A pure `buildAlerts` (core) turns already-computed
    signals — bill overdue/due-soon, budget over/near, off-track goals, negative spendable
    balances — into one ranked feed (severity, then soonest date, then name). Backend
    `listAlerts` gathers those signals from the same status the Bills/Budgets/Goals views
    show (so they never disagree). New **Alerts** view (severity-styled cards, click-through
    to the relevant screen), a rose nav badge counting actionable (non-info) alerts, and an
    opt-in **desktop notifications** toggle (Settings) that fires a native notification for
    each newly-appearing alert while the app is open (seeds silently on launch, so no burst).
12. ✅ **Attachments / receipts.** *Done.* Attach images/PDFs to a transaction. Bytes are
    stored base64 in a new `attachments` table (migration v7, export bundle v5) rather than
    as loose files, so the whole dataset stays in the one SQLite file — backup, export, and
    portability come for free (cap 10MB/file). Backend `addAttachment`/`listAttachments`
    (metadata only)/`readAttachment` (bytes on demand)/`deleteAttachment`, plus an
    `attachmentCount` on each `TransactionDTO`. UI: an Attachments panel in the transaction
    edit modal (add via file picker, inline image preview, download, delete) and a 📎 badge
    in the ledger row.
13. ✅ **Custom / configurable dashboard.** *Done.* The Dashboard renders an ordered,
    per-widget-toggleable list from a persisted `dashboardLayout` (store, reconciled
    against the canonical widget set on load so a build that adds/removes widgets never
    strands a saved layout). A **Customize** mode adds per-widget move-up/down + hide
    controls and a "hidden widgets" tray to re-add them, plus Reset. Existing panels
    (summary tiles, spending pie, cash-flow bar, net-worth area, budgets) became
    self-contained widgets alongside three new summary widgets (**Alerts**, **Upcoming
    bills**, **Goals**), and the charts migrated onto the validated `components/palette.ts`
    (`categorical` + `chartChrome`), retiring the old Dashboard palette.

### Deferred — poor fit for offline-only (needs external/live data)

- **Multi-currency conversion** — needs FX rates; only meaningful with an online
  rate fetch. Store currency now, convert later behind an opt-in fetch.
- **Daily investment-price history / unrealized trend** — latest BYOK marks are
  implemented; historical series remain deferred per [brokerage-phase.md](./brokerage-phase.md).
- **Credit-score monitoring, collaboration/households** — inherently cloud/external; out of scope for a local-only app.

---

## Suggested next slice

Tiers 1–3 are complete: Goals (#9), Bills (#10), Alerts (#11), Attachments (#12),
and the **custom / configurable dashboard (#13)** are all done. The remaining
non-deferred gap is the smaller **saved searches / saved filters** (persist a
named Transactions query). Beyond that, only the deferred, online-only items
remain (multi-currency FX conversion, live investment prices — see
[brokerage-phase.md](./brokerage-phase.md)).
