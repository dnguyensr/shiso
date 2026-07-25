# Shiso Product and Quality Roadmap

Status: **active — implementation started 2026-07-17.**

This roadmap combines the findings in
[state-review-2026-07-12.md](./state-review-2026-07-12.md), the execution detail in
[remediation-plan.md](./remediation-plan.md), and the follow-up product review
completed on 2026-07-17. The remediation plan remains the authoritative design
for its four correctness and release-readiness phases; this file records the
overall ordering and the product work that follows them.

## Product position

Shiso is a mature local-first personal-finance application, not a Phase 0
scaffold. Its strongest differentiator should be a ledger whose values are
private, explainable, and trustworthy. New charts or broad feature areas are
lower priority than correctness, import integrity, reconciliation, and workflows
that help a user understand what still needs attention.

## Governing order

1. Financial correctness and durable import identity.
2. Complete positions snapshots and investment valuation.
3. Green release gates, backup safety, and Electron hardening.
4. Make the full ledger reachable and efficient to review.
5. Add reconciliation, transfer pairing, and forward planning.
6. Build differentiated workflows for reimbursements and explainability.

## Stage 0 — Trust and release readiness

### Existing remediation phases

- [x] Correct dated starting balances and filtered net-worth history.
- [x] Complete positions-snapshot persistence, import, valuation, and backup.
- [x] Reject malformed investment actions during import preview.
- [x] Restore green lint, smoke, build, and deterministic Electron E2E gates.
- [x] Add automatic rotating backups and validated, atomic restore.
- [x] Restrict Electron navigation/external schemes and lazy-load optional views.

Detailed acceptance criteria are in [remediation-plan.md](./remediation-plan.md).

### Additional correctness findings

- [x] **Immutable import identity.** Keep an original import fingerprint separate
      from editable transaction fields. Editing an imported row must not cause the
      original CSV row to be inserted again on a later import.
- [ ] **Mixed-currency guard.** Until conversion exists, do not silently combine
      unlike currencies. Either restrict consolidated views to one reporting
      currency or group totals by currency.
- [ ] **Complete ledger access.** Replace the renderer's fixed 200-row window
      with pagination or virtualized incremental loading.
- [ ] Preserve user-facing import provenance: batch, filename, adapter, original
      values, and subsequent edits.

### Completion gate

Financial values are reproducible across filters, edits do not weaken import
deduplication, every transaction is reachable, and all release checks pass.

## Stage 1 — Ledger maturity

- [ ] **Saved transaction views.** Named combinations of accounts, dates,
      categories, tags, merchants, review state, and search; include result totals.
- [ ] **Statement reconciliation.** Cleared/reconciled states, statement closing
      date and balance, discrepancy display, adjustment workflow, and last-reconciled
      status per account.
- [ ] **Month-close workflow.** A compact checklist for imports, review items,
      reconciliation, unmatched transfers, and backup health.
- [ ] **Automatic transfer pairing.** Suggest equal-and-opposite owned-account
      transactions within a configurable date window, preserve both source rows,
      and allow confirm/unlink.
- [ ] **Keyboard-first financial inbox.** Rapid review actions for categorize,
      transfer, tag, create rule, approve, and move to the next item.

## Stage 2 — Forward planning

- [ ] **Cash-flow calendar.** Expand recurring income, bills, goals, and planned
      one-off transactions into future daily account balances.
- [ ] **Safe-to-spend.** Show the amount available after known commitments, with
      the assumptions and source-data freshness visible.
- [ ] **Scenario lab.** Model income loss, bill changes, purchases, or goal-date
      changes without mutating the real ledger.
- [ ] Add warnings for projected negative balances and goals made infeasible by
      planned commitments.

Forecasts must distinguish known transactions from estimates and never present a
prediction as an authoritative balance.

## Stage 3 — Differentiated quality-of-life features

### Linked reimbursements, refunds, and shared expenses

- [ ] Link an expense to one or more expected inflows while retaining every cash
      transaction.
- [ ] Track requested, partially paid, overdue, and settled amounts by person or
      organization.
- [ ] Report gross cash movement and the user's net share without backdating or
      hiding transactions.
- [ ] Suggest likely repayment/refund matches and allow manual confirmation.
- [ ] Support work expenses, insurance/FSA claims, returns, roommates, and group
      travel through the same relationship model.

### Explainability and provenance

- [ ] Add a “Why this number?” drill-down for dashboard and report values.
- [ ] Show starting-balance semantics, included transactions and splits,
      exclusions, rules, import source, edits, and investment valuation source.
- [ ] Provide an account-level data-freshness indicator such as “current through
      July 15,” derived from the latest successful import or reconciliation.
- [ ] Add a local change history with focused undo for transaction edits and
      categorization operations.

### Subscription action center

- [ ] Annualize recurring cost and retain price-change history.
- [ ] Track renewal/trial dates and keep/cancel/renegotiate decisions.
- [ ] Store cancellation notes or confirmation attachments.
- [ ] Alert when a charge continues after a recorded cancellation.

## Stage 4 — Optional privacy and platform work

- [ ] Password-protected encrypted portable backups.
- [ ] Optional encrypted database, with clear recovery tradeoffs.
- [ ] Additional import formats such as OFX/QFX and CAMT.053 where they materially
      reduce adapter maintenance.
- [ ] Multi-currency reporting with an explicit base currency, dated rates, and
      visible rate provenance.

Cloud collaboration, AI chat, additional chart types, and more live data
providers remain deferred until the trust and ledger workflows above are mature.

## Completed execution

Completed 2026-07-17 through 2026-07-18:

- Added effective dates to core account seeds.
- Net worth now calculates from required history before applying its display
  range and carries balances through inactive months.
- Goals and low-balance alerts use identical dated-seed semantics.
- Added core and backend regression coverage.
- Repaired the known onboarding lint failures; lint is green.
- Added versioned positions-snapshot persistence, Fidelity/Schwab preview and
  import flows, history/undo, valuation provenance, and snapshot-backed net worth.
- Advanced portable backups to version 7 while preserving restore support for
  versions 1–6.
- Added positions backend coverage and an Electron import/undo E2E scenario.
- Made the E2E command rebuild `better-sqlite3` for Electron and always restore
  the Node ABI afterward; all current release commands are green.
- Added action-aware brokerage validation: buy/reinvest/sell rows now require a
  symbol and positive quantity, malformed CSV is tied to its source line, and
  rejected rows never reach the lot engine.
- Added non-blocking import warnings for unknown actions, stock splits, and
  share-carrying transfers, including backend and Electron E2E coverage.
- Added migration v12 with immutable import fingerprints and origin accounts.
  Editing or moving an imported row no longer weakens deduplication, while manual
  rows remain independent.
- Advanced backups to version 8 and backfill the best available immutable identity
  when restoring versions 1–7.
- Isolated the complete Electron E2E user-data profile so persisted renderer
  preferences cannot leak between runs.
- Added one portable automatic backup per local calendar day with atomic writes,
  seven-successful-day retention, and the same device-secret exclusions as manual
  export.
- Added validation for backup versions, complete table payloads, row fields, and
  serialized types before restore. Restores now roll back on insertion,
  foreign-key, or SQLite integrity failures instead of replacing the active
  dataset.
- Restricted operating-system URL opening to HTTP(S), denied unexpected renderer
  navigation and all in-app new windows, and enabled Electron renderer sandboxing
  with the typed preload bridge intact.
- Lazy-loaded all 13 optional views into separate production chunks, keeping core
  ledger and setup views eager while reducing the initial renderer bundle.
- Closed the Phase 4 packaged acceptance suite with a dated closing-balance
  scenario across February-only/account filters and a portable version 8
  export-mutate-restore round trip through Settings.

## Next execution slice

Add the mixed-currency guard, then replace the Transactions view's fixed 200-row
window with complete incremental ledger loading and preserve user-facing import
provenance. Validate the built-in positions mappings against user-supplied real
exports before calling Phase 2 production-ready.
