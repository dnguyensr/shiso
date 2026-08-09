# Card optimizer Phase 1 release checklist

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
pnpm catalog:diff <product-id-or-slug> [before-version-id] [after-version-id]
```

## Electron E2E gate

Run this on a machine/CI worker with the Electron native dependency, a display,
and the built app available:

```text
pnpm --filter @shiso/desktop test:e2e
```

The E2E suite covers sandbox/navigation guards, account/import flows, backup
restore, and the accessible baseline card-optimizer mapping path. The backup
assertion is pinned to bundle version 9.

## Manual review before release

- Re-review every active catalog source and resolve `catalog:review-due` output.
- Inspect semantic diffs before promoting a new effective-dated product version.
- Confirm the UI explains eligibility, prerequisites, caps, fees, source dates,
  and provisional/ambiguous results without using color alone.
- Capture fixture-based screenshots for the baseline current-card and
  current-plus-one flows after the final catalog review.
- Confirm the advice copy remains an estimate of rewards, not approval,
  suitability, APR, tax, or credit-score advice.
