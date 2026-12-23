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

A Node 26 prototype instrumented the real headless binding, operators and
worker processor in memory. Both example trees produced the same depth and
insertion rows in both placements with full, explicit and inferred inheritance.
These checks substituted two inline reads and set the indel threshold to one.
The separate 15-field backbone list stayed intact.

For timing, replay just the ONT summary recipe on three prepacked synthetic
19 kb BAM windows. Each cell is median milliseconds for expansion / whole
worker processor call including runner setup and packing, 21 runs after three
warmups per mode, rotating order. No BAM I/O, message transfer or rendering.

| Window | Expanded rows | All inherited | Manual | Inferred |
| --- | ---: | ---: | ---: | ---: |
| Long, 200× | 43,674 | 5.66 / 9.94 | 1.23 / 5.23 | 1.24 / 5.38 |
| Noisy, 200× | 144,062 | 17.74 / 28.51 | 3.58 / 13.12 | 3.56 / 13.35 |
| Long, 1,000× | 217,185 | 28.77 / 43.16 | 6.27 / 20.74 | 6.27 / 21.04 |

The expansion kept one inherited column instead of 20, plus seven generated
columns. The processor outcomes matched across modes. Timings are local
observations, not CI criteria. The gains apply to unhinted specs.

## One PR in two reviewable steps

### 1. Infer requirements once for a fixed set of readers

- [ ] Walk the [graph](../../packages/core/src/data/columnar/graph.js) in reverse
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
- [ ] Let bound operators describe their own reads. Coverage, aggregate and
  inclusive project establish complete input requirements independently of
  downstream demand. Include weights, grouping keys, reductions and even
  projected fields needed only for validation. Collect and filter add their
  reads to downstream demand. Reuse parsed paths and expose the existing
  [column compiler](../../packages/core/src/data/columnar/expressions/compile.js)
  root set or `"*"` for opaque and computed reads. Dictionary eligibility
  does not describe all reads. Keep unknown steps, side inputs, publications,
  cross-placement edges, selection filters with specialized reads and
  unhandled attachment points wide.
- [ ] At [flattenCigar](../../packages/core/src/data/columnar/transforms/flattenCigar.js)
  subtract generated names. Still read the CIGAR and position. Only specialize
  the gather when the author omitted the list. An empty set still emits rows.
  Preserve the empty-block path, generated-name collisions and the
  first-emitting-row shape per file. If a requested root is missing,
  fall back to ordinary full gathering for that shape. This preserved the
  original suggestions for a misspelled `mapqq` without early validation.
- [ ] Verify explicit lists, zero inherited fields, aliases, grouped sort, sparse
  and empty blocks, generated-name collisions, dynamic reads, parameter
  changes and diagnostics. Check an external reader and a published relation.
  Preserve existing worker insertion rules. A late reader cannot access an
  unexported worker intermediate today, with or without inference.
- Tentative commit — `perf(core): infer inherited CIGAR fields for fixed consumers`.

### 2. Widen on attachment and replay affected descendants

- [ ] Recompute requirements on main-thread binding batches, including
  insertion and first show even when a batch adds only a reader. Union with the previous plan. A covered request
  needs no replay. Keep the high-water mark after removal or failed insertion.
  Never widen past an authored restriction.
- [ ] Keep the physical projection on each graph relation, since an operator
  instance may be reused. Clear the affected transform cache before settlement.
  Existing result identity checks propagate the change to downstream consumers.
  Do not invalidate the accepted source. Leave worker topology fixed.
- [ ] Accept ordinary replay semantics, including changes to samples and random
  values. Keep identity handling independent. The existing record selection
  bug is tracked in [#924](https://github.com/genome-spy/genome-spy/issues/924).
  No temporary selection guards, key restoration or replay exceptions.
- [ ] Verify ordinary attachments through intermediate operators, hidden first
  show, failed insertion, moves, pending results, replay with debounce, source
  replacement and removal. Check that unrelated branches stay cached.
- [ ] Remove just the two summary hints. Document inference briefly alongside
  `flattenCigar`. Exercise both full examples in a browser with filter changes,
  zoom and picking. Compare main and worker rows and errors. Run the affected
  dataflow and view suites, workspace types, dependency and release checks.
- Tentative commit — `perf(core): widen inferred projections when new readers attach`.

## Cost and limits

The preferred prototype inserted a filter after the shared expansion. An
aggregate by chrom needed no replay. Grouping by mapq widened the projection
and reran downstream sample and random expressions. Showing a hidden mark
requested all fields. Another reader caused no further replay. All expansions
used the same input object until source replacement.

A controlled resample changed the row at ID 10000 from start 120 to 100.
The selection snapshot still held start 120. Address stale selection identity separately in #924. A transient reader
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

- [ ] Review all production changes and
  regression tests together before a production SLOC pass. Measure against
  `origin/master`. No new grammar, embed flags, or public projections.
- [ ] Recheck the shared summary on synthetic long reads. Compare actual
  inherited columns and rows against unrestricted input and a manual hint.
  Record results here and include a Core performance changeset.
