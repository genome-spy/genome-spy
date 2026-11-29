# Compatibility and verification

## Reference behavior

Use the row engine at `d9c18e8fa` as the reference for the isolated phase. Pin
transform names and supported options from its grammar and App registrations.
Review subsequent Core changes when preparing the cutover. The public grammar,
documented embedding behavior, and requirements of supported examples and
callers define the compatibility target.
[Transform grammar](../../packages/core/src/spec/transform.d.ts)
[App transform registry](../../packages/app/src/app.js#L66)

Compare values and field presence, meaningful order, facet membership and
grouping, and identity where selection, picking, or lookup consumes it. Check
ready-empty results, parameter and side-input updates, and publication after
failure or recovery. For random behavior, check documented properties and
reproducibility guarantees. Those properties can be preserved with a simpler
sampling algorithm.

Classify a mismatch before implementing compatibility work. Use the documented
rule or a small supported example that shows its effect on a consumer. Close
incidental differences with a brief rationale. Examples include exact ordering
between internal callbacks, which of several invalid inputs errors first, and
behavior of getters, setters, or proxies on unsupported input objects. Keep
failure paths that change which successful publications are readable in scope
when a consumer relies on them.

## Transform inventory

Each entry below starts pending on the restart branch. Mark it covered when it
runs in the common columnar graph and its supported behavior is exercised. Keep
a focused case for distinct semantics and reuse composed cases across operators.
Add an explicit scope decision if an entry or mode is deferred.

| Area                                         | Entries                                                                                                                                                                      | Representative contracts                                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| First slice                                  | `filter`, `formula`, `project`, `aggregate`                                                                                                                                  | Bound expressions, replay, projected fields, reducers, grouped order, and fan-out                                                        |
| Graph, grouping, and identity                | `branch`, `publish`, `values`, `collect`, `identifier`, `sample`, `mergeFacets`                                                                                              | Derived and parameter output, file and facet identity, sorted output, observable row identity, sampling properties, and regroup          |
| Relational, grouped, and interval operations | `lookup`, `coordinateLookup`, `cross`, `window`, `joinaggregate`, `stack`, `coverage`, `categoricalCoverage`, `pileup`, `setIntersection`                                    | Side revisions and coverage, same-file lookup, ties and window frames, stack offsets, weighted and categorical half-open interval sweeps |
| Shaping and genomics                         | `flatten`, `flattenDelimited`, `flattenSequence`, `flattenCompressedExons`, `flattenCigar`, `alignmentMismatches`, `regexExtract`, `regexFold`, `linearizeGenomicCoordinate` | Parent order, nested and missing values, row expansion, CIGAR and exon coordinates, offsets and coordinate range                         |
| Layout and display preparation               | `dendrogram`, `displace1d`, `displace2d`, `axisLabelLayout`, `filterScoredLabels`, `measureText`, `packLegendLabels`, `truncateText`                                         | Text metrics and viewport inputs, deterministic layout, label ordering, and published auxiliary output                                   |

Use hand-checked fixtures for small edge cases. Use the row engine for paired
output comparisons on seeded data. Exercise graph-level behavior through the
same registry and publication API used by the benchmark. Keep equivalence
comparisons aligned to the rule above when a row result contains an incidental
artifact.

Include a focused case where a named table from `publish` and a parameter from
`values` feed reactive consumers. Check accepted revisions, suppression of
unchanged parameter values, and preservation of the last published value on
failure. Test Filter selection field mappings and empty-selection behavior. Use
a controllable clock for debounce, including replacement data that uses current
parameters and satisfies a pending replay. Use a deterministic host scale
mapping to check that a scoped reactive scale helper updates when placement
changes while the domain stays the same. These later fixtures use the ordinary
publication and replay paths.
[Transform types](../../packages/core/src/spec/transform.d.ts#L109)
[Reactive publication](../../packages/core/docs/architecture/reactivity.md#L60)
[Expression scale helpers](../../docs/grammar/expressions.md#scale-functions)

### Nested cases

Compare ordinary nested cells and packed lists of structs through
`Flatten → Project` with the same logical values. Include empty lists, a shorter
parallel list, child index output, and a parent selection that changes logical
order. Verify that a sibling can still read the unexpanded snapshot and that an
explicit row read preserves required nested values and missingness. Use a
GFF3-shaped fixture with a shared child to check both root and named flattening,
attribute paths, and repeated logical occurrences. Keep real GFF3 loading and
rendering in the Core cutover checks.
[Nested data design](engine-design.md#nested-data)

## Isolated acceptance

- [x] The engine runs in Node without Core or App runtime classes. A graph dump
      or the executable graph is enough to identify nodes, dependencies, and
      collector outputs.
- [x] Every in-scope transform or graph operation runs through one columnar
      graph and has a passing representative check. Ingress is the normal place
      to pack rows and output snapshots are the explicit place to read them.
- [x] Composed tests cover input replacement, file and facet boundaries,
      fan-out, parameter replay, side-input replacement, successful empty
      publication, shared and independent failures, and recovery. Observers see
      settled publications.
- [x] The benchmark harness records paired measurements for the workloads below.
      Record the machine, Node version, fixture seed and size, and both engine
      revisions. An unexplained semantic mismatch blocks acceptance. Performance
      measurements establish the baseline for integration.

The isolated checks exercise the transform factories with synthetic host values
for fonts, scale mappings, assembly offsets, and App group membership. The
placement operators compute target layout. Core's actual request scheduling,
font lifecycle, and interpolation of displayed positions belong to the Core
probe. The debounce case checks accepted publications under a controlled clock.
The isolated transform snapshots were verified against the synthetic row
baseline at `d9c18e8fa`. Checkout-local CI can run them without a second engine.

### Synthetic benchmarks

Run the paired workloads from the restart checkout. Use a separate checkout at
`d9c18e8fa` with dependencies available as the synthetic row reference.

```sh
npm run benchmark:isolated -w @genome-spy/dataflow-bench -- \
  --row-worktree /path/to/synthetic-row-checkout
```

Use `--scale 8` to increase signal and parent rows and the number of coverage
samples. `--input typed` prepares dense finite numeric fields as Float64 columns
outside the execution timer. Ingress always measures packing the original
records. Point the CPU profiler at one workload and one arm to reduce samples
from the other engine. Each run still compares output from both engines before
timing.

```sh
npm run benchmark:isolated -w @genome-spy/dataflow-bench -- \
  --row-worktree /path/to/synthetic-row-checkout --scale 8 --repeats 21
node --cpu-prof --cpu-prof-dir=/tmp packages/dataflow-bench/src/isolatedBenchmark.js \
  --row-worktree /path/to/synthetic-row-checkout \
  --workload groupedCoverage --scale 8 --arm column --repeats 43
```

| Pipeline                                              | Vary                                                         | Replay to measure                    |
| ----------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------ |
| Filter, Formula, Project, and grouped Aggregate       | Row count, filter selectivity, group count and skew          | Threshold and formula parameter      |
| Facet merge, categorical coverage, scoring, and Stack | Sample and group counts, interval overlap, state cardinality | Regroup and window-sized replacement |
| Nested Flatten or CIGAR expansion and collection      | Records per batch, expansion per record, facet size          | Source replacement                   |

Separate prepared-input execution, warm replay, and ingress packing. Use the
same logical inputs and verify output outside timed runs. Prepare raw rows and
typed blocks outside the execution timer. On both arms, time from submitting
those inputs to the graph through settled collectors, including source delivery
or buffering. A helper that feeds a source during setup changes this boundary.
Measure warm replay on previously settled graphs and time row packing separately
for a supported record-array input. Warm up both arms and alternate run order.
Report medians and variability. Profile a representative case when time moves
between stages or allocation patterns change. Keep benchmark commands and
fixtures repeatable from both revisions. The pinned row harness can run from a
separate worktree once Core is switched. The isolated phase has a correctness
gate and a measurement requirement. The end-to-end speed gate applies at
cutover.

### Pre-Core performance verification

Use `fc8e73d31` as the columnar baseline for this pass and `d9c18e8fa` as the
row reference. Run default and wide cases of the existing pipelines with
equivalent measurement boundaries. Exercise ordinary and typed inputs where the
fixture supports both. Keep selection order and block fragmentation
representative of actual operator outputs. Profile CPU and allocation separately
from the paired timing runs. When changing storage or reuse, compare heap and
array-buffer usage with equivalent inputs and outputs retained.

Add tests through Vitest before changing a path whose contract is thinly
covered. Start with Window frame membership with and without `ignorePeers`, and
categorical coverage across files and chromosome boundaries. Reuse the row
reference fixtures for distinct behaviors. For changes to shared reads and
selection handling, cover sparse fields, present `undefined`, logical row order,
and provenance as applicable. Test reuse across replacement while holding an
older snapshot when storage or revision ownership changes.

Measure Collect sort elision and Stack contiguous grouping separately on the
same prepared facet data. Compare ordered output and file provenance before
timing. Include key and direction mismatches, Collect regrouping, groups across
blocks, and ordering invalidated by a key write or replacement. Exercise the
ordinary graph with the producer's guarantees and check the paired row output.
Measure allocations as well as time when the change removes temporary rows or
grouping state.

Compare producer presence certification and logical group ends with the existing
columnar paths separately. Time group-end construction in composed graphs. Check
Stack and the shared Window and JoinAggregate operator, including temporary
within-group sorts, a change to a grouping key, a filter that changes row
positions, and logical groups spanning physical blocks.

When paired timing and CPU or allocation profiles leave the cause unclear,
inspect the relevant V8 optimization and deoptimization traces. Inspect
optimized IR only when it can answer a specific question, such as whether a type
check survives. Run traces separately from timings and record the Node and V8
versions, function, and observed behavior in the journal.

Finish the pass when the following evidence is available for review.

- Focused and composed correctness checks pass through the ordinary graph.
- Retained changes show a repeatable benefit in a profiled operation and its
  composed workload. Check neighboring workloads and account for material
  regressions outside run-to-run variation.
- The journal records results, unsuccessful trials, remaining gaps against the
  row engine, and costs that require real Core callers to measure. The Core
  review can then focus on those boundaries.

### ASCAT gamma adjustment

Use S96 and S100 from the simulated ASCAT recipe to exercise the checked-in
sunrise score grid. Build its two Cross operations and segment-side Filter,
Formula, and Project through the existing operators, together with the candidate
formulas and grouped Aggregate. Compare every candidate and its published score
and bounds with the pinned row executor at both gamma values. Record the first
minimizing candidate in grid order.

Time prepared execution from decoded inputs and then toggle only gamma on an
already settled graph. Retain the candidate grid and raw segment input on
replay. Record decode and column packing separately. The current row and
columnar arms both compute the ratio once per segment before Cross. Keep timed
dataflow settlement separate from output readback, browser debounce, and
renderer work.

Compare each candidate against the current ordinary graph before changing the
next operator. Check a second graph with selected rows, duplicate aggregate
keys, a changed foreign revision, and an empty side. Retain the order of
physical file runs and candidate rows. For incremental reducers, exercise mixed
reductions over the same input field and coercion and cancellation in the
original visit order. For compact views, check the ordinary field, projection,
gather, and snapshot paths and include a composition where a consumer performs
another write. Check a neighboring non-Cross workload for reader regressions.

For close timings, first compare two identical arms. Use fresh processes and the
ordinary module paths when loading two engine copies biases the result. Time
phase measurements separately from instrumented V8 profiles. At the end of an
odd-length replay loop, compare outputs at the last gamma used. Record rejected
controls separately in the journal.

## Core cutover

Begin once isolated acceptance, the pre-Core performance review, and the
first-slice user review are complete.

Use the completed [test-scoped Core probe](journal.md#test-scoped-core-probe) as
the starting fixture. Verify the readout refactor on the ordinary row route.
Compare scale domains, facet membership including empty child ranges, prepared
geometry including an expression encoding, picks, and bounded detached data
reads. Check GFF3 draw preparation time and allocations before and after the
refactor. Record the verified row commit as the end-to-end comparison baseline.

Insert a visible or initially hidden view that inherits an existing source and
upstream transform. Verify first-show activation, replay in both views without a
fetch, and continued replay after removal. Hold a new font or source load open,
update an existing view while the new branch waits, and verify that a failed
insertion rolls back. Pick the newly inserted mark through WebGL and verify the
original frame after removing it.
[Live insertion results](journal.md#live-columnar-subtree-insertion)

Carry forward the hidden producer case where a visible scale depends on a
`values` output. Verify that the hidden producer stays active across replacement
and an unrelated hidden sibling stays deferred.
[View mutation tests](../../packages/core/src/view/viewMutationApi.acid.test.js)
[Hidden producer test](../../packages/core/src/data/flowOutput.push.test.js)

For deferred replay, reuse the clocked host-parameter cases and add a `values`
producer with immediate and differently debounced consumers. After a value-only
change, verify that the immediate consumer runs and each delayed consumer runs
at its own deadline. Repeat with a fresh derived input before either deadline.
Both delayed consumers must use the latest value and publish no extra result
when their timers expire. Cover a value change in the same pass as a fresh
input, and verify that unchanged or failed `values` production keeps the
accepted value and leaves the timer unchanged. Include disposal while a replay
is pending.
[Row replay tests](../../packages/core/src/data/reactiveReplay.test.js)

### Core failure and recovery

Use the [PoC's two-CSV case](poc-reference.md#first-slice-architecture-review)
through the authored headless Core path with real URL loaders and the columnar
binding. Run it with one Aggregate before the fork and with an Aggregate in each
child. Verify that both children publish initially. Then change a parameter so
one child errors while the healthy sibling publishes a new result. Read both
views through Core and check that the error identifies the failing transform.
Fail an upstream transform shared by both children and verify both readouts
become unavailable. Publish a subsequent successful revision and verify both
outputs recover in both layouts.
[Results](journal.md#two-csv-core-failure-and-recovery)

### Eager browser proof

Use the existing eager Core binding in a test subclass at the browser's data
initialization step. The ordinary embed lifecycle owns the view hierarchy,
layout, WebGL uploads, interaction, and teardown. Keep the initialization method
internal so the proof can select the entire columnar graph without introducing
an embed option. Remove the test-only override when Core adopts the columnar
route.

Render the authored eager CSV and named-data fixture in Chromium. Check that the
rendered view uses a columnar readout and that the row flow has no collectors.
Compare visible mark pixels and a WebGL pick before and after a parameter replay
with the pinned row worktree. Then extend the proof to GFF3's lazy window
publications and locus encodings. Use the authored spec with cached GENCODE data
for paired frame and picking parity. Use the small checked-in Tabix fixture for
covered-window reuse, explicit invalidation, empty publication, and
processing-error regression tests.

### Faceted renderer parity

Use the same three-cell specification on the columnar candidate and pinned row
control. Filter one child to an empty result, then replace the named dataset so
a different child becomes empty and the surviving pick resolves to the new
record. Compare visible frames by backend in WebGPU and Canvas, and compare mark
positions in the SVG export. Cover explicit placement topology separately with a
missing facet between two populated ranges and a nonzero x-index offset.
[Browser test](../../packages/core/tests/columnarFacetRenderers.playwright.js) ·
[Placement tests](../../packages/core/src/rendering/webgpu/webGpuMarkData.test.js)

### Core compatibility bindings

Use a controlled frame clock to compare keyed two-axis displacement across
startup, animation, and dataset replacement. Read the first columnar snapshot
again after animation and verify that its neutral offsets are unchanged. Check
scored-label zoom on an inferred scale shared with an unfiltered layer, record
selection filtering in a sibling of the selection source, and coordinate lookup
with a transformed lazy side input and two successive coverage windows. Verify
that zooming within coverage preserves the publication revision. Run the
authored DynSeq example with cached FASTA and BigWig responses through covered
zoom, allele replacement, and an uncovered window.
[Layout and lookup tests](../../packages/core/src/data/columnarLayoutParity.test.js)
· [Record identity tests](../../packages/core/src/view/recordIdentity.test.js)

### App keyed selection and provenance

Exercise the App provenance bridge on an authored facet in both Core paths. Save
a nested composite key with a filtered duplicate in the input. Move the selected
record to a different facet through named-data replacement and replay the saved
entry. Verify that the selection contains the replacement record. Publish a
visible duplicate across facets and verify that Core reports the duplicate key
fields.
[App provenance test](../../packages/app/src/state/paramProvenanceBridge.test.js)

### SampleView cutover

Run a fixture through ordinary App startup with the full columnar binding. Check
implicit, explicit, and metadata-backed sample identity, sidebar content and
guides after metadata replacement, and hidden summaries on first show. Group
samples, including one with no rows in the current viewport, and compare detail
and summary placement, published values, and `sampleCount` normalization with
the row control. Change the viewport and restore a saved grouping that uses
view-backed attributes. Exercise point lookup, interval aggregation, and
feature-value enumeration after the lazy publication is ready.
[App integration inventory](core-dataflow-boundary.md#app-integration-required-for-cutover)

### Paired App benchmarks

Run these as soon as the App integrations work through the same graph. Pair the
candidate with the pinned Core row control at `79098b094` using the same
authored specs, recorded file responses, viewport, and GPU environment. Use
ASCAT S96 and S100 gamma replay, and ChromHMM window replacement and regrouping.
Check output parity and time the operations through WebGL GPU completion. Record
decode, source packing, graph execution and publication, geometry, and upload
where measurable. Include repeated controls and record which stages the
interaction actually runs. Use the PoC measurements as historical context and
the current paired runs to identify costly handoffs.

### Final cutover

Before merging and releasing the switch, verify the restart worktree with
columnar execution as its sole ordinary route and use a separate pinned worktree
for the row control. Check that:

- Compare the full pinned inventory under `examples/` within each supported
  renderer. Check deterministic pixels after settling and explain any remaining
  differences with record, geometry, or same-engine raster controls. Control
  clocks where needed. Check random examples against their documented behavior.
- Representative interactions work through the same graph. Cover ASCAT gamma
  replay, ChromHMM window replacement and regrouping with provenance restore,
  DynSeq, HG002 picking, GFF3, DepMap, PISA, HCC1954, and indexed ClinVar VCF.
  [Ordinary browser results](journal.md#ordinary-browser-parity)
- On WebGL and WebGPU, resolve repeated picks from one cached picking buffer.
  Interleave a collector publication with an outstanding read and with a new
  pick before the next frame. Verify that the read is invalidated when its frame
  becomes obsolete and that each accepted hit uses the snapshot and placement of
  its buffer. Exercise explicit picks, hover, and keyless programmatic selection
  on a mark that does not participate in picking.
- File and native column inputs meet the pinned row baseline in relevant
  end-to-end operations. Measure object-array input for practical
  responsiveness. Compare decode, packing, execution, publication, geometry,
  upload, and ready frame where measurable. Repeat paired controls if variation
  obscures the result. Use the same data and environment in both arms.
- Old source and extension imports have an explicit disposition. Exercise any
  supported compatibility adapter at its boundary and verify that ordinary
  execution uses the column engine. Document any visible compatibility change
  before release.
- Install the packed Core tarball in a fresh consumer outside the workspace.
  Exercise the root, `minimal`, `full`, and browser entries in their supported
  environments, including runtime dataflow and TypeScript resolution for the
  typed entries. Keep the existing archive and minimal browser bundle checks.
  [Archive check](../../scripts/verifyPackedPackages.mjs)
  [Minimal bundle check](../../packages/core/scripts/verifyMinimalBundle.mjs)

The release cleanup reran the paired workloads, resolved the cached-picking
race in both GPU backends, and verified a fresh packed consumer.
[Release cleanup evidence](journal.md#release-cleanup-and-picking-verification)

The follow-up covered the remaining examples and classified the raster
differences. The dense displacement case matched with controlled frames.
Remaining discrepancies are recorded with their renderer or numeric controls.
The lambda gene map hits the same WebGPU restriction on negative index
domains in both engines. The 25 randomized examples passed the authored value and lane checks across
all three renderers. Representative gestures verified brush selection, zoom,
lazy replacement and the empty-data message.
[Renderer and example audit](journal.md#renderer-difference-triage-and-example-inventory)

See the [pinned evidence](poc-reference.md) for the original fixture inventory,
known parity exclusions, and performance measurements.

## Future asynchronous subgraphs

When an async backend is introduced, use a controllable runner with an
independent detail branch and an asynchronous summary branch that share an
input. Start with both collectors ready. Update a shared dependency and check
that detail publishes immediately and summary becomes pending in the same pass.
Cover a scoped parameter and a derived side relation. Update again while the
first job is running. Complete the jobs out of order and verify that only the
current job can publish. Also submit an obsolete completion alongside the input
update that supersedes it. Exercise an obsolete error, a current failure
followed by recovery to a ready empty result, and completion after branch
disposal. A change to an unrelated input must leave a current job eligible to
publish. A deferred value change also leaves the current job eligible until
fresh input or an admitted replay starts new work. Verify both orderings by
completing a job before and after the newer replay is admitted.

Run one representative backend case to verify row order, facet and file
metadata, field presence, and any required CPU readback. Hold a previously
published snapshot through dispatch to verify that handing buffers to the
backend preserves the snapshot's data and readiness contract.
[Asynchronous subgraph design](engine-design.md#future-asynchronous-subgraphs)
