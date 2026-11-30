# Dictionary encoding in the t-SNE brush example

[Issue #769](https://github.com/genome-spy/genome-spy/issues/769) identified
about 21 ms of nominal domain discovery and about 24 ms of WebGPU color ID
preparation for 1,500,131 points and 29 labels. The scratch Arrow replay reduced
those steps to a numeric scan and lookup. This plan tests whether the gains
carry through the normal browser entry point and whether they also help a
repeated interaction.

## Scope and ownership

- Derive a local benchmark spec from `private/website-examples/tSNE/tsne.json`.
  Use the
  [Penguins example](../../examples/docs/grammar/parameters/penguins.json) for
  selection scope across sibling views. Keep the scatter color domain inferred,
  put a two-axis brush on the scatter, and count selected points by `sample` in
  a sibling rect chart with a fixed sample axis. Use one shared source and a
  cleared brush with an empty summary at startup.
- Convert the existing Parquet fixture in memory to an Arrow IPC stream with the
  same coordinate values, row order, and independently assigned sample
  dictionaries in the three batches. Keep the large data file local. Record the
  conversion and the chosen data-space brushes so the measurements can be
  repeated. Include a small fixture in regression coverage.
- Core owns a dictionary column with immutable logical values and typed physical
  codes. Arrow adapters normalize storage and validity at ingress. Use the Arrow
  batch boundaries as column blocks under one physical file identity. Column
  helpers resolve values for expressions, tooltips, picking, public row reads,
  and generic transform paths. Filter selections and Project aliases can share
  the backing column. Gather preserves a dictionary when copying one lane.
  Operators that coalesce heterogeneous storage can use logical values
  initially. Audit direct lane readers, including MergeFacets, RegexFold, and
  ExpandBlock. Exercise the composed Arrow, filter, project, and logical-read
  path.
- Domain extraction remains a readout operation. Use first-seen codes to
  discover used labels in logical row order. Existing domain union and scale
  policy operate on labels. Selections can change first use, so a summary for
  physical row order applies only to an unselected block. Stable category IDs
  remain owned by the scale. Register previously unseen IDs on first logical
  use, including values outside an explicit domain. A dictionary can contain
  unused entries, duplicate labels, and a different code order. Core's WebGL and
  WebGPU adapters translate codes to those IDs and keep renderer inputs and
  resource ownership at the existing boundary.
- Specialize the one-field grouped count used by this benchmark. Index a group's
  slot by source code and resolve a label on first use of a code. Reconcile
  different dictionaries by label through the existing group table. Preserve
  group emission order and ordinary grouping behavior for mixed blocks, invalid
  fields, and other reducers.
- Bound fragmented sorted output. Collect and Stack gather logical values when a
  same-file reorder creates many short runs across compatible Arrow batches.
  Preserve file identity and field presence in the gather. Cross retains
  primitive run-width information when it repeats a dictionary lane.

The existing column storage and logical read paths described in the
[Core architecture](../../packages/core/docs/architecture/views-and-dataflow.md)
can own this layout without changes to the spec grammar, public read APIs, or
renderer packages. Apache Arrow's
[dictionary layout](https://arrow.apache.org/docs/format/Columnar.html#dictionary-encoded-layout)
permits duplicate dictionary entries and nulls. The decoder can also replace one
dictionary with another in a stream. Use its actual dictionary identity for each
batch. The opt-in dictionary reader in
[PyArrow](https://arrow.apache.org/docs/python/generated/pyarrow.parquet.ParquetFile.html)
provides a precedent for keeping the disk encoding in a columnar reader.

Keep native Parquet decode, automatic encoding, dictionary-aware expression
rewrites, and additional reducers outside this branch. To remove the feature,
revert dictionary ingress and the three consumers, then remove the layout from
the shared column helpers. Avoid introducing public format or tuning options for
measurement.

## Milestones and checks

1. Build the brush benchmark and record a baseline with the current Arrow
   decoder. Replay the same small, medium, and large rectangles and clear. Check
   the selected sample counts against a reference derived from the fixture.
   Exercise the normal browser embedding and selection input. Tentative commit
   `test(core): add t-SNE brush benchmark`.
2. Preserve Arrow string dictionaries through Core. Cover shared buffers,
   filtered and reordered selections, replacement dictionaries, unused and
   duplicate labels, null and ordinary missing-field semantics, and logical
   readback. Verify the ordinary Arrow path for non-dictionary columns and the
   ordered file contract through native URL loading. Tentative commit
   `feat(core): preserve Arrow dictionary columns`.
3. Add categorical domain reduction and GPU ID translation. Compare inferred and
   explicit domain behavior, retained colors across updates, and exact picked
   rows. The draw should use the existing scale and renderer APIs. Tentative
   commit `perf(core): prepare categorical scales from dictionary codes`.
4. Add dictionary-backed grouped count with the existing label-based path as a
   fallback. Cover selected rows across different dictionaries and a mixed
   ordinary block. Compare ordered label/count pairs with the baseline.
   Tentative commit `perf(core): count dictionary-backed categories by slot`.

Use the same IPC bytes, viewport, brush coordinates, backing renderer, and ready
conditions for the baseline, dictionary ingress and GPU preparation, and
dictionary count. Change only the two paths under test with benchmark module
overrides. Also compare a decoded-label diagnostic with the same batch
boundaries and numeric storage as the dictionary path. This isolates effects
from avoiding coordinate stitching and changing the block count. Verify each
fixed brush update publishes a new bar data revision and clear publishes an
empty summary. Record startup through the first completed GPU frame, nominal
domain and categorical series preparation, and peak memory with its measurement
method. Measure brush filter, count, and completion latency by selectivity.
Compare all 29 counts, exact row readback, order, and rendered output where
practical. Gather CPU profiles separately from timed runs and inspect the
browser hot paths before deciding whether V8-specific diagnostics would explain
a result. Sample JS heap and ArrayBuffer backing storage in separate runs from
latency trials. Verify actual pointer input in a smoke test and use
deterministic data-space brush updates for timing. Report medians, spread, and
any noisy or negative outcomes along with the fixture and runtime.

## Replay the benchmark

Use PyArrow to read each row group of the local `tsne.parquet` independently
with `read_dictionary=["sample"]`. Project `x`, `y`, and `sample`, and write one
record batch per group with `pa.ipc.new_stream`. The measured fixture had
501,405, 501,405, and 497,321 rows per batch, each with 29 dictionary levels.

Start the Core dev server with `npm -w @genome-spy/core run dev`. Use `PORT` and
`--server` if the default port is in use. Run from the repository root.

```sh
node packages/core/scripts/runTsneDictionaryBenchmark.mjs \
  --arrow private/website-examples/tSNE/tsne-dictionary.arrow \
  --output /tmp/tsne-dictionary-timings.json --runs 7
```

Pass `--example private/website-examples/tSNE/tsne-dictionary-brush.json` to
write a local specification next to the Arrow fixture. Run separate short
sessions with `--memory --arms baseline,count` and
`--profile --arms baseline,preserved,count`. The output includes raw samples,
and the profiling run writes Chrome CPU profiles next to the JSON report.

## Measured results

These timings used a uniform bar fill and the default count scale clamping.

Chrome 158.0.8127.37 on an Apple M5 used ANGLE Metal for WebGL and Metal 3 for
WebGPU. The viewport was 1200 by 800. Each renderer had one warm-up round and
seven measured rounds with counterbalanced control order. Every brush was
replayed five times in each page, with the first replay excluded from the brush
statistics. All controls agreed on the inferred label order and per-sample
counts. A Shift-drag smoke check also produced sample bars on both renderers.

### Startup

The columns below are medians in milliseconds. Startup runs from embedding
through the first GPU fence. The precision of individual stage timings is
limited by the Chrome page clock.

| Renderer | Input and count path                  | Startup | Arrow read | Nominal domain | GPU preparation |
| -------- | ------------------------------------- | ------: | ---------: | -------------: | --------------: |
| WebGPU   | Baseline                              |   521.9 |        6.2 |           21.5 |            25.5 |
| WebGPU   | Same batches, decoded labels          |   544.0 |        6.0 |           22.6 |            25.1 |
| WebGPU   | Preserved dictionaries                |   504.6 |        0.9 |            0.4 |             9.8 |
| WebGPU   | Preserved dictionaries and slot count |   500.1 |        0.9 |            0.3 |            10.6 |
| WebGL    | Baseline                              |   441.9 |        6.7 |           23.5 |            98.0 |
| WebGL    | Same batches, decoded labels          |   456.8 |        5.8 |           26.6 |            99.2 |
| WebGL    | Preserved dictionaries                |   408.9 |        0.8 |            0.4 |            80.9 |
| WebGL    | Preserved dictionaries and slot count |   408.0 |        0.9 |            0.4 |            81.6 |

GPU preparation is the point fill series on WebGPU and all point geometry
construction on WebGL. The baseline and slot-count startup interquartile ranges
were 505.2–525.2 ms and 497.5–503.8 ms on WebGPU, and 434.5–456.1 ms and
404.6–412.1 ms on WebGL. The decoded-batch control shows that record batch
splitting by itself can cost time elsewhere in startup.

### Brush updates

Numbers below compare the baseline with the slot-count path. The filter scans
the same numeric coordinates in both runs. The GPU fence includes the new bar
frame and depends on draw scheduling for the entire view.

| Renderer | Points selected | Filter CPU |  Count CPU | Through GPU fence |     Fence p95 |
| -------- | --------------: | ---------: | ---------: | ----------------: | ------------: |
| WebGPU   |          24,964 |  4.7 → 4.4 |  0.6 → 0.1 |       76.1 → 55.8 | 103.2 → 102.7 |
| WebGPU   |         339,306 |  8.3 → 8.0 |  8.3 → 1.5 |       83.6 → 66.4 | 101.5 → 101.0 |
| WebGPU   |       1,500,131 |  5.9 → 5.4 | 30.3 → 4.8 |       84.2 → 66.5 | 104.2 → 105.3 |
| WebGL    |          24,964 |  3.9 → 4.0 |  0.6 → 0.1 |        7.5 → 18.8 |   36.8 → 23.9 |
| WebGL    |         339,306 |  7.2 → 7.3 |  7.2 → 1.3 |       18.1 → 20.2 |   26.6 → 38.5 |
| WebGL    |       1,500,131 |  5.3 → 5.4 | 29.9 → 4.7 |       35.7 → 19.9 |   44.0 → 31.1 |

All values are milliseconds. With dictionaries held as storage and the ordinary
aggregate, the full brush took 33.5 ms on WebGPU and 35.4 ms on WebGL just to
group and count. The slot kernel delivers the aggregation gain. Small and medium
WebGL brush medians did not improve, and the WebGPU tail remained around 100 ms
in this run.

### Memory and profiles

CDP `Runtime.getHeapUsage` polled at 10 ms with an extra sample at startup
completion. The values below are medians of three sampled peaks of V8 used heap
plus backing storage. They cover JavaScript memory visible to this CDP target.
They exclude GPU allocations and can miss short-lived peaks.

| Renderer |  Startup, MiB | Brush replay, MiB |
| -------- | ------------: | ----------------: |
| WebGPU   | 137.2 → 123.8 |     161.2 → 168.1 |
| WebGL    |   92.7 → 99.4 |     125.4 → 140.3 |

The WebGPU startup profile moves out of the string domain and category indexer
loops into collection, coordinate preparation, and packing series. WebGL retains
a geometry construction hotspot. Across the profiled brush replay, sampled self
time in `aggregate.js` fell from 187 to 39 ms on WebGPU and from 194 to 40 ms on
WebGL. The generated coordinate filter remains a large share of JavaScript time
after the count optimization.

The independent Node 26.8.1 diagnostic used V8 14.6.202.34 and the entire
fixture with a single-key count. Both loops reached TurboFan. On-stack
replacement and type-feedback deoptimizations appeared during tiering. The
isolated warm medians were 21.9 ms for the baseline and 3.9 ms for the
dictionary slots. This control supports the browser phase result without
assigning the browser frame latency to a particular JIT tier.
