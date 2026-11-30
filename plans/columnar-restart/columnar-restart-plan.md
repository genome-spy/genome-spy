# Columnar dataflow restart

Build a standalone columnar engine, prove the Core and App transform contract in
Node, then replace the row executor in one Core cutover. The public
visualization grammar and supported embedding behavior are the compatibility
target. The earlier PoC demonstrated useful kernels and exposed the cost of
keeping different execution and publication paths alive in the same graph.

Start from row-based `master` at `d9c18e8fa`. Use the paused
`codex/columnar-dataflow-poc` branch as evidence and a source of reusable code.
[PoC references](poc-reference.md)

## Ownership

- Core's internal engine under `packages/core/src/data/columnar` owns column
  blocks, graph execution, transform modules, replay, and collector snapshots.
  It runs with Node inputs independently of Core and App runtime classes.
- The private `packages/dataflow-bench` workspace owns synthetic fixtures,
  differential checks, and performance drivers. It can use the existing Core row
  engine as a reference while the standalone engine is being built.
- Core owns spec elaboration, view and parameter scope, source loading and
  cancellation, scale policy, and rendering. It binds these to the graph. App
  owns cohort state, provenance, and sample grouping decisions.
- One input adapter packs existing source rows. Routine downstream consumers
  read columns. Row reads for picking and embedding are explicit methods on a
  settled collector snapshot. [Engine design](engine-design.md)

## Milestones

### 1. Build and review the first isolated slice

Implemented in isolation and ready for user review.
[First-slice interface review](first-slice-review.md)

Run `Filter → Formula → Project → Aggregate` with two collectors in Node. Use
adjacent transform tests and the shared synthetic fixture. Bind actual GenomeSpy
expressions to column reads and parameter dependencies. Show replay and check
rows, columns, publication, and failure in focused fixtures.
[First slice](engine-design.md#first-slice)

#### Evaluate and refactor the engine interface

Once the isolated slice works, trace its code from graph construction through
replay and collector publication. Review code organization and compare the
implementation with the paused PoC. Use the pinned Core and App call sites to
check the provisional interface against real callers while the engine still runs
in isolation.
[Review references](poc-reference.md#first-slice-architecture-review)

- **Ingress and graph ownership.** Trace accepted source revisions, file and
  facet boundaries, and attachment and disposal of branches with shared inputs.
- **Reactive inputs and settlement.** Trace scoped parameters, scale helpers,
  side relations, replay, and which collectors remain readable after failure.
- **Output readers.** Trace how scales, renderers, picking, and embedding would
  read a snapshot. Identify column copies, bulk row reconstruction, and
  unnecessary exposure of internal graph state.

Record the proposed inputs, outputs, and owners, along with issues backed by the
slice or a concrete caller. Refactor the standalone boundary and update the
first fixture to exercise the revised interface before porting the remaining
transforms. Record assumptions that only a real Core probe can settle. Present
the code structure, interface changes, fixture, and findings to the user, then
pause for review.

Tentative commit `refactor(dataflow): establish the isolated columnar graph`.

### 2. Complete the isolated transform inventory

The standalone inventory and paired Node checks are in place. The restart
journal records the verification results and the performance baseline.
[Restart journal](journal.md)

Port the remaining Core and App transforms in related groups. Reuse pure PoC
kernels selectively. Keep one operator module per transform and one ordinary
execution path. Add operator and composed cases as each group is complete.
Measure synthetic execution, replay, and ingress packing against the pinned row
reference. Finish the complete isolated acceptance checklist before starting
Core integration. [Verification](verification.md#isolated-acceptance)

Tentative commits by family, ending with
`refactor(dataflow): complete the isolated transform inventory`.

#### Optimize the standard columnar path before Core integration

Keep engine work in `packages/core/src/data/columnar` and paired measurements
in `packages/dataflow-bench`. Use the current paired results to find costs in
the ordinary path. Every improvement should apply through the existing block,
operator, or settlement contracts across supported inputs. Keep one graph, one
ordinary implementation per transform, and the existing publication and
ownership boundaries. The PoC's
source and pipeline admission rules made graph behavior depend on the shape of
individual specs. [Paired results](journal.md#isolated-performance-pass)
[PoC evidence](poc-reference.md#shared-columnar-performance)

- **Ordering metadata.** Make producer guarantees about logical facet order the
  next shared optimization. Prototype skipping an already satisfied Collect sort
  and grouping contiguous Stack rows. Measure the two consumers independently
  with identical input and with and without the guarantee, then check the
  ordinary composed graph. Prefer evidence from these uses before introducing
  general-purpose dictionary encoding for grouped operators.
- **Block reads and writes.** Profile row iteration, field binding, and output
  allocation. Bind readers, validate reusable column properties, and resolve
  scoped values at the block or revision boundary that owns them. Use indexed
  loops over the existing arrays and selections where they can replace row
  wrappers, callback chains, or temporary per-row objects.
- **Data movement.** Share immutable columns and accepted inputs. Trace copies
  through the next consumer before changing how selections are stored or read.
  The PoC's repeated reads of a large permutation showed that avoiding a copy
  can increase total work. Preserve numeric precision and field presence across
  the existing storage layouts.
- **Replay.** Check which operators run on parameter changes, regrouping, and
  source replacement. Profile repeated work through the existing dependency and
  revision rules. Preserve settlement order, successful empty results, failure
  boundaries, and the lifetime of published snapshots.

The ordering prototype uses the guarantees of the categorical coverage sweep
through Formula and Filter. Collect still performs regrouping when requested.
Stack still applies the same within-group sort and offset calculation. Include
unordered and replacement inputs in verification. Defer graph rewrites, compiled
loop variants, transform fusion, and workload-specific admission until there is
evidence from the standard path.
[Ordering contract](engine-design.md#ordering-guarantees)

Extend the presence and ordering contracts where the Stack profiles showed a
composed benefit. Let producers that fill an entire column certify presence on
the column itself. Let a facet certify exact logical group ends when its
producer already emits those groups. Measure the two changes independently.
Check group traversal through Stack and the shared Window and JoinAggregate
operator, including a graph that changes row positions. Keep only changes that
improve measured workloads and use the existing publication boundaries.
[Stack profiles](journal.md#stack-cpu-and-allocation-breakdown)

Measure the ordinary standalone ASCAT sunrise score grid against the pinned row
engine. Use the checked-in specification and its per-segment LogR ratio before
the segment Cross. Compare prepared execution and gamma-only replay with the
segment input already available. This measures a different path from ChromHMM,
with a Cartesian product, a Formula chain, and grouped aggregation.
[ASCAT verification](verification.md#ascat-gamma-adjustment)

Extend the paired correctness suite around the contracts being tuned. Measure
changes against both the current columnar baseline and the pinned row engine.
Record improvements, unsuccessful experiments, and remaining costs in the
journal. Review the evidence and stop at the standalone boundary before the Core
probe.
[Pre-Core performance verification](verification.md#pre-core-performance-verification)

Tentative commit `perf(dataflow): reduce shared columnar execution costs`.

#### Reduce Cartesian product and reduction overhead

Use ASCAT gamma replay to measure large Cartesian products on the ordinary
graph. The standalone profile puts materializing the product, grouping and
reducing it, and writing intermediate Formula columns ahead of the gamma
calculation. The PoC measured both typed flat products and views over the
operands. Use those measurements as design evidence with their historical
benchmark boundaries.
[Standalone baseline](journal.md#ascat-gamma-adjustment-on-the-standalone-engine)

1. Improve the ordinary Cross writer. Copy repeated values directly into
   complete output columns and reuse the existing presence guarantee where the
   writer proves it. Keep ordering, selections, and the sparse and structured
   field rules. Tentative commit `perf(dataflow): fill Cross columns directly`.
2. Measure incremental grouped sums in Aggregate. Keep row order and the
   reducer's coercion and missing-value semantics. Reuse buffered inputs when
   another requested reduction needs their values. Tentative commit
   `perf(dataflow): accumulate sums during grouping`.
3. Compare a compact product layout with the improved eager writer. A layout can
   reuse immutable operands and supply ordinary field reads through the storage
   layer. Its readers must work across operators, selections, fan-out, and
   replacement. Consider a shared expression-binding improvement if indirect
   reads are too expensive. Give a layout a production owner only if the
   constructor, readers, and materialization rules fit the existing block
   contract and the full graph benefits. Tentative commit
   `perf(dataflow): share repeated product columns`.

Measure each change on its own. Use ASCAT and a second Cross graph with
different expressions, duplicate keys, selected rows, and side replacement. The
restart keeps one graph for execution, sequencing, and publication. Local
storage and reducer guarantees can determine a kernel inside a transform.
Measure Formula costs again after Cross and Aggregate. Any proposal to stream
multiple operators needs separate evidence about intermediate lifetimes and
publication through fan-out and replay.
[DuckDB vector layouts](https://duckdb.org/docs/current/internals/vector)
[ASCAT verification](verification.md#ascat-gamma-adjustment)

The PoC compiled contiguous and selected Formula and Filter loops using the host
expression compiler. Test generated block loops over ordinary arrays first, with
the same helpers, scoped parameters, row order, and field validation as the
scalar evaluator. Use the measured loop benefit to decide whether adding a host
compiler interface is worthwhile. Measure numeric output storage and indirect
column reads independently. Keep this within the ordinary operators so every
graph uses the same execution and publication path.
[Compiled loop evidence](poc-reference.md#shared-columnar-performance)

The follow-up plan adds operator preflight to the shared expression binder and
specifies generated loops, numeric reduction, and private block streaming before
Core migration. [Block streaming plan](block-streaming-plan.md)

#### Dictionary columns and expression binding

Design an explicit dictionary layout alongside the existing list and struct
layouts before adding dense categorical counters. Start with immutable string
levels, integer codes at physical row positions, and the existing presence
semantics for absent cells, explicit undefined, and null. Ordinary field and
snapshot reads return logical values one cell at a time. Filter and Project
share the column. Gathering can move codes while sharing the vocabulary. Compare
codes directly only under a compatible vocabulary and equality contract. A merge
of independent vocabularies requires translation or logical reads.

Keep the host expression language and its ordinary evaluator. Test decoded cell
reads through Filter and Formula first. For strict equality against a literal or
parameter, a binder can resolve the right-hand value once per vocabulary and
compare codes in the row loop. Rebind on parameter changes. Measure that
comparison separately from introducing the storage layout. Consider memoizing
deterministic, row-independent formulas over one encoded field, with bound
parameters. Evaluate used levels in logical first-use order when that matters
for exceptions. A result that combines levels needs a new vocabulary and code
mapping. Preserve required-field validation and expression evaluation order.

Column codes belong to their vocabulary. In the eventual renderer adapter,
translate each used level to the stable ID owned by the scale, keeping first-use
domain order where the scale depends on it. Treat automatic encoding, dense
coverage counters, and renderer reuse as separate experiments against the same
storage contract. Keep this design as follow-up work while measuring ASCAT on
the current engine. [Storage ownership](engine-design.md#blocks-and-publication)

### 3. Prove the Core boundary after isolated acceptance

The headless probe passes on the restart branch. Review the adapter findings
before applying the binding to production Core callers.
[Probe results](journal.md#test-scoped-core-probe)

Use the headless Core view hierarchy for a probe with two unit views sharing one
CSV input. The parent builds a derived lookup table from a named dataset. Use
the same authored fixture on the ordinary row path as a control. The test-owned
columnar wiring binds the fixture's operators explicitly and keeps the existing
Core flow builder and public entry points on their ordinary path.

- Use the real CSV and named-source loaders. A shared batch adapter preserves
  physical file metadata and packs successful inputs. Schedule a stable
  settlement job in Core's existing reactive runtime. Install every changed
  collector state before notifying its consumers.
- Bind expression globals from each view's scope. Preserve helper functions
  captured by Core's compiler and submit the mapping refs as graph dependencies.
  Resize a view whose size scale has a fixed domain and a width-dependent range.
  Replace the named data and change a scoped parameter within the same Core
  transaction. Check successful empty output and child failure.
- Expose snapshots through a test-owned collector adapter. Use the real scale
  domain consumer, a bounded embedding read, and Core's explicit picking API
  with a controlled picking buffer. Invalidate an outstanding read on snapshot
  replacement. Verify that removal releases the child handles and subscriptions
  while the sibling continues to update.
- Record packing, settlement, and consumer work separately on the fixture. Keep
  one columnar engine entry point for this test and the standalone suites.
  Removing the probe should remove its adapter and fixture with no changes to
  the production flow builder, renderer, or public API.

Resolve the assumptions recorded in the isolated interface review before
extending the binding to other Core and App consumers.
[Core verification](verification.md#core-cutover)

Tentative commit
`test(core): exercise columnar settlement through Core adapters`.

### 4. Verify and switch Core

[Core–dataflow boundary and cutover sequence](core-dataflow-boundary.md)

The row readout refactor is pinned at `79098b094`. The columnar Core candidate
initialized all 238 offline examples and passed authored WebGL checks for GFF3
and indexed FASTA.
[Current coverage](journal.md#remaining-core-compatibility-bindings)

1. **Complete.** The authored two-CSV test verified sibling publication, shared
   failure, and recovery with both shared and per-branch reductions.
   [Core failure and recovery](verification.md#core-failure-and-recovery)
2. **Complete for the verified App workflows.** Sample identity, generated
   sidebar data, aggregate tracks, and view-backed attribute reads use the
   shared boundaries. ChromHMM regrouping and restore and ASCAT gamma replay ran
   through the columnar App binding.
   [App integration](core-dataflow-boundary.md#app-integration-required-for-cutover)
3. **Complete.** Paired ASCAT and ChromHMM runs measured readiness and draw
   through WebGL completion. ChromHMM's columnar viewport-domain scan now reads
   the required columns directly.
   [Paired App benchmarks](verification.md#paired-app-benchmarks)
4. **Default switch.** Core and App instantiate the columnar binding through
   their ordinary entry points. The Inspector reads columnar topology and
   publications. The row checkout remains the browser comparison baseline. See
   the verification list for remaining release acceptance work.
   [Final cutover](verification.md#final-cutover)

Tentative commit `refactor(core): use columnar dataflow for embedded specs`.

Review and measure the switched tree before retiring the row implementation.
Some source and view lifecycle code is still shared with the row executor.
Identify the supported source imports and tests that must survive deletion, then
remove the unused executor and its internal compatibility code, with package and
example verification before release.

## Follow-up work

The [post-cutover plan](post-cutover-plan.md) records row executor retirement and
orders focused deletion, native source and GPU upload pilots, and simplification
before expanding either path.

Add optimizer rules after the standard graph is working and measured. Use
operator and edge semantics for rewrites. A rule must preserve order,
dependencies, observable outputs, and replay on other graphs with the same
operator pattern. Measure native decoding, domain scans, viewport indexing, GPU
buffer layouts independently. Revisit additional execution strategies against
profiles of the standard Core path.

Prototype asynchronous execution separately for a worker, GPU, or remote
workload. The restart keeps subgraph inputs and publication explicit to support
this extension.
[Asynchronous subgraph design](engine-design.md#future-asynchronous-subgraphs)

### Share inherited packed lists

Use an optional row selection in Core's packed-list storage. A gather maps
each output row to one original list row and shares immutable offsets and
child buffers. Compose repeated gathers against the original rows. Arrow's
[ListView](https://arrow.apache.org/docs/format/Columnar.html#listview-layout)
likewise shares child storage using per-row ranges. GenomeSpy can reuse its
row-selection convention with one index per output row.

1. Update the nested-column helpers and expansion's fixed file shape path.
   Preserve file provenance, order, null padding, and the distinction between
   absent fields and explicit `undefined`. Bind indexed reads for packed
   quality scores and keep the existing field reader for other storage.
   Exercise Flatten, expansion with and without inherited qualities, and
   repeated gathers. Tentative commit `perf(core): share gathered packed lists`.
2. Trial BAM qualities as one owned byte buffer per window on the columnar
   publication path. The row transport still publishes ordinary arrays.
   Compare the current writer with packed output using HG002 window
   replacements, ordered mismatch values, all-field expansion, full readback,
   and peak and retained memory. Use the browser example for rendered parity
   and repeat the GFF3 check for neighboring list consumers. Keep the packed
   source change if the measured savings survive downstream execution.
   Tentative commit `perf(core): store BAM qualities in packed bytes`.

The list storage stays internal to Core. Authored fields and ordinary row
readbacks retain their values and shape. The BAM writer is the first candidate
because quality scores already have a byte representation. GFF3's parsed
nested objects continue through the ordinary path.

Both milestones passed. Packed qualities reduced retained and sampled peak
memory in the BAM example, and direct indexed access preserved mismatch
results. Full row readback remains the more expensive path. [Measurements](journal.md#packed-bam-qualities-and-shared-inherited-lists)

## Reading order

- [Engine design and first synthetic slice](engine-design.md)
- [Compatibility, synthetic benchmarks, and cutover checks](verification.md)
- [Production Core–dataflow boundary](core-dataflow-boundary.md)
- [Pinned PoC evidence and candidate code](poc-reference.md)
- [Current Core graph and lifecycle](../../packages/core/docs/architecture/views-and-dataflow.md#dataflow-graph)
- [Current Core reactivity](../../packages/core/docs/architecture/reactivity.md#coherent-synchronous-updates)

## Closeout for PR #766

| Working scope | Disposition |
| --- | --- |
| Isolated engine and first-slice review | Complete. The operator inventory, field binding, typed storage, and ordering guarantees run through one graph. The isolated checks and benchmark workspace import the internal Core engine. |
| Core boundary, App integration, and row executor retirement | Complete. Core and App use the columnar binding through the ordinary entry points. The old executor and row loader fan-out have been removed. Row and column sources use the same publication contract. `sampleCount` is bound for Formula and Filter on aggregate data. A scalar or layout binding is outside this cutover. |
| ASCAT and private block streaming | Generated expression loops, typed Cross and Formula output, and dense numeric reductions shipped. The compact product and private streaming experiments did not justify another execution path in this PR. Further streaming work requires peak-memory evidence in [#776](https://github.com/genome-spy/genome-spy/issues/776). |
| Source, renderer, and cleanup pilots | Native URL and genomic-window publication, shared packed lists, BAM qualities, and columnar mark preparation shipped where measured. Hi-C raster sources use the columnar publication boundary. The production delimited reader uses D3 and the Wasm scanner remains a repository experiment. |
| Verification and compatibility | The paired example audit, representative App and Core interactions, and packed-consumer checks completed. The [verification record](verification.md#final-cutover) describes the checked scope and accepted differences. The consolidated changeset and public docs describe column input and compatibility. |

Deferred work is tracked separately:

- **GenomeSpy v2.0.** Whole-base genomic coordinates and contig bounds
  [#767](https://github.com/genome-spy/genome-spy/issues/767), and a common
  coverage grouping contract
  [#768](https://github.com/genome-spy/genome-spy/issues/768).
- **Storage and operators.** End-to-end dictionaries and their consumers
  [#769](https://github.com/genome-spy/genome-spy/issues/769), packed BAM CIGAR
  [#770](https://github.com/genome-spy/genome-spy/issues/770), Stack temporary
  memory [#771](https://github.com/genome-spy/genome-spy/issues/771), buffered
  Aggregate [#772](https://github.com/genome-spy/genome-spy/issues/772),
  single-use formulas [#775](https://github.com/genome-spy/genome-spy/issues/775),
  and interleaved file provenance
  [#777](https://github.com/genome-spy/genome-spy/issues/777).
- **Inputs and rendering.** Wasm integer parsing
  [#773](https://github.com/genome-spy/genome-spy/issues/773), wide Parquet
  schemas [#774](https://github.com/genome-spy/genome-spy/issues/774), BBI
  decoding [#778](https://github.com/genome-spy/genome-spy/issues/778),
  WebGL point attributes [#779](https://github.com/genome-spy/genome-spy/issues/779),
  and Vega Loader replacement
  [#783](https://github.com/genome-spy/genome-spy/issues/783).
- **App metadata.** Scale member sorting
  [#780](https://github.com/genome-spy/genome-spy/issues/780) and column
  reads for interval scans [#781](https://github.com/genome-spy/genome-spy/issues/781).
- **Execution backends.** The first async subgraph and its revision checks
  [#782](https://github.com/genome-spy/genome-spy/issues/782).

The default tokenizer replacement, a runtime switch between engines,
spec-specific optimizer rules, and a separate engine package were discarded
for this PR. The experimental WebGPU adapter keeps the renderer package's
existing API. The BBI long-contig decode bug is archived as an upstream
correctness finding in the [journal](journal.md#bbi-signed-coordinate-decoding).

The durable [Core architecture](../../packages/core/docs/architecture/views-and-dataflow.md#dataflow-graph)
and [operator guide](../../packages/core/src/data/columnar/README.md) describe
the shipped boundaries. The working documents and the journal remain in
branch history at this closeout revision.
