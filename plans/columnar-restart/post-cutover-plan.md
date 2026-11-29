# Post-cutover cleanup and performance

Core and App embeddings use the columnar graph as of `7e2ed235a`. Keep the
ordinary embedding API, the loader registrations, and the same graph across
startup, live mutations, and parameter replay. The embedded row executor has been retired. Delete confirmed unused code now,
then measure one native format and one direct GPU upload path. Use their
contracts to simplify the boundary before extending either path.

## Architecture review

Core owns view elaboration, lexical bindings, source lifetimes, and consumer
readouts. One graph owns runtime dependencies, accepted input revisions, replay,
and collector and value outcomes. This preserves the useful parts of the PoC,
including immutable columns, explicit side inputs, and bounded record reads. A
file format or mark can determine how data crosses the engine boundary. All
transforms still execute through the same graph. Keep that property as more
decoders and renderers consume columns.
[PoC review and reference](poc-reference.md#first-slice-architecture-review)
[Core binding](../../packages/core/src/data/columnarViewBinding.js)
[Settlement contract](../../packages/core/src/data/columnar/graph.js)

The source boundary accepts record batches and owned column blocks. Eligible
eager Parquet and Arrow sources and lazy BigBed, BigWig, and FigWig sources
publish blocks. Other loaders publish row chunks, which the binding packs into
column blocks at settlement. `DataFlow` tracks
sources for named datasets, loading status, and disposal. The public
`ViewHandle.data.transform()`
uses a standalone columnar graph. App still loads sample identity before its
dependent views can bind to the visualization graph.
[Loader publication](../../packages/core/src/data/sources/sourcePublication.js)
[DataFlow responsibilities](../../packages/core/src/data/dataFlow.js)
[One-shot executor](../../packages/core/src/data/runDataTransforms.js)
[App sample identity](../../packages/app/src/sampleView/sampleView.js)

Core reports source outcomes separately from endpoint outcomes. An
authored two-CSV check found that a missing field in Formula after Lookup could
mark the healthy side CSV as a processing failure during initial settlement. The
side-only mark still published its row. Primary-lineage precedence addresses
that attribution case. In a second check, a failing Formula shared its eager
input with a lookup in a healthy lazy branch. The healthy branch published a row
and the readiness predicate returned true, but its scoped readiness wait
rejected with the other branch's error. The wait now uses the accepted endpoint
for downstream errors attributed to an eager URL source. Load failures still
come from the source registry. Keep the initial batch as a barrier for hidden
value producers and their debounced consumers.
[Processing outcomes](../../packages/core/src/data/columnarViewBinding.js#L764)
[Readiness wait](../../packages/core/src/view/dataReadiness.js#L257)
[Initialization experiment](journal.md#source-failures-at-the-cutover-boundary)

The Core data and view integration scope contains 19,090 production JavaScript
lines after the pilots and cleanup, up from 13,591 on local `master`
(`ade9bb42c`). Across Core and App the net difference is 2,987 lines. The retained
row-path inventory includes genuine shared code, so use its file list to trace
callers before counting possible deletions. Prefer removing complete execution
paths over small reductions scattered across operators.
[Line-count scope and results](journal.md#source-lines-at-the-default-switch)
[Cleanup checkpoint](journal.md#first-row-retirement-checkpoint)

## Ordered work

### 1. Make load and endpoint outcomes coherent

Keep `DataLoadingApi` keyed by canonical source. File descriptor resolution,
requests, decoding, and boundary validation should have a load generation and
one terminal outcome. Graph execution already records a failing operator and
which collectors and values are unavailable on that pass. Use those outcomes for
branch readiness and transform diagnostics. Retain the existing single-source
processing diagnostic and authored expression or field location where
attribution is unambiguous. Decide how to present a failure involving multiple
independently successful sources before changing the public status shape.

Extend the composed Core regressions with two independently successful eager
sources and a faulty downstream branch, a healthy lazy consumer sharing the
affected source, initial startup and parameter-only recovery, and a stale
completion after replacement or branch disposal. Check status ordering and
subscriber cleanup through the public embed API, including first show and ready
empty windows. Keep scoped value publication and current coverage aligned with
the accepted data revision. Hold the same ownership boundary for later
asynchronous work, with no asynchronous transform executor in this milestone.

The shared eager-source regression is covered by `3da189468`. Complete the
remaining outcome checks when changing the source loading boundary.

### 2. Move remaining callers off the row executor and delete it

Bounded one-shot analysis now runs on a standalone columnar graph. It preserves
input-limit rejection, final output truncation, record detachment, ordering,
supported transforms, host expression semantics, and indexed error context.
Analysis consumes a scoped copy and owns no live view, parameter binding, or
source revision.
[Public analysis entry point](../../packages/core/src/view/viewMutationApi.js#L410)
[Analysis specification](../../packages/core/src/types/transformData.d.ts)

Core and App headless fixtures and shared example tests now use the columnar
view binding. Checkout-local tests assert behavior from published rows and
snapshots. The paired benchmark loads the row implementation from its pinned
checkout. The bounded analysis migration landed in `c1fbbfe17`, App's old facet
merge was removed in `6b8623a39`, and `0f0d5e00b` removed the old Core builder,
optimizer, replay, and pruning paths.

Core's wildcard path exposed some internal implementation modules. The
documented embedding, source, format, and renderer paths were checked against an
installed tarball. The old builder, flow-handle implementation, and optimizer
have no checkout-local runtime consumers. The row transport hooks on
`DataSource` and remaining isolated row algorithm tests stay available while the
source boundary is migrated. Those tests do not select a second Core or App
executor.

[Core exports](../../packages/core/package.json)
[Documented optional imports](../../docs/api/embedding.md#minimal)
[Retirement verification and line counts](journal.md#embedded-row-executor-retired)

### 3. Delete confirmed unused code

Removed the unused graph value-retention sentinel in `8ffcad8e4`. Value
producers now use the ordinary equality check for empty and nonempty results.

Trace production callers and supported exports. Remove unused execution
branches and tests that cover retired wiring alone. Keep tests of supported
behavior and shared loader lifecycle. Verify the affected subsystem and record
the production line change before either pilot.

#### Loader publication pilot

`DataSource` owns each pending, ready, or failed publication. A ready
publication includes ordered file batches and any accepted viewport coverage.
Each file may carry row chunks or a column block. The Core binding packs only
the publication it accepts and continues to own source sharing, graph
settlement, and error attribution. The loader continues to own requests,
staleness checks, and disposal.

Replace the graph's `FlowNode` child with the publication receiver. Start bulk
file handoff with eager URL and Tabix loaders. Existing streaming loaders and
standalone row fixtures still have callers. Preserve their publication through
the source methods while migrating fixtures that exercise URL and Tabix.
Verify descriptor order with async readers, abort and disposal, ready-empty
coverage, and differing file schemas. Compare real workloads with the pinned
row baseline and the pre-change columnar branch where possible.

#### Retire row loader transport

Read App's owner-local sample identity from a source publication before
binding dependent views. Move the remaining source tests to the same
boundary. Exercise readout behavior with columnar snapshots and keep the
pinned row benchmark on its historical checkout. Remove the row collector,
child-node fan-out, and value-publication machinery after their callers move.
Keep request invalidation, successful empty windows, and source disposal
with `DataSource`.

### 4. Pilot native input on one measured format

Shipped native Parquet input for eligible eager URL sources in `e0e9f789c`.
PISA's median first completed WebGL draw fell from 249.4 to 185.5 ms. The
installed decoder's public chunk API supplied the blocks. A dependency trial
found a separate gain for wide nested schemas starting in hyparquet 1.31.5
and no material gain for PISA.
[Parquet measurements and parity](journal.md#native-parquet-ingress-on-pisa)

Measure Parquet first using the PISA fixture and a pinned columnar checkout.
Its decoder assembles column chunks before transposing them to rows, and the
embedded source then packs those rows. Try the installed reader's public chunk
API and time decode through first publication. Preserve the registered format
and row-returning contract for standalone callers and existing parse options.
Arrow IPC subsequently adopted the same source contract.
[Arrow reader](../../packages/core/src/data/formats/arrowRead.js)
[Parquet reader](../../packages/core/src/data/formats/parquetRead.js)
[PISA spec](../../examples/docs/examples/genomic-data/bpreveal-pisa-matrix.json)

Use one loader-to-graph publication boundary for owned blocks and packed rows.
Submit file order and metadata with the buffer, and submit window coverage in
the same accepted revision. Retain the regular record adapter for object inputs
and extensions. Test absent versus null cells, typed values, nested and list
fields, empty data, descriptor-added fields, multi-file order, no late
publication, and immutable snapshots held across replacements. Verify a pipeline
with a side input and an ordinary publication read. Avoid format-specific
execution paths, generalized streaming, additional scheduler machinery, and
shipping multiple experimental decoders at once.

For a lazy pilot, first measure one recent profile of a real window change.
ChromHMM's pre-fix profile attributed about 50 ms to row packing and 100 ms to
BigBed block decoding, against about 900 ms for graph settlement. The large gain
came from the viewport-domain scan. Reuse unchanged immutable chunks only when
the loader documents their identity and the ordinary graph can consume the same
file and viewport semantics. A trace dominated by graph or renderer work should
move the next optimization to that stage.
[ChromHMM profiles](journal.md#chromhmm-viewport-domains)

#### Direct eager CSV and TSV input

The built-in URL readers can publish ordinary flat blocks. Keep D3
tokenization, use Vega's value converters, and validate
inferred types across every value in a column. Choose dense numeric storage
from the converted values. Preserve nulls in ordinary arrays and retain the
registered reader for descriptor fields and parsing options that need Vega's
row context. The file and source lifetime stay with UrlSource.

Aggregate accepts signed and unsigned 32-bit arrays in its dense sum loop
since a0be6bd6c. Paired Core measurements through collector publication
showed lower load times on ASCAT, RefSeq, and a text-heavy CSV. The larger
profiles establish a baseline for a future byte-oriented parser.
[Inference and storage experiments](journal.md#delimited-text-inference-and-integer-storage)
[Core measurements](journal.md#direct-csv-and-tsv-url-publication)

#### Optional byte scanner trial

The [byte scanner prototype](../../scripts/experiments/wasm-dsv/README.md) is loaded explicitly in a
Worker and shares Core's column writer. The import-free module is under
1 KiB. Quoted text shows a steady-state throughput and memory gain. ASCAT
shows a small warm gain, and V8's default tiering delays the speedup on
the first text-heavy load. Keep the production URL reader on D3 while
evaluating first-use costs and Worker transfer. The separate handoff trial
found that transferable validity buffers reduced nullable number transport
costs with both parsers. Returning one packed token buffer had the fastest
warm totals, and D3 on the main thread led the first-load measurements.
[Paired worker measurements](journal.md#optional-wasm-delimited-scanner)
[Main-thread collector measurements](journal.md#delimited-scanner-across-a-worker-boundary)
The direct decimal integer trial reduced string creation and load time
on dense integer input. Mixed inputs spent more of their first load on
validation and compaction. Keep the detector in the benchmark while
looking for a representative integer-dominated source.
[Integer scanner measurements](journal.md#direct-decimal-integers-in-the-wasm-scanner)

A real integer-dense methylation export validated the opt-in reader at the
Core URL boundary. Main-thread Wasm gave the fastest first publication.
The Worker removed long tasks on the larger loads with a small warm
latency cost. Keep the execution choice separate from the parser choice.
[Real TSV source measurements](journal.md#real-integer-heavy-tsv-through-the-url-source)

### 5. Pilot direct WebGL upload for one mark

The Point prototype halved vertex construction with matching typed buffers in
one contiguous block. All live ASCAT Point publications carried selections,
which put them outside the prototype's input contract. The prototype was
removed. Revisit with a real workload whose
output includes GPU-ready attributes and whose profile is dominated by vertex
construction.
[Point trial](journal.md#direct-webgl-point-attributes)

Try Point with a single, unselected block. A field can supply a vertex attribute
directly when its physical array type, layout, and values already satisfy the
encoder and WebGL buffer contract. Preserve the existing writers for all other
attributes, including scaled categories and split-precision coordinates. Keep
range indexing, draw order, and picking on the existing code path. Keep WebGPU
on its current adapter boundary.

Compare byte-identical vertex attributes and a rendered frame and pick outside
the timers. Measure attribute construction separately from upload and draw
completion, with one large point input and a representative example. Record
eligibility and impact when real data misses the fast path. Keep a production
path only when the gain justifies its size and the input contract is simple.

### 6. Simplify before expanding

Narrowed the standalone Parquet decoder and deleted the obsolete row transform
factory and four duplicate operators. The pass removed a net 601 production
JavaScript lines, including the new native ingress path. Core build, tests,
PISA output, and the paired synthetic workloads passed.
[Cleanup verification and counts](journal.md#simplification-after-the-boundary-pilots)

The release pass removed the duplicate row Window, JoinAggregate,
FilterScoredLabels and Values implementations. The source adapter still owns
the handoff from active row and block loaders. The pass also fixed a stale
cached-pick race shared by WebGL and WebGPU. The net reduction was 824
production JavaScript lines.
[Cleanup, benchmarks and release evidence](journal.md#release-cleanup-and-picking-verification)

Keep the remaining renderer inventory work separate from further
optimization. Remove more row transport only after tracing its loader and
readout callers. Preserve source revisions, held snapshots and diagnostics
when simplifying those paths.

## Next work

### Merge raster marks and Hi-C sources

Merge master at `ade9bb42c` into an integration worktree. Keep the
columnar graph, source revisions, and readout interfaces. Raster uses one
row per tile. Its nested cell buffers remain borrowed when a source publishes
tile rows through the existing packing boundary.

- Adapt the tile sources to graph publication and the viewport-readiness
  capability. Cover metadata load, an accepted empty window, superseded
  requests, normalization changes, and failure.
- Resolve raster domains from tile data through the readout. Port triangle
  initialization and the displacement projection into the active columnar path.
- Use the facet row cache for WebGL texture preparation and drawing. Keep
  Canvas and SVG on the existing readout path. Read raster payload columns
  alongside other WebGPU mark inputs and retain the upstream renderer API.
  Keep picking tied to the accepted publication and derive cells from tiles.

Verify with the upstream raster browser suite and source fixtures, Core and
App dataflow tests, type checks, and the minimal bundle check. Cover shared
locus axes and a projected raster with vector layers in SVG. The merge
includes the upstream changesets. Record results in the journal before
fast-forwarding the columnar branch.

### Experimental named column input and transform follow-ups

Expose `datasets.setColumns(name, { length, columns })` on the embed and view
handles. The owning named dataset binding keeps one override and one update
generation. Core validates the column shape and publishes the buffers via the
existing source block hook. The API borrows ordinary arrays and numeric typed
arrays under a read-only contract. Snapshot the column names and references at
the boundary. Keep the input format independent of internal selection, nesting,
and file provenance. Existing row and binary operations use the same binding and
may replace a column override.

Exercise a named dataset through an ordinary transform and collector. Check
scope, shape rejection, reset, and ordering against an in-flight binary load.
Measure record and column replacement through the public API, including an
identity pipeline. Mark the API experimental in types, embedding docs, and
release notes. Tentative commit `feat(core): accept experimental named columns`.

The experimental API is implemented. The transform sweep led to measured fixes
in parameter-selected expression binding, CIGAR expansion, RegexFold, Collect,
and one-axis displacement. Collect still has some overhead on unsorted inputs.
Interleaved facet merges with distinct files can publish one block per row.
Revisit that representation when a representative pipeline shows significant
cost from fine-grained file provenance.
[Measurements](journal.md#experimental-named-column-input)

Arrow IPC now uses the same owned URL block contract as Parquet. The binary
update API still uses the row reader because its caller can retain the input
buffer. Multi-batch Arrow values and file provenance were verified through
the regular reader and a Core lookup.
[Arrow URL measurements](journal.md#native-arrow-ipc-through-publication)

The pre-optimization ChromHMM window trace spent about 1.0 s settling the
graph and 315 ms reading and parsing BigBed. The path into settlement took a
further 68 ms after the read. Reprofile after the Collect and rectangle
changes before prioritizing Stack, field reads, or native indexed input.
[Indexed window profile](journal.md#indexed-chromhmm-window-profile)

FigWig now publishes dense blocks through the existing window boundary. The
256-track ENCODE recipe verified ordered values across summary and raw window
replacements. Use measured loader and packing costs to prioritize the remaining
lazy sources.
[FigWig ingress measurements](journal.md#native-figwig-window-publication)

BigWig now packs decoded features directly into columns. The earlier five-track
trial found little end-to-end gain and a score precision issue in BBI's typed
summary output. The 256-track ENCODE recipe justified direct packing of the
ordinary decoded features, which retains score precision and descriptor order.
[BigWig cohort measurements](journal.md#bigwig-cohort-window-publication)

BAM copies base qualities into a preallocated array. GFF3 passes Tabix lines
straight to the feature parser. The lazy-source pass found small or inconclusive
packing gains for Tabix TSV and VCF. Indexed FASTA publishes one sequence record
per fetched interval.
[BAM profile](journal.md#bam-base-quality-copying)
[Remaining source profiles](journal.md#gff3-and-remaining-lazy-source-profiles)

Collect now binds field readers per input block and partitions logical row
indices. The scaled ChromHMM replacement confirmed faster grouped and
sort-only Collect with fewer sampled JavaScript allocations. The earlier
Stack experiment showed a different result, so evaluate Stack independently.
[Collect measurements](journal.md#indexed-row-references-in-collect)

The WebGL rectangle writer now emits its six repeated vertices through
the existing array writer. The separate ChromHMM comparison measures
geometry construction, upload, and draw completion with the Collect change
held fixed.
[Rectangle measurements](journal.md#repeated-webgl-rectangle-vertices)

Coverage group boundaries now reach Stack in the ordinary ChromHMM summary.
Each chromosome and start identify a span, so that prefix has the same
boundaries as the chromosome, start, and end tuple. Lookup with a side
relation forwards guarantees for untouched fields. Formula and an all-pass
Filter carry the same ends. A Filter that removes rows preserves the
contiguity guarantee and discards the original positions.

Exact boundaries ran faster than contiguity alone or the original hash
grouping. A later profile isolated Stack's sort reads, value reads, and output
writes. Stack now reuses the bound sort-field reader while comparisons traverse
the same column set.
[ChromHMM rebaseline and coverage boundaries](journal.md#chromhmm-rebaseline-and-coverage-group-ends)
[Window stage and Stack comparator measurements](journal.md#chromhmm-window-stages-and-stack-sort-readers)

Eligible BigBed windows now write AutoSQL fields into owned columns at the
source boundary. The source uses the existing BBI query and window publication
lifecycle. A single resolved descriptor with distinct scalar fields can use the
buffer path, and existing row handling covers other inputs. Future work on BBI
decoding should measure feature allocation and text decoding independently of
the GenomeSpy parser.
[BigBed ingress measurements and parity](journal.md#native-bigbed-window-publication)

Evaluate hyparquet's wide-schema improvement as a separate dependency
change. Use the smaller 1.31.5 upgrade or test the latest release's nullable
composites and indexed range behavior against the current loader contract.

### WebGPU rectangle preparation

The experimental Core WebGPU adapter now prepares rectangles directly from
selected column blocks. On the scaled ChromHMM fixture, the integrated
adapter reduced median replacement through GPU completion from 3,730 to
1,806 ms.
[WebGPU integration and parity](journal.md#webgpu-rectangles-prepare-directly-from-columns)

Keep one cache and one traversal of packed facet membership. For rectangles,
collect the ordered blocks from the ready columnar snapshot. Existing
topology determines each facet's logical draw range, including empty ranges
and repeated selections. The same packed ranges serve normal and picking
draws. Build the existing binned x index in logical order when position
accessors bind to stable fields. Expression positions use the full instance
range so changing a parameter cannot leave a stale culling index. The renderer
receives typed series and instance ranges and owns GPU resources.

Ordinary fields bind per block through Core's field reader. Series cache
identity includes the packed data and accessor. This milestone established
packing and series preparation on Rect. It left the WebGL renderer unchanged.

The tests cover selected publications, empty facets, nonzero ranges,
expression replay, typed series, and picking IDs. ChromHMM and cCRE matched
the pre-integration WebGPU adapter. A bulk writer now gathers large dense
series directly in logical selection order while preserving field conversion
and diagnostics. On ChromHMM, the paired replacement gain through GPU
completion was 106 ms.
[Bulk series comparison](journal.md#bulk-webgpu-series-conversion)

### Columnar preparation for all WebGPU marks

The retained Core adapter packs ready collector blocks for every mark in
selected instance order. Packed ranges follow facet keys and placement
topology. Stable position fields can use a binned x index. Point shape
discovery, glyph offsets, and Text strings use the same block input.

Encoding expressions share the Formula and Filter compiler's column lowering
and bind in the original view scope. Mark revisions continue to track
parameter and scale dependencies. Field encodings and directly readable
expressions prepare series without materializing records. Expressions that
observe the whole datum keep the authored evaluator. Picking resolves the
specific hit through the collector readout.

The adapter has one packing path. The renderer retains its series and resource
contracts. [Implementation and verification](journal.md#columnar-preparation-for-all-webgpu-marks)

## Deferred follow-ups

### Replace Vega loader

Treat this as a separate dependency cleanup. Share a small D3-backed
reader across Core, App, and Playground. Preserve documented parsing
semantics and built-in format imports. Custom Vega parser registration is
undocumented. Account for App's remote bookmark fetch separately. Remove
the unused TopoJSON converter, which cost about 1.4 kB gzipped in a scratch
Core bundle comparison. Pin upstream provenance and keep BSD notices for
any copied parsing code.

## Benchmark and release checks

Use `79098b094` as the paired row baseline for browser work and a pinned
columnar parent to isolate each optimization. Use the same ordinary entry
points, browser/GPU, viewport, and content-addressed local responses. Keep one
repeatable driver for each workload family in the existing benchmarking
workspace. Record fixture hashes and how to obtain them without checking in
large remote inputs. Separate cold startup, covered zoom, window replacement,
warm parameter replay, regrouping, and picking. Alternate paired runs and report
medians and spread through GPU completion. Collect CPU and allocation profiles
in separate runs. Distinguish decode, buffer construction, graph, domains,
geometry, upload, and fence time when investigating a regression. Use the
isolated engine suite to explain results from the full embedding.
[Existing benchmark protocol](verification.md#synthetic-benchmarks)

Classify each completed trial by the work it actually performed, such as
request, decode, pack, graph, or render only. Record GC and allocation evidence
separately from the uninstrumented timing comparison. If paired timings and
profiles leave a JavaScript hot-path result inconclusive, reproduce that loop on
the same V8 version and inspect optimization and deoptimization traces before
changing the code.

Verify output outside the timers. Pair ordered records and scale domains with
renderer-specific frames and a pick or SVG position check where relevant. Keep
ASCAT S96/S100, ChromHMM, and PISA as the main workload cases, with indexed VCF,
GFF3, and FASTA guarding lazy loader behavior and external fixtures. Finish the
deterministic renderer inventory, behavior for randomized specs, and the
interleaved cached-pick checks before release. Retest fresh package consumers
and the minimal bundle after removing row modules. Report missed cases and
timing tradeoffs in the verification journal.
[Remaining release acceptance](verification.md#final-cutover)
