# `@shiso/card-catalog`

Release-facing boundary for Shiso's reviewed, offline reward catalog.

The package exposes the immutable built-in catalog and a release report that
checks catalog invariants and source-review freshness. It contains no user data
and performs no runtime network access. Issuer research remains a developer
workflow; reviewed changes are added as new effective-dated versions.
