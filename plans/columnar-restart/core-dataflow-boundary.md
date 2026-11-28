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
[Graph construction](../../packages/core/src/data/columnar/graph.js),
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
Start from Core's existing visibility and output-owner traversal. It keeps a
hidden `values` producer active when a visible consumer uses the output only
through a scale, encoding, or computed parameter. Follow the required views'
bound source handles in place of the old walk through execution nodes.
[Graph updates](../../packages/core/src/data/columnar/graph.js),
[producer activation](../../packages/core/src/genomeSpy/viewDataInit.js),
[subtree readiness](../../packages/core/src/view/dataReadiness.js),
[coordinate lookup](../../packages/core/src/data/columnar/transforms/coordinateLookup.js)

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
[graph outputs](../../packages/core/src/data/columnar/graph.js)

**Separate current values from deferred replay.** Keep each parameter edge
direct, whether it comes from a scoped Core ref or a `values` producer. Today
both kinds of edge enter the same cache dependency check. In a standalone
Formula-to-Filter check, submitting a new cutoff immediately replayed the
Filter. Holding back the cutoff let a fresh Formula result reach the Filter with
the old value. A direct `values` edge can cause the same early replay.
[Debounce semantics](../../docs/grammar/transform/formula.md),
[graph dependency check](../../packages/core/src/data/columnar/graph.js),
[isolated replacement test](../../packages/dataflow-bench/src/reactiveInputs.test.js)

Keep immediate consumers on the existing update path. For each debounced
operator, track the accepted revisions of its bound values and the revisions its
last evaluation consumed. An initial evaluation or a fresh primary or side
relation consumes the latest values available in that pass. A value-only change
keeps the cached result. Settlement reports when the operator has a new pending
replay revision and when fresh input satisfies it. A `values` producer's equal
output or failure retains its accepted revision. Producer errors still follow
the ordinary reporting path.

`Graph.transform()` accepts `deferReplay` on a consumer binding. Settlement
reports a pending version in `replays`, or `null` when it clears that request.
`replayRequests` admits a specific version for a consumer. Core owns one timer
per debounced operator. Restart it on a newer unconsumed revision and cancel it
when the operator consumes that revision on fresh input or the view is disposed.
Expiry queues a replay through the same settlement job for the pending revision.
Settlement skips the request when that revision was already consumed or a newer
revision restarted the delay. A graph-produced value is available directly to
consumers in the pass that produces it. Core uses the settled replay requests to
manage timers. `whenPropagated()` covers the scheduled replay once it is queued.
Waiting for expiry is outside the barrier.
[Existing replay contract](../../packages/core/docs/architecture/reactivity.md#coherent-synchronous-updates)

A future asynchronous subgraph can submit its completion in a later synchronous
settlement. Downstream consumers handle fresh relations and accepted `values`
through the same rules. For an operator that runs asynchronously, record the
revisions consumed by the invocation and accept its result while that invocation
is current. A value awaiting its replay timer leaves the invocation eligible.
Fresh input, an admitted replay, or disposal can supersede it under the
[async acceptance rules](engine-design.md#future-asynchronous-subgraphs).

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
[graph disposal](../../packages/core/src/data/columnar/graph.js),
[future completions](engine-design.md#future-asynchronous-subgraphs)

## Collector reads

Define the internal boundary around the reads Core callers make. A view's
endpoint exposes the current publication status, its revision and row count when
ready, and a subscription with an unsubscribe operation. Pending is explicit and
failures carry diagnostics. The view binding tracks load and scale dependencies
separately. Core callers use these reads.

| Caller                              | Read operation                                                                                                                                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scale inputs                        | Scan values for a bound field or expression over the publication or a requested facet range.                                                                                                               |
| Facet layout and render preparation | Enumerate facets and their logical ranges in presentation order. Prepare the fields and encoding values a builder needs over those ranges. Key prepared data by endpoint, publication revision, and range. |
| Picking and selection restore       | Resolve an individual logical position, record ID, or authored key in the relevant publication.                                                                                                            |
| Scoped data API                     | Traverse rows and apply the scope match and limit before copying admitted records.                                                                                                                         |

Keep facet membership at the parent grouping, including members whose child
filter returns no rows. Adapt the single unfaceted key at the consumer boundary.
Use logical positions for iteration and ranges.
[Facet lifecycle](../../packages/core/docs/architecture/views-and-dataflow.md#dataflow-graph)

Keep the endpoint identity stable for its bound lifetime. Install the changed
states for the whole settlement, then deliver ready-data callbacks to consumers
with readable results, including ready empty results. Route pending and failed
states through readiness and error handling. Domain invalidation has its own
contract because an accessor can change while the publication revision stays the
same. Keep lazy coverage tied to bound source lifetimes.
[Mark data initialization](../../packages/core/src/data/flowInit.js),
[domain subscriptions](../../packages/core/src/scales/domainInputs.js),
[lazy readiness](../../packages/core/src/view/dataReadiness.js)

The preparatory refactor serves these reads from native row arrays, the
collector's `dataRevision`, and its existing observers and lookups. The row
collector resets its facet map in place, so validate the revision on reads that
outlive preparation. Keep array access inside read preparation and retain the
existing row loops there. At cutover, use the columnar `Snapshot` and its native
block and selection readers inside the same read operations. Keep column blocks
out of the common contract. Deleting the row adapter should leave the callers'
read requests and ownership intact.
[Row collector](../../packages/core/src/data/collector.js),
[columnar snapshot](../../packages/core/src/data/columnar/collector.js),
[block representation](../../packages/core/src/data/columnar/block.js)

- **Field reads.** Bind the actual encoded fields or expression dependencies
  once per storage batch. The columnar path uses the shared field and
  nested-column readers, preserving dense-column access, selection order,
  missing-value behavior, and typed storage for consumers that can use it. Core
  keeps its domain reduction and renderer-specific encoding. Keep encoder input
  and scale revisions in their cache keys. Use the existing expression semantics
  when an expression observes a record and account for those row reads in
  measurements.
- **Individual rows.** Build ID and authored-key lookup against logical
  positions in the same snapshot. Make the index lazy or reuse a renderer's
  resolved positions where the measured caller warrants it. The renderer owns
  the snapshot and placement mapping for the lifetime of the cached picking
  framebuffer. Each explicit or hover read captures its frame's mapping. Keep it
  alive through outstanding pixel reads and invalidate those reads when the
  relevant publication or frame changes. A new pick before repaint reads the
  latest completed frame with that frame's own snapshot and placement while the
  frame is valid. Preserve record IDs used by keyless selections, including
  programmatic selections on non-pickable marks. Hover deduplication uses mark,
  facet, snapshot, and ID. For scoped reads, test membership through bound
  values when possible, stop after the first extra match, and apply the existing
  detached copy and ID-removal rules.
  [WebGL picks](../../packages/core/src/rendering/webgl/renderCoordinator.js),
  [WebGPU picks](../../packages/core/src/rendering/webgpu/webGpuRenderCoordinator.js),
  [selection identity](../../packages/core/src/selection/selection.js)

- **Consumer-specific state.** Cache domains and viewport indexes with their
  bound accessors in Core. The renderer owns encoded attributes, placement
  ranges, buffers, and glyphs. Use publication and logical facet or placement
  range as cache keys in WebGPU and Canvas. Core's view binding supplies the
  resolved locus mappings used by tooltips. App keeps provenance keys and group
  membership and uses the same endpoint for facet-scoped datum access. Pass
  `sampleCount` through the facet metadata produced by `mergeFacets`, including
  members with zero rows.
  [WebGPU ranges](../../packages/core/src/rendering/webgpu/webGpuMarkData.js),
  [Canvas index](../../packages/core/src/rendering/canvas2d/canvasXIndexManager.js),
  [tooltip coordinate mappings](../../packages/core/src/tooltip/tooltipContext.js),
  [App datum lookup](../../packages/app/src/sampleView/datumLookup.js)

The App provenance bridge now reads keys and listens for ready data through
`DataReadout`. Core shares key validation and duplicate diagnostics across
engines. The columnar lookup indexes logical row positions and reads matching
records from the current snapshot.
[Keyed provenance results](journal.md#app-keyed-selection-and-provenance)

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

WebGL's shared geometry builders now consume settled blocks in facet and logical
row order. Single-field attributes use bound column readers. Text reuses the
bound label reader for character counting and vertex generation.
Record-dependent encodings use the ordinary accessor with a record assembled on
demand. Row batches and column blocks share the same vertex writers and range
indexing. The GFF3 check compares the prepared attributes from both inputs
through the actual WebGL delegates. It uses the row lazy source upstream of the
native column input check.
[Geometry results](journal.md#native-webgl-preparation)

Give WebGPU and the immediate renderers a sized facet read with stable identity
within a publication. The row readout can lend its existing arrays. The columnar
readout iterates the snapshot in logical order. WebGPU gathers into the packed
array it already passes to Core's mark adapter for encoding into typed channels.
Build x indexes over intervals in that packed array and retain an empty range
for each empty placement. Canvas and SVG share the occurrence reader and can
prepare a facet array once per publication for their draw loops. Compare a
faceted spec with an empty child through the pinned row and columnar routes,
including picking after replacing the data.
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

### Lazy browser proof

Reuse the existing lazy loaders, their accepted file batches, domain
subscriptions, coverage checks, and cancellation. The columnar ingress should
recognize startup and invalidation completions without coverage as pending.
Successful windows enter the same block publication and settlement path as eager
sources. Core retains ownership of coverage and loading errors. Pack list-shaped
source records using the existing root-list representation. Bind the existing
Flatten and Pileup kernels through the ordinary transform registry for the
authored GFF3 pipeline. Bind the generated axis and legend operators through the
same registry. Core supplies font measurements and the axis geometry from its
resolved scale and layout parameters.

Expose the source dependencies of a bound output by following the graph's
existing primary, side, and produced-value edges. Use those source objects for
the same viewport readiness and loading status checks used by the row route, and
observe the output readout to wait for settlement. This gives shared inputs and
side sources one authoritative dependency graph. Keep source adaptation and
viewport policy outside the columnar engine.

Share Core's `chrom`/`pos` encoding rewrite between the two binders. The row
builder instantiates its existing transform and the columnar binder uses its
linearization operator with offsets from the same resolved assembly. Apply the
rewrites after binding the view graph so siblings still see the authored
encoding during binding.

Verify the authored GFF3 example in Chromium using identical cached file and
index responses. Compare with the pinned row checkout on open, a covered pan,
replacement, and a real transcript pick. Assert the lazy wait tracks a published
columnar result, including an empty result, and rejects a relevant source
failure. The proof keeps the lazy decoders' row emissions.
[GFF3 browser results](journal.md#lazy-gff3-browser-proof)

## Cutover and comparison

1. **Separate Core readout from row execution.** The existing collector serves
   `DataReadout` to scale, renderer, picking, and embedding callers. The
   ordinary row route passed the headless checks, including an expression
   encoding and an empty child facet. GFF3 matched the pre-refactor geometry and
   showed comparable preparation costs. This revision is the pinned Core row
   control. [Readout](../../packages/core/src/data/dataReadout.d.ts) ·
   [Measurements](journal.md#row-only-readout)
2. **Bind the complete columnar graph.** Use existing view elaboration and
   source lifetimes to construct one candidate graph. Exercise named side
   replacement, hidden value producers, scoped scale replay, debounce from host
   refs and `values`, lazy coverage, error reporting, shared source ownership,
   and subtree removal. Adapt App sample identity, metadata sources, and
   regrouping to the same host boundary. Verify provenance restore on ChromHMM,
   parameter-only replay on ASCAT, and GFF3 plus a second renderer path. The
   package layout and engine's deferred replay are in place. Tentative commit
   `refactor(core): bind a complete columnar graph`. The eager headless route
   now binds the authored fixture, accepts Core loader publications, and runs
   Core-owned timers. Chromium exercises the normal browser lifecycle, including
   WebGL drawing and picking after replay. Authored GFF3 and indexed FASTA run
   through the lazy loaders. The example sweep established the current headless
   and WebGL parity baseline. The authored two-CSV regression verifies sibling
   publication and recovery with both shared and per-branch reductions. Live
   insertion and first-show activation use the same binding and source ownership
   as startup. New collectors and value outputs stay pending during font and
   source initialization while existing views continue to settle. The mutation
   receives errors from the first settlement and owns rollback.
   [Live insertion results](journal.md#live-columnar-subtree-insertion) ·
   [App integration inventory](#app-integration-required-for-cutover) ·
   [Headless binding results](journal.md#authored-eager-core-binding) ·
   [Eager browser proof](journal.md#eager-browser-proof)
3. **Verify and remove the row executor.** Compare the ordinary columnar route
   on the restart branch against the pinned row worktree. Verify renderer and
   API parity through the existing
   [cutover checks](verification.md#core-cutover) before landing the switch and
   removal together. Decide which reachable `@genome-spy/core/data/*` imports
   are supported and migrate App's direct imports. Verify Core's packaged entry
   points from a fresh consumer and document any approved compatibility changes.
   Tentative commit `refactor(core): switch dataflow execution to columns`.
   [Core export map](../../packages/core/package.json)

Pin the verified row-only commit in a separate worktree for Core comparisons.
Run the same specs, data, and interactions through each checkout's ordinary
entry points and native storage. Consider a temporary private selector only if a
concrete renderer-level comparison needs same-build controls and both engines
can bind with thin adapters. Such a selector chooses the full engine before
graph construction and retires with the row engine. The boundary survives
deletion of the row builder, its adapter, and its replay machinery.
[PoC execution-boundary findings](poc-reference.md#first-slice-architecture-review)

Core ships the engine under `src/data/columnar` using the existing build and
declaration steps. The private `@genome-spy/dataflow` workspace forwards to the
same source for Node tests and benchmarks. Use package-local relative imports
from production Core. The [package experiment](journal.md#binding-prerequisites)
verified a temporary engine import through Core's packed entries from a fresh
consumer. [Standalone entry](../../packages/dataflow/src/index.js),
[Core build](../../packages/core/scripts/build.mjs),
[Core prepack](../../packages/core/scripts/prepack.mjs)

Inventory uses of the exported row-source and transform internals before
deciding their compatibility treatment. Favor documented extensions and concrete
supported callers. Representation tuning can continue in isolation once the real
callers confirm the boundary.

### Core compatibility bindings

- Record selection filters use Core's selection predicate compiler. An authored
  upstream `identifier` supplies the same IDs to the selecting branch and its
  consumers. The mark still assigns private IDs where needed.
- Scored labels use the resolved scale mapping and computed axis length. Core
  gets domain-sensitive channels from the primary graph path, so a viewport
  change avoids feedback through the scale's data-domain subscriptions.
- Two-axis displacement uses both resolved axis geometries and the Core
  animator. Row and columnar execution share solver initialization, frame
  budgets, and display interpolation. Keyed placement carries across input
  revisions, and each changed frame publishes fresh offset columns.
- The remaining Core registry entries bind the existing columnar operators.
  Coordinate lookup receives the target domain separately from the loaded
  domain, which travels with the accepted raw side publication. Transforms on
  the side input can change its rows without changing the loading coverage.

[Core compatibility results](journal.md#remaining-core-compatibility-bindings)

### App integration required for cutover

A headless SampleView already binds and partitions detail tracks by the sample
channel. Implicit identity extraction works through the existing sample domain.
The App provenance bridge also reads saved selection keys and observes ready
publications through `DataReadout`. The remaining production callers are in
SampleView and its generated views.

1. **Sample identity.** Replace the owner-local `createChain` and its
   `ProcessSampleIdentity` collector with an App-owned identity load using a
   shared source-loading boundary. Keep the ordered, string-normalized sample
   IDs, display-name fallback, and stable index numbers. Load explicit IDs
   before initial metadata and preserve disposal and rollback on failed
   insertion. Confirm that implicit identity is extracted once from the main
   sample subtree and that an explicit sample with zero detail rows still exists
   in the cohort.
   [SampleView identity](../../packages/app/src/sampleView/sampleView.js#L951),
   [App attachment](../../packages/app/src/app.js#L411)
2. **Generated sidebar data.** The group, label, and metadata views already
   declare named datasets. Publish them through the shared named-data boundary
   and initialize newly generated metadata children and guides through Core's
   existing subtree lifecycle. Read measured label widths from ready
   publications. Verify first-show activation, metadata updates during a pending
   build, the group column appearing after grouping, and scales and guides
   becoming ready before the metadata gate opens.
   [Sample labels](../../packages/app/src/sampleView/sampleLabelView.js#L108),
   [Group chrome](../../packages/app/src/sampleView/sampleGroupView.js#L303),
   [Metadata lifecycle](../../packages/app/src/sampleView/metadata/metadataView.js#L322)
3. **Aggregate tracks.** Bind the existing columnar `mergeFacets` to an
   explicitly sample-partitioned input with each member sorted by the resolved
   merge field. Detail-track facets already work at the unit endpoint. Summary
   branches can inherit upstream data before that endpoint, so the summary
   binding must obtain or establish the partition and order it consumes. App
   supplies the ordered leaf memberships as a scoped graph input. Use the same
   group order for published facet IDs and summary placement, including the
   initial cohort, regrouping, visibility changes, and lazy replacements.
   Resolve the documented `sampleCount` name from the current facet when binding
   aggregate-track expressions. The isolated Merge, Coverage, and Formula path
   already does this through facet metadata. Count membership even when a sample
   has no rows in the current window. Verify layered summaries and normalization
   on unequal-sized groups.
   [Generated summary views](../../packages/app/src/sampleView/sampleView.js#L2054),
   [Row merge](../../packages/app/src/sampleView/mergeFacets.js#L138),
   [Columnar merge](../../packages/core/src/data/columnar/transforms/mergeFacets.js#L148),
   [Facet expression test](../../packages/dataflow-bench/src/reactiveInputs.test.js#L24)
4. **View-backed attributes.** Move point-at-locus lookups, interval
   aggregations, and feature-field enumeration onto `DataReadout.getFacetRows`
   and `getFacetBatches`. The existing interval traversal accepts iterables.
   Read the current publication after the existing visibility and lazy-readiness
   gates. Verify point and half-open interval behavior, missing samples,
   feature-value filters, and replay at a different viewport.
   [Point lookup](../../packages/app/src/sampleView/datumLookup.js),
   [Interval aggregation](../../packages/app/src/sampleView/attributeAggregation/attributeAccessors.js),
   [Feature fields](../../packages/app/src/sampleView/selectionFeatureFieldValues.js),
   [Readiness](../../packages/app/src/sampleView/sampleView.js#L442)

#### Implementation order

- Use the ready publication for view-backed attributes. The existing facet
  iterator covers interval hits and point lookup, including row order for
  overlapping features.
  `refactor(app): read sample attributes from published data`
- Write generated sidebar rows to the dataset owner before activation. Use
  Core's ordinary initialization for the rebuilt metadata views and guides.
  Sample labels read their measured width from the accepted publication.
  `refactor(app): publish generated tracks through named data`
- Load explicit identity as one owner-local input through Core's source loading
  contract. App sets the cohort after successful load and handles failure,
  disposal, and bootstrap before metadata. Metadata-backed identity continues to
  use its adapter. `refactor(app): load sample identity outside the view graph`
- Bind generated aggregate tracks as ordinary graph relations. The App supplies
  ordered leaf memberships, the sample field, and the positional field to the
  generated view. Core binds a Collect and the existing MergeFacets relation.
  Track the facet expression scope along the data path so a child with its own
  source and a shadowing parameter use their ordinary scopes. Both engines use
  the same order of nonempty cohort leaves for merge and layout. Samples that
  have no input rows still count toward their leaf's size.
  `refactor(app): bind sample summaries to the columnar graph`

Use a private App fixture that selects the complete columnar graph at the
existing Core initialization boundary. Verify real App startup, metadata
changes, grouping, and undo or bookmark restore. Exercise the
[paired App benchmarks](verification.md#paired-app-benchmarks) for ASCAT S96 and
S100 and the ChromHMM lazy-window and regrouping workflow. The final cutover
also needs the broader Core renderer and interaction matrix.
