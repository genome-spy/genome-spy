# Execution and live views

**Historical experiments.** Use `codex/async-subgraph-lab` at `59d0632d0`
for the demos and private placement APIs below. For current worker setup,
see [embedding](../../docs/api/embedding.md#experimental-worker-execution).

These are design options for the [checkpoints](async-subgraph-plan.md). The
section numbers below are local to this note. At the first checkpoint, use a
fixed placement in the development page and only the single-output settlement
path in section 2. Revisit the rest after trying the demo.

- Use the dependency and ownership rules in sections 1 and 3 for the live
  histograms in 2b and 2c. Keep the placement hook private.
- Evaluate publication groups and the display changes in section 4 with the
  long-read pileup.
- Decide on embedding options and supported API guarantees at the packaging
  review. Keep the public spec and operator interfaces unchanged.

## 1. Bind a logical graph once

Use [ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
as the only place that resolves data parents, named inputs, side relations,
facet bindings, transform origins and scoped references. Keep its ownership
sets. Preserve logical edges in the host
[Graph](../../packages/core/src/data/columnar/graph.js) even when execution
moves. A disconnected synthetic source would hide inputs from `primaryPath`,
`sourceDependencies`, dictionary hints, field diagnostics and removal checks.

### View grammar in 4b

Start with one optional property on a view. For example, a count view can
request a worker while its sibling keeps the points and brush local.

```json
{
  "execution": "worker",
  "transform": [
    { "type": "filter", "param": "brush", "fields": { "x": "x", "y": "sin" } },
    { "type": "aggregate" }
  ],
  "mark": "text",
  "encoding": { "text": { "field": "count" } }
}
```

- Omission inherits the context of the primary input. A root or independent
  source starts on the main thread. Resolve named data using its bound
  producer. A lookup side input does not determine the region.
- An explicit `"worker"` starts a new logical region, including on a child
  of another worker view. `"main"` returns to local execution. The choice
  covers authored table transforms. Source loading, guides, picking,
  final view collectors and rendering stay local.
- The embedding runtime owns physical workers. Initially use one worker
  per explicit region and route inter-region results via the host. A
  nested region requires an export of its parent's input to that child.
  It keeps the previous result visible until the upstream result is current.
- Local execution and synchronous completion are separate concepts.
  Future intrinsically asynchronous transforms may run on either thread.
  The current worker runner still requires ordinary synchronous operators.
- Keep the existing handle-level API for precise cuts inside a pipeline.
  Defer grammar controls on individual transforms or sources, worker IDs,
  a placement callback and any cost model. Bind placement once, including
  on insertion. Check generated operations and host services explicitly.

### Graph ownership and possible extensions

- Record a recipe only for placed operations. Assign monotonically increasing
  IDs for relations, parameters, inputs and outputs within the embed. Map graph
  symbols to IDs locally. Use
  [view identity](../../packages/core/src/view/viewIdentityRegistry.js) for
  diagnostics. Keep distinct parameter handles even for equal names in different
  lexical scopes.
- Walk primary, side and produced-value edges of each requested output back to
  external inputs. Cache this dependency list for its lifetime. Share internal
  nodes by handle. An output is any edge needed outside, including an
  intermediate with a newly attached local consumer. Maintain internal edges for
  ownership even when only the final output crosses the boundary.
- Group connected operations with the same placement at installation. Freeze
  membership of installed nodes. If a new lookup joins two existing partitions,
  append it to the primary partition and route its side input through a host
  export from the other. Preflight the resulting partition graph. Reject a cycle
  before making changes and report the operation and authored location.
  Independent partitions may share one worker. A local consumer of a completed
  output can supply a later partition in another settlement.
- Avoid an automatic cost model. Explicit placement must either work or report
  an error when worker execution is enabled. Keep transport out of the
  engine as required by the
  [dataflow import rules](../../.dependency-cruiser.dataflow.js).

## 2. Synchronous evaluation with deferred results

**Checkpoint 1b.** The graph tracks the active request, latest demand and
published result separately. Parameter changes can coalesce. A successful
completion for the same table advances local descendants while the next request
runs. No readout changes are needed for this isolated branch. A new table, even
with identical rows, breaks continuity in this prototype. Checkpoint 2a
distinguishes the selection from its input publication. A filter may select
different rows on every gesture without changing the table that owns the
columns.

**Checkpoint 2b.** A settlement can carry multiple replies keyed by output. The
graph matches the active request of each output independently. The binding
installs all changed snapshots before notifying any observer. A batch alone
gives no guarantee that requests sampled the same brush.

The [histogram demo](../../packages/core/async-demo/histograms.js) tries two
policies. Independent workers can advance as soon as each finishes. A
[pair of workers](../../packages/core/async-demo/publication.js) can instead
withhold the first reply until the second arrives. Both workers then sample the
latest waiting brush in the same pass. Comparing the host's immutable interval
value by identity checks that both requests used the same gesture. The demo
checks the shared scoped parameter reference during installation. Each transform
has its own graph handle, and each worker receives a clone.

- Both displays can lag while continuing to make progress. The
  [journal](journal.md#checkpoint-2b-coordinate-two-histograms) records the
  observed differences between paired and independent publication.
- The total is a stricter consumer. It reads the two published distributions
  only when both belong to the live brush. A displayed number identifies a brush
  value within one embed. A readout revision identifies a settlement. Neither
  alone establishes freshness for arbitrary joins.
- Fail a paired computation together. Superseded failures leave the previous
  pair visible, and the next gesture can recover from a current computation
  error. A broken transport retires the pair. Independent branches fail in
  isolation. Local points and full distributions keep working.

Use paired publication when comparing distributions for a single population.
Keep unrelated work independent. The live-edit experiment below changes the
membership of a pair with a common input lifetime. Before arbitrary joins,
attach freshness to the actual dependency publications and check it at
consumption. The 2b strict check lives in the demo.

**Checkpoint 2d.** The [async lookup](../../packages/core/async-demo/join.js)
uses a promise on the main thread. Graph tracks which relations still display
progress in this settlement, including cached named tables. Joins wait when
either input carries progress. The
[journal](journal.md#checkpoint-2d-join-a-delayed-result-on-the-main-thread)
records the limits for debounced inputs and produced values. The remaining
design below is a proposal. Revisit grouping before extending placement.

Extend the graph at the point where `#evaluate` would call `#runTransform`. Keep
a placement record for selected handles alongside the existing node metadata. A
request for a remote result evaluates its **external** dependencies locally,
never the intermediate operator bodies. The runner constructs a second ordinary
graph for just those bodies. Its inputs are local sources and parameters and its
exports are collectors. It has no placements of its own.

Use existing result and parameter identities for equality in the host graph.
Allocate integer versions only for messages. Keep the host's settlement revision
for installed snapshots. Worker revision numbers are local.

| Event                            | Graph action                                                                                                           | Host action                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Input or parameter update        | Apply all updates before evaluating any reply. Compare dependencies of each demanded output.                           | Queue one synchronous settlement on the existing reactive runtime.                       |
| Required table pending or failed | Invalidate affected requests and propagate the upstream outcome.                                                       | Cancel obsolete I/O where possible. Do not dispatch that output.                         |
| New runnable dependencies        | Start work or replace waiting demand. Keep a compatible publication during brush changes.                              | Dispatch input snapshots after settlement, outside the graph.                            |
| Same invocation still pending    | Keep it eligible. Do not issue it again.                                                                               | Ignore unrelated settlements.                                                            |
| Reply or error                   | Match the active request and input. Permit progressive success for the brush. Only current errors can fail the branch. | Submit a completion to the next settlement, never call a readout from a message handler. |
| Removal or replacement           | Retire the instance and its pending outputs synchronously.                                                             | Release local work, send ordered cleanup and ignore late replies.                        |

Add an optional `completions` input to `Graph.settle()` and return dispatch
requests alongside collector, value and replay changes. Each request pairs
output tickets with the external input handles and their current revisions. A
controllable runner captures those requests in tests and resolves them in any
order. Success with no rows is ready. A current failure carries the original
node and location, clears affected pending work and allows recovery on new
input. Preserve successful independent endpoints.

Carry the input source handles and load generations with each dispatched
request. The binding currently associates `UrlSource` errors only with loads in
the same settlement. Keep provenance on accepted results and local descendants
through `#publicationLoads` for later domain failures. Verify the source
generation before reporting a processing error. Test a delayed failure on one
URL-fed branch while its sibling succeeds, then replace the URL and deliver the
old error. It must leave the new load untouched.

A completion can arrive while no collector observes its output. Keep at most one
matching reply until demand resumes and recheck the inputs then. Retire that
reply with its output. A fatal transport failure retires the active and waiting
work together. Keep the affected branch failed until disposal.

**Publication groups.** Within a partition, group runnable outputs affected by
the same changed input. Merge overlapping groups. A new BAM window changes
depth, read lanes and mismatch counts together. A change to `minBaseQuality`
alone affects the mismatches. If it changes during a window update, stage the
still-current depth and lanes until the new mismatch results arrive. Install all
current outcomes, including failures, in one pass. Remove retired or blocked
outputs from the wait. A blocked output follows its upstream state. Independent
branches can publish immediately.

Return every requested outcome using `Graph.read()`, including results unchanged
since the previous worker pass. The changed-collector map alone can omit data
that the host discarded. Optimize later using acknowledged per-output versions
if measurements justify the bookkeeping.

**Reactivity.** Reuse
[scoped scheduling](../../packages/core/docs/architecture/reactivity.md). Keep a
debounced transform on the host initially and place the cut immediately after
it. Waiting for its timer leaves the previous invocation eligible. A fresh table
or admitted replay consumes current parameter values. Reject an explicit request
to move an internal timer until the worker has equivalent replay support. Source
debounce is separate. Keep `publish` and `values` as local adapters over
returned relations. Preserve `values` equality and last accepted value on
failure. Where a producer is waiting specifically for an async result, propagate
that pending dependency through graph-bound parameter edges before the ordinary
last-value fallback. Preserve the existing public value until a new value is
accepted. Test equal output resumption.

## 3. Mutate the existing graph

**Checkpoint 2c.** The [live demo](../../packages/core/async-demo/histograms.js)
uses the existing view mutation API. The depth layer owns the two worker
operators. Its bar and label children consume the output locally. A view
disposer stops its worker after the binding retires the output handle. Drop a
removed member's held reply and release the survivor's reply in a microtask
after disposal. A replacement runs independently until both readouts match the
live brush. Subsequent gestures can use paired publication again.

For newly attached eager collectors, wait for a compatible first result on an
active primary path. Settle that wait after observer notification so an
exception reaches insertion rollback. Continuous gestures need only produce
progress for insertion to finish. See the
[ownership rules](../../packages/core/docs/architecture/views-and-dataflow.md#experimental-asynchronous-transforms)
and [journal](journal.md#checkpoint-2c-edit-a-live-histogram).

The broader cases below remain design work. The prototype uses a dedicated
worker per span. It does not extend running worker graphs, coordinate suspended
group members, or track readiness through side inputs and produced values.

Choose ordered additions and removals. The binding already attaches views to
immutable input edges and caches dependencies for the lifetime of each relation.
Rebuilding the whole partition would reopen sources and invalidate unrelated
caches. Do not add a general graph diff or arbitrary rewiring API.

1. **Insert or reveal.** Resolve the same visible producer paths as
   [viewDataInit](../../packages/core/src/genomeSpy/viewDataInit.js). Pass
   prospective insertion scope from
   [viewMutationApi](../../packages/core/src/view/viewMutationApi.js) through
   child creation to placement before binding. Public scope registration
   currently follows initialization. Keep placement identity independent of that
   name. Preflight new recipes and edges. Append them in dependency order. A new
   local consumer can subscribe to an existing export or request a new collector
   on a retained worker relation. Reuse an accepted table or in-flight load. Do
   not resend a source solely for a new collector. Test inserting a lookup
   across two active partitions. Their existing output IDs and pending requests
   must survive, with no replay of either source.
2. **Initialize.** Keep new endpoints suspended while preparing encoders, fonts,
   sources and the worker installation. Once acknowledged, unsuspend and settle.
   Await only newly attached, runnable eager work and the local descendants it
   feeds before broadcasting subtree readiness. Follow supersession of those
   inputs, stop on disposal and propagate current errors to
   [the existing insertion rollback](../../packages/core/src/view/containerMutationHelper.js).
   Remove any successfully installed additions on rollback. A first-show refresh
   uses the same path.
3. **Remove.** Run `assertCanDisposeSubtree()` before changing either graph.
   Reject removal of producers still in use, including side and parameter edges.
   In `disposeViews`, retire removed IDs, subscriptions, timers and waiters
   immediately. Drop worker exports that lost their last consumer. Prune nodes
   in reverse dependency order as a validated set. Keep shared sources until
   their last owner leaves. Await last-handle closure through the source
   disposal hook. Terminate the dedicated worker on embed disposal.
4. **Reorder or transact.** Preserve IDs on same-parent moves. Re-evaluate only
   real changed inputs such as layout sizes. Dispatch structural commands in
   mutation order. Handle acknowledgements and completions outside the public
   mutation queue. An awaited insert inside `views.transaction()` cannot wait
   for transaction end, a layout pass or a future animation frame. Keep current
   root-removal and reparenting restrictions.

Do not turn `whenPropagated()` into a global worker drain. Check current
endpoint state immediately and settle waits after notification, with cleanup on
every exit. Keep [viewport waits](../../packages/core/src/view/dataReadiness.js)
separate. A lazy source may require its first layout before requesting a window.
Preserve [dataset API](../../packages/core/src/types/embedApi.d.ts) semantics.
`set`, `setColumns` and `reset` remain synchronous.

For `load`, distinguish the decode generation from the committed input revision.
[Publication](../../packages/core/src/data/dataFlow.js) advances the generation
again. Capture the committed revision and wait for its affected runnable
endpoints and render scheduling. A superseding call can release the earlier
caller, but only a successful replacement invalidates the committed input. Test
publishing A, delaying its worker reply, then starting B and failing its decode.
A must still appear. Also test a successful B and owner removal.

## 4. Present a coherent revision

[Checkpoint 3c](journal.md#checkpoint-3c-separate-display-from-freshness)
uses one installed snapshot. In
[ColumnarReadout](../../packages/core/src/data/columnarReadout.js),
`completed` means the snapshot is displayable. Use `isPublicationReady()` for
strict reads, search and readiness. A replacement can retain the accepted
snapshot, domain contributions and picking index through fixed projections.
The graph holds back consumers with live inputs. A current failure, explicit
clear or disposal releases retained data. Successful empty replaces it.
Audit App restoration and outcome subscriptions before enabling this in App.

Install the whole group before notifying observers. Wake outcome waiters on
state changes. Invalidate mark/domain caches and advance the binding's
publication revision only on a display change. Reuse the normal reactive flush
and scheduled draw. Keep the previous display domains available during a
replacement without treating them as freshly resolved. Audit
[domain inputs](../../packages/core/src/scales/domainInputs.js) and viewport
coverage separately. Current gestures always drive axis ticks and labels.
Indicate loading outside covered data.

Use the displayed snapshot in Core's
[WebGL resources](../../packages/core/src/rendering/webgl/rendererResources.js),
[WebGPU packing](../../packages/core/src/rendering/webgpu/webGpuMarkData.js),
immediate draw path and
[hit resolution](../../packages/core/src/genomeSpy/interactionController.js).
Keep the existing rendered-publication guard on asynchronous picks. Check a
hover after the pan stops while replacement is still pending. Ignore a pick that
finishes after a newer frame or removal.

[Export preparation](../../packages/core/src/genomeSpyBase.js) flushes local
work synchronously. Capture one displayed revision per group after that flush
for raster, SVG and SVG analysis. Hold it through export, including temporary
layout changes. With a delayed histogram, verify that an export started before
the reply keeps the old bars throughout and a later export uses the new bars.
Keep `awaitVisibleLazyData()` scoped to visible lazy data. It must still wait
for accepted coverage when called explicitly. It cannot ensure freshness of an
eager histogram.

The
[ID allocator](../../packages/core/src/data/columnar/kernels/identifierAllocator.js)
starts independently in each realm. Inject disjoint block allocation for worker
identifiers and host identifiers in an opted-in embed, including authored IDs
preserved through CIGAR expansion. Reserve zero and stay within positive signed
picking IDs. Test collisions between overlapping local and worker marks,
multiple embeds and worker replacement. Keep the ordinary allocator on the
default path.
