# On-demand card optimizer plan

Status: Phase 6F engineering complete; Phase 4 and Phase 5 manual reviewer gates deferred

Phase 4A/4B foundation is implemented: versioned acquisition-offer terms,
application/eligibility profiles, migration 16, and backup version 12 support.

Phase 4C/4D is implemented in the shared rewards core: deterministic
first-year/ongoing offer economics, minimum-spend and fee-waiver accounting,
downgrade comparisons, and bounded exact-search goals. Phase 4E now wires those
results through typed IPC, saved runs, reruns, candidate offers, and persisted
eligibility profiles. Phase 4F adds reviewed catalog fixtures and release
validation; only the manual reviewer gate remains.

Phase 5A now adds issuer relationship-program timelines, exact-rational reward
and fee benefits, catalog reference validation, private evidence contracts, and
deterministic evidence normalization without yet resolving or applying a tier.
Phase 5B now resolves exact relationship tiers over measurement windows and
applies qualified reward and fee benefits through the existing evaluator and
portfolio routing paths.
Phase 5C now resolves immutable account-to-catalog terms without mutating shared
versions and evaluates targeted earn and retention offers with explicit
confirmation, refund, payout, stacking, and shared-spend ledgers.
Phase 5D now persists private relationship evidence, append-only program/account
terms, and owned-account offers; snapshots their exact inputs and outcomes with
optimizer runs; and exposes the offline relationship and retention workflow in
Rewards.
Phase 5E adds the current post-May-27-2026 BofA Rewards tiers and an explicitly
scoped Unlimited Cash Rewards benefit, required-checking fail-closed semantics,
relationship source freshness and semantic diffs, golden boundary economics,
10,000-item performance coverage, an accessible Electron workflow path, and the
Phase 5 manual release checklist. Account-specific and retention examples remain
explicitly `user_supplied` because no public primary source establishes general
availability.
Phase 6A adds backward-compatible original-currency evidence, local dated FX
assumptions, immutable foreign-transaction-fee terms, exact conversion and fee
economics, deterministic refund reversals, and net-of-fee portfolio routing.
Phase 6B persists those inputs and exposes the offline foreign-spend workflow.
Phase 6C adds adapter-neutral issuer statement imports, raw-row audit
preservation, deterministic deduplication, and local estimated-versus-actual
reconciliation; statement descriptions and unknown reward mappings never mutate
catalog terms or optimizer history.
Phase 6D adds exact renewal-cycle keep/downgrade/close economics, explicit fee,
credit, forfeiture, and switch-date evidence, private account-level snapshots,
and an accessible local decision table with immutable reruns and backup restore.
Phase 6E adds evaluator-backed reward-cap-near/reached alerts, explicit local
readiness thresholds, persisted dismissal and restore lifecycle, evidence-date
explanations, and local Rewards/Settings deep links without recommending a
financial action.
Phase 6F adds explicit budget and recurring-spend projection items, cadence-aware
expansion with signed credits and inflation assumptions, immutable prospective
optimizer snapshots, and inclusive-versus-eligible-only sensitivity ranges for
uncertain future eligibility. Historical ledger rows remain separate from
prospective scenarios.

Prepared: 2026-08-09  
Phase 5 plan expanded: 2026-08-11

Primary target: a trustworthy baseline/catch-all cash-back optimizer, with a data model that can later express category, selection, relationship, points, and offer rules without replacing the engine.

Current vertical slice: the exact-rational evaluator, named Phase 1 golden fixtures, migration 13 catalog/run tables, append-only starter catalog seed, typed backend mapping/preview/run/history APIs, custom baseline product/version writes, date-aware version routing, per-transaction eligibility overrides, product-driven prerequisite inputs, the `@shiso/card-catalog` release boundary, catalog invariant validation, source evidence in results, developer review/review-due/semantic-diff reports, a Phase 1 release gate, and a local Card Optimizer module are implemented. The Phase 2 foundation now also includes a stable reward taxonomy, deterministic confidence-scored mapping, persisted user overrides, effective-dated category elections, migration 15, backup version 11 compatibility, PayPal Debit and U.S. Bank Cash+ selectable-category templates, debit-card account mapping, category-aware routing explanations, and local alerts for upcoming/expiring category selections. Phase 4 adds versioned acquisition offers, durable eligibility profiles, deterministic first-year/ongoing evaluation, bounded goal optimization, typed backend/UI workflow wiring, immutable run snapshots, migration 16, backup version 12 compatibility, reviewed catalog fixtures, and release validation. Phase 5 adds relationship and account-specific rewards, migration 17, backup version 13, immutable run inputs/outcomes, source-backed BofA Rewards coverage, private evidence handling, and offline workflow/release gates. The shipped category terms remain deliberately partial; automated source monitoring and broader catalog expansion remain follow-on work.

## Decision summary

Shiso should add an optional **Card Optimizer** module that runs locally against the user's imported spending. The first release answers two questions:

1. **Current cards:** which already-owned catch-all card should receive otherwise-unbonused spend, and when should a capped card hand off to another card?
2. **One other card:** how would the best eligible catalog candidate compare with the user's current baseline, after explicit fees and prerequisites?

Phase 1 evaluates only the base reward that applies to ordinary eligible purchases without a spending-category restriction. It supports monthly, calendar-quarter, calendar-year, and cardmember-year caps from the start. It does not optimize dining, travel, rotating categories, sign-up bonuses, transfer partners, or relationship-balance tiers yet.

The long-lived architectural decisions are:

- Model a payment product separately from its immutable, effective-dated terms versions.
- Represent earn rules, caps, prerequisites, fees, reward currency, redemption value, and calculation/rounding behavior independently. A marketing headline is not itself a cash value.
- Use one evaluator for built-in and user-created legacy/custom products.
- Give every analysis an observation window, a projection horizon, and a separate **terms-as-of date**.
- Save a complete immutable analysis snapshot, including exact product-version IDs and an engine version.
- Keep runtime analysis offline. Initial catalog updates ship with Shiso releases; developer research/review is a separate workflow using primary issuer sources.
- Store no card number, CVV, expiration date, login, or other credential. An account maps only to a catalog identity/version and user-supplied reward settings.

## Why the model cannot be just `card -> percentage`

Current issuer terms already demonstrate the dimensions the model must preserve:

- Chase currently describes Freedom Unlimited as unlimited 1.5% on ordinary purchases, with separate category and portal rates. Its terms also exclude cash advances, cash-like transactions, fees, and other non-purchases. [Official Chase product and offer terms](https://creditcards.chase.com/cash-back-credit-cards/freedom/unlimited)
- Wells Fargo currently describes Active Cash as two cents per dollar of net purchases and says cash rewards are unlimited unless stated otherwise; its terms also specify calculation behavior and ineligible transaction classes. [Official Wells Fargo terms](https://www.wellsfargo.com/credit-cards/active-cash/terms/?tabularIndicator=N)
- Robinhood currently awards different base points depending on Gold membership, allows multiple redemption methods with different values, and requires the appropriate account/membership for the headline outcome. [Official Robinhood rewards rules](https://api.robinhood.com/creditcard/legal/reward-terms) and [Gold Card page](https://robinhood.com/creditcard/)
- PayPal Debit currently requires a category election each month and caps the selected-category bonus at $1,000 of spend per calendar month. That is out of Phase 1, but it proves the need for effective-dated elections, category matching, and cap pools later. [Official PayPal category guide](https://www.paypal.com/us/digital-wallet/rewards/rewards-categories)
- U.S. Bank's Cash+/Shopper flows likewise require periodic category selection, and available categories can change. [Official U.S. Bank category-selection help](https://www.usbank.com/customer-service/knowledge-base/KB0069468.html)

These are examples of rule shapes, not endorsements or a promise that the terms will still be current when implementation begins. Every seeded product must be reverified against its official program terms on the day its catalog version is reviewed.

## Product principles

### Trust before coverage

It is better to show six verified products with their conditions and source dates than dozens of marketing percentages with hidden assumptions. Every result must identify:

- the terms version and effective/observed date used;
- source and last review date;
- required memberships, accounts, or redemption methods;
- cap use and overflow;
- excluded or uncertain spend;
- gross rewards, explicit costs, net value, and effective rate;
- whether a number is exact, estimated, or blocked by missing data.

### Deterministic and explainable

The same inputs, catalog versions, settings, and engine version must produce byte-for-byte equivalent normalized results. The UI should be able to explain every candidate as a small set of reward tranches, for example: “3% on the first $10,000 in this calendar year; 2% on the remaining $14,000.”

### Local-first

Transactions never leave the machine. The initial production app does not scrape issuer websites. Research tooling may run during development, but a reviewed, validated catalog snapshot ships with an app release and is inserted append-only.

### Advice boundaries

The tool estimates rewards, not approval odds, credit-score impact, taxes, interest, or suitability. Results should say “best estimated rewards under these assumptions,” not “you should apply.” If the user carries a balance, the UI should warn that interest can overwhelm rewards and should not attempt an APR optimizer in this phase.

## Phase 1 scope: baseline catch-all cash back

### Included

- On-demand runs over a user-selected historical observation window, defaulting to the last 12 complete months.
- A forward evaluation horizon, defaulting to 12 months beginning on the terms-as-of date, so fees, cap resets, and “annual value” use the same dates.
- USD only. Non-USD accounts are excluded with a visible explanation.
- Map each Shiso credit-card or rewards-debit account to:
  - a built-in catalog product;
  - a discontinued/legacy catalog product; or
  - a custom product created from a flat-rewards template.
- Flat catch-all rates such as 1.5%, 2%, or a conditional 3%.
- Spend caps that reset monthly, quarterly, annually, or on a cardmember anniversary.
- A lower fallback catch-all rate after a cap, including zero.
- Product annual fees and mandatory membership costs, with user-controlled cost treatment.
- Prerequisites that can be answered as simple facts in Phase 1, such as membership active, required account present, or required redemption method selected.
- Exact issuer-specific reward calculation/rounding when known; conservative estimate plus a warning when unknown.
- Compare:
  - each current card as a single-card destination;
  - the optimized current-card catch-all sequence when caps matter;
  - each selected catalog candidate as the one new card;
  - current portfolio versus current portfolio plus one candidate.
- Persist, reopen, label, and delete completed analyses.

### Explicitly deferred

- Category bonuses, merchant offers, MCC-level matching, portals, mobile-wallet bonuses, rotating categories, and user-selected categories.
- Relationship tiers such as invested/deposit-balance boosts.
- Points/miles transfer partners and subjective travel valuations, beyond the minimum reward-currency/redemption primitives needed to value a conditional cash redemption correctly.
- Sign-up bonuses, minimum-spend requirements, issuer application rules, approval likelihood, and hard-pull effects.
- APR, carried-balance interest, balance transfers, utilization, and credit-score advice.
- Foreign-transaction fees and currency conversion.
- Business-card tax treatment or personal/business transaction separation.
- Authorized-user-specific offers and targeted promotions.

## Phase 1 user journey

### 1. Set up cards

The optimizer starts with every Shiso account whose type is `credit_card` or `debit_card`; product mappings enforce matching card kinds so a rewards debit product cannot be attached to a credit account by mistake.

For each account, the user can:

- search issuer and product name, including discontinued products;
- inspect the version, effective date, headline base rate, cap, fee, requirements, and source review date;
- select “My terms are different” and pin a different known version;
- choose “Custom/legacy card” and enter name, catch-all rate, cap/reset/fallback, fee, effective date, and notes;
- edit a custom card by creating a new version, never by rewriting a version used by a saved run.

The UI must never request a full card number. The existing local account name remains the user's private label.

### 2. Choose the goal

Phase 1 exposes two clear goals:

- **Optimize cards I already have**
- **Compare one other catch-all card**

Common controls are observation window, projection horizon/method, spending accounts, current cards, terms-as-of date, fee assumptions, and prerequisite answers. The second goal adds catalog candidate filters such as no annual fee, product availability, and issuer.

### 3. Review eligible spending

Before running, show:

- total net purchase spend;
- excluded transfers/payments, income, fees, cash-like transactions, non-USD rows, and rows needing review;
- uncategorized or ambiguous transactions;
- manual include/exclude overrides for this run.

Phase 1 may use Shiso's existing transfer and category information, but it must not claim that every negative credit-card row earns rewards. Card payments, cash advances, interest, annual fees, returned payments, and cash equivalents are common exclusions.

### 4. View results

Lead with the comparison, not a card advertisement:

- current observed baseline;
- best current single card;
- best current capped-card sequence;
- best selected outside candidate;
- incremental projected value over the current baseline (labeled annual only for a 12-month horizon);
- gross rewards, costs, net value, and effective rate;
- spend needed to break even on incremental costs;
- cap timeline and overflow card;
- prerequisites and assumptions;
- confidence/data-quality flags;
- source links and “reviewed on” date.

Allow drill-down by month and reward tranche, plus “why this won” and “why this did not win.” Do not show affiliate rankings or default to sorting on a sign-up bonus.

## Date and version semantics

This feature needs three distinct time concepts:

1. **Observation window**: the historical transactions used to build the spending profile.
2. **Projection horizon**: the future/scenario dates over which rewards, cap resets, and recurring costs are evaluated. Phase 1 defaults to 12 months beginning on the terms-as-of date.
3. **Terms-as-of date**: the starting product terms and availability used for the counterfactual forecast; it normally equals the projection start.

The default optimizer is a forecast: it applies terms valid on the terms-as-of date to the selected historical spending profile, projected into the evaluation horizon. With the default 12-month observation and projection, preserve month-of-year seasonality and stable transaction ordering while rebasing dates. A shorter or incomplete observation window requires an explicit projection method and an `ESTIMATED_SPEND` warning rather than silent annualization. It does not apply each original transaction's historical card terms, because the question is “what should handle similar spend now?”

Within the projection horizon, follow any future terms version whose effective date was already known and recorded when the run was created. If a version has a known end but no reviewed successor, do not extrapolate it silently: mark the uncovered portion unknown and make the candidate provisional. A version discovered or corrected after the run cannot affect the saved result.

A later “reconstruct rewards actually earned” report may use transaction-date terms. That is a different analysis mode and should not be conflated with the optimizer.

Every run stores its observation window, projection method/horizon, projected spend items, and exact selected version IDs. A product change creates a new effective-dated version. A research correction creates a superseding catalog record while retaining the erroneous record for old-run reproduction. No catalog update recalculates a saved run automatically; the UI may offer “rerun using current terms” as a new run.

## Architecture

```mermaid
flowchart LR
  T[Local transactions] --> P[Eligible-spend profile]
  A[Account-to-product mappings] --> E[Rewards evaluator]
  C[Versioned reviewed catalog] --> E
  U[Run assumptions and prerequisites] --> E
  P --> E
  E --> O[Catch-all optimizer]
  O --> R[Immutable saved run]
  R --> UI[Card Optimizer UI]
```

### Repository boundaries

- `packages/core/src/rewards/`: pure domain types, eligibility normalization, exact reward evaluation, cap calendar logic, portfolio optimizer, explanations, and tests.
- `packages/core/scripts/validate-catalog.mjs`: developer review report for source freshness, data quality, effective dates, and catalog invariant errors. It is deterministic when `CATALOG_AS_OF` and `CATALOG_MAX_SOURCE_AGE_DAYS` are supplied.
- `packages/card-catalog/`: schema-validated built-in product facts, source metadata, review tooling, fixtures, and catalog validation. It contains no user data and performs no runtime network access.
- `apps/desktop/src/main/`: Drizzle tables, migration 13+, append-only catalog seeding, account mappings, analysis queries, and backup/restore.
- `apps/desktop/src/shared/api.ts`: typed DTOs and IPC methods.
- `apps/desktop/src/renderer/src/views/CardOptimizer.tsx`: setup, run builder, results, history, and custom-product editor.
- `apps/desktop/src/renderer/src/modules.ts`: optional module registration and onboarding/settings copy.

The evaluator accepts plain typed inputs and has no SQLite, Electron, React, or HTTP dependency. The backend is responsible for resolving database rows into a complete evaluator request.

## Core domain model

### Product identity versus terms version

`PaymentProduct` is the stable identity: issuer, family, product kind (`credit_card` or `debit_card`), and stable slug. Name, availability, fee, reward terms, and issuer wording live in `PaymentProductVersion` because all can change.

`PaymentProductVersion` contains:

- globally stable version ID and product ID;
- variant/entitlement track for grandfathered programs;
- `effectiveFrom` and optional known `effectiveTo`;
- `observedAt`, `recordedAt`, and source review date;
- `supersedesVersionId` for catalog corrections;
- availability state, display name, currency, and region;
- reward calculation granularity and rounding policy;
- structured fee and prerequisite references;
- data quality (`verified`, `partial`, `user_supplied`) and notes;
- a canonical-content hash.

Selection for a current run starts with the newest non-superseded record effective on the terms-as-of date within the selected variant, then follows only scheduled successor versions already present in that run's catalog snapshot. Saved runs use their pinned IDs directly.

### Reward currency and redemption

Do not store “3 points” as “3%.” Separate:

- earn quantity and reward currency;
- redemption option and unit value;
- eligibility/prerequisite for that redemption option.

Rates use integer rational numbers, not floating point. A rule can express reward units per spend unit exactly, and a redemption valuation converts earned units to integer minor currency units under a documented rounding policy. Phase 1's simple cash-back rules become a straightforward specialization.

This also lets the result distinguish “3 points per dollar” from “3% cash back only when redeemed through a qualifying method.” User-selected point valuations arrive later without a schema replacement.

### Reward rules

Each version owns an ordered set of immutable `RewardRule` records:

- kind: `base`, `bonus`, `fallback`, or `adjustment`;
- scope matcher, using a versioned JSON condition DSL;
- earn-rate rational;
- reward currency;
- optional shared cap pool;
- prerequisite condition;
- stacking group and priority;
- fallback rule reference;
- calculation and rounding override when necessary.

Phase 1 only evaluates rules whose scope is `all_eligible_purchases`. Future matchers include reward category, merchant/MCC, purchase channel, portal, mobile wallet, selected category, promotion window, geography, and transaction amount. Unknown matcher versions fail closed rather than silently earning the base rate.

### Caps

`RewardCap` is a reusable rule component with:

- metric: eligible spend, earned units, or reward value;
- amount in the metric's integer unit;
- reset cadence: calendar month, calendar quarter, calendar year, cardmember year, or no reset;
- reset anchor and timezone policy;
- shared-pool key for multiple rules drawing from one cap;
- overflow/fallback rule;
- whether a transaction may split at the cap boundary.

Cap state is scoped to a candidate card and period. The engine exposes cap utilization and remaining room as result data rather than burying it in an explanation string.

### Prerequisites, fees, and user settings

Use a versioned condition DSL for product requirements, initially supporting booleans and enumerated choices:

- membership active;
- linked account present;
- redemption method;
- enrollment completed;
- account open date known.

Later conditions can add relationship balance tiers, selected reward categories, residency, and channel constraints. Unknown/unanswered required facts make the candidate ineligible or provisional, never implicitly satisfied.

Fees/costs are structured records with kind, amount, cadence, effective dates, waiver condition, and allocation policy. Results show both:

- **gross reward value**; and
- **net value under the user's cost assumptions**.

For an existing card, an already-committed annual fee may be shown as sunk for the immediate routing decision and as avoidable for a renewal decision. For a candidate card, incremental mandatory cost is included by default. Bundled memberships must be user-adjustable because their non-card benefits may have independent value.

### Spending profile

The evaluator should receive a privacy-minimized `SpendItem` shape:

- stable run-local ID and optional source transaction ID;
- original posted date and projected evaluation date;
- positive eligible-spend amount in minor units;
- currency;
- refund/adjustment relation when known;
- normalized Shiso category, merchant, and future reward-category evidence;
- eligibility state and reason;
- user override state.

Descriptions are not needed by the catch-all evaluator and should be omitted from saved optimizer snapshots unless a future matcher requires them.

## SQLite plan

Migration 13 should establish the stable identity/version/run boundary even though Phase 1 populates only its catch-all subset.

| Table                       | Purpose                                                                              | Phase 1 behavior                                              |
| --------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `payment_products`          | Stable built-in or custom identity                                                   | Append stable IDs; archive, never hard-delete if referenced   |
| `payment_product_versions`  | Effective-dated immutable terms and calculation metadata                             | Built-in and custom versions use the same shape               |
| `reward_currencies`         | Cashback/points/miles unit definition                                                | Seed cash plus currencies needed by verified Phase 1 products |
| `reward_rules`              | Ordered earn/fallback rules with versioned matcher JSON                              | Only catch-all scopes execute in Phase 1                      |
| `reward_caps`               | Spend/reward cap and reset rules                                                     | Monthly, quarterly, calendar-year, cardmember-year            |
| `product_costs`             | Annual fee or required membership cost                                               | Explicit gross/net comparison                                 |
| `product_prerequisites`     | Structured eligibility/entitlement requirements                                      | Simple facts only                                             |
| `catalog_sources`           | Official URL, title, retrieved/reviewed dates, effective-date evidence, content hash | At least one primary source per verified economic fact set    |
| `product_version_sources`   | Many-to-many source linkage                                                          | Preserves evidence for each version                           |
| `account_product_links`     | Shiso account to product/variant mapping                                             | One active link per account, with optional pinned version     |
| `account_reward_profiles`   | Effective-dated user facts and valuation settings                                    | Basic prerequisite answers only in the baseline slice         |
| `reward_category_overrides` | User mapping overrides for stable reward categories                                  | Enabled, normalized, and backed up in Phase 2 foundation      |
| `reward_category_elections` | Effective-dated selectable-category enrollment snapshots                             | Enabled for category-scoped rules; issuer templates follow    |
| `optimizer_runs`            | Immutable request/result snapshot                                                    | Engine/catalog version, inputs, outputs, warnings, timestamps |

Use text UUIDs/stable slugs for catalog-owned IDs and integer local IDs only where appropriate. All monetary values remain integer minor units. Rational earn/redemption values use integer numerator/denominator columns. JSON fields always carry an explicit `schemaVersion` and are parsed through Zod before use.

Database constraints and validators must enforce:

- product-version and rule IDs are immutable;
- no supersession cycles;
- valid date ordering;
- positive rational denominators;
- cap metric/unit compatibility;
- fallback rules belong to the same product version;
- built-in catalog facts cannot be edited through user APIs;
- referenced custom versions can be archived but not deleted;
- account mappings point only to compatible account/product kinds;
- saved runs are insert-only except label/archive state.

### Backup and restore

The current portable bundle is version 12. The Phase 1 optimizer schema raised it to version 9 with catalog, custom product, account mapping/profile, and optimizer run tables; Phase 2 adds reward-category overrides in version 10 and effective-dated elections in version 11; Phase 4B adds acquisition application profiles in version 12. Older v1-v8 backups restore with empty optimizer data, v9 backups restore with empty category overrides, v10 backups restore with empty elections, and v11 backups restore with empty acquisition profiles. Restore order must preserve product/version/rule dependencies before account links, runs, category mappings, elections, and acquisition profiles.

Although built-in facts can be reseeded, include the exact referenced versions and source metadata in backups so a restored saved run remains explainable even after the bundled catalog advances. Device-local secrets remain excluded; this feature introduces none.

## Catalog packaging and maintenance

### Source format

Store reviewed catalog entries as small, human-readable JSON or TypeScript data files grouped by issuer/product, validated by the same Zod contracts used at seed time. Each economic fact set includes:

- official issuer program/product URL;
- retrieved and reviewed timestamps;
- issuer-published/effective date when available;
- extracted structured facts, not a copied terms document;
- short reviewer note for ambiguity;
- content fingerprint/hash and review status.

Issuer terms, not blogs or affiliate sites, are authoritative. Secondary sources may flag a possible change but cannot by themselves move a product to `verified`.

### Append-only seeding

Unlike the current built-in adapter upsert, catalog version seeding uses stable IDs and `ON CONFLICT DO NOTHING` for immutable version/rule/source rows. A corrected or changed record receives a new ID. Stable product identity metadata may be updated only when it does not alter historical economics; display fields needed for old results are also snapshotted in the version/run.

### Developer review workflow

Add scripts such as:

- `pnpm catalog:validate`: schema, constraints, canonical hashes, rule reachability, cap/fallback integrity, and golden calculations;
- `pnpm check:phase1`: release gate covering catalog review, core/backend tests, typechecks, and lint. Electron E2E remains a display/native-module check via `pnpm --filter @shiso/desktop test:e2e`.
- `pnpm catalog:review-due`: list active products not reviewed within the configured interval;
- `pnpm catalog:check-sources`: developer-only request that checks official source availability and fingerprints for likely changes;
- `pnpm catalog:diff <product>`: semantic diff of two versions;
- `pnpm catalog:add-version <product>`: scaffold a new immutable version and evidence record.

A source-content change opens a review task; it never automatically changes rates. The reviewer determines whether the change is economic, editorial, a promotion, or an availability change, adds a version/correction, updates fixtures, and records the effective-date confidence.

Suggested review cadence:

- active/volatile products and promotions: monthly;
- ordinary active products: quarterly;
- discontinued products still mapped by users: semiannually or upon user report;
- all shipped Phase 1 products: mandatory recheck before release.

CI should fail on stale review dates only for the small release-critical catalog, and warn for broader legacy coverage. Runtime should display staleness rather than pretend stale facts are current.

### Future catalog delivery

Phase 1 catalog updates ride with signed Shiso application releases. A later opt-in remote catalog can download a signed manifest, verify signature and schema version, and append versions locally. It must retain the bundled fallback and never send transaction or account data to the catalog service.

## Eligible-spend normalization

Add a backend profile builder that reads only the selected accounts/range and emits normalized `SpendItem`s. Default policy:

- include net ordinary purchase spend;
- exclude transfers/card payments and transfer-kind categories;
- exclude income and zero-value rows;
- net identifiable refunds/credits against eligible spend and cap state;
- exclude known interest, fees, balance transfers, cash advances, cash equivalents, and returned payments;
- exclude rows still in Shiso's review queue;
- flag rather than guess when classification is ambiguous;
- require an explicit user choice before including ambiguous amounts.

The future-proof path is an `optimizer eligibility` overlay, not a mutation of the user's ledger category. Store per-run overrides in the run snapshot; add durable transaction-level reward overrides only if users repeatedly need them.

For Phase 1, project the normalized spending profile into the selected evaluation horizon, then aggregate eligible spend into cap reset buckets after applying refund adjustments. Preserve enough line-level evidence to reproduce issuer per-transaction rounding where required.

## Evaluator and optimizer

### Candidate evaluation

For each candidate/version:

1. Resolve prerequisites and redemption assumptions.
2. Validate currency, projection horizon, and required account-open/reset anchors.
3. Sort projected spend deterministically by evaluation date and stable ID.
4. Evaluate eligible catch-all rules with exact rational arithmetic.
5. Track each cap pool and split at a boundary only when the terms allow it.
6. Advance to a reviewed scheduled terms version when its effective date is reached; stop or mark an interval unknown when coverage ends.
7. Apply fallback rules to overflow.
8. Apply the issuer's transaction/statement/aggregate rounding policy.
9. Value earned reward currency under the selected redemption.
10. Apply explicit costs according to the selected goal.
11. Emit totals plus typed explanation steps, cap state, and warnings.

Do not use JavaScript floating point for rewards. Use integer numerator/denominator operations with safe-integer guards; move to `bigint` internally if multiplication can exceed `Number.MAX_SAFE_INTEGER`, serializing final values as checked minor-unit integers.

### Portfolio optimization in Phase 1

Catch-all-only rules make the first optimizer tractable and explainable. For every reset bucket, convert cards into marginal gross-reward tranches (rate, capacity, prerequisites, and fallback), then allocate eligible spend from highest marginal value to lowest without double-counting spend. Apply fixed fees/membership costs to the completed candidate portfolio before ranking net results; do not incorrectly smear a fixed cost across individual transactions.

Phase 1 returns:

- best single current card;
- best current-card tranche sequence;
- best single outside candidate;
- best current sequence with that one candidate added.

The route should minimize unnecessary switches when two choices are economically equal. Add a user option for minimum meaningful gain (for example, do not recommend a switch for less than a user-set annual dollar threshold). General threshold bonuses, minimum-spend offers, and category interactions later require a constraint solver; they should not be forced into the Phase 1 greedy tranche model.

### Baselines

Show three distinct comparisons when data supports them:

- **Observed routing estimate:** transactions remain on the accounts where they occurred, evaluated under mapped terms.
- **Best current catch-all:** the same spend routed across owned candidates.
- **Current plus one:** best current routing after adding one catalog candidate.

Because issuer statement rewards are not imported, call the first one an estimate rather than “actual rewards earned.” A later reconciliation feature can compare imported reward statements to modeled results.

## API plan

Add typed methods in `ShisoApi` in cohesive groups:

- catalog: list/search products and versions, read version detail/evidence;
- mappings: read/update account product link and reward profile;
- custom products: create identity, append version, archive;
- preview: build eligible-spend summary and exclusions without saving;
- analysis: run, list summaries, read full result, rename/archive/delete, rerun with current terms.

The renderer sends intent and user assumptions, not arbitrary reward-rule JSON for built-ins. The backend resolves and validates all IDs, version dates, account ownership, and custom-rule inputs before calling core.

Return typed warnings such as `STALE_CATALOG`, `MISSING_PREREQUISITE`, `UNKNOWN_ELIGIBILITY`, `CAP_ANCHOR_REQUIRED`, `UNSUPPORTED_CURRENCY`, and `ESTIMATED_ROUNDING`; do not rely on parsing prose.

## UI integration

Register `card_optimizer` as an optional Planning module. Credit-card accounts should seed it on during first-run onboarding, while existing users see it available in Settings without forced navigation.

The view has four tabs/steps:

1. **Cards**: mappings, terms, custom/legacy editor, review dates.
2. **Analyze**: goal, observation window/accounts, projection horizon, candidates, prerequisites, fee assumptions, eligibility review.
3. **Results**: comparison cards, routing sequence, cap meter/timeline, incremental value, explanations, sources.
4. **History**: saved immutable runs with terms date, catalog freshness, and rerun action.

Reuse current React Query/API patterns and existing UI primitives. Add drill-through to Transactions using the existing store handoff, with the optimizer's eligibility filter represented as a supported query or a list of transaction IDs.

Accessibility requirements include keyboard-complete setup, non-color-only winner/cap states, plain-language rate explanations, and table equivalents for charts.

## Delivery slices

### Slice 0: lock contracts and fixtures

- Approve Phase 1 definitions, observation/projection/terms date semantics, cost treatment, and advice copy.
- Add representative golden fixtures: unlimited 1.5%, unlimited 2%, conditional 3%, capped high rate with fallback, monthly cap, annual cap, missing prerequisite, and custom legacy product.
- Define Zod schemas, stable IDs, warning codes, and normalized result shape.

Exit: fixture inputs and expected integer outputs are reviewable before database/UI work.

### Slice 1: core evaluator

- Implement reward currency/value, rational math, prerequisites, cap periods, rounding, rule evaluation, typed explanations, and candidate evaluation in `packages/core`.
- Implement spend-bucket and refund behavior.
- Export the API through `packages/core/src/index.ts`.

Exit: core tests cover every Phase 1 rule shape without Electron or SQLite.

### Slice 2: catalog foundation

- Create `packages/card-catalog` and catalog validation scripts.
- Seed a deliberately small set of issuer-verified representative products covering the golden rule shapes.
- Record official sources, review dates, and known ambiguity.
- Document the review/add-version workflow.

Exit: CI validates the catalog and every shipped product has a fresh primary source plus a golden scenario.

### Slice 3: persistence and backup

- Add migration 13 and Drizzle schema.
- Implement append-only catalog seeding, custom version writes, mappings/profiles, and immutable run storage.
- Raise backup bundle to v9 and test v1-v8 compatibility plus v9 round trips.

Exit: a run can be recreated from persisted inputs after catalog seeding advances, and backup/restore preserves it.

### Slice 4: eligible-spend preview and API

- Build the spend normalizer and typed exclusions.
- Add catalog, mapping, custom product, preview, run, and history IPC methods.
- Add backend integration tests for permissions, validation, transaction changes, and deleted/archived references.

Exit: a headless backend test maps accounts, previews spend, runs an analysis, reloads it, and reruns with newer terms.

### Slice 5: current-card vertical UI

- Add the optional module, card mapping, custom legacy editor, goal builder, eligibility review, current-card results, explanations, and history.
- Show exact rate/cap/cost/source details and data-quality warnings.

Exit: a user can answer “which existing catch-all card should I use, including cap handoff?” entirely offline.

### Slice 6: one-other-card comparison

- Add candidate filters and current-plus-one evaluation.
- Add fee/membership assumptions, break-even, source freshness, and no-eligible-candidate states.
- Keep sign-up bonuses and category rewards visibly excluded from the estimate.

Exit: the user can compare a single other catch-all card against their current optimized baseline without double-counting spend or hiding conditions.

### Slice 7: release hardening

- Complete E2E coverage, accessibility pass, performance measurements, copy/legal review, catalog re-review, and migration/backup recovery exercises.
- Add docs and fixture-based screenshots.

Implementation note: the Phase 1 release gate, catalog review reports, v10 E2E
backup assertion, expanded 13-test optimizer/Electron path, and baseline
performance guard are now documented in
[credit-card-optimizer-release-checklist.md](credit-card-optimizer-release-checklist.md).
The Electron E2E/build gate has been verified on the native/display environment
described there; human catalog, accessibility, and screenshot review remain.

Exit: all acceptance criteria below pass and every catalog entry has been reverified for the release.

## Testing strategy

### Core unit and property tests

- Exact unlimited rates, including a 12-month projection fixture: $24,000 yields $360 at 1.5%, $480 at 2%, and $720 at 3% before costs/conditions.
- Observation-to-projection rebasing, month-of-year preservation, leap-day policy, and incomplete-history warning.
- Cap boundary below, exactly at, and one minor unit over.
- Monthly, quarter, calendar-year, and anniversary resets across year/leap-day boundaries.
- High-rate cap plus lower fallback and zero fallback.
- Shared cap pools and partial-transaction cap splits.
- Refund before/after reset, negative reward balance, and unlinked refund policy.
- Per-transaction versus aggregate rounding.
- Missing/false prerequisites, multiple redemption values, and required costs.
- Candidate-order independence and deterministic tie-breaking.
- Portfolio allocation never exceeds spend or cap and never assigns the same spend twice.
- Adding an unconstrained better tranche cannot reduce gross optimum.
- Unknown matcher/schema versions fail closed with a typed warning.

### Catalog tests

- Stable unique IDs and canonical hashes.
- Effective dates and supersession graph validity.
- At least one primary source per verified version.
- Review freshness policy.
- Every rule is reachable and every capped rule has explicit overflow behavior.
- Golden outputs for each shipped product/version.

### Backend tests

- Migration from v12 database state.
- Built-in append-only seed behavior across two catalog releases.
- Custom create/new-version/archive and referenced-version protection.
- Account type/mapping validation.
- Terms-as-of resolution and pinned-version replay.
- Immutable run snapshot after transactions, categories, mappings, or catalog records later change.
- Backup v9 validation/round trip and v1-v8 import defaults.

### UI/E2E tests

- Map a catalog card and add a custom legacy card.
- Resolve a missing prerequisite.
- Review ambiguous/excluded spend.
- Run current-only and current-plus-one goals.
- Inspect cap overflow and source evidence.
- Reload a saved run and rerun it under newer terms as a separate analysis.
- Keyboard and screen-reader labels for the complete primary path.

## Acceptance criteria for Phase 1

- A mapped set of existing cards produces a deterministic best single card and, when useful, a cap-aware handoff sequence.
- “One other card” reports incremental net value against the already-optimized current portfolio, not against zero rewards.
- Monthly, quarterly, annual, and anniversary caps reset correctly and show utilization.
- Fees, mandatory memberships, prerequisites, redemption values, and unknowns are never hidden in a headline percentage.
- A custom discontinued card participates in exactly the same evaluator as a built-in card.
- A new 2027 terms version does not alter a saved 2026 analysis.
- A corrected catalog record does not make an old saved run unopenable.
- All results link to source/review metadata and display a stale-data warning when applicable.
- No network access is required to run an analysis and no transaction data is transmitted.
- Backup/restore preserves mappings, custom products, evidence needed for referenced versions, and saved runs.
- Core, backend, catalog, UI, build, lint, and E2E checks pass.

## Planned expansion after Phase 1

### Phase 2: category and selectable-category optimizer

The foundation slice is implemented: stable category IDs are separate from editable budgeting labels; MCC, merchant, description, and budget evidence produce deterministic confidence/candidate explanations; user overrides are normalized, upserted, validated, and backed up; category-scoped rules support shared caps and effective-dated elections; PayPal Debit and U.S. Bank Cash+ templates exercise monthly/quarterly enrollment and shared caps; debit-card mappings are supported; portfolio allocations expose category evidence; and the Alerts feed surfaces upcoming, expiring, and missing saved selections. The Phase 2A expansion includes a sourced, independently capped American Express Blue Cash Everyday template plus broader MCC and merchant evidence. Phase 2B now adds issuer activation metadata, deterministic per-period selection requirements, actionable missing-selection alerts, and saved-run/routing status; remaining work adds more issuer templates and richer issuer-specific activation semantics.

#### Remaining Phase 2 manual commit split

The remaining work is intentionally divided into two independently reviewable commits. The second commit depends on the catalog and evidence contracts delivered by the first.

1. **Phase 2A — selectable catalog breadth and category evidence**

   - Add the next set of issuer/card templates, including source and review metadata, effective-dated terms, election keys, and period-cap fixtures.
   - Expand the stable reward taxonomy and MCC/merchant/description mappings, including ambiguous-category and fallback cases with deterministic confidence explanations.
   - Add catalog invariant, evaluator, and backend fixture coverage for the new products and category rules.
   - Keep the existing catch-all fallback behavior unchanged; this commit should not add new alert or routing UI states.

   **Exit criteria:** every new term has reviewed source evidence, catalog validation passes, category/election/cap fixtures pass, and the built-in/custom product paths use the same evaluator contracts.

2. **Phase 2B — activation state, missing selections, and routing UX**

   - Detect when an active or upcoming selectable rule has no saved election for the applicable period and expose that state as an actionable optimizer explanation.
   - Add issuer activation-workflow metadata (cadence, activation window, and optional help link) and surface deduplicated Alerts with a direct path to the Rewards setup screen.
   - Extend category routing explanations to distinguish active, missing, upcoming, and expired selections while retaining the catch-all fallback and cap-aware handoff behavior.
   - Add backend/UI regression coverage, an end-to-end path for selection setup and reminders, and the corresponding manual release-checklist steps.

   **Exit criteria:** users can see and resolve a missing or expiring selection, issuer activation guidance is source-linked, alert generation is deterministic and deduplicated, and the existing baseline optimizer/electron checks remain green.

- Introduce a stable reward-category taxonomy distinct from Shiso's budgeting categories. **Foundation complete.**
- Add confidence-scored mappings from Shiso category, merchant, and available description evidence to reward category/MCC behavior. **Foundation complete.**
- Allow user overrides and merchant-specific exceptions. **Foundation complete.**
- Add category-scoped rules, shared-cap behavior, and effective-dated election context. **Foundation complete.**
- Enable rotating categories, quarterly enrollment, monthly elections, “choose N” rules, effective-dated selections, shared caps, and activation reminders. **Core election/cap semantics, saved-selection reminders, missing-selection detection, and activation workflow metadata complete.**
- Add PayPal Debit and U.S. Bank-style selectable rules only after their election/cap semantics pass fixtures. **Initial PayPal Debit, U.S. Bank Cash+, and Amex Blue Cash Everyday templates plus source-linked activation workflows complete; broader issuer/category coverage remains.**
- Optimize routing per category while retaining the catch-all fallback engine. **Category-aware routing now reports active, missing, upcoming, and expired selection states while retaining the catch-all fallback.**

### Phase 3: points, portals, and redemption strategy

- User valuation profiles for points/miles.
- Cash, statement credit, travel portal, gift-card, and transfer-partner redemption options.
- Transfer ratios, limited-time bonuses, minimum redemption increments, expiration/forfeiture, and user-preferred redemption constraints.
- Separate conservative cash floor from subjective travel value in every result.

Phase 3 is intentionally delivered as three reviewable manual commits:

1. **Phase 3A â€” redemption and valuation foundation (core complete)**
   - Add versioned redemption options without replacing the existing cashback rule ratio.
   - Add exact-rational user valuation profiles and evaluator overrides.
   - Preserve the catalog default when no profile is supplied and fail closed when an option reference is invalid.

2. **Phase 3B â€” backend and UI integration**
   - Persist effective-dated valuation profiles and include selected assumptions in saved runs.
   - Show conservative cash-floor and selected-value explanations in optimizer results.
   - **Core complete:** local profile CRUD, immutable run snapshots, cash-floor comparison, and Rewards controls are wired; profile values remain exact ratios and no transfer-partner semantics are implied yet.

3. **Phase 3C â€” transfer-partner strategy**
   - Add transfer ratios, temporary bonuses, redemption constraints, and expiration/forfeiture semantics.
   - **Core complete:** transfer terms are modeled as dated, exact-rational catalog data; active bonuses are applied at evaluation time; minimum redemption/transfer increments and expiration or account-closure forfeiture produce explicit provisional warnings.
   - **Core complete:** valuation profiles can allowlist redemption option IDs, selected profiles are snapshotted with runs, and portfolio results expose the transfer partner, ratio, bonus, minimum, and expiration assumptions used.
   - Follow-up coverage can add issuer-specific transfer catalogs, destination award availability, transfer fees, and optimization that plans around minimum-transfer thresholds rather than reporting a provisional route.

### Phase 4: acquisition economics

- Sign-up bonuses, minimum-spend windows, first-year fee waivers, downgrade paths, and issuer eligibility/application rules.
- Goals such as maximize first-year value, maximize ongoing value, no annual fee, at most N new cards, or minimum number of cards.
- Constraint-solver optimization for thresholds and multi-period decisions.
- Explicit credit inquiry/account-opening warnings; no approval prediction without an independently justified data source and user consent.

Phase 4 is intentionally split into six manual-commit subphases. Each checkpoint
leaves the preceding behavior usable and reviewable; later slices must not be
started by silently changing the meaning of earlier saved analyses.

1. **Phase 4A - acquisition offer model**
   - Add versioned offer terms for sign-up bonuses, qualified-spend windows,
     eligible-spend exclusions, bonus payout timing, annual-fee waivers, and
     downgrade/transition paths.
   - Add exact-rational schemas, effective dates, catalog validation, source
     metadata, and golden fixtures only. Do not route spend or make an offer
     recommendation yet.
   - **Manual commit boundary:** `feat: add acquisition offer schemas`.

2. **Phase 4B - application and eligibility state**
   - Add user-entered application facts: application date, approval/ownership
     state, issuer eligibility answers, bonus history, and whether a hard inquiry
     or account-opening action is acceptable.
   - Persist the state through SQLite, IPC, backups, and immutable run snapshots.
     Unknown answers remain unknown and must produce warnings rather than being
     inferred from transaction data.
   - **Manual commit boundary:** `feat: persist acquisition eligibility state`.

3. **Phase 4C - acquisition value evaluator**
   - Implement a deterministic multi-period evaluator for minimum-spend progress,
     one-time bonus value, first-year fee waiver, ongoing annual fee, and
     downgrade economics. Reuse the existing reward/cap ledger without counting
     the same spend twice.
   - Return gross value, incremental costs, net first-year value, ongoing value,
     break-even spend, and explicit provisional reasons. Add chronological,
     refund, cap, window-boundary, and partial-period fixtures.
   - **Manual commit boundary:** `feat: evaluate acquisition offer economics`.
   - **Core complete:** acquisition windows include dated refunds and boundary
     spend once; bonus valuations reuse product redemption terms or an explicit
     valuation profile; first-year fee waivers, ongoing fees, downgrade deltas,
     and break-even spend are returned with provisional reasons.

4. **Phase 4D - goal constraints and optimizer**
   - Add acquisition goals for first-year value, ongoing value, no annual fee,
     maximum new cards, and minimum meaningful gain.
   - Start with a bounded exact search over a small candidate set and documented
     constraints. Add a solver abstraction only after the evaluator proves the
     required state transitions; preserve the catch-all optimizer for baseline
     comparisons.
   - **Manual commit boundary:** `feat: optimize acquisition goals`.
   - **Core complete:** first-year, ongoing, no-annual-fee, maximum-new-card,
     and minimum-meaningful-gain goals use a deterministic exact subset search
     bounded to twelve candidates by default. Spend is routed through the
     existing cap-aware catch-all optimizer before each offer is evaluated, so
     a transaction cannot be allocated twice. Ineligible offers are excluded;
     unknown eligibility, valuation, and search-bound conditions remain visible
     as warnings.

5. **Phase 4E - backend and UI vertical slice**
   - Expose candidate-offer review, eligibility inputs, goal controls, and
     first-year-versus-ongoing result explanations through the backend and
     Rewards UI.
   - Snapshot catalog versions, application facts, candidate set, assumptions,
     warnings, and engine version in each run. Clearly separate an economic
     estimate from approval likelihood or credit advice.
   - **Manual commit boundary:** `feat: add acquisition optimizer workflow`.
   - **Core complete:** the `acquisition` run goal is exposed through typed IPC,
     saved-run history, reruns, and the Rewards view. Candidate offers and
     eligibility profiles are selectable, profile facts are persisted locally,
     and each run stores the selected offer IDs, profile snapshots, warnings,
     assumptions, and acquisition engine version.

6. **Phase 4F - verified catalog coverage and release hardening**
   - Add a small source-backed set of acquisition offers, downgrade examples,
     fee-waiver variants, and issuer eligibility fixtures. Keep legacy/custom
     offers supported without claiming that user-entered terms are issuer
     verified.
   - Complete release checklist, backup compatibility, stale-source review, and
     manual-review notes. Broader catalog expansion and remote updates remain
     separate from this phase.
   - **Manual commit boundary:** `feat: add verified acquisition offer coverage`.
   - **Core complete:** Chase Freedom Unlimited and Wells Fargo Active Cash
     carry reviewed, effective-dated welcome offers with issuer eligibility
     facts. Catalog validation and backend fixtures cover source-backed offer
     terms; custom and legacy offers remain explicitly user-supplied.

### Phase 5: relationship and account-specific programs

- Effective-dated relationship balance tiers, qualifying account types, lookback/measurement windows, and user-entered tier status.
- Bank of America-style relationship boosts and similar issuer ecosystems.
- Cardmember-year anchors, targeted/grandfathered offers, retention offers, and per-account overrides.

Phase 5 is intentionally delivered as five manually committed groups of two
slices each. A group is committed only after both of its slices meet their exit
criteria and the existing optimizer checks remain green. The deferred Phase 4
manual reviewer gate remains open; Phase 5 work must not imply that the Phase 4
catalog has received release approval.

Phase 5 keeps three kinds of information separate:

- **Issuer relationship terms** are immutable, effective-dated catalog facts:
  qualifying account types, measurement policy, thresholds, tier benefits, and
  source evidence.
- **Relationship evidence** is private user data: linked local accounts,
  user-entered or calculated balances, issuer-reported tier, measurement date,
  confidence, and notes.
- **Account-specific terms** apply only to one owned account: its open-date and
  anniversary context, grandfathered variant, accepted targeted or retention
  offer, and user-entered override. They never rewrite a shared catalog version.

Imported balances may support a relationship estimate only when their account
ownership, type, currency, date coverage, and measurement semantics match the
catalog program. An incomplete lookback, unsupported account type, unknown
household ownership, or user-entered tier without a measurement date produces a
provisional result. Shiso must never infer a qualifying tier merely because an
account is held at an issuer with a relationship program.

#### Manual commit 5A - relationship terms and evidence contracts

1. **Slice 5.1 - versioned relationship-program schema**
   - Add stable relationship program, program version, tier, qualification, and
     benefit types under `packages/core/src/rewards/` and the card-catalog
     release boundary.
   - Model effective dates, region/currency, qualifying account kinds,
     individual-versus-household ownership, balance thresholds, and measurement
     policies such as current balance, daily average, monthly average, or an
     issuer-reported tier.
   - Express reward benefits as exact-rational additive or multiplicative
     modifiers scoped to explicit product/rule IDs. Express fee benefits as
     explicit waivers or credits; do not encode either as marketing text or a
     destructive patch to the base product version.
   - Validate non-overlapping thresholds, deterministic boundary inclusion,
     reachable product/rule references, modifier composition order, source
     evidence, and effective-date coverage.

   **Exit criteria:** schemas and catalog invariants reject ambiguous thresholds,
   unsupported measurement policies, overlapping effective dates, invalid rule
   references, and modifiers whose application order is undefined; golden
   fixtures cover both a reward boost and a fee benefit without changing the
   existing product-version schema semantics.

   - **Core complete:** issuer program/version, measurement, tier, and benefit
     schemas are exported through the card-catalog boundary. Semantic validation
     covers dates, thresholds, composition priority, source metadata, and
     effective product/rule/cost references; synthetic golden fixtures exercise
     exact multiplier, additive-rate, and fee-waiver shapes.

2. **Slice 5.2 - relationship evidence and tier-status inputs**
   - Add a normalized user-owned relationship profile with program ID,
     effective dates, evidence mode (`linked_accounts`, `manual_balance`, or
     `issuer_reported_tier`), included local account IDs, measurement date,
     balance samples or tier ID, ownership scope, and notes.
   - Define deterministic completeness and confidence results. Preserve unknown
     values rather than converting them to zero, and distinguish a confirmed
     issuer tier from a Shiso-calculated estimate.
   - Normalize conflicting, expired, future, and overlapping profile records;
     fail closed when a profile references a different program version or
     unsupported currency.

   **Exit criteria:** parser and normalization fixtures cover exact-threshold,
   just-below-threshold, stale, missing-history, mixed-currency, overlapping,
   and issuer-confirmed-tier cases, with typed reasons for every provisional or
   rejected profile.

   - **Core complete:** linked-account, manual-balance, and issuer-reported-tier
     evidence use a discriminated schema. Normalization preserves unknowns and
     reports typed lifecycle, overlap, version, ownership, currency, account-kind,
     missing-history, staleness, completeness, and confidence outcomes without
     inferring a tier.

**Manual commit boundary:** `feat: add relationship reward schemas`.

#### Manual commit 5B - deterministic relationship evaluation

3. **Slice 5.3 - measurement-window and tier resolver**
   - Implement a pure resolver that selects the program version for the
     terms-as-of date, builds the required lookback window, evaluates only
     qualifying balance evidence, and resolves the applicable tier at each
     point in the projection horizon.
   - Define boundary and transition behavior for effective-date changes,
     rolling windows, calendar-month observations, missing days, negative
     balances, and ties. Keep user-confirmed tier status distinct from a tier
     estimated from Shiso balance history.
   - Return the balance basis, window, selected tier, next threshold, shortfall,
     confidence, and evidence warnings as structured result data.

   **Exit criteria:** chronological and property fixtures prove deterministic
   tier resolution across threshold boundaries, lookback changes, incomplete
   history, future catalog versions, and candidate ordering.

   - **Core complete:** the pure tier resolver handles current balance, exact
     daily averages, averages of complete calendar months, and issuer-reported
     tiers. It follows effective-dated program versions, returns exact balance
     ratios and threshold sensitivity, distinguishes confirmed from estimated
     evidence, and fails closed on incomplete, stale, negative, mismatched, or
     unavailable inputs with typed warnings.

4. **Slice 5.4 - reward, fee, and optimizer integration**
   - Apply the resolved tier's exact modifiers to eligible reward rules and
     costs without mutating the catalog product or double-counting base,
     category, acquisition, or transfer value.
   - Evaluate tier changes across the projection horizon and preserve existing
     cap, rounding, redemption, election, and acquisition semantics. A
     relationship boost must apply at the issuer-documented stage of the reward
     calculation.
   - Add relationship-adjusted gross value, fee benefits, net value, effective
     rate, tier timeline, threshold sensitivity, and `why this applies` / `why
this is provisional` explanations to single-product and portfolio results.

   **Exit criteria:** golden fixtures cover additive and multiplicative boosts,
   category and cap interaction, fee waiver, mid-horizon tier transition,
   missing evidence, and current-portfolio versus candidate comparisons; no
   allocation earns the same relationship benefit twice.

   - **Core complete:** exact multiplier and additive-rate benefits are composed
     by explicit priority before the existing valuation and rounding stages;
     caps, category fallbacks, refunds, redemption constraints, and timeline
     routing retain their existing ledgers. Period-start/end fee waivers and
     credits produce explicit cost deltas. Product and portfolio results include
     tier timelines, next-threshold shortfalls, applied benefits, relationship
     reward/fee deltas, and provisional explanations; uncertain evidence uses
     the unmodified product terms.

**Manual commit boundary:** `feat: evaluate relationship reward benefits`.

#### Manual commit 5C - account-specific terms and offers

5. **Slice 5.5 - effective-dated account terms context**
   - Introduce an immutable, effective-dated account terms record that references
     an account mapping and catalog product/variant. It may supply an account
     open date, cardmember-year anchor, known grandfathered variant, and narrowly
     typed rule, cap, or fee overrides.
   - Give every override a provenance (`issuer_document` or `user_supplied`),
     observed/effective dates, notes, and optional source reference. Prefer a
     catalog variant when the terms are broadly shared; use an account override
     only for genuinely account-specific terms.
   - Define precedence among the base product version, scheduled catalog
     successor, mapped variant, relationship modifier, and account override.
     Reject overlapping records or a generic JSON patch whose meaning cannot be
     validated.

   **Exit criteria:** fixtures prove anniversary anchors, grandfathered variants,
   future effective changes, source provenance, and deterministic precedence;
   an override for one account cannot alter another account or a saved run.

   - **Core complete:** strict effective-dated account records map an account to
     a catalog product/variant and allow only typed rate, cap, and cost overrides.
     Each override carries its own provenance and observation/effective dates;
     issuer-documented terms require source evidence. Collection validation
     rejects overlaps and duplicate records, while resolution clones the chosen
     catalog version, derives cardmember-year anchors, isolates accounts, and
     makes the catalog/variant/account/relationship precedence explicit.

6. **Slice 5.6 - targeted and retention offer evaluator**
   - Add account-specific offer terms for targeted earn bonuses, statement
     credits, spend thresholds/windows, activation and acceptance state, payout
     timing, eligible-spend exclusions, and one-time or bounded-period use.
   - Reuse acquisition qualification, refund, valuation, and threshold ledgers
     where their semantics match, but do not treat an owned-account retention
     offer as a new-card application or attach hard-inquiry messaging to it.
   - Require explicit user confirmation that a targeted offer was received and,
     when necessary, activated. Unknown acceptance or incomplete offer wording
     remains provisional. Coordinate concurrent offers through explicit stacking
     and shared-spend rules so the same threshold spend is not silently reused.

   **Exit criteria:** fixtures cover accepted, unconfirmed, expired, refunded,
   overlapping, non-stackable, and successfully paid offers, and distinguish
   targeted acquisition offers from owned-account retention offers in results.

   - **Core complete:** owned-account offer terms and editable confirmation state
     remain separate. The evaluator handles accepted, activated, provisional,
     expired, refunded, bounded earn-rate, fixed-credit, reward-unit, and paid
     outcomes; valuation follows existing cash-floor/profile semantics. Explicit
     priority, stacking groups, and shared/exclusive spend policies prevent
     silent threshold reuse, and retention results never inherit application or
     hard-inquiry messaging.

**Manual commit boundary:** `feat: model account-specific reward terms`.

#### Manual commit 5D - persistence and Rewards workflow

7. **Slice 5.7 - SQLite, IPC, backup, and immutable snapshots**
   - Add migrations and typed backend APIs for relationship profiles, qualifying
     balance evidence, account terms records, and account-specific offer state.
     Keep catalog terms append-only and user-owned evidence editable through new
     effective-dated records.
   - Advance the backup bundle and test imports from all supported older bundles,
     new-version round trips, deleted-account behavior, and referenced-record
     protection.
   - Snapshot program/version IDs, measurement inputs, resolved tiers, account
     overrides, targeted-offer state, warnings, and a relationship engine version
     in optimizer runs. Reruns use current state only when explicitly requested
     and create a new immutable run.

   **Exit criteria:** backend tests create, evaluate, save, reload, and rerun a
   relationship-adjusted analysis after live profiles and offers change or are
   deleted, while the original result remains reproducible.

   - **Workflow complete:** migration 17 adds append-only relationship-program,
     account-term, and offer terms plus editable profile, linked-account balance,
     and offer-state tables. Typed IPC supports their lifecycle; backup bundle
     version 13 restores all older versions and round-trips the new records.
     Optimizer runs capture program versions, evidence, tier outcomes, account
     resolutions, offers, states, warnings, and relationship engine version.
     Default reruns replay the immutable snapshot; explicitly current-state
     reruns reload live records into a new run.

8. **Slice 5.8 - setup, comparison, and explanation UI**
   - Add Rewards controls for selecting a relationship program, linking only the
     intended balance accounts, entering an issuer-reported tier or manual
     balance, reviewing measurement coverage, and managing account-specific
     terms and offers.
   - Show current/estimated tier, effective dates, qualifying balance basis,
     next-tier shortfall, reward and fee delta, account-specific provenance, and
     provisional reasons. Never present a transfer between accounts or an asset
     increase as necessary financial advice.
   - Include relationship value in current-card, one-other-card, and acquisition
     comparisons only when the selected scenario says the relationship will be
     maintained. Make zero-value, missing-evidence, and no-longer-qualified states
     clear without relying on color alone.

   **Exit criteria:** a user can configure, inspect, run, save, and rerun one
   relationship-adjusted portfolio and one account-specific retention offer
   entirely offline; accessibility and backend/UI regression paths pass.

   - **Workflow complete:** Rewards can select a program and evidence mode, link
     only intended accounts, enter an issuer tier or manual balance, confirm the
     maintained-relationship scenario, manage validated local account terms and
     targeted/retention offers, and inspect tier, measurement coverage, reward
     and fee deltas, provenance, offer status, and provisional reasons. Copy
     explicitly avoids recommending asset transfers or balance increases.

**Manual commit boundary:** `feat: add relationship rewards workflow`.

#### Manual commit 5E - verified coverage and release hardening

9. **Slice 5.9 - reviewed relationship and account fixtures**
   - Add a small source-backed relationship-program example with multiple tiers,
     a measurement window, an explicitly scoped product benefit, and boundary
     fixtures. A Bank of America-style program is the initial target only after
     its current issuer terms and each linked card's benefit wording are reviewed.
   - Add reviewed examples for a grandfathered/account-specific term shape and a
     retention-offer shape when primary-source evidence is available. Otherwise
     keep those examples clearly user-supplied and do not imply issuer-wide
     availability.
   - Extend catalog validation, semantic diffs, review-due output, and source
     freshness reporting to relationship programs and shared benefit references.

   **Exit criteria:** every verified threshold, measurement rule, modifier, and
   account-type requirement has primary-source evidence and golden outputs;
   user-entered examples are labeled `user_supplied` throughout the UI and saved
   snapshot.

   - **Engineering complete:** the current BofA Rewards version records four
     sourced tiers, a three-month average, the eligible-checking requirement,
     exact 10%/25%/50%/75% scoped multipliers, and reviewed source dates. The
     Unlimited Cash Rewards fixture models only the ongoing 1.5% rate; its
     channel-specific first-year promotion is excluded. Relationship validation,
     review-due reports, and CLI/library semantic diffs cover program versions;
     golden tests prove tier thresholds and adjusted reward outputs. Publicly
     unverifiable grandfathered and retention examples remain `user_supplied`.

10. **Slice 5.10 - full regression and manual release gate**
    - Add core, catalog, backend, backup, UI, Electron E2E, performance, and
      accessibility coverage for the Phase 5 paths, including incomplete balance
      history and stale-source behavior.
    - Extend the release checklist with relationship source review, threshold
      boundary verification, measurement-window review, privacy copy, account
      override provenance, and fixture-based screenshots.
    - Confirm runtime evaluation remains offline and no balance history,
      relationship status, or offer data is transmitted.

    **Exit criteria:** automated gates pass; saved-run and backup compatibility
    are demonstrated; every verified Phase 5 source is current at release review;
    and the manual reviewer signs off on relationship explanations, privacy,
    accessibility, and advice boundaries.

    - **Engineering complete; reviewer gate deferred:** core, catalog, backend,
      backup, typecheck, build, lint, performance, accessibility-label, and
      Electron workflow coverage pass or are included in the native E2E gate.
      The release checklist now requires source, threshold, measurement-window,
      privacy, provenance, screenshot, accessibility, and advice-boundary review.
      Manual screenshots and reviewer sign-off remain intentionally deferred.

**Manual commit boundary:** `feat: add verified relationship program coverage`.

Phase 5 deliberately does not recommend moving assets to qualify for a tier,
predict approval or retention-offer availability, optimize taxes or investments,
or reconcile estimated rewards against issuer statements. Renewal/downgrade
decision analysis and statement reconciliation remain Phase 6 work.

### Phase 6: broader economics and reconciliation

Phase 6 is delivered as six manually committed groups of two slices. It extends
the same immutable, exact-rational, local-first boundaries used by Phases 1-5;
it does not turn exchange-rate assumptions, issuer statements, renewal options,
or future budgets into live financial advice. The Phase 4 and Phase 5 reviewer
gates remain deferred and are not reopened by Phase 6 engineering.

#### Manual commit 6A - foreign spend and fee economics

1. **Slice 6.1 - settlement, FX, and foreign-fee contracts**
   - Keep the existing spend amount/currency as the posted settlement amount so
     old saved runs remain valid. Add optional original transaction amount,
     transaction currency, explicit foreign/domestic/unknown classification,
     evidence provenance, and effective-dated exact-rational FX assumptions.
   - Add immutable product foreign-transaction-fee terms with exact percentage,
     settled-amount basis, deterministic rounding, and explicit refund behavior.
   - Never infer foreign status from merchant text, account issuer, or a currency
     mismatch alone. Unknown classification or missing conversion evidence must
     remain typed and provisional.

   **Exit criteria:** schemas reject unsafe currency codes, non-positive FX
   ratios, ambiguous fee terms, and inconsistent original/settled amounts while
   preserving Phase 1-5 payload compatibility.

   - **Core complete:** existing amount/currency fields remain the posted value;
     optional foreign evidence and local FX assumptions are strictly parsed with
     provenance, dates, exact ratios, and deterministic rounding. Product fee
     terms require a positive rate, settled-amount basis, rounding rule, and
     explicit refund policy; catalog validation rejects ambiguous fee records.

2. **Slice 6.2 - exact multi-currency and fee evaluation**
   - Normalize foreign spend into the product settlement currency only from a
     posted settlement amount or explicit dated FX assumption; never fetch a
     runtime exchange rate.
   - Apply foreign fees per eligible settled segment with exact arithmetic,
     deterministic rounding, refund reversal policy, and visible fee deltas.
   - Preserve caps, relationship modifiers, offers, redemption constraints, and
     portfolio conservation after conversion and fee application.

   **Exit criteria:** golden fixtures cover no-fee, percentage-fee, same-currency,
   unknown-status, explicit FX, rounding, refund reversal, cap, and portfolio
   cases without double counting spend or fees.

   - **Core complete:** the evaluator converts only from one unambiguous local
     dated assumption, exposes conversion provenance, applies fees once to the
     normalized settled basis, and reverses linked fees without exceeding the
     original charge. Missing/overlapping FX and unknown foreign/refund status
     remain provisional. Golden coverage proves exact rounding, cap fallback,
     acquisition accounting, flat/timeline net routing, and amount conservation.

**Manual commit boundary:** `feat: evaluate foreign spend and transaction fees`.

#### Manual commit 6B - multi-currency persistence and workflow

3. **Slice 6.3 - imported settlement evidence and immutable snapshots**
   - Extend normalized transactions and optimizer inputs with optional original
     amount/currency and foreign-status evidence while leaving posted account
     amounts unchanged.
   - Persist user-supplied FX profiles and foreign-status overrides locally with
     effective dates and provenance. Snapshot only the selected evidence and
     exact fee terms into saved runs and backup-compatible payloads.
   - Treat imported issuer settlement values as observations, not a reusable
     market-rate service.

   **Exit criteria:** migration, backup, restore, rerun, deletion, and legacy-run
   fixtures prove immutable replay without network access or silent FX updates.

   - **Engineering complete:** migration 18 persists per-transaction foreign
     evidence and exact local FX assumptions; API save/list/delete paths validate
     account ownership and dates. Run requests/results snapshot the selected
     evidence and assumptions, `useCurrentState` reruns deliberately drop those
     snapshots, and export/import v14 carries both new tables while accepting
     legacy bundles.

4. **Slice 6.4 - foreign-spend Rewards workflow**
   - Add accessible preview controls for foreign classification, original
     currency/amount, posted settlement, selected FX assumption, and fee policy.
   - Explain reward value, foreign fee, net value, conversion provenance, stale
     assumptions, and comparison limitations separately without relying on color.
   - Keep raw transaction descriptions and currency evidence on device.

   **Exit criteria:** a user can inspect and rerun a mixed-currency scenario
   offline; backend, UI, accessibility, Electron E2E, and privacy paths pass.

   - **Engineering complete:** Rewards now exposes local evidence and FX forms,
     conversion/fee provenance summaries, and deletion controls. Backend,
     renderer, backup, and Electron regression coverage is added for the offline
     workflow and immutable replay; no live rate lookup or raw description leaves
     the device. Full Electron E2E execution remains environment-dependent when
     the launcher/display is unavailable.

**Manual commit boundary:** `feat: add foreign spend optimizer workflow`.

#### Manual commit 6C - issuer statement reconciliation

5. **Slice 6.5 - reward statement import contracts**
   - Add adapter-neutral statement, statement-line, earned-unit, redemption,
     adjustment, and period schemas with issuer/account/product/version identity.
   - Preserve raw imported rows locally for audit while normalizing stable fields;
     deduplicate imports without treating statement descriptions as catalog facts.
   - Require explicit mapping for unrecognized reward currencies or line kinds.

   **Exit criteria:** fixtures cover duplicates, reversals, adjustments, partial
   periods, unmapped currencies, and malformed totals without mutating catalog
   terms or optimizer history.

   - **Engineering complete:** core statement schemas cover the complete import,
     period, line, earned-unit, redemption, adjustment, and reversal contracts.
     SQLite migration 19 stores issuer/account/product/version identity, raw rows,
     normalized lines, and source hashes. Import keys and row hashes deduplicate
     locally; mapped lines must reference a known reward currency while unknown
     kinds/currencies remain explicitly unmapped or ambiguous.

6. **Slice 6.6 - estimated-versus-actual reconciliation**
   - Match statement periods and normalized activity to immutable optimizer
     estimates with explicit matched, unmatched, excluded, and ambiguous states.
   - Report reward-unit and value variance separately; do not manufacture a cash
     variance when redemption value is unknown.
   - Surface likely categories of difference for review without automatically
     rewriting rules, eligibility, MCC mappings, or valuations.

   **Exit criteria:** deterministic reconciliation totals conserve imported and
   estimated units, reruns remain immutable, and a local UI explains every
   unmatched amount and provenance boundary.

   - **Engineering complete:** immutable optimizer runs can be compared to
     imported periods with matched, unmatched, excluded, and ambiguous states.
     Unit and value variance are separate exact fields; unknown redemption value
     omits cash variance. Rewards lists raw provenance, mapping exclusions, and
     likely variance reasons locally without rewriting rules, mappings, or
     valuations. Backend/core fixtures cover reversals, adjustments, partial
     periods, duplicate hashes, unmapped currencies, malformed totals, backup,
     deletion, and deterministic re-reconciliation.

**Manual commit boundary:** `feat: reconcile issuer reward statements`.

#### Manual commit 6D - renewal and downgrade decisions

7. **Slice 6.7 - renewal-cycle economics**
   - Add account anniversary, next-fee date/amount, known retention credit,
     downgrade/product-change alternatives, and close-card scenario inputs.
   - Compare keep, downgrade, and close scenarios over the same prospective
     horizon using marginal rewards, credits, forfeiture, and switching dates.
   - Keep approval, credit-score, tax, and issuer product-change eligibility out
     of the model; unknown alternatives remain provisional.

   **Exit criteria:** exact fixtures cover fee timing, credits, point forfeiture,
   overlapping relationship effects, break-even, and no-fee downgrade paths.

   - **Engineering complete:** the core renewal evaluator compares immutable
     keep, downgrade, and close scenarios over one horizon with exact reward,
     fee, credit, forfeiture, net-delta, and break-even fields. Missing fees,
     credits, forfeiture, product terms, or switch dates remain typed
     provisional warnings; relationship fee benefits reuse the existing evaluator.

8. **Slice 6.8 - renewal review workflow**
   - Persist private account-level renewal facts and selected alternatives with
     `user_supplied` provenance unless backed by reviewed account documents.
   - Add an accessible decision table showing gross rewards, fees, credits,
     forfeiture, net delta, assumptions, and advice boundaries.
   - Snapshot renewal inputs/results for immutable reruns and backup restore.

   **Exit criteria:** a user can compare, save, and rerun keep/downgrade/close
   scenarios locally; no result predicts eligibility or recommends closing an
   account as personalized credit advice.

   - **Engineering complete:** SQLite migration 20 and backup version 16 persist
     private renewal facts, selected alternatives, product/valuation/relationship
     snapshots, spend previews, and exact results. Rewards exposes an accessible
     comparison table, advice boundary, saved-plan list, and snapshot rerun path;
     export/import restores plans without network access.

**Manual commit boundary:** `feat: add renewal and downgrade analysis`.

#### Manual commit 6E - reward readiness alerts

9. **Slice 6.9 - category-election and cap-near alert engine**
   - Generate deduplicated alerts from the same effective-dated election and cap
     state used by the evaluator, including upcoming activation, missing choice,
     expiring choice, cap-near, and cap-reached conditions.
   - Make lead windows and cap-near thresholds explicit local preferences; avoid
     alerts when spend history or cap state is incomplete.
   - Deep-link alerts to the relevant Rewards setup or explanation.

   **Exit criteria:** deterministic alert fixtures cover cadence boundaries,
   shared caps, refunds, stale elections, deduplication, and dismissal without
   reimplementing optimizer economics.

   - **Engineering complete:** the core alert policy deduplicates shared cap
     pools, distinguishes near versus reached states, applies explicit local
     election lead and cap-near thresholds, and suppresses incomplete evaluator
     state. Existing election/selection alerts now carry evidence dates and
     input-review reasons.

10. **Slice 6.10 - alert persistence and accessible workflow**
    - Wire reward-readiness alerts through the existing local alert feed,
      dismissal lifecycle, backup behavior, and Rewards deep links.
    - Explain why each alert fired, the evidence date, and what input—not what
      financial action—the user may review.
    - Add backend, UI, Electron E2E, accessibility, and privacy regressions.

   **Exit criteria:** reminders are timely, deduplicated, local-only, actionable,
   and consistent with saved evaluator state across restart and restore.

   - **Engineering complete:** migration 21 and backup version 17 persist local
     alert dismissals; dismiss/restore APIs filter the feed without changing
     evaluator state, and Settings stores validated readiness thresholds locally.
     Alerts and Rewards expose accessible evidence/reason text, dismissal/restore
     controls, cap-readiness deep links, and backup round-trip coverage. The
     workflow remains input-review only and does not recommend spending, closing,
     opening, or moving accounts.

**Manual commit boundary:** `feat: add reward readiness alerts`.

#### Manual commit 6F - prospective planning and release hardening

11. **Slice 6.11 - budget and recurring-spend projections**
    - Build explicit future spend scenarios from selected budgets and recurring
      transactions without silently mixing them with historical transactions.
    - Normalize monthly/annual cadence, known end dates, category uncertainty,
      refunds/credits, and scenario inflation overrides into dated spend items.
    - Preserve source links to each budget/recurring item while excluding raw
      descriptions from shareable reports.

    **Exit criteria:** projections conserve amounts across cadence expansion,
    expose unknown category/eligibility assumptions, and remain reproducible as
    of a saved input snapshot.

    - **Engineering complete:** the pure projection builder expands selected
      monthly budgets and weekly/biweekly/monthly/quarterly/yearly recurring
      sources into dated signed items with stable source links, end dates,
      deterministic inflation overrides, and explicit unknown-category warnings.
      Credits/refunds remain negative and source totals conserve every generated
      amount; raw transaction descriptions are never copied into projection
      payloads.

12. **Slice 6.12 - prospective comparison and Phase 6 release gate**
    - Run current-card, candidate, relationship, acquisition, and renewal
      comparisons against an explicitly selected historical or prospective mode.
    - Add sensitivity summaries for uncertain future eligibility without
      presenting a single forecast as guaranteed rewards.
    - Extend catalog/core/backend/backup/UI/Electron/performance/accessibility and
      manual release gates for FX, reconciliation, renewal, alerts, and planning.

    **Exit criteria:** automated gates pass, Phase 6 inputs/results rerun from
    immutable snapshots, runtime remains offline, and a manual reviewer signs off
    on accuracy, privacy, accessibility, and advice boundaries.

    - **Engineering complete; reviewer gate deferred:** the Rewards workflow can
      preview and select local budget/recurring sources, run the optimizer against
      an immutable prospective snapshot, and show source totals, assumptions, and
      inclusive-versus-eligible-only sensitivity for ambiguous eligibility. Historical rows
      are not mixed into prospective runs; backup compatibility uses the existing
      optimizer JSON payload. Core, backend, renderer, typecheck, lint, and build
      coverage pass; native Electron E2E execution remains environment-dependent.

**Manual commit boundary:** `feat: add prospective reward planning`.

## Stretch goals

- Signed opt-in catalog updates independent of app releases.
- Community-submitted catalog patches with mandatory issuer-source review.
- Merchant/MCC evidence packs without uploading personal transactions.
- “Simplicity cost” preferences: require a minimum gain before another card or routing switch.
- Household/authorized-user portfolios while keeping ownership and eligibility explicit.
- Scenario comparison for expected future spend changes.
- Explainable sensitivity ranges when transaction eligibility or point value is uncertain.
- Export a non-sensitive analysis report with card numbers and raw descriptions omitted.

## Risks and mitigations

| Risk                                              | Mitigation                                                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Issuer terms change silently                      | Source fingerprints, scheduled review queue, append-only versions, visible staleness                   |
| Marketing rate differs from realizable cash value | Separate earn currency, redemption, prerequisites, and costs                                           |
| Legacy user terms differ from public offer        | Variant tracks, pinned version, custom clone/new version                                               |
| Transactions include non-earning charges          | Eligibility preview, typed exclusions, manual run overrides, confidence warnings                       |
| Category labels do not equal issuer MCCs          | Keep category optimization deferred until evidence/confidence model exists                             |
| Cap results are wrong around resets/refunds       | Exact reset calendars, chronological fixtures, refund policy, cap ledger in explanations               |
| Annual fees distort recommendations               | Gross/net side by side, existing-versus-renewal cost policy, break-even                                |
| Saved results drift                               | Pin inputs, product versions, catalog hash, engine version, and normalized outputs                     |
| Catalog automation introduces bad facts           | Automation only detects diffs; human review promotes verified versions                                 |
| Future rules outgrow greedy allocation            | Keep evaluator/rule model general; limit greedy optimizer to catch-all tranches and add a solver later |
| Feature conflicts with local-first promise        | No runtime scraping; bundled/signed catalog only; no transaction telemetry                             |

## Recommended immediate implementation order

Start with Slice 0 and Slice 1 together: finalize the schemas and golden examples, then prove the exact catch-all/cap evaluator in `packages/core`. Do not begin with a broad catalog or polished UI. Once the engine can explain unlimited, conditional, capped, fallback, fee, and redemption cases exactly, add a very small verified catalog and carry one current-card scenario through SQLite, IPC, and the optional module. That vertical path will validate the architecture before expanding product coverage.
