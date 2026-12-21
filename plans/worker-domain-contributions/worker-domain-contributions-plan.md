# PR 2 · Prepare field domains with worker tables

[Tracker #900](https://github.com/genome-spy/genome-spy/issues/900) ·
[Merged PR #903](https://github.com/genome-spy/genome-spy/pull/903) ·
[Worker bundle boundary #904](https://github.com/genome-spy/genome-spy/pull/904)

## Recommendation

Have the worker return requested field domains alongside each changed output.
Prototype numeric extrema on the existing pileup before implementing the full
path. Include ordered categorical values once a second example verifies their
order and transfer size.

Keep the example, scale participation rules and local-only execution unchanged.
Deduplicate equivalent requests within a worker output. Each contributing output
still determines its own extent, including filtered overlays.

The host still needs tables for synchronous access, Canvas, WebGL, WebGPU and
SVG. This step reduces domain scans. It leaves large-message decoding, x
indexes, GPU buffers, picking readback and table omission to separate work.

## Evidence from the merged code

At `5905c6a7e`, run the
[NA12878 example](../../examples/core/lazy-data/na12878-ont-pileup.json) in
Chrome with WebGPU at 1600 × 950. Follow the
[reproduction in #900](https://github.com/genome-spy/genome-spy/issues/900) from
the aligned 100 kb overview to chr6:36,580,307–36,580,356. Return to the
overview and repeat twice. Keep the 128,132-row intermediate backbone separate
from the 24,112-row replacement.

I timed the first read of each worker message and calls to
`ColumnarReadout.getDomain` on worker-backed marks in one headless session. The
times below cover three zooms. Logical row visits sum the input sizes of
nonconstant field reads, counting repeats.

| Work                 | Intermediate | Replacement |
| -------------------- | -----------: | ----------: |
| First message access | 37.5–39.1 ms |  7.3–8.4 ms |
| Field domain reads   |       7.7 ms |  1.6–1.7 ms |
| Logical row visits   |    1,291,721 |     261,533 |

The intermediate update had 14 `_lane` reads across marks, costing 5.4–5.5 ms.
All observed fields were numeric or index. Use these reads to measure how much
work moves off the host and how much time that adds to the worker. The
measurements below isolate the cost of one output.

## Ownership and constraints

- [Domain inputs](../../packages/core/src/scales/domainInputs.js) already select
  resolution members and bind eligible accessors. Use the same decisions for
  demand. [The planner](../../packages/core/src/scales/domainPlanner.js) keeps
  its scale-aware key and unions contributions in member order. The host owns
  configured domains, selection links, extent policy, viewport logic, scale
  state and navigation. See
  [scale domain ownership](../../packages/core/docs/architecture/views-and-dataflow.md#scale-domain-ownership).
- Keep a shared field reader beside
  [ColumnarReadout](../../packages/core/src/data/columnarReadout.js) under
  `src/data/`. Reuse block readers, `usedDictionaryValues` and
  [domainArray.js](../../packages/core/src/utils/domainArray.js). The columnar
  engine cannot import general Core utilities. The worker must stay free of
  scale managers, Vega scales, views and renderer imports.
- As in
  [VegaFusion’s communication plan](https://vegafusion.io/about/how_it_works.html),
  specify which results cross the boundary. Reuse GenomeSpy's existing fixed
  output slots, revision checks and table replies. No second request, shared
  memory, new worker, public API, grammar or persistence change.

## Incremental delivery

### 1. Prototype one worker output

- [x] In a temporary probe, request `_lane` extrema for the `read-backbone`
      output. Compute them over the worker's final logical rows. Return the
      contribution in the same reply as the table, including the first load.
- [x] Compare the result against the existing host scan for both y and y2. Then
      consume it in place of those scans. Measure worker time, host time, bytes
      and time to the first correct detail frame against the merged baseline.
      Verify an unchanged output reuses its accepted contribution.
- [x] Record the results before generalizing. Discard probe instrumentation and
      any example-specific field or mark checks.

The temporary Chrome probe matched the host for all 12 y and y2 reads, including
the first load and a minimum base quality change from 0 to 15. Nine unchanged
slots kept their accepted tables, including the backbone. The intermediate and
final raw contributions were `[0,50]` and `[0,38]` (six JSON bytes each,
excluding transport metadata).

In three zooms, preparing the intermediate pair took 0.7–0.9 ms in the worker.
Total host field read time fell from 7.8–12.2 ms to 6.2–6.5 ms. The two warm
zooms took 1,042–1,044 ms at baseline and 1,041 ms with the probe, measured to
two animation callbacks after the final table became visible. The first zoom
took 1,870 and 1,886 ms respectively. These timings include I/O and animation.
They support moving the work but don't show faster loading.

### 2. Supply numeric contributions from the worker

- [ ] Reuse the readout's flat-field scan in the worker. Identify equivalent
      requests within an output by field path, resolved data type and effective
      finite-number policy. Return raw index extrema so the host expands the
      upper bound once. An empty contribution is a valid result.
- [ ] [Placement](../../packages/core/src/data/worker/placement.js) precedes
      [encoder initialization](../../packages/core/src/data/flowInit.js). Record
      direct output handles at placement. Collect requests from bound domain
      inputs after encoding rewrites, before the first dispatch in
      [the binding](../../packages/core/src/data/columnarViewBinding.js). Freeze
      a deduplicated list per output in the initial recipe. Include all
      contributing channels even when one readout subscription covers several.
      Use actual directly exported relations. A local transform downstream of a
      worker also has `hasDeferredInput`, but its rows may differ.
- [ ] Request flat fields only where the scale can use a data domain, including
      linked selection fallback and a data-driven zoom extent. Avoid fixed
      palettes and assembly defaults. Leave constants, expressions, viewport
      scans, nested fields, custom mark bindings and any later unplanned demand
      on the existing local path. Preserve the host-input filter shortcut and
      zero-step host dispatch.
- [ ] In [tableRunner](../../packages/core/src/data/worker/tableRunner.js),
      compute only for changed ready exports after ID grants and final sorting.
      Scan each field independently on the packed table. Use `outputIndices[i]`
      to select the request for a reply. Send plain values with that table. No
      work for inactive, unchanged or pending outputs. A failed optional field
      scan must preserve the existing host diagnostic when read, without failing
      an unrelated output or a hidden consumer.
- [ ] Associate contributions with the exact returned table in
      [tableClient](../../packages/core/src/data/worker/tableClient.js). A weak
      key on the returned table, preserved as
      [snapshot.facets](../../packages/core/src/data/columnar/collector.js),
      lets [DeferredWork](../../packages/core/src/data/columnar/deferredWork.js)
      select the visible data and its summaries together. Verify this with
      structured cloning. Never write directly to a live readout on message
      arrival. Keep reply metadata outside graph operators and snapshots.
- [ ] Extend
      [readout tests](../../packages/core/src/data/columnarReadout.test.js) to
      compare worker and host results for changed selections over shared
      columns, empty input, nonfinite values, inherited secondary types and
      missing-field diagnostics.
- [ ] Compare worker and local results through a shared scale spanning two
      outputs and a local sibling. Hold a reply, supersede the input, change one
      branch and activate a late reader. Check provisional snapshots, unchanged
      outputs, failure recovery and disposal. Confirm zero host row scans for
      requested fields on accepted publications, including the first one.

Tentative commit `perf(core): return numeric field domains with worker tables`.

### 3. Cover categorical scales and verify the cost

- [ ] Preserve first use in final logical order across facets, files, repeated
      selections and dictionaries with different codes. Return labels. The host
      still assigns category indices and merges worker and local branches.
      Compare filtered and empty publications and a second faceted example.
- [ ] Measure a low-cardinality field and a high-cardinality field. If sending
      labels duplicates a large column, keep that case local. Start with
      dictionaries of at most 256 levels, also bounding the union across blocks.
      Skip the whole field if any nonempty block is ineligible. Record any
      deferred cases explicitly against #900.
- [ ] Repeat the zoom, pan back and change minimum base quality. Compare matched
      windows and output slots for host scan time, worker time, message bytes,
      peak memory and time to the first correct detail frame. Confirm unchanged
      outputs send no summaries. Check shared scales and picking on WebGPU,
      Canvas and WebGL, plus SVG export. Stop if reduced host work comes at a
      material latency or memory cost. Report net non-comment Core lines by
      stage.
- [ ] Run focused Vitest, Core type checks, lint, `npm run check:dataflow` and
      `npm -w @genome-spy/core run verify:bundle:minimal`. Update the dataflow
      guide and assess the existing worker changeset. No migration expected.

Tentative commit
`perf(core): preserve category order in worker domain summaries`.

## Following worker milestones in #900

1. **PR 3** separates x-index construction from lookup. Validate facet order,
   offsets, long reads and half-open bounds. Reprofile before GPU integration.
2. **PRs 4–5** can proceed independently. Expose device-independent packing in
   the renderer and prove Core's serializable channel extraction locally. **PR
   6** combines these with prepared domains and indexes for WebGPU.
3. **PR 7** can start now. Pin displayed revisions for hover and SVG readback.
   **PR 8** can then omit whole tables for outputs whose consumers are covered.
   Keep synchronous consumers on real tables.
