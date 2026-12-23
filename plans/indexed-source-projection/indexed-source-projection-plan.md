# Infer fixed field requests for indexed VCF and BAM

Milestone 5a of [#815](https://github.com/genome-spy/genome-spy/issues/815),
based on `4cbe2d272`. Avoid manual leading projections in standalone summaries
without changing which fields a view or later child can access.

## Evidence and boundaries

A headless prototype on memory-backed HTTP fixtures compared full reads,
inference and an explicit leading project. A QUAL filter followed by grouping
512 VCF variants by POS with 256 samples took 20.48, 2.47 and 2.52 ms
respectively. The same comparison for grouping 25,334 short BAM reads by start
after a mapq filter took 27.45, 20.72 and 20.24 ms. Rows and fetched bytes
matched. Site-only VCF showed little gain. These are local medians, excluding
network latency and rendering. Existing layered examples still need their wide
inputs.

This follows the projection pushdown pattern used by Polars and the bound
operator rules in #925 and #926. GenomeSpy permits new consumers after load.
Walking from active collectors lost SAMPLES when a hidden layer appeared.
Instead, assume the complete output of the source-owning view is observable. An
aggregate in that view can limit reads. A child aggregate alone cannot. Keep
Parquet separate because its projection affects URL sharing before binding.
Leave dynamic reloads, new public policies and worker exports alone.

## One implementation commit

- [x] In
      [ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
      infer once after binding the source owner's authored transforms, before
      generated steps, worker placement and loading. Walk only the primary path
      with full output demand. Use the existing operator inputFields rules. An
      unknown read needs its whole input. Bypass forks and publications. Keep
      leading project requests and shared inputs untouched.
- [x] Let the interval reader accept only requests covered by its declared
      schema. Missing roots must keep full diagnostic suggestions. VCF toggles
      SAMPLES. BAM can skip optional read fields and tags. Keep metadata,
      descriptor collision checks, empty inputs and window lifetimes unchanged.
- [x] Account for CIGAR and mismatch inputs, including custom paths, generated
      fields and optional inherited baseQuality. Keep full input when required
      roots cannot be proven. Preserve copyFields restrictions. Verify that
      propagating these rules cannot lose fields in upstream expansions.
- [x] Test real indexed VCF parsing and BAM field accesses, including workers, a
      sample-dependent filter, metadata, diagnostics, hidden or inserted
      readers, and reactive parameters. Compare final rows and requests with
      full and manual projections. Reuse existing fixtures and the local probe.
- [x] Review, trim and count production lines. Run focused and full tests,
      workspace types, dependency, lint, formatting and release checks. Add a
      Core patch changeset. No schema, example or migration changes required.

Removing inference should restore full source reads. No new graph state, reader
protocol or cache is needed. Check for scope growth at review.

Implementation commit —
`perf(core): infer indexed VCF and BAM fields for summaries`.

## Plan review

Use the existing graph primary path for a source owned by the binding view only.
A missing operator rule resets demand to full at that step, so an earlier
aggregate can still bound the input. Leave the protected schema check with the
reader. Include a filter-only requirement, a publication before reduction and a
hidden or late reader on an open parent. Preserve explicit copy lists
conservatively and keep full reads when an optional root cannot be verified
against the declared schema. Exercise a nested list expansion before mismatches
so a missing score still falls back to the original baseQuality after both
projections.

## Implementation review and verification

The second review found no blockers. Added regressions for a dynamic VCF field
and a misspelled BAM field. The BAM test checks that the error still lists CIGAR
and tag fields. Sharing the input rule between the three expansions reduced the
production delta from 36 to 30 lines. The binding and reader remain
independently removable from the expansion optimization.

All 85 focused tests and all 6,384 repository tests passed, as did workspace
types, lint, dependency checks and release validation. The local probe compared
identical rows, range requests and metadata in main-thread and in-process worker
runs. Changing a static filter threshold kept samples unparsed. Switching a
dynamic field to SAMPLES or revealing a hidden layer worked without refetching.

For 21 timed main-thread runs after five warmups, the 256-sample VCF summary
took 17.53 ms with full decoding, 2.40 ms with inference and 2.58 ms with a
manual projection. Short BAM reads took 28.19, 20.72 and 19.91 ms respectively.
The site-only VCF median stayed at 1.01 ms. These memory-backed fixtures show
local timing differences with unchanged bytes fetched. A mismatch filter on
baseQuality still keeps the full BAM input because the score can be inherited
and is absent from the source schema.
