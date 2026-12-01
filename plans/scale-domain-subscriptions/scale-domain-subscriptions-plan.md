# Simplify scale-domain subscriptions and categorical accumulation

The current implementation registers one listener per distinct accessor key even
though each listener receives the whole readout publication. This is one Core
refactor covering subscription ownership, domain reads, and accumulator
construction. Its scope is the internal Core interfaces. The specification,
embedding API, dictionary encoding, and renderer mapping are outside that scope.
[Issue #790](https://github.com/genome-spy/genome-spy/issues/790) ·
[Dictionary work in #786](https://github.com/genome-spy/genome-spy/pull/786)

## Architecture and implementation

1. In `createDomainInputs`, track whether each readout has any qualifying bound
   accessor and register one `dataChanged` callback per eligible readout.
   Preserve the existing `domainInert` filtering and the primary-channel
   feedback guard. An accessor whose dataflow depends on the scale cannot
   qualify a subscription for an inferred domain. With a configured domain, the
   binding still uses the readout's publications to update data extents and
   readiness. Keep the existing per-readout sensitivity lookup and allow a later
   member to qualify a readout first encountered through an ineligible member.
   Keep the returned disposer with the binding so rebind, detachment, and failed
   binding creation all release it.
   [Domain inputs](../../packages/core/src/scales/domainInputs.js#L432) ·
   [Scale rebinding](../../packages/core/src/scales/scaleResolution.js#L1049)

2. Remove the key arguments from `DataReadout` and `ColumnarReadout` for
   `subscribeDomainChanges`, `getDomain`, and `getViewportDomain`. Keep domain
   notifications ahead of ready-data observers and continue sending them when
   publications become unavailable. Update both scale readers and the t-SNE
   benchmark hook, which currently uses the second positional argument as the
   domain type for its timing label.
   [Readout contract](../../packages/core/src/data/dataReadout.d.ts) ·
   [Readout notifications](../../packages/core/src/data/columnarReadout.js#L91)
   · [Viewport reader](../../packages/core/src/scales/viewportDomain.js#L113) ·
   [Benchmark hook](../../packages/core/scripts/runTsneDictionaryBenchmark.mjs#L735)

3. Keep the planner's existing contribution identity and nested maps. Compute
   ordinary keys only for planner lookups, using a pure accessor helper with the
   same resolved type, scale channel, and source identity. Remove the write-only
   `domainKeyBase` and `domainKey` fields from accessor creation and types.
   Preserve `sourceKey` for encoder equality and the separate mark-provided key
   for publication-scoped `getCachedDomain`. The two map levels determine union
   order. With `A.field1`, `B.field1`, `A.field2`, the result consumes
   `A.field1`, `A.field2`, then `B.field1`. A flat stream in traversal order
   would change initial category colors and legend order.
   [Domain planner](../../packages/core/src/scales/domainPlanner.js#L504) ·
   [Accessor keys](../../packages/core/src/encoder/accessor.js#L207) ·
   [Raster domain binding](../../packages/core/src/marks/raster.js#L437)

4. Route `nominal` and `ordinal` through one insertion-ordered accumulator in
   `createDomain`. Let the factory assign each requested type tag and have
   `ScaleInstanceManager` use the factory for its empty nominal domain. Preserve
   first occurrence, deduplication, and filtering of nullish values and `NaN`.
   Both plain and dictionary-backed reads already feed this accumulator. The
   dictionary path must continue to feed only labels used in logical row order.
   [Domain factory](../../packages/core/src/utils/domainArray.js#L91) ·
   [Scale mapping](../../packages/core/src/scales/scaleInstanceManager.js#L289)
   ·
   [Dictionary domain read](../../packages/core/src/data/columnarReadout.js#L198)

## Acceptance and verification

- Extend the shared-collector headless test with two distinct eligible
  contributions and an equivalent repeated contribution. Assert one active
  subscription for the scale and readout, one extraction per distinct
  contribution, and one coherent scale update after publication. Count the
  subscription itself because the runtime can coalesce duplicate callbacks into
  one domain event. Exercise an inert accessor and an inert-only readout to
  verify their exclusion from the domain and subscription eligibility.
- Extend the planner test with interleaved categorical contributions from two
  readouts. Assert exact first-use order across the grouped union and update the
  test double to take the type and accessor. Keep existing coverage for
  dictionary selection order, distinct nominal and ordinal tags, explicit
  categorical order and indexer identity, viewport updates, and raster caching.
- Adapt the disposer test to verify that the old listener is released on rebind
  and that the replacement is released on disposal. Keep the existing late
  detached-publication test and the inferred and configured sensitivity tests.
- Exercise App's implicit sample discovery against the real readout. Verify the
  deduplicated IDs keep their first-seen order through unbound
  `getDataDomain()`.
- Run the affected Vitest suites, Core type checking, and lint. Check the
  benchmark hook's forwarding and timing label. Compare the production diff
  before and after the refactor to confirm the simplification.

Baseline on `196fa8838` passed 216 tests across nine focused suites covering the
planner, shared contributors, categorical domains, scale domain behavior,
readouts, accessors, accumulators, view behavior, and disposal.

Implemented and verified with 296 tests across 12 focused Core and App suites.
The seven Core runtime files changed by 31 added and 76 deleted non-comment
JavaScript lines. The App fixture now exercises actual sample discovery during
data initialization.

Update the internal scale-domain ownership note to describe readout-level
subscriptions. The expected release impact is none because the refactor
preserves behavior for specifications and the embedding API. The old internal
readout signatures and accumulator class names are reachable through deep
imports, so direct consumers of those modules would need to use the new
signatures and the domain factory. Repository consumers are covered above.

Tentative commit `refactor(core): simplify scale-domain subscriptions`.
