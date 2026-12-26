# Buffer rows around a visible domain

Design proposal for [#949](https://github.com/genome-spy/genome-spy/issues/949).
The goal is to bound downstream work while retaining upstream data. This plan
covers an opt-in Core transform and a worker experiment. It leaves source
caching to [#890](https://github.com/genome-spy/genome-spy/issues/890).

Both milestones are implemented on this branch. See the
[experiment journal](journal.md) for measurements and verification limits. The
worker uses a stable chromosome offset map, as in coordinate lookup. The
comparison supported enabling buffering in the ONT example. No extra index or
sparse compaction path was needed.

## Workloads and placement

- **Pfam.** At e815d1bf3 I ran Core's columnar pileup on the local hg38 TSV in
  file order with default spacing. Of 62,530 rows, 61,314 have lane below four.
  Their 424,473 label characters reserve 2,546,838 vertices, about 48.6 MiB at
  20 bytes per vertex for three glyph attributes. These are estimates of
  capacity, not measured GPU allocations. Centering on every hundredth retained
  start from row zero (614 centers), counting same-contig overlaps with one span
  on either side gave medians of 19 and 104 rows at 100 kb and 1 Mb. This
  samples annotations, not uniform genome locations. Buffer **after** pileup and
  the lane filter, once above both marks. Recomputing lanes in the window would
  move labels during navigation.
- **[ONT pileup](../../examples/core/lazy-data/na12878-ont-pileup.json).** The
  example already requests worker execution. Keep the existing visibility and MD
  gate. Insert the buffer immediately after `alignmentMismatches` on `chrom`,
  `mismatchStart`, `mismatchEnd`, before quality calculation and filtering. A
  long overlapping read can generate distant mismatches. The issue reports 778
  visible of 114,234 expanded rows at 136 bp. This remains to be reproduced.
  Padding will select more than the visible count. Initial MD parsing and memory
  for retained expanded rows remain costs.

## Proposed contract

Add `filterViewport` to
[the transform union](../../packages/core/src/spec/transform.d.ts). Keep the
existing analytical `window` transform unchanged. For Pfam try

```json
{
  "type": "filterViewport",
  "channel": "x",
  "chrom": "chrom",
  "start": "startpos",
  "end": "endpos",
  "maxSpan": { "expr": "19966 * width" }
}
```

- Default channel x, allow y. Require an index or locus resolution and numeric
  start field. Without end, select points in [lo, hi). With end, require
  nonempty half-open intervals and select start < hi and end > lo, including
  intervals enclosing the entire window. Preserve input order, logical repeats,
  facets, file provenance and fields. No sortedness assumption.
- Coordinates are absolute unless chrom is provided on a locus scale. Then add
  the same scoped chromosome offset to both zero-based positions. Follow Core's
  unknown-contig error and numeric precision conventions. Reject incompatible
  channels and invalid options at binding with spec locations.
- Optional maxSpan accepts a finite nonnegative number or an expression yielding
  one in domain units. Reject negative and nonfinite values. Zero disables
  output, including while width initializes to zero. A positive limit includes
  equality. Above the limit publish an empty selection. Pfam's
  [multiscale fade](../../packages/core/src/view/multiscale.js) starts at 13,400
  × 1.49 units per pixel. Use the actual track width so the first partially
  visible labels are present. An unavailable domain yields empty output. Without
  a layout-dependent limit, do not wait for layout. Test width from zero through
  fade entry and back to zero.
- Require an independently established navigation domain and zoom bounds. Start
  with the assembly default for locus or a fixed configured domain for either
  type. Reject inferred index domains, linked data fallbacks, viewport-derived
  navigation and `zoom.extent: "data"` on the driving resolution. Check merged
  settings when scale binding is complete.
  [Domain inputs](../../packages/core/src/scales/domainInputs.js) can read rows
  even with a configured domain. Suppressing subscriptions alone cannot prevent
  feedback. Other scales, aggregates, exports and downstream data readers see
  the subset. Keep full-data summaries upstream or on a sibling branch and use
  explicit domains where stability matters.

## Ownership and refresh policy

All paths below are relative to [Core source](../../packages/core/src/).

1. In `data/columnarOperators.js`, bind the resolved scale's `getDomainRef()`
   and maxSpan through the view parameter runtime. Use Core's internal half-open
   bounds, normalize direction and retain fractional precision. Register domain
   sensitivity in `data/columnarViewBinding.js` like axis label layout. Give
   each binding its own computed window and release it through existing view
   disposal. Avoid frame callbacks and independent scale listeners.
2. For a finite positive visible span S and ordered bounds [a,b), initially
   publish [a − S,b + S). Keep the original window object while both margins are
   at least S/4 and S stays between half and twice the span at creation.
   Otherwise recenter and store the new reference span. Leave padding unclamped
   to avoid repeated refreshes at genome edges. Use one stable empty value while
   inactive. Only this value or window reaches the graph. Upstream replacements
   still invalidate the operator at a fixed window. Test publication counts
   during small pans and gradual zoom. Constants are provisional and stay
   internal until traces justify tuning.
3. In `data/columnar/transforms/`, implement a pure selection over logical rows
   using bound field readers and physical indices. Begin with a linear scan per
   refresh. Share `bindChromosomeOffsets` with `linearizeGenomicCoordinate` and
   finish each selection with `finishFilter`. Keep source coverage metadata
   separate from the selection. Avoid building a second index until boundary
   profiles show the scan dominates. A start-only binary search misses long
   overlaps. A rendering x index acts too late to reduce geometry preparation.
4. Register the transform in `portableTransform` in `data/worker/region.js`.
   Reconstruct it in `tableRunner.js` with the same factory and the worker field
   locator. Send the derived window as a captured `\0filterViewportWindow`
   parameter. Bind assembly metadata separately as a stable signal like authored
   `linearizeGenomicCoordinate`. The existing `region.js` recipe can carry both
   slots. Keep this an authored member because placement treats generated
   origins as a separate tail. Resolve maxSpan on the host. Never send live
   scales. Preserve field dependencies under projection. Check `packTable.js`
   since small blocks and shared backings can transfer more than the selected
   rows. Verify retained graph revisions reuse expansion. As in
   `data/columnar/deferredWork.js`, allow intermediate progress for parameter
   changes, require convergence to the latest window and discard replies for
   replaced input.

[OpenLayers](https://openlayers.org/en/latest/apidoc/module-ol_layer_Vector-VectorLayer.html)
pads feature queries in pixels. Here proportional domain padding affords room to
pan at each zoom. A
[Vega-style filter](https://vega.github.io/vega/docs/transforms/filter/) tied
directly to the live domain would replay on each change.
`data/sources/lazy/intervalUrlSource.js` already reuses coverage but owns
fixed-size requests, cancellation and loading. Keep those responsibilities out
of the transform. Removal should touch only the operator, grammar, bindings,
worker registration and opt-in consumers. No renderer, loader, persistence, App
or one-shot analysis API changes are expected.

## Delivery and acceptance

1. **Local selection and navigation** —
   `feat(core): buffer eager rows around a scale domain`. Implement the grammar,
   binding and operator. Cover unsorted intervals, exact edges, repeated rows
   and chromosome boundaries in Vitest. Use a headless layered locus spec and a
   reversed index view with an explicit domain to check reuse, empty overview,
   replacement, reset, invalid domain rejection and disposal. Document placement
   and subset semantics, update schema and add a Core minor changeset. Existing
   specs require no migration.
2. **Worker execution** —
   `feat(core): buffer expanded intervals in dataflow workers`. Exercise the
   real recipe and packing path in `data/worker/tableWorker.test.js` with long
   reads and quality changes. Compare local and worker rows and lanes, verify no
   new expansion on a window-only change and correct replacement on BAM reload.
   Check rapid jumps, delayed replies and disposal. Document worker support and
   update the ONT example only if the comparison below supports it. Reuse the
   same release note.

Before shipping, run matched browser traces with and without the transform on
the same build, device, viewport and backend. Keep the private Pfam fixture
local. Exercise whole-genome startup, fade entry, dense and sparse locations,
sustained pans through several boundaries, rapid zoom and reset. For ONT start
at chr6 positions 32586552–32586688 and separate buffer crossings within a
loaded BAM window from new reads. Repeat after warmup.

Compare WebGL initial geometry time and WebGPU first visible packing time, peak
attribute bytes, worker payload bytes, retained memory and expansion counts.
Check temporary allocations in the quality formula because a sparse selection
can retain the original block length. Try `compactSparseBlock` only if those
allocations dominate. Report median and p95 frame time plus worst boundary
frames and request-to-display delay separately. Compare visible rows by source
fields and lanes against an unbuffered overlap oracle after settlement.
Generated identifiers may change when the subset changes. Check rectangle/text
alignment, lanes, ONT's shared y extent, picking and SVG output. Inspect fast
pans for transient gaps. Require lower peak geometry for Pfam and smaller
mismatch payloads before adopting each example. If refreshes cause visible
stalls or gaps, isolate scan, packing and worker latency before tuning margins
or adding an index. Record the evidence and remaining tradeoffs in the project
journal during prototyping.
