# Cash Handling — Review & Improvement Plan

Status: **Phases 1–2 implemented (2026-08-19); Phases 3–7 planned.** A review of
how Shiso models, computes, and presents *cash* — checking, savings, physical
cash, and the cash leg of every other account — measured against how other
personal-finance apps handle the same problem, plus a phased plan to close the
gaps.

Delivered so far (migration v23, export bundle v19):

- ✅ **Phase 1 — balances first-class.** New pure `packages/core/src/balances.ts`
  (`accountClass`, `liquidityTier`, `dailyBalances`, `balanceSummary`,
  `singleCurrency`, `reconcile`). `AccountDTO` carries `balance`, `balanceAsOf`,
  `lastTransactionDate`, `transactionCount`, `liquidityTier`, `accountClass`;
  new `balanceSummary()` and `accountBalanceHistory()`. Accounts view groups by
  class with subtotals and shows **Current** rather than starting; a **Cash on
  hand** dashboard widget shows the tier breakdown with `term` reported beside
  it; the Transactions list gained a register-style running-balance column.
- ✅ **Phase 2 — reconciliation.** `balance_assertions` (append-only),
  `reconcileAccount` with the bank-vs-wallet correction split,
  `findOrCreateCategory`, `listBalanceAssertions`, and
  `deriveAssertionsFromImport` — every CSV carrying a balance column now
  reconciles itself on import. A `balance-drift` alert surfaces an unresolved
  gap; the Accounts view offers **reconcile** / **count**.

Verified with 192 desktop and 366 core tests, typecheck, lint, and both builds.
Not yet driven through the live Electron GUI.

Not built: the per-row `cleared` state (dropped by decision 10) and everything
in Phases 3–7.

Revised 2026-08-18 to add **Phase 4 — cash on hand (wallet / purse)**: holding
physical cash, attributing a bank deposit or withdrawal to it, and counting it.
That requirement reshaped the transfer-link schema in Phase 3 and settled open
question 1.

Revised again the same day with a **liquidity model** (Phase 1): cash is not one
thing — a wallet, a checking account, and a CD are all money, but only some of it
is spendable today. Tiers are derived from account type in Phase 1 and overridable
in Phase 6. Open questions 4 and 5 are now decided; 6 and 7 replace them.

Revised a third time for **multiple cash places** — wallet, piggy bank, shoebox,
safe, travel cash — which added a first-run wizard sub-step (4b), a cash-to-cash
move operation (4d), and a primary-account designation, and **corrected** the
inline-creation guardrail that had assumed a user has at most one wallet.

Revised 2026-08-19: decisions 2, 3, 6, 7 and 10 settled (§7), the reporting-not-
advising principle from decision 6 propagated into Phase 5, and §8 added — a
stress test of the plan against a cash-heavy business, with four adoptions and an
explicit decline. Then 8 and 9 settled, which unblocks Phase 1: **all ten open
questions are now decided** and the plan is ready to build.

Scope note: "cash" here means **spendable balances and the money movement that
changes them**. Reward-currency cashback is a different subject and belongs to
[credit-card-optimizer-plan.md](./credit-card-optimizer-plan.md); brokerage
holdings belong to [brokerage-phase.md](./brokerage-phase.md). This plan touches
those only where their *cash* leg leaks into the balance story.

---

## 1. How cash works today

Everything below was read out of the current tree, not assumed.

### Storage

- `accounts` ([schema.ts:10](../apps/desktop/src/main/db/schema.ts#L10)) has eight
  types — `checking`, `savings`, `credit_card`, `debit_card`, `cash`,
  `investment`, `loan`, `other` — plus `currency`, `startingBalance`, and a
  nullable `startingBalanceDate`. **There is no stored balance**; every balance is
  derived.
- `transactions` carries a signed `amount` in minor units, `postedDate`,
  `isTransfer`, and an optional `balance` — the institution's own running balance
  captured from the CSV when the adapter maps that column.
- `holdingSnapshots.cashValue` captures the cash line from a brokerage positions
  export.

### Derivation

- **`combinedBalance(accountIds, asOf)`**
  ([backend.ts:5206](../apps/desktop/src/main/backend.ts#L5206)) is the single
  balance primitive: seed with `startingBalance`, add every transaction after
  `startingBalanceDate` and on/before `asOf`. For `investment` accounts a complete
  positions snapshot overrides the ledger sum entirely.
- **`netWorthOverTime`**
  ([analytics.ts:184](../packages/core/src/analytics/analytics.ts#L184)) produces
  **end-of-month** balances per account, transfers included, carrying balances
  through inactive months.
- **`cashFlowByMonth`**
  ([analytics.ts:125](../packages/core/src/analytics/analytics.ts#L125)) buckets
  income vs. expense by *category kind*, skipping `isTransfer` rows.

### Presentation

- **Accounts view** ([Accounts.tsx:209](../apps/desktop/src/renderer/src/views/Accounts.tsx#L209))
  renders a column literally labelled "Starting" — `a.startingBalance`.
- **Dashboard** shows net worth (latest month-end point), total income, total
  spending, net.
- **Alerts** fire `low-balance` when a non-`credit_card`/`loan` account's
  `combinedBalance` today is `< 0`
  ([alerts.ts:234](../packages/core/src/alerts.ts#L234)).
- **Goals** measure progress against `combinedBalance` of linked accounts.

---

## 2. What other apps do

Product-knowledge summary, not sourced from the codebase — treat as design input,
not fact:

| App | The cash idea worth stealing |
| --- | --- |
| **Mint** | Account list *is* the balance list: every account shows its current balance, grouped into assets vs. debts with subtotals. |
| **Monarch** | Cash-flow forecast: known recurring items + bills projected forward onto the actual balance line. Explicit transfer *pairing* between two accounts. |
| **Copilot** | "Safe to spend" — current cash minus committed obligations before the next paycheck. Aggressive automatic transfer matching. |
| **YNAB** | Every dollar lives in an account *and* a category; the reconcile flow ("is your cleared balance $X?") is a first-class, recurring ritual. |
| **Quicken / GnuCash / Banktivity / Moneydance** | The classic **register**: running balance column per row, cleared/reconciled per-transaction state, statement reconciliation that ends in an auto-generated **balance adjustment** transaction. |
| **Lunch Money / Actual Budget** | Manual-first, like Shiso: heavy emphasis on *balance assertions* — a dated "this account really held $X" record that the ledger must agree with. Actual calls it a reconciliation/adjustment; Lunch Money exposes per-account balance history. |
| **Actual Budget** | Also: scheduled/future transactions that are visibly distinct from posted ones and roll into a projected balance. |

The pattern across all of them: **a manual/offline app compensates for the lack
of sync with reconciliation and forecasting.** Shiso currently has neither, and
it is the app that needs them most — nothing else ever tells the user their
ledger has drifted.

---

## 3. Gap analysis

Ordered by (user value) × (fit with local-only) × (groundwork already present).

### G1 — The current balance is invisible ⚠️ highest value, lowest cost

`AccountDTO` ([api.ts:87](../apps/desktop/src/shared/api.ts#L87)) has no `balance`
field. `listAccounts` returns raw table rows
([backend.ts:403](../apps/desktop/src/main/backend.ts#L403)). The Accounts view
therefore shows the *starting* balance — a number that is correct on day one and
misleading forever after. `combinedBalance` already computes exactly the right
answer but is private to goals and alerts.

A user opening Shiso cannot answer "how much money do I have?" without reading a
month-granularity net-worth chart.

### G2 — The institution's own balance is captured and discarded

`transactions.balance` is parsed, stored, and plumbed all the way to
`TransactionDTO.balance` ([api.ts:726](../apps/desktop/src/shared/api.ts#L726)) —
and then never rendered or compared to anything. This is free, high-quality
ground truth for detecting a missed import, a double import, or a wrong starting
balance, and it is being thrown away.

### G3 — No reconciliation, and no way to correct drift

Shiso has a full reconciliation engine — for *reward statements*
([statements.ts](../packages/core/src/rewards/statements.ts), migration v19). Cash
accounts have nothing. When the ledger disagrees with the bank there is no
supported fix beyond hand-editing `startingBalance`, which silently rewrites all
history.

### G4 — Transfers are an unpaired boolean

`isTransfer` is a per-row flag set manually or in bulk. There is no link between
the outflow row and the inflow row, no auto-detection, and no validation. Three
consequences:

1. Flagging only one leg leaves the other counted as real income or expense.
2. Nothing detects the classic double-import (same transfer imported from both
   institutions and both left unflagged).
3. Credit-card payments — the single most common transfer — must be flagged by
   hand on both sides, forever.

### G5 — Bills, recurring, and balances never meet

`detectRecurring` ([recurring.ts](../packages/core/src/recurring.ts)) predicts
`nextDate` and `typicalAmount`. `bills` carry a cadence and anchor date.
`combinedBalance` knows today's cash. Nothing multiplies these together into
"here is your balance for the next 60 days." Every peer app does this; Shiso has
all three inputs already built and tested.

### G6 — Month-end granularity hides the thing that matters

`netWorthOverTime` emits one point per month. A month that starts at $4,000, dips
to $60 on the 28th, and ends at $3,800 renders as a flat, healthy line. There is
no daily balance series and no minimum-balance-in-period signal.

### G7 — Cash on hand (wallet / purse) is unmodelled ⚠️ headline gap

The `cash` type exists in the enum and in the onboarding wizard
([modules.ts:177](../apps/desktop/src/renderer/src/modules.ts#L177)) and gets **no
behavior at all**. It is treated identically to a checking account, which is
wrong in a specific and consequential way: **a wallet has no CSV.** Every other
account type gets its rows from an import; a wallet's rows can only be manual or
generated.

That breaks the app's central assumption in both directions:

- **Money entering the wallet from a bank** — an ATM withdrawal, or cash back at
  a register — appears in the bank CSV as an outflow. The wallet's matching
  inflow does not exist anywhere and never will.
- **Money leaving the wallet into a bank** — the user deposits their cash — appears
  in the bank CSV as a deposit. The wallet's matching outflow does not exist, so
  the deposit is counted as **income**, and the wallet balance never goes down.
- **Money entering or leaving the wallet invisibly** — cash tips, a cash gift,
  buying coffee with a $20 — is never recorded at all, so the wallet ledger drifts
  from the physical cash continuously.

Phase 3's transfer pairing does not solve this. Pairing assumes *both* legs exist
and need matching. Here exactly one leg exists and the other must be **created**.
That is a different operation and needs its own design — see Phase 4.

There is also no "my wallet actually has $40" flow, and unlike a bank account
that gap can never be closed by importing harder. Counting is the *only* source
of truth a wallet has.

### G8 — Low-balance policy is one hardcoded global

`lowBalanceThreshold` defaults to `0` and is never overridden by the backend —
`listAlerts` passes only `rewardElectionDueDays` and `rewardCapNearFraction`
([backend.ts:6254](../apps/desktop/src/main/backend.ts#L6254)). So the alert fires
only once an account is already overdrawn, which is too late to be an alert, and
a user who wants a $500 buffer on checking and none on savings cannot say so.

### G9 — Multi-currency balances are summed, not converted

`combinedBalance` adds minor units across accounts without consulting
`accounts.currency`. A ¥100,000 account and a $100 account combine to a
meaningless `1,010,000`. Net worth, goals, and low-balance alerts are all affected.
`formatCurrency` also defaults to USD in every Dashboard tile
([api.ts:9](../apps/desktop/src/renderer/src/api.ts#L9)), so the wrong number is
then labelled with the wrong symbol. The roadmap defers FX conversion as
online-only — correct — but *silently wrong arithmetic* is a separate, offline-
fixable problem.

### G10 — No asset/liability structure

Net worth is a single scalar. The only type-awareness anywhere is
`NO_LOW_BALANCE = {credit_card, loan}` in alerts and the investment-snapshot
branch in `combinedBalance`. There is no cash-on-hand total, no total-debt total,
and no way to see "I have $8k cash but $6k on cards."

### G11 — Brokerage cash is invisible as cash

`holdingSnapshots.cashValue` is folded into the account's total value
([backend.ts:5186](../apps/desktop/src/main/backend.ts#L5186)) and never surfaced
separately. Cash parked in a brokerage — often a meaningful chunk of spendable
money — cannot be seen or counted as cash.

### G12 — Future-dated rows behave inconsistently

`combinedBalance` clamps at `asOf`, so a future-dated transaction is excluded
from today's balance. `netWorthOverTime` has no such clamp when `to` is unset, so
the same row *extends the net-worth chart into the future*. The same transaction
is therefore in one view and out of another, and nothing marks it as scheduled.

---

## 4. Plan

Six phases. Phases 1–3 are the core of the improvement and are worth doing in
order; 4–6 are independent and can be scheduled freely.

### Phase 1 — Make balances first-class (no schema change) ✅ done

The highest-value, lowest-risk slice. Everything needed already exists.

**Core** — new `packages/core/src/balances.ts`, pure and unit-tested:

- `accountClass(type): 'cash' | 'credit' | 'investment' | 'loan' | 'other'` — one
  place that decides what counts as spendable, replacing the ad-hoc
  `NO_LOW_BALANCE` set and the investment branch in `combinedBalance`.
- `liquidityTier(account): LiquidityTier | null` — **see below.**
- `dailyBalances(txns, seed, range): { date, balance }[]` — the daily analogue of
  `netWorthOverTime`, carrying forward through gaps.
- `balanceSummary(accounts): { byCurrency: Record<string, CurrencyTotals>, currencies: string[] }`
  where `CurrencyTotals` carries the by-class and by-tier subtotals with
  liabilities kept signed. **Per-currency, never a single cross-currency scalar**
  — see below.

#### Currency shape (decision 9)

`balanceSummary` buckets by `accounts.currency` first and totals within each
bucket, because adding yen to dollars is wrong and no FX rate is available
offline. Rendering follows the same shape: **one row per currency.**

**Single-currency users — nearly everyone — see no change whatsoever.** One
bucket renders as exactly the tile it would have been. The structure only becomes
visible when there is genuinely something to disambiguate, which is the whole
argument for paying its cost.

Two consequences worth stating up front, because both are behavior changes rather
than presentation:

- **Goals become single-currency.** A goal linked to a USD and a EUR account has
  no meaningful combined balance and therefore no meaningful target. `createGoal`
  and `updateGoal` reject a mixed-currency account set with a clear message. In
  practice this affects nobody today and prevents a silently wrong progress bar
  later.
- **The net-worth series becomes per-currency.** `netWorthOverTime` currently
  emits one `total` per month; with mixed currencies that number is meaningless.
  The chart plots one line per currency, with single-currency users again seeing
  the identical single line they see now.

This decision does **not** unblock the cross-currency cash move rejected in 4d.
Moving euros into a dollar wallet is an *exchange* and needs a rate; per-currency
totals only stop the app from reporting a wrong number, they do not conjure the
rate. That stays deferred with the rest of FX.

#### The liquidity model

"Cash" is not one thing. Checking, savings, and a wallet are all cash, but a CD
or a Treasury bill is cash-*like*: real money, denominated in currency, not at
risk of going to zero — yet you cannot spend it today, and getting it early
costs something. Account **type** answers "what kind of thing is this"; it does
not answer "how fast can I spend it." Those are orthogonal — a savings account
can be instant-access or a 12-month term deposit — so this is a second, small
axis rather than more entries in the type enum:

| Tier | Meaning | Derived by default from |
| --- | --- | --- |
| `on_hand` | Physical money. No counterparty, no settlement. | `cash` |
| `available` | Spendable today. | `checking`, `debit_card` |
| `near` | A few days to reach, no penalty. | `savings` |
| `term` | Locked, or costs something to exit early — CDs, Treasuries, I-bonds. | *(nothing — always an explicit user choice)* |
| `null` | Not cash. | `credit_card`, `loan`, `investment`, `other` |

**Phase 1 derives the tier from `type` in pure code — no column, no migration.**
That is correct for almost everyone on day one. Phase 6 adds the stored override
for the cases the type cannot know: a CD, a Treasury ladder, or a user who wants
their wallet counted separately.

> **As built:** the override type is `LiquidityTier | 'excluded'` (core's
> `LiquidityOverride`), not a bare nullable tier. A nullable column has to mean
> "not set — derive from type", which left no way to say "I don't count this as
> cash"; the `'excluded'` sentinel keeps that as one column with one meaning per
> value rather than a tier plus a separate boolean.

**What the tiles show.** Cash on hand = `on_hand + available + near`, so a wallet
is included by default. `term` is reported on its own line *beside* the headline,
never folded into it — money you cannot spend today should not appear in the
number you use to decide whether you can spend today:

```text
Cash on hand              $10,350
  On hand      $40  ·  Available  $2,310  ·  Near  $8,000
Term                      $10,000   2 accounts · earliest access Nov 3
```

**Why `term` is shown at all, rather than hidden with investments.** Because it
*can* be cashed in early, which is exactly the decision the user needs support
for. A CD is not an investment to be tracked for return; it is cash with a door
that costs something to open. Showing it adjacent, with the cost of opening that
door, is the whole point.

**How far to model the exit cost.** Deliberately not far, in this plan. Shiso can
know the *shape* offline — days to access, and whether early exit carries a
penalty, market risk, or nothing — because the user declares it. It cannot know
what a Treasury would fetch on the secondary market today without live prices,
which is out of scope. So Phase 6 stores a declared `accessDays` and a free-text
`earlyExitNote`, and the UI reports them rather than computing a net figure.
Computing an actual CD early-withdrawal penalty (rate × N months' interest) is a
genuine follow-up but needs term data — rate, maturity, penalty formula — and is
a separate feature (open question 7).

**The one piece of term data worth capturing now** is `maturityDate`, because it
is trivially offline and it feeds Phase 5: a CD maturing inside the forecast
horizon is a **known future inflow**, which is precisely the kind of certainty a
forecast built on recurring-transaction guesses rarely gets.

**Backend**

- Promote `combinedBalance` to a per-account batch query (one pass over
  transactions grouped by account, instead of N calls — `listAlerts` currently
  calls it once per account in a loop).
- Extend `AccountDTO` with `balance`, `balanceAsOf`, `lastTransactionDate`, and
  `transactionCount`.
- New `accountBalanceHistory(accountId, range)` returning the daily series.

**UI**

- Accounts view: rename the column to **Current**, show the starting balance as
  secondary text, group rows into Cash / Credit / Investments / Loans with
  subtotals, and add a net-worth footer.
- Dashboard: add a **Cash on hand** tile beside Net worth (and, when any liability
  account exists, a **Total debt** tile).
- Transactions view: a running-balance column when the list is filtered to exactly
  one account and sorted by date — the classic register.

**Tests** — `balances.test.ts` for the pure functions; backend tests for
`AccountDTO.balance` against dated and undated starting balances, and for an
investment account whose snapshot overrides the ledger.

### Phase 2 — Reconciliation and balance assertions (migration v23) ✅ done

The feature that makes a manual ledger trustworthy. Modelled deliberately on the
existing reward-statement reconciliation so the codebase has one shape for
"compare local evidence against an authoritative record."

**Schema**

```text
balance_assertions
  id, account_id → accounts(id) ON DELETE CASCADE
  as_of_date            TEXT     -- ISO
  asserted_balance      INTEGER  -- minor units, the statement/bank truth
  computed_balance      INTEGER  -- what the ledger said when asserted
  source                TEXT     -- 'statement' | 'csv_balance_column' | 'manual'
  adjustment_txn_id     INTEGER → transactions(id) ON DELETE SET NULL
  notes, created_at
  UNIQUE(account_id, as_of_date)
```

One table, no column changes: per-row `cleared` state was considered and dropped
(decision 10) — the assertion date already tells us which rows a reconciliation
covered, so `reconcileAccount` needs no per-row marking and the UI needs no
clearing affordance.

**Resolving the `Adjustment` category (decision 8).** It does not exist today and
cannot simply be appended to `DEFAULT_CATEGORIES`, because `seedCategories`
returns early once the table is non-empty — existing users would never get it. A
backend helper resolves it on first use instead:

`findOrCreateCategory(name, kind)` — match an existing category
**case-insensitively on name *and* kind**, else create it top-level. Matching on
both matters: a user who already has an *expense* category called "Adjustment"
must not have transfer-kind balance corrections silently filed into it, and
`categories` has no unique index on `name`, so a same-named pair of different
kinds is legal and correct. Phase 4e uses the same helper for `Cash spending`
(expense-kind).

The resolved category is shown in the reconcile dialog and is **overridable** —
find-or-create supplies a sensible default, not a mandate. Categories therefore
appear in a user's tree only once they actually reconcile, so nobody who never
uses the feature gets clutter.

**Core** — `reconcile(computed, asserted) → { delta, status }` where status is
`balanced | short | over`; pure, trivially testable.

**Backend**

- `reconcileAccount(accountId, asOfDate, assertedBalance, { createAdjustment })`
  — computes the delta, writes the assertion, and optionally inserts a
  `source: 'manual'` **balance adjustment** transaction into
  an "Adjustment" transfer-kind category so it never pollutes spending analytics.
- `deriveAssertionsFromImport(batchId)` — **this is where G2 pays off.** When an
  imported CSV carried a `balance` column, the last row's balance for that account
  becomes a `csv_balance_column` assertion automatically. Free reconciliation on
  every import, with zero extra user effort.
- `listBalanceAssertions(accountId)`.

**UI**

- Accounts view: a **Reconcile** action per account → dialog showing computed
  balance, an input for the statement balance, the delta, and an
  "Add adjustment of $X" confirm.
- Import wizard: after an import that carried balances, show
  "Bank says $4,210.55 · ledger says $4,210.55 ✓" or the discrepancy with a link
  to reconcile.
- A new `balance-drift` alert kind when the newest assertion's delta is non-zero
  and unresolved.

**Export** — bundle v19 adds `balanceAssertions`; v18-and-earlier restore empty.

### Phase 3 — Transfer pairing (migration v24)

**Schema**

```text
transfer_links
  id, from_txn_id, to_txn_id → transactions(id) ON DELETE CASCADE
  amount_minor  INTEGER  -- how much of the pair this link accounts for
  origin        TEXT     -- 'matched' | 'generated'  (see Phase 4)
  confidence    TEXT     -- 'auto' | 'confirmed'
  created_at
  UNIQUE(from_txn_id, to_txn_id)
```

`amount_minor` rather than a bare row-to-row pairing, and **no** unique
constraint on either leg alone: Phase 4 needs to attribute *part* of a bank row
to a wallet (a $300 deposit that was $220 of cash plus an $80 cheque), which
means one row can carry several links. The invariant is that a row's links sum to
no more than `abs(amount)` — enforced in the backend, tested in core.

**Core** — `matchTransfers(txns, opts) → TransferCandidate[]`: pair a negative
amount in account A with an equal-magnitude positive in account B within a
configurable window (default ±3 days), preferring the closest date, never
double-claiming a row, and scoring credit-card-payment description patterns
higher. Pure and unit-tested — this is exactly the kind of heuristic that must
not live in the backend.

**Backend** — `suggestTransfers(range)`, `linkTransfer(a, b)`,
`unlinkTransfer(id)`; auto-suggest after each import; **setting both legs'
`isTransfer` is a side effect of linking**, which fixes the one-sided-flag
problem structurally.

**UI** — a "Transfers" section in the Review queue: proposed pairs with
Confirm/Reject, and a ⇄ badge on linked rows in the ledger that reveals the
counterpart.

**Also fixed here:** the double-import case — two *unlinked* rows in the same
account with equal date/amount/opposite sign are surfaced as a likely duplicate
rather than a transfer.

### Phase 4 — Cash on hand: places, attribution, moving, and counting

Closes G7. Depends on Phase 1 (a wallet with an invisible balance is pointless),
reuses Phase 2's reconcile dialog, and extends Phase 3's `transfer_links`.

#### 4a. Cash accounts, plural

No new type — a cash account is an `accounts` row with `type: 'cash'`. The
important design decision is that **cash lives in more than one place, and that
is the normal case, not an edge case.** A carried wallet or purse is the primary
one, but people also keep a piggy bank, an envelope in a drawer, a shoebox, a
home safe, cash under the mattress, a tip jar, or leftover foreign currency from
a trip. These are genuinely separate balances: you cannot spend the shoebox at
lunch, and you count each one separately because you physically go and count it.

So: **any number of cash accounts, each with its own balance, name, and
currency.** The existing schema already allows this; nothing about it is new.
What has to change is that the rest of the design must stop assuming there is
exactly one.

- **Presets over free text.** Naming a location is a small decision the user
  shouldn't have to invent: offer Wallet, Purse, Piggy bank, Cash at home, Safe,
  Envelope, Tip jar, Travel cash — each with an icon — with free text always
  available. Presets also make duplicates detectable (see 4f).
- **Foreign-currency cash falls out for free.** A "Travel cash" account with
  `currency: 'EUR'` needs no new machinery; leftover euros are cash in a place,
  same as everything else. It does mean cash accounts are a likely first
  encounter with G9, so the per-currency shape decided in Phase 1 matters here.
- **One is designated primary.** With several accounts, attribution and quick
  actions need a sensible default, and "the wallet in my pocket" is nearly always
  the right one. A nullable `isPrimaryCash` flag (Phase 6, alongside the other
  per-account columns) rather than a heuristic like most-recently-used — a
  guessed default that silently moves between accounts is worse than a fixed one.
- **No adapter**, and the Import wizard never offers a `cash` account as a target.
- The Accounts view groups them under **Cash on hand** with a per-account
  breakdown, and each offers **Count cash** rather than **Reconcile** (same
  dialog underneath, different semantics — see 4e).

**Where the line is.** Cash accounts model *physical locations of money*, not
*purposes*. "Cash at home" is a location; "vacation fund" is a purpose, and
purposes belong to goals and categories. Keeping that line is what stops this
feature drifting into envelope budgeting, which stays a non-goal — a user who
makes five cash accounts named after intentions has built a worse version of
Goals, and the preset list should quietly steer away from it.

#### 4b. Setting them up: the first-run wizard

**This is a change in kind for the wizard, and worth being deliberate about.**
Step 1 today is purely a *signal-gathering* step: a set of account-type
checkboxes that seeds which feature modules get enabled
([Onboarding.tsx:88](../apps/desktop/src/renderer/src/views/Onboarding.tsx#L88),
`seedModules` in [modules.ts](../apps/desktop/src/renderer/src/modules.ts#L200)).
It **creates nothing**. Ticking "Cash" today enables the Budgets module and
that's all — no cash account is created, which is exactly why the `cash` type has
never had any behavior.

Making the wizard create accounts is the right call — cash is the one account
type that can *never* arrive by import, so if setup doesn't create it, nothing
will — but it turns a reversible preference screen into a data-writing one. That
brings three obligations:

1. **Skip must stay free.** "Skip — show everything" and closing the wizard must
   create nothing. Account creation happens only on an explicit continue from the
   cash sub-step.
2. **Re-running must be idempotent.** Settings offers "Set up again"; a user who
   re-runs it must not get a second "Wallet". Match case-insensitively on name
   against existing `cash` accounts and offer to *edit* rather than add.
3. **Back must not orphan.** Creation commits when the wizard finishes, not as
   each field is typed, so stepping back and unticking cash leaves nothing behind.

**The flow.** When "Cash" is ticked in step 1, insert a sub-step:

```text
Where do you keep cash?

  [✓] 💵 Wallet / purse            starting amount  [  40.00 ]
  
  + Add another place
      🐖 Piggy bank   🏠 Cash at home   🔒 Safe
      ✉️ Envelope     🫙 Tip jar        ✈️ Travel cash    ✏️ Something else
```

Wallet/purse is pre-ticked and first, since it's the one nearly everyone has;
everything else is behind "Add another place" so the common case is one tick and
a number. The starting amount is optional and defaults to 0 — but asking here is
much better than asking later, because it sets `startingBalance` and
`startingBalanceDate` while the user is already in a "tell us what you have"
frame of mind, and it is the same field that stops the first attribution from
producing a negative balance (4f, risk 3).

`SEED_BY_TYPE.cash` should also gain nothing new — cash implies budgets, which it
already seeds.

#### 4c. Attribution — generating the missing leg

The core operation. Take an imported bank row, say how much of it was cash, and
Shiso **creates the wallet counter-leg** and links the two.

**Backend** — `attributeToCash({ transactionId, cashAccountId, amountMinor, postedDate? })`:

1. Validate `amountMinor` is positive and that this row's existing links plus
   `amountMinor` do not exceed `abs(transaction.amount)`.
2. Insert a `source: 'manual'` transaction on the wallet with the **opposite
   sign** and the same posted date, described from the bank row
   ("Deposit → Wallet"), in the seeded **Transfer** (`kind: 'transfer'`) category.
3. Insert a `transfer_links` row with `origin: 'generated'` and that amount.
4. Set `isTransfer` on both legs — and on the bank row **only when the links now
   cover its full amount**. A partially-attributed row is still part real income
   or expense, so flagging the whole row would wrongly erase the rest from cash
   flow. (Full-coverage flagging is what keeps the user's deposit from being
   double-counted as income.)

`unattribute(linkId)` reverses it: delete the generated leg, the link, and clear
`isTransfer` where no links remain.

Both directions use the same call, distinguished only by the sign of the bank
row:

| Bank CSV row | Generated wallet leg | Meaning |
| --- | --- | --- |
| `+300 DEPOSIT` | `−300` | The user's case — cash from the wallet went into the bank |
| `−100 ATM WITHDRAWAL` | `+100` | Cash came out of the bank into the wallet |

**Suggestions** — after an import, and only when a `cash` account exists, propose
attribution for rows that look like cash movement: positive amounts matching
`/\b(cash|atm)\b.*\bdeposit\b|^deposit\b/`, negative amounts matching
`/\b(atm|withdrawal|cash back)\b/`. These land in the Review queue beside Phase
3's transfer suggestions. **Never auto-applied** — silently converting a deposit
into a transfer would change reported income without the user seeing it.

**Over-attribution is a warning, not an error.** If the wallet holds $120 by the
ledger and the user attributes a $300 deposit to it, the wallet goes to −$180.
Allow it, and say what it means: *"Your wallet ledger is now −$180. That usually
means $180 of cash you received was never recorded."* Offer a one-click
"record $180 of cash income" as the fix. A negative wallet is a **diagnostic**,
which is exactly why it must not be blocked.

**UI** — an **Attribute to cash** action on any transaction in a bank account
(edit modal and row context menu), opening a small dialog: which cash account
(defaulting to the primary from 4a, with the rest listed and "add a place" last),
how much (defaulting to the full amount, capped at what's unattributed), and a
live preview of the resulting balance. Attributed rows get a 👛 badge revealing
the counterpart, mirroring Phase 3's ⇄ badge.

A single deposit can be attributed across **several** cash accounts — emptying
both the wallet and the piggy bank into one bank run is a normal thing to do —
which is what the `amount_minor` links from Phase 3 already allow. The dialog
therefore repeats: attribute part, see the remainder, attribute again.

#### 4d. Moving cash between cash accounts

Multiple cash accounts create a case neither Phase 3 nor 4c covers: taking $200
out of the wallet and putting it in the piggy bank. **No bank ever sees this, so
neither leg exists and both must be created.** Three distinct situations, worth
naming because they need different code:

| Situation | Legs that exist | Operation |
| --- | --- | --- |
| Bank ↔ bank transfer | Both (imported) | Phase 3 — match and link |
| Bank ↔ cash | One (the bank row) | 4c — generate the counter-leg |
| Cash ↔ cash | **Neither** | 4d — generate both |

**Backend** — `recordCashTransfer({ fromAccountId, toAccountId, amountMinor, postedDate, notes })`:
insert two `source: 'manual'` rows in the seeded **Transfer** category with
opposite signs, both `isTransfer: true`, joined by a `transfer_links` row with
`origin: 'generated'`. Reject when either account's class is not `cash` (a
bank-side move should go through 4c, where a real imported row exists to attach
to) and when the two accounts' currencies differ, which is a currency *exchange*,
not a transfer. Decision 9 does not change this: per-currency totals stop the app
reporting a wrong number, but an exchange still needs a rate, which stays
deferred with the rest of FX.

**UI** — a **Move cash** action on any cash account: from, to, amount, date. Small
form, no matching, no suggestions — there is no evidence to reconcile against, so
the user simply asserts it. Over-drawing the source is allowed with the same
warning as 4c, for the same reason: a negative cash balance means unrecorded
income, and that is information rather than an error.

This is also the honest answer to "I paid my friend back in cash" and similar —
it is a cash outflow to a category, not a transfer, and the Move cash form should
say so rather than trying to model people as accounts.

#### 4e. Counting cash — and why it is not bank reconciliation

Phase 2's reconcile machinery is reused, but **the meaning of a discrepancy is
the opposite**, and so is the correct fix:

| | Bank account | Wallet |
| --- | --- | --- |
| A discrepancy means | The ledger is **wrong** — a missed import, a bad starting balance | The ledger is **incomplete** — real cash was spent or received and never logged |
| The correction is | A transfer-kind **Adjustment** — must not distort spending | A **real expense or income** — it *is* spending, and should be reported |
| Ground truth is | The statement / CSV balance column | Physically counting the money |

So `reconcileAccount` branches on `accountClass`. For a wallet, ledger $220 vs.
counted $40 posts a −$180 **expense** (defaulting to a new seeded
`Cash spending` expense category, user-overridable in the dialog); counted $260
posts a +$40 **income** (defaulting to `Uncategorized` income). Both write a
`balance_assertions` row with `source: 'manual'` exactly as a bank reconcile
does, so the audit trail is identical.

This is what makes an unlogged cash purchase *recoverable*: the user never
remembers the coffee, but counting the wallet monthly converts the drift into
categorized spending they can actually see.

#### 4f. Creating a cash account inline — impact analysis

**Decision: yes, but only under the guardrails below.** The flow argument is
strong — a user meets this problem the moment they see a deposit they cannot
explain, which is both peak motivation and peak context. Sending them to
Accounts and back is where the task gets abandoned. But account creation is not
a cheap act in Shiso, and the naive version has a genuinely bad first-run.

**What an account costs.** An `accounts` row is an anchor: `transactions`,
`import_batches`, `holding_snapshots`, `goals.accountIds`, `transfer_links`, and
roughly eight reward tables reference it, most `ON DELETE CASCADE`. A wallet
created by a mis-click is therefore not free to undo — deleting it takes its
transactions with it. Creation must be deliberate enough to match that weight.

**The five risks, and what each needs.**

1. **Wrong defaults.** `createAccount` defaults `type` to `'checking'`
   ([backend.ts:409](../apps/desktop/src/main/backend.ts#L409)), and the Accounts
   form defaults `adapterId` to `'generic'`
   ([Accounts.tsx:23](../apps/desktop/src/renderer/src/views/Accounts.tsx#L23)).
   An inline path that reuses either would produce a checking account that is a
   valid import target — the opposite of a wallet. It must force
   `type: 'cash'` and `adapterId: null` explicitly.

2. **Currency.** Inheriting `currency` from the bank account being attributed,
   not defaulting to USD. Attributing a EUR deposit to a USD wallet manufactures
   the G9 mixed-currency bug at the exact moment the user is least able to see
   it.

3. **The instant-negative wallet — the one that actually bites.** A new wallet
   starts at `startingBalance: 0`. The user's *first* action is attributing a
   $300 deposit **out** of it, so their brand-new account immediately reads
   −$300 and fires the "unrecorded cash income" warning from 4c. That is correct
   arithmetic and a terrible introduction. It is inherent to the flow, not a bug
   to fix later.

   **Fix: ask for the opening amount in the same dialog** — one field, *"About
   how much cash did you have before this?"* — defaulted to the attribution
   amount. The default is right for the common case (a user depositing the cash
   they had lands at exactly $0) and one edit covers the rest. This single field
   is what makes inline creation viable rather than merely convenient.

4. **Duplicates — but not multiplicity.** An earlier draft of this plan mitigated
   proliferation by offering inline creation *only when no cash account exists
   yet*. **That rule is wrong** and 4a is why: several cash accounts is the
   normal case, so a rule that treats the second one as suspicious would block a
   legitimate action — you deposit money from the shoebox exactly once a year,
   which is precisely when you'd need to create it.

   The actual risk is narrower: **two accounts that mean the same place.**
   "Wallet", "wallet", and "My Wallet" split cash three ways and quietly break
   every total. So mitigate the duplicate, not the count — creation is always
   available, but the picker lists existing cash accounts *above* the create
   option, the preset list (4a) makes the common names collide detectably, and a
   case-insensitive name match against any existing account is rejected with
   "You already have a Wallet — use it?" rather than silently creating a twin.

5. **Orphans on failure or undo.** Creation and attribution must run in **one DB
   transaction**, so a failed attribution cannot strand an empty wallet. And an
   auto-created wallet that still has no activity other than the attribution
   being reversed should be removed by `unattribute`.

**Net assessment.** With (3) in particular, inline creation is a two-field dialog
— *which wallet* and *how much was in it* — that leaves the user with a correct
balance and no detour. Without (3) it produces a negative account and a warning
on first use, and would be worse than the detour. The guardrails are the
decision, not the "yes."

#### 4g. Analytics correctness

Both legs carry `isTransfer`, so `cashFlowByMonth` skips them and the deposit is
neither income nor expense — the money merely moved between two accounts the user
owns. `netWorthOverTime` includes transfers deliberately, and the two legs cancel,
so net worth is unchanged by an attribution. Cash on hand from Phase 1 must count
`cash` accounts, so the wallet balance appears there and moves correctly.

`NO_LOW_BALANCE` in [alerts.ts:144](../packages/core/src/alerts.ts#L144) needs a
third case: a negative `cash` account should raise a distinct
`unrecorded-cash-income` notice with the explanation above, not a generic
"low balance" warning.

**Tests** — core: link-sum invariant, partial attribution, sign selection, the
wallet-vs-bank correction branch. Backend: attribute → wallet balance drops and
cash flow is unchanged; partial attribution leaves the remainder as income;
unattribute is a clean inverse; over-attribution succeeds and flags.

### Phase 5 — Cash-flow forecast (no schema change)

**Core** — `forecastBalance({ startingBalance, startDate, horizonDays, bills, recurring, scheduled })`
→ a daily projected series plus `{ minimum, minimumDate, endingBalance }`.
Consumes the existing `RecurringSeries` and bill cadences directly.

**Backend** — `cashFlowForecast({ accountIds, horizonDays })`, defaulting to
accounts whose class is `cash`.

**UI** — a **Forecast** dashboard widget: today's cash extended as a projected
line with the minimum point annotated, and a plain-language summary
("Projected low of $312 on Sep 3, after 4 bills totalling $1,840"). New
`forecast-shortfall` alert when the projected minimum drops below the per-account
threshold from Phase 6.

**When the projection goes negative** (decision 6): show it, don't solve it. The
line and the minimum-point annotation turn red, the amount renders as a red
negative, and the summary states the fact — *"Projected −$412 on Sep 3"*. No
remedy is offered: no "you could break your CD", no "consider moving money", no
term-money footnote. The alert likewise carries the date and amount and stops
there. The user resolves it with real transactions, and Shiso's job ends at
telling them clearly and early.

This is the "safe to spend" idea, built entirely from data Shiso already has —
reported, not advised.

### Phase 6 — Per-account cash policy and liquidity overrides (migration v25)

Add to `accounts`:

- `lowBalanceThreshold INTEGER` — nullable; null means use the global default.
- `isPrimaryCash INTEGER NOT NULL DEFAULT 0` — the default target for attribution
  and quick cash actions (4a). At most one, enforced in the backend; the first
  cash account created gets it.
- `liquidityTier TEXT` — nullable override for the tier Phase 1 derives from
  `type`, storing one of the four tiers or `'excluded'` (core's
  `LiquidityOverride`; NULL means "derive"). This is how a CD becomes
  `type: 'savings'` + `'term'`, how a Treasury ladder becomes
  `type: 'investment'` + `'term'`, and how a user separates their wallet out of
  Cash on hand (`'excluded'`). Core already reads this shape — Phase 6 only has
  to persist it and pass it to `liquidityTier`/`balanceSummary`.
- `accessDays INTEGER` and `earlyExitNote TEXT` — declared, not computed: how
  many days to reach the money and what leaving early costs. Reported in the UI
  beside the `term` line; never used in arithmetic.
- `maturityDate TEXT` — feeds Phase 5's forecast as a known future inflow.

**This supersedes the `excludeFromCash` flag** floated earlier: a nullable
`liquidityTier` already expresses "not cash," and two overlapping ways to say the
same thing would drift apart.

Wire `lowBalanceThreshold` through `listAlerts` — it is already an `AlertOptions`
field that nothing sets. Add a global default to Settings. Small, self-contained,
and it turns the low-balance alert from a post-mortem into a warning.

### Phase 7 — Correctness cleanups

Independent fixes, each small:

- **G9, multi-currency remainder** — most of this moved into Phase 1 once decision
  9 fixed the shape (`balanceSummary` per-currency, goals single-currency,
  net-worth series per-currency). What is left here is the tail: make
  `combinedBalance` itself assert a single currency across the ids it is given
  rather than blind-summing, and stop the Dashboard tiles defaulting every figure
  to USD via `formatCurrency`
  ([api.ts:9](../apps/desktop/src/renderer/src/api.ts#L9)) — a correct number
  labelled with the wrong symbol is still wrong. FX *conversion* stays deferred
  per the roadmap; **refusing to add yen to dollars does not need an FX rate.**
- **G11, brokerage cash** — surface `holdingSnapshots.cashValue` as its own line
  in the Investments view and count it toward Cash on hand (opt-out via
  `excludeFromCash`).
- **G12, future-dated rows** — treat `postedDate > today` as **scheduled**: excluded
  from balances and completed net-worth points (make `netWorthOverTime` clamp to
  today when no `to` is given, matching `combinedBalance`), shown distinctly in
  the ledger, and used as forecast input in Phase 5.

(G7 was folded into Phase 4, which it outgrew.)

---

## 5. Sequencing and effort

| Phase | Value | Cost | Migration | Depends on |
| --- | --- | --- | --- | --- |
| 1 · Balances first-class | Very high | Low | — | — |
| 2 · Reconciliation | Very high | Medium | v23 | 1 |
| 3 · Transfer pairing | High | Medium | v24 | 1 |
| 4 · Cash on hand (wallet) | High | Medium | — | 1, 2, 3 |
| 5 · Forecast | High | Medium | — | 1, (6) |
| 6 · Per-account policy | Medium | Low | v25 | 1 |
| 7 · Correctness cleanups | Medium | Low each | — | 1 |

Phase 4 needs no migration of its own — it consumes Phase 2's
`balance_assertions` and Phase 3's `transfer_links`. That is the argument for
keeping the 1 → 2 → 3 → 4 order rather than pulling the wallet work forward: done
in sequence it is mostly new *behavior* over tables that already exist; done
first it would drag both schemas along with it in a less general shape.

**Recommended first slice: Phase 1 + the `csv_balance_column` half of Phase 2.**
Together they answer "how much do I have?" and "is that number right?" — the two
questions the app cannot currently answer — and they reuse machinery that is
already written and tested.

## 6. Non-goals

- **Live balance sync / aggregation.** Out of scope permanently; Shiso is
  local-only.
- **FX rate fetching.** Deferred per [feature-roadmap.md](./feature-roadmap.md).
  Phase 6 only stops the app from producing a wrong combined number.
- **Envelope budgeting (YNAB-style "every dollar assigned").** A large, opinionated
  model change; the existing category-budget model stays.
- **Pending-vs-posted from the institution.** CSV exports rarely carry it. The
  scheduled/posted distinction in Phase 6 covers the user-facing need.
- **Small-business cash accounting** — till floats, sales-tax liability, tips
  pass-through, per-staff accountability, tender-mix reporting. See §8 for the
  full review and the four items from it that *are* worth adopting.

## 7. Open questions

1. ~~Should a balance adjustment be a real transaction or a correction record
   analytics ignores?~~ **Answered by Phase 4:** a real transaction, but the
   *category kind* depends on the account. Bank → transfer-kind Adjustment (the
   discrepancy is an error and must not distort spending). Wallet → a real
   expense or income (the discrepancy *is* spending). One mechanism, two
   semantics, chosen by `accountClass`.
2. ~~Should the Cash-on-hand tile include `credit_card` balances?~~ **Decided:
   exclude**, with a separate Total debt tile — mixing them is the ambiguity
   Mint's asset/debt split exists to avoid.
3. ~~Should transfer linking run automatically on import?~~ **Decided: propose
   only**, into the Review queue. Silently reclassifying income as a transfer
   would change the user's reported cash flow without them seeing it. Cash
   attribution (4c) follows the same rule.
4. ~~Should attributing to cash create the wallet account inline?~~ **Decided:
   yes, under the guardrails in 4f** — forced `type`/adapter, inherited currency,
   an opening-amount field in the same dialog, duplicate-name rejection, and
   created in one transaction with the attribution. (The "only when no wallet
   exists" condition from the first draft was dropped — see 4f, risk 4.)
5. ~~Should a wallet be excluded from Cash on hand by default?~~ **Decided:
   included by default**, with the liquidity model in Phase 1 giving users a way
   to separate it (and to place CDs and Treasuries in a `term` tier that is
   reported beside Cash on hand rather than inside it).
6. ~~Should `term` accounts be drawable by the forecast when the projection goes
   negative?~~ **Decided: no — and no footnote either.** The recommendation here
   was to mention breakable term money as an aside; that was rejected as still
   too close to advice. The forecast **reports the shortfall and stops**: the
   projected negative balance is shown in red, with the negative amount in red,
   and nothing suggests a remedy. Term money is not mentioned, no action is
   proposed, and the user resolves it with real transactions.

   This is a standing principle for this plan, not a one-off: **Shiso reports,
   it does not advise.** It matches the posture the rewards work already takes
   (a projection is "a scenario assumption, not a recommendation to move money").
   Apply it wherever a computed number could be read as a suggestion — the
   `forecast-shortfall` alert states the date and amount without proposing a fix,
   and the negative-wallet notice in 4c likewise explains what a negative balance
   *means* without telling the user what to do about it.
7. ~~Is per-instrument term economics worth building?~~ **Decided: defer** to its
   own slice. It is fully offline and genuinely useful, but it is a
   features-of-a-CD model, not a cash model, and decision 6 removes the main
   reason the cash views would have needed it.
8. ~~How do the new default categories reach existing users?~~ **Decided:
   find-or-create lazily on first use.** `seedCategories` returns early when the
   table is non-empty ([seed.ts:40](../apps/desktop/src/main/db/seed.ts#L40)), so
   adding `Adjustment` / `Cash spending` to `DEFAULT_CATEGORIES` would reach new
   databases only. Instead a backend `findOrCreateCategory(name, kind)` resolves
   them on the first reconcile that needs one — no migration, self-healing, and a
   natural no-op for anyone who already made their own. See Phase 2 for the
   matching rules.
9. ~~What does a mixed-currency total render as?~~ **Decided: per-currency rows.**
   The only option that is both honest and complete without an FX rate — a
   single base-currency figure would have to drop or fabricate the rest. Phase 1
   fixes `balanceSummary` around this shape; see there for the two consequences
   (goals and the net-worth series) and for why single-currency users see no
   change at all.
10. ~~Is per-row `cleared` state worth the column?~~ **Decided: start without
    it.** The assertion date carries the information for a CSV-driven ledger, so
    Phase 2's migration is one table and there is no per-row clearing UI. The
    column can be added later if per-row clearing proves necessary.

---

## 8. Stress test: a cash-heavy business

Shiso is a **personal** finance app (README: "personal finance dashboards — a
spiritual successor to Mint"), so a cash business is outside its audience. But
running the plan against that scenario is a useful stress test, because it
inverts the plan's central assumption: here cash is *incidental* — a wallet you
occasionally deposit — whereas for a market stall or food truck **cash is the
primary channel and the bank deposit is the derived artifact.** What breaks under
that inversion is worth knowing even if we never serve it.

### Where the plan already holds up

More than expected, because 4a and 4c were built for multiplicity:

- Several cash locations (multiple tills, a safe, a change box) — 4a, directly.
- Several days' takings deposited in one bank run, split across sources — 4c's
  partial attribution across multiple accounts is exactly this shape.
- Cash paid straight to a supplier out of takings — an ordinary cash expense.
- Counting a till and posting the difference as real spending — 4e, and its
  "drift is unrecorded activity, not an error" framing is *more* correct for a
  business than for a household.

This is enough for a **sole trader with light cash** — a freelancer who
occasionally gets paid in notes, a weekend market seller — which is a realistic
edge of the personal audience. It is not enough for a food truck.

### Where it breaks

1. **Volume.** The plan assumes one manual row per cash event. A busy stall does
   200 sales a day and records a single daily takings figure from a till reading,
   not 200 rows. Nothing in the plan expresses "one row covering a period".

2. **The float.** A till opens each day with a fixed change float — say $200. Its
   balance is *supposed* to return to $200, and counting $450 means $250 of
   takings, not $450 of balance. Petty cash runs the same discipline in reverse
   (an imprest tin spent down then topped back to a fixed amount). **4e has no
   notion of a balance that is meant to be constant**, so counting a float-bearing
   till posts a large spurious income or expense every single day. This is the
   cleanest break in the plan.

3. **Over/short is a metric, not a correction.** 4e treats each count as an
   isolated fix. A business treats cash variance as a tracked line — trended over
   time, because a till that is consistently $20 short is a signal, not noise.
   The plan *produces* this data (every count writes an assertion with a delta)
   and then never looks at it again.

4. **Money in transit.** Takings leave the till on Friday and land in the bank on
   Monday. For those days the cash is in neither place. The plan has no
   undeposited-funds state; G12's scheduled-transaction work gets partway there
   but was not designed for it.

5. **Amounts that are not revenue.** Sales tax collected in cash is a liability
   owed onward; cash tips collected and paid out are pass-through. Shiso has no
   liability-holding or pass-through concept, so both land in income and overstate
   it.

6. **Control and audit.** No per-person or per-shift attribution. And count
   records should be immutable once made — `balance_assertions` is nearly
   append-only already, but the adjustment it generates is an ordinary editable
   transaction, so a count can be silently rewritten after the fact.

7. **No tender dimension.** Analytics slice by category, never by channel, so
   "what share of takings was cash?" is unanswerable.

### What to adopt anyway

Four of these are cheap, need no business-specific concepts, and **improve the
personal product on their own merits.** They are worth folding in:

- **Cash variance trend** (from break 3). The data already exists — surface a
  per-account history of count deltas, and show the last few in the Count cash
  dialog. Personally this answers "how much cash do I lose track of each month?",
  which is a genuinely interesting number that nothing else in Shiso can produce.
  *Add to Phase 4e.*
- **Denomination-assisted counting** (from break 6). An optional expandable
  count sheet — 10 × $20, 15 × $5 — that sums to the total. Pure UI, no schema,
  and anyone counting a real pile of cash benefits from it.
  *Add to Phase 4e.*
- **Immutable count records** (from break 6). Make `balance_assertions`
  explicitly append-only — corrections are new rows, never updates — and mark
  generated adjustments as such so they are visibly not ordinary edits. The
  codebase already does exactly this for reward statement imports, optimizer
  runs, and renewal plans, so it is a precedent to follow rather than a design to
  invent. *Add to Phase 2.*
- **Period-summary cash entry** (from break 1). One row covering a span
  ("cash spending, week of Aug 11"). Useful to anyone who spends cash in small
  untracked amounts and wants to book it in one go rather than reconstruct it.
  *Add to Phase 4, small.*

### What to decline

Floats and imprest discipline, sales-tax liability, tips pass-through, payroll,
per-staff accountability, and tender-mix reporting are **small-business
accounting**, not cash handling. Each would pull Shiso toward being a books
package, and the float problem (break 2) in particular would put a
business-specific mode inside the count flow that every personal user would then
have to be shown and told to ignore.

The honest summary: **this plan does not make Shiso viable for a cash business
and should not try.** It does make Shiso good for someone who *holds* cash, which
is the actual gap. Recorded here so a future reader knows the case was examined
and declined deliberately rather than overlooked.
