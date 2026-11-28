# Post-cutover cleanup and performance

Core and App embeddings use the columnar graph as of `7e2ed235a`. Keep the
ordinary embedding API, the loader registrations, and the same graph across
startup, live mutations, and parameter replay. The next work should make the
source boundary reliable, retire the row executor, and then measure where native
source output saves work.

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

The source boundary is still a row transport. Loaders emit per-record callbacks
into `SourceBatches`, which fills row arrays and packs column blocks at
settlement. `DataFlow` tracks sources for named datasets, loading status, and
disposal, alongside the remaining row collectors. Those retained components have
distinct callers. The public `ViewHandle.data.transform()` now uses a standalone
columnar graph. App still loads sample identity before its dependent views can
bind to the visualization graph.
[Loader-to-graph adapter](../../packages/core/src/data/columnarViewBinding.js#L79)
[DataFlow responsibilities](../../packages/core/src/data/dataFlow.js)
[One-shot executor](../../packages/core/src/data/runDataTransforms.js)
[App sample identity](../../packages/app/src/sampleView/sampleView.js)

Source outcomes and endpoint outcomes still need an explicit distinction. An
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

The switched branch's Core data and view-binding scope contains 20,400
production JavaScript lines, up from 13,591 on local `master` (`ade9bb42c`). The
columnar engine and three binding files account for 8,484 lines. The retained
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

The shared example suite and the public API fixture now use the columnar view
binding. The isolated benchmark loads its explicit pinned row checkout. The
remaining row callers are legacy headless fixtures and checkout-local parity
tests. Migrate these in groups. Start with the transform field-location tests,
then the live view and App fixtures that drive source and layout lifecycle.
Preserve their behavior assertions through the columnar readout and keep
intentional engine comparisons in the pinned checkouts.
[Headless bootstrap](../../packages/core/src/genomeSpy/headlessBootstrap.js#L197)
[Row benchmark reference](../../packages/dataflow-bench/src/rowReference.js)

Inspector now snapshots the columnar graph directly. Delete the remaining
row-only flow builder, optimizer, subtree replay, and pruning as their callers
are migrated. Retire App's row-only `mergeFacets.js` and its private test
registration at the same point as the row App fixtures. Preserve layout,
visibility, shared source handles, and disposal in their existing owners.
Extract only the used view-initialization and source helpers from `flowInit.js`,
including App's owner-local sample-identity loader. Treat removal of
`DataSource`'s `FlowNode` inheritance as the next boundary change if real
loaders still need its lifecycle methods. Avoid replacing the retired executor
with generic layers whose only remaining caller is a test.
[Legacy graph construction](../../packages/core/src/view/flowBuilder.js)
[Mixed initialization helpers](../../packages/core/src/data/flowInit.js)
[App row merge](../../packages/app/src/sampleView/mergeFacets.js)

Before deleting modules, classify the current wildcard subpath exports. Keep the
documented optional source, format, and renderer imports and the App and
Inspector's supported interfaces. Remove or replace reachable row internals
after identifying consumers and recording any release compatibility impact.
Repeat the packed-consumer checks and report net production SLOC, including the
remaining shared paths. Update the views and dataflow architecture document to
describe the single binding and surviving lifecycles.
[Core exports](../../packages/core/package.json)
[Documented optional imports](../../docs/api/embedding.md#minimal)

The one-shot migration landed in `c1fbbfe17`. Keep the final row deletion in a
separate commit.

### 3. Pilot native input on one measured format

Start by measuring Arrow IPC and Parquet transposition and packing on a small
fixture and a realistic wide input. Arrow calls `tableFromIPC().toArray()`.
Parquet already assembles decoded column chunks and then turns them into rows.
PISA is a paired Parquet example, so favor that format if its end-to-end profile
shows an appreciable ingress cost. Try the installed reader's top-level chunk
API before extending the private transpose. Keep the existing row-returning
reader semantics for callers such as binary named datasets while the embedded
native path is verified.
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

Tentative commit
`perf(core): publish native column blocks from the measured decoder`.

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
