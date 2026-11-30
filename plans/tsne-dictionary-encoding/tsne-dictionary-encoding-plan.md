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
