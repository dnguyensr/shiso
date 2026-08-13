# Card optimizer release checklist

This checklist closes the release-hardening work around the baseline optimizer.
The runtime analysis remains offline; catalog review and Electron checks are
developer/CI activities.

## Automated gates

From the repository root:

```text
pnpm check:phase1
```

The gate runs catalog validation, core fixtures/tests/build, the desktop build,
typecheck, backend tests, and lint. Catalog-specific reports are also available:

```text
pnpm catalog:validate
pnpm catalog:review-due
pnpm catalog:diff <product-or-relationship-id-or-slug> [before-version-id] [after-version-id]
```

## Electron E2E gate

Run this on a machine/CI worker with the Electron native dependency, a display,
and the built app available:

```text
pnpm --filter @shiso/desktop test:e2e
```

The 14-test E2E suite covers sandbox/navigation guards, account/import flows,
backup restore, custom capped-card entry, eligible-spend preview, prerequisite
warnings, current-plus-one comparison, saved-run reruns, and the accessible
card-optimizer mapping, category-override, and election paths. Phase 2 backend
coverage also exercises a PayPal Debit selectable-category route and U.S. Bank
Cash+ shared quarterly cap semantics, plus reward-election alert generation. Core
and catalog coverage also exercise Blue Cash Everyday's independent annual caps
for groceries, gas, and online retail. The backup assertion is pinned to bundle
version 13, which includes relationship programs, private relationship evidence,
account-specific terms, targeted offers, and immutable saved-run snapshots. Core
includes 10,000-item baseline and relationship-adjusted optimizer performance
regression guards.
Selectable-card runs also persist active, missing, upcoming, and expired selection
states; the Alerts feed must show one deduplicated missing-selection reminder per
activation workflow and link users back to Rewards setup.
Valuation-profile backend coverage persists effective-dated ratio assumptions in
saved runs and records a conservative cash-floor comparison beside the selected
redemption value. Transfer-strategy coverage also verifies exact-rational partner
ratios, dated bonuses, minimum redemption increments, expiration/forfeiture
warnings, and profile allowlists without changing the catalog's immutable version
history.

Acquisition workflow coverage runs a source-backed Chase welcome offer through
the backend, snapshots the selected offer and eligibility profile, and verifies
reruns still work after the live profile is deleted. The Rewards view exposes
first-year/ongoing goals, offer selection, eligibility facts, and explicit
economic-estimate copy.

Relationship workflow coverage selects the source-backed BofA Rewards program,
records private evidence, confirms the local-only privacy and advice boundaries,
and exercises accessible form labels. Backend coverage demonstrates immutable
program/account/offer snapshots, `user_supplied` provenance, reruns after live
evidence deletion, and backup version 13 round trips.

For a direct manual launch with `electron .`, rebuild the native dependency
for Electron first, then restore the Node build after closing the app:

```text
# Before launching Electron
pnpm --filter @shiso/desktop run rebuild:electron

# After closing Electron
pnpm --filter @shiso/desktop run rebuild:node
```

The `test:e2e` script performs this swap automatically. Without the Electron
rebuild, `better-sqlite3` may report a `NODE_MODULE_VERSION` mismatch at startup.

## Manual review before release

- Re-review every active catalog source and resolve `catalog:review-due` output.
- Inspect semantic diffs before promoting a new effective-dated product version.
- Re-review every active relationship-program source, including linked product
  wording, and resolve relationship entries in `catalog:review-due` output.
- Verify every relationship threshold at exactly the boundary and one minor unit
  below it; verify all exact-rational modifiers against golden outputs.
- Verify each measurement window, required account kind, ownership scope, and
  qualifying-account list against current issuer terms. Incomplete history or a
  missing required account must stay provisional or fail closed.
- For BofA Rewards, confirm the current post-May-27-2026 tier names, three-month
  average balance policy, eligible personal-checking requirement, and eligible
  card bonus wording. Do not reintroduce the retired Preferred Rewards schedule.
- For every selectable product, confirm activation cadence, lead window, issuer
  help link, and missing-selection alert behavior against the reviewed source.
- For every valuation profile, confirm its effective dates cover the projection,
  option IDs are source-backed, and the result distinguishes selected value from
  the conservative cash floor.
- For every transfer redemption, confirm the partner ratio and bonus dates are
  source-backed, minimum/expiration terms are visible, and constrained or
  forfeited value is marked provisional rather than silently treated as cash.
- For every acquisition offer, confirm the spend window, qualifying exclusions,
  bonus payout timing, annual-fee treatment, downgrade path, and issuer
  eligibility facts are effective-dated and source-backed.
- Re-review the Chase Freedom Unlimited and Wells Fargo Active Cash offer pages
  before release; these promotions can vary by channel and date. Treat the
  catalog terms as a reviewed snapshot, not a live application quote.
- Confirm first-year and ongoing values are shown separately, unknown
  application facts remain provisional, and no result implies approval odds,
  credit-score impact, or personalized credit advice.
- Confirm the UI explains eligibility, prerequisites, caps, fees, source dates,
  and provisional/ambiguous results without using color alone.
- Confirm relationship balances, issuer status, account-specific terms, and
  targeted/retention offers remain local; runtime evaluation must make no network
  request and transmit none of this private data.
- Confirm account overrides and targeted offers retain visible `user_supplied`
  provenance in the UI, saved runs, reruns, exports, and restored backups unless
  a reviewed primary issuer document supports a stronger provenance value.
- Keyboard-review the relationship program, evidence mode, linked-account,
  maintained-scenario, account-terms, and offer controls; confirm warnings and
  tier explanations do not rely on color alone.
- Capture fixture-based screenshots for the baseline current-card and
  current-plus-one flows, plus resolved, incomplete-history, stale-source, and
  user-supplied relationship/offer states after the final catalog review.
- Confirm the advice copy remains an estimate of rewards, not approval,
  suitability, APR, tax, or credit-score advice.
