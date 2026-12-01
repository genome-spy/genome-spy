# Dictionary encoding in the t-SNE brush example

## Final disposition

The Arrow brush benchmark, native dictionary reader, categorical domain and GPU
paths, and grouped count were implemented and measured. The TSV experiment led
to the bounded source encoder. Its results support the current budget for the
measured workload. Additional delimited workload tuning was deferred.

The coordinate-scan/count fusion and ChromHMM coverage/lookup slot variants
remain historical experiments. The benchmark runners exercise the production
paths, with control arms for the measured comparisons. WebGPU redraw timing,
native Parquet dictionaries, and the proposed Epilogos grid are tracked in
[#789](https://github.com/genome-spy/genome-spy/issues/789),
[#788](https://github.com/genome-spy/genome-spy/issues/788), and
[#791](https://github.com/genome-spy/genome-spy/issues/791).

## Original plan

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
sessions with `--memory --runs 3` and
`--profile --arms baseline,preserved,count`. The output includes raw samples,
and the profiling run writes Chrome CPU profiles next to the JSON report.

## Measured results

Chrome 158.0.8127.37 on an Apple M5 used ANGLE Metal for WebGL and Metal 3 for
WebGPU. The 1200 by 800 chart shared the sample color scale across points and
bars and clamped the bars' y scale. Each renderer had one warm-up round and
seven measured rounds with counterbalanced control order. Each page replayed
three rectangles five times and excluded the first replay from timing. All four
controls agreed on the inferred label order, first-point picking-ID lookup,
per-sample counts, and empty selection. Shift-drag produced sample bars on both
renderers.

### Startup

The columns below are medians in milliseconds. Startup runs from embedding
through the first GPU fence.

| Renderer | Input and count path                  | Startup | Arrow read | Nominal domain | GPU preparation |
| -------- | ------------------------------------- | ------: | ---------: | -------------: | --------------: |
| WebGPU   | Baseline                              |   508.2 |        6.2 |           21.5 |            24.1 |
| WebGPU   | Same batches, decoded labels          |   533.6 |        5.9 |           22.6 |            24.3 |
| WebGPU   | Preserved dictionaries                |   505.9 |        0.9 |            0.3 |             9.2 |
| WebGPU   | Preserved dictionaries and slot count |   504.6 |        0.8 |            0.4 |             9.4 |
| WebGL    | Baseline                              |   414.8 |        6.3 |           21.2 |            87.9 |
| WebGL    | Same batches, decoded labels          |   430.3 |        5.8 |           22.9 |            88.5 |
| WebGL    | Preserved dictionaries                |   378.0 |        0.9 |            0.4 |            75.0 |
| WebGL    | Preserved dictionaries and slot count |   381.6 |        0.8 |            0.4 |            72.5 |

GPU preparation covers the point fill series on WebGPU and all point geometry
construction on WebGL. The same-batch decoded control also borrows numeric
lanes. Its slower startup suggests an independent cost to processing multiple
blocks in this chart.

### Brush updates

Numbers below compare the baseline with the slot-count path in milliseconds. The
GPU fence includes the new bar frame and draw scheduling for the entire view.

| Renderer | Points selected | Filter CPU |  Count CPU | Through GPU fence |     Fence p95 |
| -------- | --------------: | ---------: | ---------: | ----------------: | ------------: |
| WebGPU   |          24,964 |  4.4 → 4.9 |  0.6 → 0.1 |       67.8 → 51.2 |  94.3 → 105.9 |
| WebGPU   |         339,306 |  8.4 → 8.8 |  7.8 → 1.5 |       67.6 → 51.4 | 101.7 → 105.9 |
| WebGPU   |       1,500,131 |  6.1 → 6.0 | 30.8 → 5.4 |       68.0 → 54.9 |  101.8 → 91.7 |
| WebGL    |          24,964 |  3.7 → 3.8 |  0.5 → 0.1 |       13.7 → 18.2 |   28.2 → 23.8 |
| WebGL    |         339,306 |  6.9 → 7.2 |  6.5 → 1.2 |       17.8 → 17.6 |   25.5 → 20.7 |
| WebGL    |       1,500,131 |  5.0 → 5.1 | 26.8 → 4.2 |       32.3 → 18.4 |   35.9 → 24.6 |

For a full brush, the same-batch decoded count took 29.4 ms on WebGPU and 26.8
ms on WebGL. Preserved dictionaries with the ordinary aggregate took 33.5 ms and
31.2 ms. Small and medium WebGL brush medians were noisy. WebGPU p95 generally
stayed near 100 ms.

### Memory

CDP `Runtime.getHeapUsage` was polled every 10 ms, with an extra sample at
startup completion. The table shows medians of three sampled peaks of V8 used
heap plus backing storage. These measurements exclude GPU allocations and can
miss short-lived allocations.

| Renderer | Input and count path                  | Startup, MiB | Brush replay, MiB |
| -------- | ------------------------------------- | -----------: | ----------------: |
| WebGPU   | Baseline                              |        137.0 |             153.4 |
| WebGPU   | Same batches, decoded labels          |        155.1 |             163.6 |
| WebGPU   | Preserved dictionaries                |        123.8 |             157.0 |
| WebGPU   | Preserved dictionaries and slot count |        124.0 |             168.4 |
| WebGL    | Baseline                              |         92.9 |             120.5 |
| WebGL    | Same batches, decoded labels          |        116.0 |             163.5 |
| WebGL    | Preserved dictionaries                |        106.4 |             141.8 |
| WebGL    | Preserved dictionaries and slot count |        106.6 |             140.6 |

The point filter's published input and output were also inspected without saving
a reference to any buffers. In the baseline, the two stitched coordinate arrays
retain 11.45 MiB of backing storage. Both the same-batch decoded control and the
dictionary controls retain the 17.17 MiB Arrow payload through their coordinate
views. The decoded control also keeps 1,500,131 JavaScript array entries for
labels. The dictionary controls use the code bytes already in that payload.

Every partial brush retains 5.72 MiB of selection backing storage in every
control. The small brush uses about 98 KiB of indices, and the medium brush uses
1.29 MiB. A full brush publishes the input blocks, so its output retains zero
selection bytes even though the filter kernel allocates and fills a temporary
row-capacity index array. Full-range Arrow backing storage can explain 5.72 MiB
of the difference from the stitched baseline. The published selection size is
identical across controls, so it cannot explain differences between them. A
sampled replay peak can contain multiple retired buffers pending garbage
collection.

### Counting in the coordinate scan

A temporary Node 26.8.1 control counted per dictionary code while testing the
same closed rectangles on the same three Arrow blocks. It used the published
Core Filter and Aggregate as its separate-pass control. All ordered logical
sample/count pairs agreed. Each median below uses 31 trials after 21 warm-ups
with alternating order. The numbers cover the CPU scan and count, including
logical result iteration.

| Points selected | Filter and count, ms | Fused scan, ms |
| --------------: | -------------------: | -------------: |
|          24,964 |                 1.82 |           1.57 |
|         339,306 |                 5.04 |           3.97 |
|       1,500,131 |                 6.76 |           2.63 |

Fusion avoids the row-capacity index allocation and delivers its largest CPU
gain for a full brush. The prototype assumes sole consumption of a plain
rectangular filter by a single-key count over non-null dictionaries. Keep the
operators separate on this branch. A graph rewrite would need to preserve the
filter publication contract, and the browser results leave frame scheduling as a
larger source of latency variation.

### Profiles

Separate CPU profiles of the final chart show WebGPU startup moving out of the
string domain and category indexer loops into collection and GPU data
preparation. WebGL retains a geometry construction hotspot. Across the profiled
brush replay, sampled self time in `aggregate.js` fell from 186 to 43 ms on
WebGPU and from 180 to 35 ms on WebGL. The generated coordinate filter still
accounted for 104 ms and 79 ms of sampled self time, respectively, in the
slot-count traces.

The independent Node 26.8.1 diagnostic used V8 14.6.202.34 and the entire
fixture with a single-key count. Both loops reached TurboFan. On-stack
replacement and type-feedback deoptimizations appeared during tiering. The
isolated warm medians were 21.9 ms for the baseline and 3.9 ms for the
dictionary slots. This control supports the browser phase result without
assigning the browser frame latency to a particular JIT tier.

## ChromHMM coverage and lookup experiment

The mouse fetal ChromHMM overview summary collects rows by sample, merges
facets, then runs `categoricalCoverage`, `lookup`, the measure formula, Filter,
and Stack. The experiment followed the real BigBed data and transform
definitions from the Gata4 bookmark at `chr14:59529800–63529800`. The bookmark
selects 19 profiles across Forebrain, Heart, and Limb. Its groups contain 17,575
intervals and produce 25,405 summary rows. Grouping all 66 profiles together in
the same window uses 51,359 intervals and produces 43,197 summary rows.

The
[historical runner](https://github.com/genome-spy/genome-spy/blob/dd31f77c9886530380c52ee268ae051b991bc47d/packages/core/scripts/runChromHmmDictionaryBenchmark.mjs)
contains the slot experiments. Run the current production comparison from the
repository root with the generated outputs in the local recipe directory. The
first argument can point at another recipe directory.

```sh
node packages/core/scripts/runChromHmmDictionaryBenchmark.mjs
```

The benchmark builds the authored state-background table from the TSV and reuses
it within each case. In the original experiment, the unmodified merge copied
interleaved rows. The shared-column control published selections over the
original columns when sample facets referred to the same storage. That path now
runs in production, and the benchmark disables sharing for the copy control. The
encoded control bulk-encodes the source's 15 state labels into one
`DictionaryColumn` per window and shares it through MergeFacets. Ordinary
consumers still read labels from that column. The slot prototypes sweep codes in
categoricalCoverage, publish a logical category dictionary, and use a
code-to-side-row table in lookup. They assume one non-null vocabulary and one
side block.

The replay checks exact logical rows through MergeFacets and coverage, coverage
span boundaries, and the full S1 and Frequency stacks. Timings use three Node
26.8.1 processes, each with 31 samples and 12 warm-up trials. Regroup starts
with an existing faceted window. Load starts with already fetched and decoded
BigBed features. It times parsing, coordinate linearization, the detail state
label formula, Collect, and the summary through the S1 stack. The timing
excludes BigBed I/O and decompression, rebuilding the background table, App
scheduling, and drawing.

| Stage and control                      | Gata4 bookmark, ms | All profiles, ms |
| -------------------------------------- | -----------------: | ---------------: |
| Bulk encode full source window         |               0.36 |             0.37 |
| Coverage, shared ordinary labels       |               1.66 |             4.18 |
| Coverage, ordinary over dictionaries   |               1.67 |             4.18 |
| Coverage, slots                        |               2.52 |             3.85 |
| Lookup, ordinary labels                |               0.56 |             0.95 |
| Lookup, ordinary over dictionaries     |               0.56 |             0.96 |
| Lookup, slots                          |               0.34 |             0.61 |
| Regroup, current                       |               6.06 |            13.88 |
| Regroup, shared ordinary labels        |               5.47 |            11.86 |
| Regroup, shared dictionaries, ordinary |               5.49 |            11.86 |
| Regroup, shared dictionaries, slots    |               6.32 |            12.05 |
| Load, current                          |              15.22 |            22.55 |
| Load, shared ordinary labels           |              14.26 |            20.84 |
| Load, slots, encode before detail      |              15.44 |            20.94 |
| Load, slots, encode after detail       |              14.52 |            19.76 |

Each value is the median of the three process medians. The Gata4 regroup medians
ranged from 5.91 to 6.08 ms for the current path, 5.38 to 5.63 ms with shared
ordinary labels, and 5.14 to 6.35 ms with shared dictionaries and slots. For all
profiles the corresponding ranges were 13.42 to 13.88 ms, 11.65 to 12.05 ms, and
11.72 to 12.10 ms.

Shared columns accounted for the observed regroup gains. Slot lookup saved about
0.2–0.3 ms in isolation, while the slot sweep slowed the actual bookmark. In the
all-profile load, adding slots and encoding after detail on top of sharing saved
a further 1.08 ms. At the bookmark it added 0.26 ms. A separate CPU profile
sampled substantial time in the coverage sweep, interval queue, row
partitioning, Stack, and garbage collection across the replays.

### Production sharing in MergeFacets

For complete interleaved rows backed by the same file and physical column set,
MergeFacets now borrows the columns and publishes a combined selection. The
replay verified the original dictionary identity and exact logical results for
both S1 and Frequency. Three Node 26.8.1 processes ran 31 timed trials per arm
after warm-up. These figures are the medians of the process medians, in
milliseconds.

| Workload       | Merge with copying | Merge with sharing | Regroup with copying | Regroup with sharing |
| -------------- | -----------------: | -----------------: | -------------------: | -------------------: |
| Gata4 bookmark |               1.10 |               0.54 |                 5.82 |                 5.25 |
| All profiles   |               3.85 |               2.08 |                13.37 |                11.65 |

The production improvement shares ordinary and encoded columns alike. The
current comparison checks both through the production summary pipeline.

## Experiment with downstream hints for TSV storage

Test whether building a dictionary pays for itself when the source starts as
text. Use the same t-SNE locations, sample labels, and brush chart, with a TSV
generated from the Arrow fixture. Add a unique string ID per point. The reader
should leave that column ordinary even when a diagnostic nominates it.

Use benchmark-only module overrides at the view binding and URL reader. After
the active views bind, combine direct nominal or ordinal scale field hints and
eligible single-field count keys by resolved source. Follow inherited sources,
passing through Filter and direct Project aliases. A computed field or
unsupported transform ends its backward trace. The experiment covers direct and
inherited eager TSV sources in the benchmark. Snapshot hints by source instance
before its initial load. Verify separately that a late consumer can attach to
the same publication without reloading or recoding. The Core graph, public
specs, and reader registration stay outside the experiment. Removing the
benchmark overrides removes the prototype.

The TSV reader will make the decision on parsed values before it publishes the
block. Try a bounded dictionary only for nominated string columns and keep the
original lane if it exceeds the distinct or storage budget. Preserve parsed
values and first-use order. The existing dictionary-aware domain, renderer,
count, and logical read paths consume the result.

Compare ordinary TSV, encoded sample storage with the ordinary count, and
encoded sample storage with the slot count under identical fixture bytes, parse
directives, and brush setup. Validate the `sample` nomination from both
consumers by recording its provenance. Check mapped aliases, a computed-field
boundary, actual column representation, rejection of explicitly nominated unique
string IDs, logical row readback, domain order, and all brush counts. Separate
hint discovery, parsing, and encoding CPU time from total startup and brush
latency. Sample memory separately on WebGL and WebGPU, distinguishing retained
columns from startup peaks while parsed values and codes coexist. Use the result
to judge whether source hints justify a production implementation. Commit the
reviewed plan and the measured experiment separately on the dictionary branch.

### TSV replay

The harness writes a temporary 79,936,715-byte TSV with 1,500,131 points, 29
sample labels, and one distinct `point-<row>` string per row. The Core Vite
server serves it on the same origin as the chart. All arms use the same bytes
and explicitly parse `x` and `y` as numbers. The encoded arms build the sample
dictionary from the parsed lane. The prototype caps the vocabulary at the
smaller of 256 entries and one eighth of the row count, bounds the total
dictionary text by the row count in UTF-16 code units, and uses byte codes. The
first 512 codes fit in a staging buffer so immediately unique columns can reject
before allocating a full code lane. The budget is a benchmark setting.

```sh
node packages/core/scripts/runTsneDictionaryBenchmark.mjs --tsv \
  --arrow private/website-examples/tSNE/tsne-dictionary.arrow \
  --output /tmp/tsne-tsv-timings.json --runs 7
```

Use `--memory --runs 3` and `--profile --arms baseline,count --runs 1` in
separate sessions. The `rejected-id` arm explicitly nominates the unique string
column. It also shows a previously hidden view that reads one ID from the shared
source after startup and checks that attachment issues no new TSV request or
parse and preserves the point columns. The normal encoded arms recorded both
scale inference and grouped count as the source of the `sample` hint.

### TSV startup and brush timing

Chrome 158.0.8127.37 on Apple M5, seven measured rounds per arm and renderer
after one warm-up. Values are medians in milliseconds. Startup includes the
local TSV transfer and ends at the first GPU fence. GPU preparation is the point
fill series in WebGPU and point geometry in WebGL. The first replay of each of
the three rectangles is excluded from the brush statistics.

| Renderer | TSV path                | Startup | Parse | Hints | Encode | Nominal domain | GPU preparation |
| -------- | ----------------------- | ------: | ----: | ----: | -----: | -------------: | --------------: |
| WebGPU   | Ordinary                |   819.7 | 358.7 |     — |      — |           22.1 |            22.0 |
| WebGPU   | Encoded, ordinary count |   803.1 | 356.3 |   0.2 |   16.3 |            0.5 |             5.4 |
| WebGPU   | Encoded, slot count     |   794.6 | 351.9 |   0.1 |   16.5 |            0.5 |             4.9 |
| WebGL    | Ordinary                |   682.2 | 355.2 |     — |      — |           20.5 |            82.3 |
| WebGL    | Encoded, ordinary count |   672.4 | 358.1 |   0.2 |   16.4 |            0.3 |            60.6 |
| WebGL    | Encoded, slot count     |   653.8 | 352.5 |   0.1 |   16.3 |            0.3 |            61.6 |

For ordinary TSV versus encoded TSV with the slot count, the middle half of
startup samples spans 804.9–822.4 versus 792.9–826.1 ms on WebGPU, and
679.7–688.9 versus 652.9–662.0 ms on WebGL. The combined domain and GPU
preparation savings exceed the encoding cost in both renderers. Parsing remains
the largest measured startup phase.

| Renderer | Points selected | Count CPU, ms | Through GPU fence, ms | Fence p95, ms |
| -------- | --------------: | ------------: | --------------------: | ------------: |
| WebGPU   |          24,964 |     0.5 → 0.2 |           51.5 → 66.9 |  89.7 → 103.8 |
| WebGPU   |         339,306 |     7.3 → 1.3 |           51.5 → 67.9 |  94.9 → 105.6 |
| WebGPU   |       1,500,131 |    28.6 → 4.4 |           66.6 → 68.3 | 111.3 → 105.7 |
| WebGL    |          24,964 |     0.5 → 0.1 |           15.2 → 16.0 |   90.1 → 58.4 |
| WebGL    |         339,306 |     6.2 → 1.3 |           16.7 → 16.4 |   21.2 → 48.4 |
| WebGL    |       1,500,131 |    26.0 → 4.6 |           31.6 → 16.3 |   36.0 → 57.5 |

The controls agree on the per-sample counts, inferred domain order, picking-ID
lookup, and the cleared brush. The WebGPU fence shows no median improvement in
this replay and small and medium brushes were slower at the median. WebGL
improved the full-brush median with a worse p95. Encoding with the ordinary
count took 32.4 ms on WebGPU and 29.5 ms on WebGL for the full brush.

### TSV memory and profiles

CDP sampled startup and brush phase peaks at 10 ms intervals in three separate
runs. After each replay and clear, an explicit Chrome GC preceded the retained
measurement. The values below are median MiB of JavaScript used heap plus
backing storage. GPU allocations and unsampled transients are outside these
numbers.

| Renderer | TSV path                | Startup peak | Brush peak | After GC |
| -------- | ----------------------- | -----------: | ---------: | -------: |
| WebGPU   | Ordinary                |        279.0 |      323.4 |    225.2 |
| WebGPU   | Encoded, ordinary count |        264.5 |      335.8 |    219.3 |
| WebGPU   | Encoded, slot count     |        264.2 |      335.1 |    219.3 |
| WebGL    | Ordinary                |        359.8 |      369.2 |    197.7 |
| WebGL    | Encoded, ordinary count |        359.3 |      367.9 |    191.8 |
| WebGL    | Encoded, slot count     |        358.0 |      377.0 |    191.7 |

Published sources replace 1,500,131 array entries with 1.43 MiB of code backing
and 29 dictionary values. The ID lane retains its 1,500,131 entries. The partial
brushes in every case retain the same 5.72 MiB of selection backing. During
encoding the parsed string lane and new codes coexist, and brush peaks vary
despite about 6 MiB lower retained V8 memory after GC.

Chrome CPU profiles show DSV tokenization and numeric conversion dominating
parsing. The encoding function accounted for about 18 ms of sampled self time in
each renderer. Across the brush profiles, sampled self time in `aggregate.js`
fell from 170 to 37 ms on WebGPU and from 183 to 38 ms on WebGL. The generated
coordinate scan remains a large CPU cost.

The experiment supports selective encoding for large, repeatedly consumed
low-cardinality fields. A second representative delimited workload would help
tune a production budget across startup, peak memory, and interaction time.
Preserving dictionaries supplied by Arrow remains a separate source behavior.
