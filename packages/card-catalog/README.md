# `@shiso/card-catalog`

Release-facing boundary for Shiso's reviewed, offline reward catalog.

The package exposes the immutable built-in product catalog, the separate
issuer-wide relationship-program catalog, and a release report that checks
catalog invariants and source-review freshness. Relationship evidence and tier
status are user data and never belong in this package. The package performs no
runtime network access. Issuer research remains a developer workflow; reviewed
changes are added as new effective-dated versions.

Release validation, review-due reporting, and semantic diffs cover both product
versions and relationship-program versions. Use a product or relationship ID or
slug with `pnpm catalog:diff`.
