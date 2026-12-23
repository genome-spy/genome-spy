# Infer inherited CIGAR fields on shared branches

Milestone 4 of [#815](https://github.com/genome-spy/genome-spy/issues/815)
after #921 and #922. Branch base `4d0b239f6`. Use existing public defaults.

**Goal.** Delete the manual `copyFields: ["chrom"]` hint from the shared
`cigar-summary` in the [ONT pileup](../../examples/core/lazy-data/na12878-ont-pileup.json)
and [BAM track](../../examples/docs/examples/genomic-data/bam-read-alignments.json).
Both should cost about as little as today. A new filter on `mapq` should work
without editing the expansion. An explicit list still restricts the logical
schema. Omission still means all input fields are available to consumers.

## Evidence

A Node 26 harness instrumented the implemented headless binding, operators and
worker processor in memory. Both example trees produced the same depth and
insertion rows in both placements with full, explicit and inferred inheritance.
These checks substituted two inline reads and set the indel threshold to one.
The separate 15-field backbone list stayed intact.

For timing, we replayed just the ONT summary recipe on three prepacked synthetic
19 kb BAM windows. Each cell is median milliseconds for expansion / whole
worker processor call including runner setup and packing, 21 runs after three
warmups per mode, rotating order. No BAM I/O, message transfer or rendering.

| Window | Expanded rows | All inherited | Manual | Inferred |
| --- | ---: | ---: | ---: | ---: |
| Long, 200× | 43,674 | 5.53 / 9.48 | 1.20 / 5.08 | 1.21 / 5.18 |
| Noisy, 200× | 144,062 | 18.14 / 28.10 | 3.72 / 13.40 | 3.71 / 13.43 |
| Long, 1,000× | 217,185 | 29.65 / 44.55 | 6.48 / 21.16 | 6.45 / 21.59 |

The expansion kept one inherited column instead of 20, plus seven generated
columns. The processor outcomes matched across modes. Timings are local
observations. The gains apply to unhinted specs.

## Implementation

### 1. Infer requirements once for a fixed set of readers

- [x] Walk the [graph](../../packages/core/src/data/columnar/graph.js) in reverse
  construction order before first settlement. Widen existing plans only when demand grows.
  Plan in the engine after placement and before settlement. Use a single
  full-demand sentinel and finite sets of literal roots. Bound operators map
  output demand to input demand. Only the gatherer may change its physical
  field set. This leaves views, rendering and persistence on existing paths.
  Skip only graphs without eligible expansions. Union sibling requirements.
  Full demand wins. Seed every collector and **every possible worker export**,
  including dormant outputs, with full demand. Run the same pass in
  [buildRunner](../../packages/core/src/data/worker/region.js) before subscriptions.
  The worker already knows its fixed topology. No protocol change is needed.
- [x] Let bound operators describe their own reads. Coverage, aggregate and
  inclusive project establish complete input requirements independently of
  downstream demand. Include weights, grouping keys, reductions and even
  projected fields needed only for validation. Collect and filter add their
  reads to downstream demand. Reuse parsed paths and expose the existing
  [column compiler](../../packages/core/src/data/columnar/expressions/compile.js)
  root set or `"*"` for opaque and computed reads. Dictionary eligibility
  does not describe all reads. Keep unknown steps, side inputs, publications,
  cross-placement edges, selection filters with specialized reads and
  unhandled attachment points wide.
- [x] At [flattenCigar](../../packages/core/src/data/columnar/transforms/flattenCigar.js)
  subtract generated names. Still read the CIGAR and position. Only specialize
  the gather when the author omitted the list. An empty set still emits rows.
  Preserve the empty-block path, generated-name collisions and the
  first-emitting-row shape per file. If a requested root is missing,
  fall back to ordinary full gathering for that shape. This preserved the
  original suggestions for a misspelled `mapqq` without early validation.
- [x] Verify explicit lists, zero inherited fields, aliases, grouped sort, sparse
  and empty blocks, generated-name collisions, dynamic reads, parameter
  changes and diagnostics. Check an external reader and a published relation.
  Preserve existing worker insertion rules. A late reader cannot access an
  unexported worker intermediate today, with or without inference.

### 2. Widen on attachment and replay affected descendants

- [x] Recompute requirements on main-thread binding batches, including
  insertion and first show even when a batch adds only a reader. Union with the
  previous plan. A covered request needs no replay. Keep the high-water mark after removal or failed insertion.
  Never widen past an authored restriction.
- [x] Keep the physical projection on each graph relation, since an operator
  instance may be reused. Clear the affected transform cache before settlement.
  Existing result identity checks propagate the change to downstream consumers.
  Do not invalidate the accepted source. Leave worker topology fixed.
- [x] Accept ordinary replay semantics, including changes to samples and random
  values. Keep identity handling independent. The existing record selection
  bug is tracked in [#924](https://github.com/genome-spy/genome-spy/issues/924).
  No temporary selection guards, key restoration or replay exceptions.
- [x] Verify ordinary attachments through intermediate operators, hidden first
  show, failed insertion, moves, pending results, replay with debounce, source
  replacement and removal. Check that unrelated branches stay cached.
- [x] Remove just the two summary hints. Document inference briefly alongside
  `flattenCigar`. Exercise both full examples in a browser with filter changes,
  zoom and picking. Compare main and worker rows and errors. Run the affected
  dataflow and view suites, workspace types, dependency and release checks.

## Cost and limits

The replay check inserted a filter after the shared expansion. An
aggregate by chrom needed no replay. Grouping by mapq widened the projection
and reran downstream sample and random expressions. Showing a hidden mark
requested all fields. Another reader caused no further replay. All expansions
used the same input object until source replacement.

A controlled resample changed the row at ID 10000 from start 120 to 100.
The selection snapshot still held start 120. Address stale selection identity separately
in #924. A transient reader
can permanently increase the columns retained for that relation.

The earlier separate-expansion prototype avoided replay but required binding
ownership and disposal logic. It cost 33.61 ms for both expansions against
28.05 ms for full alone on the largest window. Drop that approach.

Like [Polars projection pushdown](https://docs.pola.rs/user-guide/lazy/optimizations/),
compute demand at planning time. GenomeSpy also has consumers that can appear later.
Keep dynamic widening of worker exports, source decoding,
indexed inheritance and default public record changes outside this PR.
Removing inference should restore full gathering without changing any spec.
Direct full-row consumers still require the backbone list for performance.

## Review and verification

- [x] Plan review addressed. Replan on consumer-only batches, keep state per
  relation, preserve empty blocks and treat selection filters conservatively.
- [x] Implementation review addressed. Cover a sort key used only by collect
  and skip the graph walk when no transform opted in. The production change
  in Core went from +92 to +68 lines (+74/−6 against `origin/master`).
- [x] Rechecked the worker processor after trimming. The measurements above
  use the final code. Added a Core patch changeset.
- [x] In Chromium the main and worker examples agreed on depth and insertion
  counts at initial load (ONT 40,910 and 21,428, BAM 9,083 and 12), after
  filtering and zooming, and on reset. Backbone picking worked in both.
- [x] All 6,373 tests passed, along with workspace type checks, lint,
  dependency checks, formatting of changed source and examples, and release checks.
