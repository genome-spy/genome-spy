# PR 2 · Prepare field domains with worker tables

[Tracker #900](https://github.com/genome-spy/genome-spy/issues/900) ·
[Merged PR #903](https://github.com/genome-spy/genome-spy/pull/903) ·
[Worker bundle boundary #904](https://github.com/genome-spy/genome-spy/pull/904)

## Outcome

[PR #905](https://github.com/genome-spy/genome-spy/pull/905) completes step 2 of
#900. Changed worker outputs carry requested numeric extrema and ordered labels
from small dictionaries. The host resolves scales using the summaries that
belong to the accepted table. Unplanned reads and ineligible fields still use
the host scanner.

The example, scale participation rules and local-only execution are unchanged.
Equivalent requests share one scan within a worker output. Each contributing
output still determines its own extent, including filtered overlays.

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

- [x] Reuse the readout's flat-field scan in the worker. Identify equivalent
      requests within an output by field path, resolved data type and effective
      finite-number policy. Return raw index extrema so the host expands the
      upper bound once. An empty contribution is a valid result.
- [x] [Placement](../../packages/core/src/data/worker/placement.js) precedes
      [encoder initialization](../../packages/core/src/data/flowInit.js). Record
      direct output handles at placement. Collect requests from bound domain
      inputs after encoding rewrites, before the first dispatch in
      [the binding](../../packages/core/src/data/columnarViewBinding.js). Freeze
      a deduplicated list per output in the initial recipe. Include all
      contributing channels even when one readout subscription covers several.
      Use actual directly exported relations. A local transform downstream of a
      worker also has `hasDeferredInput`, but its rows may differ.
- [x] Request flat fields only where the scale can use a data domain, including
      linked selection fallback and a data-driven zoom extent. Avoid fixed
      palettes and assembly defaults. Leave constants, expressions, viewport
      scans, nested fields, custom mark bindings and any later unplanned demand
      on the existing local path. Preserve the host-input filter shortcut and
      zero-step host dispatch.
- [x] In [tableRunner](../../packages/core/src/data/worker/tableRunner.js),
      compute only for changed ready exports after ID grants and final sorting.
      Use `outputIndices[i]` to pass the requested fields to the
      [table packer](../../packages/core/src/data/worker/packTable.js), which
      scans them independently on the packed table. Send plain values with that
      table. No work for inactive, unchanged or pending outputs. A failed
      optional field scan must preserve the existing host diagnostic when read,
      without failing an unrelated output or a hidden consumer.
- [x] Associate contributions with the exact returned table in
      [tableClient](../../packages/core/src/data/worker/tableClient.js). A weak
      key on the returned table, preserved as
      [snapshot.facets](../../packages/core/src/data/columnar/collector.js),
      lets [DeferredWork](../../packages/core/src/data/columnar/deferredWork.js)
      select the visible data and its summaries together. Verify this with
      structured cloning. Never write directly to a live readout on message
      arrival. Keep reply metadata outside graph operators and snapshots.
- [x] Extend
      [readout tests](../../packages/core/src/data/columnarReadout.test.js) to
      check worker and host results against expected values for selections over
      shared columns, empty input, nonfinite values, inherited secondary types
      and missing-field diagnostics.
- [x] Compare worker and local results through a shared scale spanning two
      outputs and a local sibling. Hold a reply, supersede the input, change one
      branch and activate a late reader. Check provisional snapshots, unchanged
      outputs, failure recovery and disposal. Confirm zero host row scans for
      requested fields on accepted publications, including the first one.

Commit `98b54616a` added 77 net non-comment Core production lines.

### 3. Cover categorical scales and verify the cost

- [x] Preserve first use in final logical order across facets, files, repeated
      selections and dictionaries with different codes. Return labels. The host
      still assigns category indices and merges worker and local branches.
      Compare filtered and empty publications and a second faceted example.
- [x] Measure a low-cardinality field and a high-cardinality field. If sending
      labels duplicates a large column, keep that case local. Start with
      dictionaries of at most 256 levels, also bounding the union across blocks.
      Skip the whole field if any nonempty block is ineligible. Record any
      deferred cases explicitly against #900.
- [x] Repeat the zoom, pan back and change minimum base quality. Compare matched
      windows and output slots for host scan time, worker time, estimated
      summary bytes, sampled JS heap and time to the detail frame. Confirm
      unchanged outputs send no summaries. Check shared scales and picking on
      WebGPU, Canvas and WebGL, plus SVG export. Stop if reduced host work comes
      at a material latency or memory cost. Report net non-comment Core lines by
      stage.
- [x] Run focused Vitest, Core type checks, lint, `npm run check:dataflow` and
      `npm -w @genome-spy/core run verify:bundle:minimal`. Update the dataflow
      guide and assess the existing worker changeset. No migration expected.

The categorical stage added 10 more net production lines, bringing the
pre-review total to 87.

### Implementation review

- [x] Release detached readouts while siblings continue running. A Node GC probe
      showed that the completion callback retained the temporary map through its
      closure. Using weak keys let a removed readout be collected while the
      worker callback remained active.
- [x] Collect requests while binding subscriptions. Check distinct secondary
      fields and shared fields, repeated and empty selections, nonfinite values
      and missing-field diagnostics against concrete expectations.
- [x] Use the common domain constructor for prepared values. Leave an index that
      coerces to NaN on the host because reducing the pair again would lose its
      extrema.
- [x] Repeat the WebGPU zoom and quality change. Summaries, output states, row
      counts and sampled picking IDs matched the pre-review run.

Trimming removed 17 net production lines. The final change adds 70 against
`5905c6a7e` in `packages/core/src` (JavaScript, excluding tests, comments and
blank lines).

### Bundle comparison

The production Core ES builds at `5905c6a7e` and `4475a6485` used the same
dependencies. The table counts static imports once per entry and shows the extra
host code loaded when worker placement starts. Gzip sizes sum the individually
compressed JavaScript files.

| Code                                             | Net new source lines | Minified bytes added | Gzip bytes added |
| ------------------------------------------------ | -------------------: | -------------------: | ---------------: |
| Initial main bundle, including the shared reader |                   26 |                  892 |              795 |
| Lazy worker setup on the host                    |                   29 |                  435 |              168 |
| Worker bundle                                    |                   15 |                2,387 |              819 |

The source column counts each change once. The worker bundle also includes the
shared scanner and existing domain and dictionary helpers. Its byte counts
include that code. The helpers do not pull Vega scales into the worker.

## Verification results

On 128,132 strings, adding four dictionary labels to a packed table increased
Node's V8 serialization by 87 bytes. Adding every distinct string would have
added 1,298,409 bytes to a 1,298,415-byte table. For #900, ordinary categorical
columns, oversized dictionaries and unions above 256 labels remain local. A
two-file example confirmed that filtering can change the first facet, and that
both the worker labels and the shared scale follow that change.

Repeat the Chrome WebGPU zoom procedure above, then raise minimum base quality
from 0 to 15. Compare the same build with field requests omitted from the first
worker message and with requests enabled. Both runs had identical row counts and
output states in every message and identical sampled picking IDs. All 336
flat-field reads on worker-backed marks hit summaries, including the first load.
The quality change kept nine unchanged outputs and sent summaries on three
changed tables. No unchanged output sent a summary.

| Time across three zooms                | Intermediate | Replacement |
| -------------------------------------- | -----------: | ----------: |
| Host field reads, requests omitted     |   7.6–8.7 ms |  1.4–1.8 ms |
| Host field reads, requests enabled     |       0.1 ms |    0–0.1 ms |
| Worker scans, requests enabled         |   3.6–4.5 ms |  1.1–1.3 ms |
| First message access, requests enabled | 38.6–39.6 ms |  7.2–7.3 ms |
| Summary lists, JSON size estimate      |    403 bytes |   889 bytes |

Warm zooms reached the detail frame in 1,013–1,047 ms without requests and
1,027–1,029 ms with requests. First zooms took 2,223 and 1,868 ms respectively,
including network time. The highest JS heap samples on message arrival were 301
and 300 MB. These samples exclude GPU memory and cannot establish total peak
memory. Summary sizes exclude the structured clone envelope. Message decoding
remains the largest measured cost on the main thread.

WebGPU, WebGL and Canvas passed the pileup smoke check, with 27 overview and 33
detail ID lookups per zoom. SVG exports contained 288 vector shapes before the
quality change and 181 afterwards. A temporary variant of the facet test used a
worker-computed index domain for rendering, picking, replacement and SVG on all
three renderers. All probes were removed.

The Core, App and dataflow suites passed (5,689 tests), as did the five standard
facet browser tests, workspace TypeScript, lint, dataflow dependency checks,
minimal bundle verification and changeset checks. The existing worker changeset
covers the change in the planned minor release. No migration is required.

## Following worker milestones in #900

1. **PR 3** separates x-index construction from lookup. Validate facet order,
   offsets, long reads and half-open bounds. Reprofile before GPU integration.
2. **PRs 4–5** can proceed independently. Expose device-independent packing in
   the renderer and prove Core's serializable channel extraction locally. **PR
   6** combines these with prepared domains and indexes for WebGPU.
3. **PR 7** can start now. Pin displayed revisions for hover and SVG readback.
   **PR 8** can then omit whole tables for outputs whose consumers are covered.
   Keep synchronous consumers on real tables.
