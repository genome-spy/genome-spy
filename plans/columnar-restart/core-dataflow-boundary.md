# Core–dataflow boundary

Use one complete dataflow engine per Core instance. Core elaborates views and
binds their inputs. The engine owns the resulting graph and publishes settled
results. Core consumes those results for layout, scales, rendering, interaction,
and the embedding API. The engine stays independently executable in Node.

The [headless Core probe](journal.md#test-scoped-core-probe) demonstrated this
division for two views. Its fixture builds the graph explicitly and uses
controlled picking IDs. The production design below covers general spec binding,
source and view lifetime, and readout through the actual renderers. Changes to
execution scheduling across workers, GPU, or remote backends remain in the
existing asynchronous work.
[Asynchronous subgraph design](engine-design.md#future-asynchronous-subgraphs)

## What Core depends on today

| Current callers                                                                                                                                                                                                                                    | What they need from dataflow                                                                                                | Row-engine dependencies to replace                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| [Flow builder](../../packages/core/src/view/flowBuilder.js), [subtree initialization](../../packages/core/src/data/flowInit.js), and [view disposal](../../packages/core/src/view/view.js)                                                         | Attach a view's pipeline, share authorized inputs, resolve the sources it needs, and release those bindings on removal.     | `FlowNode` ancestry, optimizer canonicalization, collector parent walks, and pruning by live children.                             |
| [URL source](../../packages/core/src/data/sources/urlSource.js), [named source](../../packages/core/src/data/sources/namedSource.js), and [lazy sources](../../packages/core/src/data/sources/lazy/singleAxisLazySource.js)                        | Publish accepted data with physical file identity, readiness, and coverage.                                                 | Per-row propagation and reset, file-batch, and completion callbacks.                                                               |
| [Domain inputs](../../packages/core/src/scales/domainInputs.js), [domain planner](../../packages/core/src/scales/domainPlanner.js), and [facet view](../../packages/core/src/view/facetView.js)                                                    | Scan logical values, observe revision and readiness, and enumerate parent facet membership.                                 | Domain methods on the row collector, upstream walks for domain sensitivity, and the collector's map of facet row arrays.           |
| [WebGL buffers](../../packages/core/src/rendering/webgl/rendererResources.js), [WebGPU mark data](../../packages/core/src/rendering/webgpu/webGpuMarkData.js), and [Canvas/SVG mark data](../../packages/core/src/rendering/immediate/markData.js) | Read selected fields in facet and placement order and identify the result and encoding revisions used for cached resources. | Arrays of row objects, identity of those arrays as range keys, and row-based accessors in builders.                                |
| [Picking](../../packages/core/src/genomeSpy/interactionController.js), [point selection restore](../../packages/core/src/paramRuntime/embedParamApi.js), and [view data reads](../../packages/core/src/view/viewMutationApi.js)                    | Resolve a frame-local pick or logical key, and copy only the rows admitted by a scoped read.                                | Current collector's ID and key indexes, hover deduplication by row reference, and truncated reads over materialized row iterators. |
| [App sample identity](../../packages/app/src/sampleView/sampleView.js), [regrouping](../../packages/app/src/sampleView/mergeFacets.js), and [provenance](../../packages/app/src/state/paramProvenanceBridge.js)                                    | Load sample identity, compute grouped tracks, and restore selections from data keys.                                        | App-owned `FlowNode` chains and transform registration, facet-batch traversal, and direct collector indexes.                       |

App's metadata views also register and update sources. Those are real callers of
the source and branch boundary. Core's one-shot `view.data.transform()` starts
its own row chain today. Move it to the same columnar operators in a separate
short-lived graph while preserving its restricted grammar, error locations,
input limit, and detached output.
[Metadata view](../../packages/app/src/sampleView/metadata/metadataView.js),
[one-shot runner](../../packages/core/src/data/runDataTransforms.js),
[public data API](../../packages/core/src/types/embedApi.d.ts)

## Compatibility decisions

Preserve documented API and grammar outcomes and concrete in-repo callers.
Review undocumented behavior when it affects examples, identities, or
extensions. Record any intentional compatibility change with the affected caller
or a test. An implementation detail in an old test is evidence to inspect.

| Behavior                                                                                                    | Proposed decision                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Named dataset ownership, reset, binary load supersession, and propagation before `datasets.load()` resolves | Preserve the public behavior. Keep synchronous named submission at the enclosing Core transaction boundary, as exercised in the probe.                                                             |
| Filter and Formula debounce                                                                                 | Preserve the documented split between delayed replay and immediate evaluation on new input.                                                                                                        |
| Errors and readiness                                                                                        | Keep the documented error reporting and barrier rejection. Distinguish ready empty, pending, and failed results. Commit every changed result of the engine pass before surfacing a branch failure. |
| File, facet, and draw order                                                                                 | Preserve order where it determines results, layout, category domains, or interaction. Review incidental ordering among independent callbacks separately.                                           |
| Stable identity                                                                                             | Preserve authored data keys and correct repeated picks. Replace internal row-object equality and renderer cache keys based on array identity with revision-scoped identities.                      |
| Replay and source loading                                                                                   | Reuse the accepted input when a parameter changes. Keep the public readiness and propagation boundaries. The row control's extra CSV reload in the probe is incidental.                            |
| Direct subscriptions, buffering, and old geometry                                                           | Notify at coherent settlement boundaries. Evaluate renderer retention as display policy with an explicit frame revision. Preserve actual picking and readiness behavior through a test.            |

Keep supported field diagnostics, including authored transform and field
locations. Use the existing diagnostic attachment in Core's bindings. The probe
exercised graph failure states, while the production adapter still needs to
deliver them through the public Core error boundary. A dependent branch error
must reach the existing reporter and reject the outstanding propagation barrier.
A successful sibling's snapshot is installed first. The API already documents
the scope of recovery after an error.
[Embedding errors](../../docs/api/embedding.md#api-object),
[named data](../../docs/api/runtime-state.md),
[formula replay](../../docs/grammar/transform/formula.md),
[filter replay](../../docs/grammar/transform/filter.md)

## Host inputs and graph ownership

**Bind declarations before execution.** Core resolves the data-parent hierarchy,
named data and `publish` scopes, transform output owners, lexical parameter
refs, mark rewrites, and host services. Bind the resulting dependencies in
producer order. The graph's existing `source`, `parameter`, `transform`, and
`collect` methods define that order. Diagnose declaration and dependency errors
during Core binding with their authored location. A named derived relation is a
graph edge. Core aliases its handle within the existing named-data scope. Share
a named source by its resolved declaration identity. Share a loader only when
its source definition and scoped load dependencies agree. Keep resolved scale
dependencies tied to ref identity. Preserve the functions captured by Core's
compiler in both generated and scalar evaluators.
[Graph construction](../../packages/dataflow/src/graph.js),
[named scopes](../../packages/core/src/data/namedDataScope.js),
[expression refs](../../packages/core/src/paramRuntime/expressionRef.js)

**Submit accepted facts.** An owner-scoped Core source binding accepts a ready
table, pending state, or failure after its loader checks generation and
cancellation. Reuse the source's normalization and diagnostic policy. The
ingress helper packs row arrays per physical file and keeps the file metadata on
the blocks. Native inputs can publish immutable blocks under the same storage
contract when their decoder supplies them. Core submits accepted lazy coverage
and data together and supplies the current target as an explicit dependency for
coordinate lookup. Keep viewport readiness distinct from collector readiness.
Use bound source ownership to discover required loads and readiness watchers.
This replaces the old walk through execution nodes.
[Graph updates](../../packages/dataflow/src/graph.js),
[subtree readiness](../../packages/core/src/view/dataReadiness.js),
[coordinate lookup](../../packages/dataflow/src/transforms/coordinateLookup.js)

**Use one Core settlement job.** Submit pending accepted source and scoped-value
changes together in Core's existing reactive scheduler. Apply changed collector
states and accepted value outputs as one publication before observers run. Bind
graph-internal consumers of `values` directly to their producer handles. Publish
host-facing values by accepted value revision, preserving the prior value on
producer failure and leaving persistence policy with Core and App. A scale or
layout change caused by these publications can schedule a subsequent pass
through Core's existing scheduler. Carry the domain-sensitive scale dependencies
needed for domain contribution decisions out of binding, so Core can keep that
policy without inspecting runtime nodes.
[Core reactivity](../../packages/core/docs/architecture/reactivity.md#coherent-synchronous-updates),
[domain inputs](../../packages/core/src/scales/domainInputs.js),
[graph outputs](../../packages/dataflow/src/graph.js)

**Separate current values from deferred replay.** A debounced binding has a
current value and a delayed replay request. A new upstream result must consume
that current value before the timer fires. The standalone test covers a
host-submitted source and parameter together. A separate check through the
ordinary Graph exercised a derived Formula before a Filter. Submitting the new
cutoff immediately replayed the Filter. Holding it back while the upstream
Formula recomputed let the Filter run on the previous cutoff.
[Debounce semantics](../../docs/grammar/transform/formula.md),
[isolated replacement test](../../packages/dataflow-bench/src/reactiveInputs.test.js)

Preserve the existing update path for immediate dependencies. For each debounced
operator binding, let Core submit the latest value without requesting replay. A
new primary or side input can then trigger evaluation with that value. When
Core's timer requests replay, the engine compares the current binding revision
with what the operator last consumed. It can reuse the cached output if the
pending value was already consumed. Core retains timer ownership and cancels the
timer when the view is disposed. Scope this engine input extension to debounced
bindings and validate it with differently timed siblings and a derived input.
The host can keep one scheduler and one dependency graph.

**Dispose the binding and the work it owns.** Core owns view-to-handle and
view-to-subscription lifetimes. Validate removal before changing the view tree,
including derived relations with surviving consumers and a `values` producer
owned by an ancestor. Cancel queued source work and remove owned subscriptions.
Dispose selected graph handles together while shared inputs and surviving
relations stay valid. Use graph dependency validation for the engine edges and
Core ownership for source and view teardown. Establish a validate-only path if
the production mutation preflight needs it. The same ownership and
accepted-publication boundary lets a future async dispatch return in a later
settlement.
[Core mutation preflight](../../packages/core/src/view/containerMutationHelper.js),
[graph disposal](../../packages/dataflow/src/graph.js),
[future completions](engine-design.md#future-asynchronous-subgraphs)

## Collector reads

A Core-owned endpoint has two required operations. The spelling is illustrative
and the interface is internal.

```ts
interface CollectorEndpoint {
  read(): CollectorState;
  observe(listener: (state: CollectorState) => void): () => void;
}
```

A ready state carries the engine snapshot. It already supplies the snapshot
revision, ordered facets and blocks, logical row count, and indexed
`readRow(index)`. Pending and failed states carry readiness and diagnostics.
Core's binding tracks load and scale dependencies separately from the endpoint.
Keep facet membership where the parent grouping produces it, including members
whose child filter returns no rows. Adapt the single unfaceted key at the
consumer boundary. Use logical positions in a publication for iteration and
ranges, then resolve selections back to physical rows in each block.
[Snapshot](../../packages/dataflow/src/collector.js),
[block representation](../../packages/dataflow/src/block.js),
[facet lifecycle](../../packages/core/docs/architecture/views-and-dataflow.md#dataflow-graph)

- **Field reads.** Bind the actual encoded fields or expression dependencies
  once per block, using the shared field and nested-column readers. Retain
  existing dense-column access, selection order, missing-value behavior, and
  access to typed storage where the consumer can use it. Core keeps its domain
  reduction and renderer-specific encoding. Keep encoder input and scale
  revisions in their cache keys. Use the existing expression semantics for
  expressions that genuinely observe a record and account for those row reads in
  measurements.
- **Individual rows.** Build ID and authored-key lookup against logical
  positions in the same snapshot. Make the index lazy or reuse a renderer's
  resolved positions where the measured caller warrants it. Tie a picking result
  to its rendered snapshot and placement. Record that mapping when the picking
  frame is prepared. Retain it until the pixel read resolves or is invalidated.
  Invalidate outstanding picks when the relevant publication or frame changes.
  Preserve hover deduplication with mark, facet, snapshot, and ID. For public
  scoped reads, test membership through bound values when possible, stop after
  the first extra match, and apply the existing detached copy and ID-removal
  rules to returned records.
- **Consumer-specific state.** Cache domains and viewport indexes with their
  bound accessors in Core. The renderer owns encoded attributes, placement
  ranges, buffers, and glyphs. App keeps provenance keys and group membership.
  Pass `sampleCount` through the facet metadata produced by `mergeFacets`,
  including members with zero rows.

DuckDB provides a precedent for treating selection and physical storage as
separate parts of a vector read. Arrow's nested layouts illustrate why
definition and presence belong with the underlying columns. GenomeSpy can reuse
its current block and field readers and preserve the JavaScript missing-value
contract.
[DuckDB execution format](https://duckdb.org/docs/1.5/internals/vector),
[Arrow columnar format](https://arrow.apache.org/docs/22.0/format/Columnar.html)

## First renderer check

The authored GFF3 geometry uses `seq_id`, `start`, `end`, and `_lane`. The
coding rect adds the nominal `type` field, and the text layers add `label`. Bind
the actual encoded fields after Core's locus rewrite. Keep picking IDs as
another requested field. Transcript publications retain `_child_features` for
downstream expansion and possible record reads. Ordinary geometry can leave
these nested values in storage.
[GFF3 spec](../../examples/docs/examples/genomic-data/gff3-gene-annotations.json),
[locus rewrite](../../packages/core/src/view/flowBuilder.js)

Start with the WebGL rules, rects, and text of that spec. Change their shared
builder input to consume logical facet ranges and the values needed for
attributes. Text can count characters from the label column and then use the
same bound label reader for vertex generation. Verify the remaining WebGL mark
builders through the same interface. Trace WebGPU through `getPackedMarkData()`
and its existing renderer adapter. Use the renderer's public buffer or mark
input boundary and identify any fields it still requires Core to gather. Canvas
and SVG share an occurrence reader. Keep that reader's facet selection and
placement semantics while evaluating its needed values.
[WebGL batch writer](../../packages/core/src/rendering/webgl/gl/dataToVertices.js),
[text geometry](../../packages/core/src/rendering/webgl/marks/text.js),
[WebGPU mark data](../../packages/core/src/rendering/webgpu/webGpuMarkData.js),
[immediate data](../../packages/core/src/rendering/immediate/markData.js)

The standalone loaded GFF3 window published prepared ordinary inputs in 7.84 ms
and materialized all six collectors in another 22.45 ms. These are separate
diagnostics for the standalone path. A production trace should count row
materializations, visited columns, and bytes gathered, then measure decoding,
packing, settlement, domain scans, attribute or glyph preparation, uploads, and
the first ready frame separately. Use the same two windows and a covered pan.
Include one real transcript pick so the comparison covers an intentional row
read. [GFF3 measurements](journal.md#sharing-packed-list-selections)

## Cutover and comparison

1. **Separate Core readout from row execution.** Extract the endpoint and read
   operations through real scale, renderer, picking, and embedding callers. Keep
   the row engine's native reads while testing the new seam. Use the headless
   probe and GFF3 draw preparation to prove the shape. Include an expression
   encoding and a facet whose child rows filter to empty. Tentative commit
   `refactor(core): separate collector reads from row execution`.
2. **Bind the complete columnar graph.** Use existing view elaboration and
   source lifetimes to construct one candidate graph. Exercise named side
   replacement, derived values, scoped scale replay, debounced input arrival,
   lazy coverage, error reporting, shared source ownership, and subtree removal.
   Adapt App sample identity, metadata sources, and regrouping to the same host
   boundary. Verify provenance restore on ChromHMM, parameter-only replay on
   ASCAT, and GFF3 plus a second renderer path. Tentative commit
   `refactor(core): bind a complete columnar graph`.
3. **Verify and remove the row executor.** Compare the ordinary columnar route
   on the restart branch against the pinned row worktree. Verify renderer and
   API parity through the existing
   [cutover checks](verification.md#core-cutover) before landing the switch and
   removal together. Decide which reachable `@genome-spy/core/data/*` imports
   are supported and migrate App's direct imports. Confirm the packaged Core
   entry points work with the private engine workspace and document any approved
   compatibility changes. Tentative commit
   `refactor(core): switch dataflow execution to columns`.
   [Core export map](../../packages/core/package.json)

Use the pinned row worktree as the default comparison. A private selector is
worth adding if a concrete renderer-level comparison needs same-build controls
and both engines can bind to the interface with thin adapters. Choose the full
engine before any graph is built and retire the selector with the row engine. A
selector alone cannot abstract today's builder, which constructs row operators
and walks row dependencies. The shared interface should survive deletion of the
row builder, its adapter, and its replay machinery. Keep snapshot consumers
unaware of engine selection and keep both comparison arms on their native
storage.
[PoC execution-boundary findings](poc-reference.md#first-slice-architecture-review)

Before implementation review, agree on the scoped graph update for deferred
replay. Confirm where each production renderer can associate its picking buffer
with the snapshots actually rendered. Inventory uses of the exported row-source
and transform internals before deciding their compatibility treatment. Favor
documented extensions and concrete supported callers when choosing what to carry
forward. Representation tuning can continue in the standalone engine once the
real callers confirm the boundary.
