# Views, Layout, Dataflow, and Lifecycle

## View system and layout

- `View` (`src/view/view.js`) is the base class for layout sizing, scale/axis
  resolution references, parameter scoping and registration, tree traversal, and
  broadcasting.
- `ViewFactory` (`src/view/viewFactory.js`) creates view subclasses from the
  specification shape:
  - `UnitView` owns a mark and arranges its placement.
  - `LayerView`, `ConcatView`, and `GridView` compose layout.
- `UnitView` (`src/view/unitView.js`) creates a `Mark` such as rect, point,
  rule, link, or text; connects encodings to scales, selections, and axes; and
  unregisters scale/axis resolution members when disposed. Rendering backends
  may register their own cleanup callbacks with the view, but retained renderer
  state is not stored on the unit view or mark.

Construction establishes authored views and their resolutions. Startup then
calls `initializeViewGuides`: attach view-level scale/axis/legend properties,
ensure referenced assemblies, and invoke each container's `syncGuideViews` hook.
Generated UnitViews resolve their encodings in their constructors. Configuration
and dataflow initialization follow this guide phase. Dynamic insertion prepares
the new subtree's guides before refreshing parent hosts. Raw headless hierarchy
construction intentionally stops before the guide phase for preflight
inspection.

Decorative chrome participates in scales but never contributes axes or legends.
The resolution planner enforces this before guide registration. Container chrome
is marked before its children are constructed; directly constructed UnitViews
use the internal `chrome` option so their eager resolution sees the same policy.

Layout sizing uses `View.getSize()` for content demand and `getViewportSize()`
for the requested viewport. Fixed, growing, and step-based sizes use the current
specification, visibility, scale mappings, and guide extents. A synchronous
arrangement or direct aggregate query shares temporary measurements within that
traversal. Aspect-ratio and guide updates discard intermediate measurements
before dependent reads.

View-owned subscriptions compare effective scalar and step demand after
streaming and scale publications, before render effects. Changed demand requests
reflow, including when a fixed viewport keeps the same outer size.
`configurePostScaleParams()` binds size expressions after scale initialization
so they can read domains backed by view-level assemblies. This also applies to
dynamically inserted and directly constructed views in the hierarchy. Disposing
a view removes its subscriptions and cancels pending sizing work.

Surrounds and their implicit side concats align exported plotting intervals.
`getAlignment(channel)` measures an anchor `SizeDef` and fixed before/after
structural insets; `getAlignmentCoords(channel)` exposes the arranged interval.
Nested panels and internal spacing are included in `getOverhang()`, so ordinary
concats size and align the exported central plots. Structural overhang retains
its reservation when chrome overhang is suppressed. Growing outer arms resolve
their thickness using the parent's flex growth allocation. Their growth weights
remain in separate margin slots, leaving the center's plot weight unchanged.
Guide spans derive from allocated rectangles and measured insets, so guide
arrangement does not depend on whether child content has already been arranged.
Nested bounds may overlap in empty corners; derived plot/guide footprints
support collision validation and input routing without a retained scene graph.

`View.arrange()` performs a full depth-first traversal. Views update their
layout-owned state and emit ordered placements into a private recorder. A
successful traversal produces a completed `LayoutResult`, which a rendering
backend consumes without re-entering the view hierarchy. Canvas-size settling
publishes only the final valid result.

The result is an ordered layout boundary without backend resources. Arranged
rectangles hold numerical coordinates. A moving placement can carry an explicit
presentation source. Drawing and hit testing resolve those placements and their
directional clips within a synchronous sample. Scrolling changes presentation
while layout parameters and arranged coordinates update during arrangement.

Render contexts reuse their draw plans across scroll updates. A scrollbar owns
its offset and derives its thumb from the presented viewport. App owns the
sample camera and prepares its geometry before the result is consumed. Picking
is invalidated when an offset changes.

## Dataflow graph

The [operator guide](../../src/data/columnar/README.md) explains how to
implement, bind, and test a columnar transform.

- `ColumnarViewBinding` in `src/data/columnarViewBinding.js` binds a configured
  view hierarchy to a single graph. Data inheritance follows the data-parent
  tree. Layout, source lifetime, parameter scope, and renderer resources stay
  with their existing Core owners.
- The graph in `src/data/columnar/graph.js` owns source and parameter revisions,
  transform dependencies, and collector and value outcomes. Native operators
  live under `src/data/columnar/transforms/`. The bounded
  `ViewHandle.data.transform()` API uses its own graph and reads a scoped copy.
- Loaders publish pending, ready, or failed outcomes. A ready publication
  contains ordered files with row chunks or immutable column blocks and, for
  windowed sources, viewport coverage. The binding packs rows when it accepts
  the publication. Named sources share a declaration. Other loaders can share a
  source by identity when their data and dependencies are equivalent. Authored
  URL expressions retain their own parameter scope.
- Explicit facet views group their input after outer transforms. Facets delimit
  logical reductions and partition-local state. A file batch denotes a physical
  input partition within a facet and retains its provenance across grouping,
  sorting, and replay. The facet input owns cell membership, including cells
  emptied by child filters.
- A `branch` forks the current relation in the owning view's lexical scope.
  Lookup, cross, and coordinate lookup declare side relations on their
  operators. One graph settlement evaluates the revisions needed by every
  affected output. Coordinate lookup additionally checks that the accepted side
  window covers its requested domain.
- Collectors publish snapshots through `ColumnarReadout`, which provides domain
  extraction, logical facet traversal, bounded row access, and picking queries.
  Renderers can consume columns directly. Identity and indexed selection use the
  accepted publication revision.
- The binding enables projection for active collectors when
  `publicFieldPolicy` is `"encoded"`. A worker enables it when any terminal
  request has an encoded projection. Otherwise it reserves every possible
  export. This choice lasts for the graph's lifetime. Removing a reader
  must leave the graph able to widen a cached expansion for a later reader.
  Fixed source requests always use the operator's unconditional rules.
- The host schedules graph settlement on the shared reactive runtime. Existing
  sources keep their accepted input when a new view attaches. Graph settlement
  updates affected endpoints without a loader replay. Failed endpoints retain
  their error context and can recover on later revisions.
- Eager URL loads guard result and status publication with the current request
  signal. Descriptor-backed windowed sources retain file handles separately from
  window requests. URL changes invalidate coverage before the next request. Core
  preserves the authored source and expression or field location when reporting
  loading or processing errors.

## Subtree initialization and readiness

- `initializeColumnarViewData` binds initial branches and loads required
  sources. `initializeVisibleViewData` attaches newly required branches to the
  same graph. Both emit a subtree-ready notification after accepted inputs have
  propagated.
- Visibility limits initialization to the required view tree and producer paths.
  Hidden producers remain active when visible consumers use their bound values.
  Other hidden branches are deferred.
- `src/data/dataReadiness.js` checks publication and loader coverage for a
  single branch. Viewport autoscaling checks each scale member directly.
  A successful empty publication is ready. A pending lookup has no accepted
  snapshot.
- `src/view/dataReadiness.js` selects unit views in a subtree and manages
  subscriptions until success, failure, or cancellation. Lazy-only waits skip
  wholly eager branches but include deferred worker inputs and lazy side
  inputs of eager primaries.
- Scale finalization uses contribution readiness independently of
  effective-domain availability. A partial domain can support rendering and lazy
  requests before every contributor publishes. Loader failures are scoped to
  their dependencies. A downstream processing error attributed to a shared URL
  can leave other endpoints usable.
- Readout observers invalidate semantic mark data and schedule rendering.
  Retained renderers synchronize buffers from publication and mark revisions.
  Disposing a subtree removes its graph handles and subscriptions and disposes a
  source after its last owner leaves. Mutation preflight rejects removing a
  producer while a surviving endpoint depends on it.

### Experimental worker execution

Experimental view-level `execution` follows the primary data parent or the
producer of a named table. Each explicit worker starts a fixed region.
[Apache Pekko Streams’ operator fusion](https://pekko.apache.org/docs/pekko/current/stream/stream-flows-and-basics.html#operator-fusion)
inspired the choice to put asynchronous boundaries around groups of
synchronous operators. GenomeSpy sends one request for the whole region,
so intermediate results can stay in the worker.

`ColumnarViewBinding` loads [placement](../../src/data/worker/placement.js)
for marked batches before initializing consumers. This import brings in
the region planner and `DeferredWork`. The ES bundle can skip both for a
local visualization. The graph running inside the worker also uses the
synchronous engine without loading the host scheduler.

`WorkerBindings` keeps the dispatch and error callbacks and tracks URL
loads across settlements. It passes the planner to `Graph.defer` when
installing a region. Graph owns dependency traversal, validation and
publication. The view binding keeps the completion queue with its other
pending inputs and resolves initialization waits after observers run.

Eligible regions include the facet membership collect and unit views' fixed
assembly coordinate conversion, generated identifiers and final grouping or
sorting, in that order. The worker retains the sorted snapshot. The host
installs the returned table in its usual readout for rendering, domains, picking
and export. Guides and encoding rewrites stay local.

The [packer](../../src/data/worker/packTable.js) narrows terminal outputs when
[all readers and their required fields](../../src/data/worker/fieldRequirements.js)
are known. The default named policy preserves ordinary roots and the private
fields required by any reader. Each unit projects its own public record from
that shared result. With experimental encoded requests the worker plans expansions for
active outputs. When a reader activates a reserved intermediate output,
the graph widens from retained input and may recompute siblings. Other
recipes reserve all exports up front.

During initial scale binding, `domainInputs.js` identifies flat fields that can
contribute to a data domain or zoom extent. Placement combines equivalent
requests for each direct output in the worker's first recipe. For each changed
table the worker uses the same [field reader](../../src/data/fieldDomain.js)
as `ColumnarReadout` to compute numeric extrema or labels in logical row order.
For categorical fields, every nonempty block must use a dictionary with at most
256 levels and the combined domain must fit the same limit.

The host associates summaries with the returned table by identity. Keeping the
accepted table also keeps its summaries. A local transform that changes the
rows gets a different table. Unplanned fields, unsupported representations and
failed scans use the normal readout path, preserving field diagnostics. The
host still merges contributions, expands index bounds and owns scale state.
Viewport queries and custom mark domains stay local.

Each direct export can also request one
[x range index](../../src/rendering/xIndex/README.md) independently of domain
requests. The worker indexes sufficiently large facets in final draw order,
including logical selections across files. The reply associates the new bin
buffers with the returned facet blocks by identity. Canvas and WebGPU query
the bins locally as the viewport moves. Planning is renderer-independent, so
WebGL can receive bins it ignores. Later attachments can reuse matching bins
but cannot add requests to the installed recipe. Small facets and unmatched
fields or extents use local indexing.

For host inputs, regions made up entirely of `filter` and `filterViewport`
return physical row indices for each changed export. Placement keeps generated
steps on the host and records the choice in the recipe. If a filter depends on
generated grouping, the region keeps the grouping and returns tables. Source-only URL
and tile regions can have a host-owned input, so they also keep generated work
local. A later view can run its generated operations locally on a previously
available export. Removing a child detaches its host collector. The fixed worker
keeps the installed steps and any activated output slots until disposal. Updates
for surviving readers can still compute and send those outputs. Field diagnostics
capture the encoding location and view path so they can outlive the child.

BAM, BigBed, BigWig, FigWig and Tabix-backed owners can place a reader alone or share the same
worker with their transforms. IntervalUrlSource retains descriptor
identity and window acceptance. The [reader](../../src/data/sources/lazy/windowReader.js)
retains open files and returns header facts with an ID per handle.
BigWig chooses a common window from the per-file zoom levels and requests
the handles in descriptor order. The worker packs features by region and
then by file. BigBed uses the same ordering. Files with matching scalar
fields and descriptor keys share a dense block. Other windows use sparse
arrays. Scalar files still write directly into those arrays, while complex
schemas and field collisions use row parsing. FigWig retains a per-source bin
cache.

The [BAM reader](../../src/data/sources/lazy/bamWindow.js) reports the
reference prefix to the host, which plans the chromosome queries, fields
and tags. The main-thread reader uses the shared BGZF pool. The worker
decompresses in its own thread. Both pack the same columns. Before posting
a table in either direction, Core materializes any lazy string backings
reachable from that table. Gathered strings keep their row mappings.

One host pool coordinates picking IDs across local and worker operators. Before
assigning IDs, a worker counts logical rows that need new IDs. An operator that
outgrows its reservations stays pending. The table runner batches all current
deficits into one request for ranges of 10,000-ID blocks. The host can deny an
oversized range without consuming space for siblings. The worker updates only
those operators' private parameters and settles again with cached inputs. Only
the completed result reaches the host graph. Replay reuses reservations. The
pool retires removed producers' blocks until teardown because point selections
can outlive their producer.

Explicit `identifier` still runs on the host. A worker can carry an upstream
`__uniqueId` through expansion. Generated identifiers preserve that identity for
picking and point selections across the parts of a composite mark.

The [worker processor](../../src/data/worker/workerProcessor.js) keeps the newly
packed blocks separate from the graph input. Its `resident` reply reports the
row count and format metadata while the blocks stay in the worker. Only the host
can accept that candidate, after its coverage, cancellation and prefetch checks.
Acceptance carries the read ID and any file identity or loaded domain. The
ordered channel delivers acceptance before the next read or dispatch. A changed
input references that ID as `residentId`. Parameter updates reuse the graph
input while a replacement is in flight. A later accepted input can replace a
queued one. Aborting a request leaves files open. Disposal terminates the worker
and rejects outstanding calls.

For a dynamic BAM window the source can accept the same ID again with a narrower
logical domain. It checks full coverage against the last accepted physical read
before debounce. The reader keeps a selector over the original packed block on
the thread that owns it. Each selection publishes overlapping reads in file
order before downstream transforms run. No rows cross threads for this step.
Replacing the accepted input replaces its selector. Windows spanning multiple
contigs and requests for BAM statistics use normal reads.

The graph treats a resident source as part of the deferred region. Its input is
a reference. Only exported results are local tables. The raw source occupies
recipe slot zero. It stays inactive until a consumer outside the region needs
it, for example a nested worker. A source without
authored transforms takes the same path. A lone filter over resident columns
returns a self-contained table because the host lacks the backing columns for a
selection. Tabix TSV keeps each region's inferred types in a separate block.
Blocks from the same file share its identity. GFF3 and VCF keep one block
per file. Sequence and URL loads use the same acceptance step without a
genomic domain. The host resolves descriptors and owns the load signal. The
[worker](../../src/data/worker/readerRunner.js) imports the built-in formats.
A format used with worker execution must be registered there as well as on
the host. Explicit worker URLs have independent source bindings.

Hi-C and HiGlass sources request only missing tiles. They retain the
viewport cache on the host for immediate hits. The reader returns decoded
tiles directly. A tile source without transforms bypasses table dispatch.
With authored transforms the assembled viewport becomes a host input.

[JBrowse 2’s experience with Vite and Next.js](https://github.com/GMOD/jbrowse-components/blob/v5.0.0-rc.2/packages/product-core/src/pluginInput.ts#L40-L62)
informed how GenomeSpy creates workers. Applications bundling Core from
source supply `dataflowWorkerFactory` so their bundler can resolve the worker
entry. The [prebuilt ES bundle](../../src/browser.js) supplies its own
factory because GenomeSpy controls the worker asset's location.

The [table client](../../src/data/worker/tableClient.js) calls the factory
on first dispatch to create one worker. The view that requested the worker
owns its disposal. Moves preserve the handles. New local or worker
consumers can attach to existing exports or a table named by `publish`
within the region. Extending an installed region or removing only part
of one fails.

For view-level placement, `subtreeDataReady` waits for the first compatible
publication from running eager workers. This lets App discover sample IDs
once. Empty results count. An endpoint that already failed need not receive
another notification. Lazy sources still depend on the viewport.

A live insertion uses the same wait for a deferred primary or lookup input.
The binding resolves it after readout notifications. A first result or
observer failure rejects the insertion and triggers rollback. During initial
launch, errors are reported separately so healthy siblings stay usable.
Disposal releases the wait. Continuous brushing can advance the display
without reaching a final publication.

During a settlement, Graph marks a deferred result as
progress while a newer request is running. When a ready input replaces another,
the last installed result stays visible as progress. Replies for the previous
input can no longer update it. Independent regions can catch up separately.
Transforms whose only input is that result can propagate progress to collectors,
including through a named `publish`. A transform combining it with a parameter
or a side table waits.
A downstream worker retains its displayed result while waiting for current
input. The experiment rejects downstream value
producers because consumers can read the last value while a producer is pending.
This check covers deferred work only. Debounced replays retain their existing
semantics.

A deferred region has fixed output slots. The first slot identifies the
shared request even if that slot is inactive. For view placement, every
slot starts inactive. When a new readout attaches, the graph walks its
scheduling dependencies and activates the slots it reaches. This includes
both inputs of a local lookup and the primary input of a nested worker.

`DeferredWork` captures the active slot order with the inputs. Appending
a slot schedules a new request even if the data is unchanged. The worker
adds the corresponding collector to its retained graph. That subscription
lasts until disposal. A reply is mapped using the slots requested when
its job began, so an older job can advance existing readers while the new
reader waits. A suspended region can hold a reply until demand resumes.

On dispatch, the host sends the worker revision of each table it still
holds, in fixed slot order. The worker compares each active collector's
snapshot revision with the corresponding slot. A match returns an
`unchanged` marker. The host checks the revision and keeps the existing
publication. Strict readers receive readiness changes without another
data notification. Local transforms with parameters or side inputs can
still recompute after their provisional input settles.

Output reuse follows host acceptance. The worker resends a table if the
host discarded its earlier reply. Input updates follow successful sends.
The client sends changed parameter slots so an unrelated update preserves
the identity of an interval selection in the worker.

Failures carry the error and recipe slot of the failing transform.
The host resolves the slot to the original graph handle. A failed
lookup affects its descendants and leaves independent results readable. A
superseded parameter request may update successful exports while its errors
stay hidden. Side sources send pending, failed or ready updates. The worker
graph propagates a missing input only to its consumers. A failed side returns
its slot so the host can restore the original error and source handle.
A missing primary input or a transport failure affects the whole region.

`WorkerBindings` carries URL load signals across a running region and into the
next dispatch or published snapshot. A reload aborts the old signal.
Scheduling follows all side inputs of a region. View readiness and error
attribution follow the original inputs of each branch, so a sibling's URL
cannot block an independent view or be blamed for an unrelated error. Transport failures go to the host.

`deferredRegion.js` uses the bound members to validate the region, assign
slots and discover eligible exports in one ordered scan at installation.
Operators bind local parameter and side input names to slots, so views can
reuse names independently. New local branches may consume exports. Hidden
intermediate tables and partial removal of the region are unsupported.
A local view added later activates the exports it needs through the same
dependency walk, even when the new batch places no workers.

## Scale domain ownership

`DomainRuntime` owns the displayed domain, reset target, initial reference,
loaded data extent, and active transition identity. `ScaleResolution` resolves
shared configuration and rebinds inputs when participation changes.
`domainLifecycle.js` decides updates from normalized snapshots before the live
scale is changed. Its initial phase distinguishes collecting, early interaction,
and complete readiness; interaction protects the display without ending
reference collection.

Band and point scales retain their complete categorical domain. `DomainRuntime`
also owns their numeric scale viewport (null means fit all categories), using
its existing command queue and transition resource. Public resolution APIs
expose only half-open rank intervals; fractional gap-edge state stays internal
for navigation and animation. Viewport updates publish mapping and zoom state
plus a `viewport` event, without emitting a category `domain` event or freezing
later membership changes. `ScaleInstanceManager` mirrors viewport commands
separately. Index, band, and point share numeric geometry/navigation in
`scales/bandMapping.js`; categorical wrappers only add category lookup and
physical band-edge semantics. Layout scrolling continues to use the independent
concat viewport.

`domainPlanner.js` binds configured declarations for scale startup and updates.
`domainInputs.js` binds accessors and viewport topology once per resolution
after installing all encoders. The binding uses the same accessors for domain
extraction and invalidation and subscribes once per eligible readout. It
suppresses inferred-domain feedback and removes subscriptions on rebind or
disposal. App metadata needs no explicit domain refresh after publication. Pure
functions in `domainPlanner.js` validate configured sources and combine domains;
bootstrap and unbound `getDataDomain()` queries use the same readers without
creating another state owner. `ScaleInstanceManager` normalizes candidates on a
working scale, maintains categorical index mapping, applies properties/ranges
through a graph-owned mapping operation, and mirrors committed domains. Mapping
helpers consume the operation's stable output ref. External
`scale.domain(value)` calls submit immediate owner updates; they do not bypass
the commit path. `ScaleInteractionController` retains coordinate conversion,
zoom mathematics, and validation, submitting navigation to the same owner. Reset
uses the current configured/default target, separately from the initial
reference and data extent.

Domain events describe effective display changes, including intermediate
animation frames. Internal zoom-level and axis-tick inputs publish during domain
jobs, including unchanged-display reference/extent progress. Source completion
batches synchronous fan-out; initialization freezes the settled reference before
observer effects. Immediate rendering uses this same settled boundary. Initial
lazy requests still start through the existing post-load layout notifications.
Current viewport coverage gates viewport candidates without reopening initial
readiness. UnitView retains a small subtree-ready selection synchronization
bridge: domain-inert linked scales have no collector publication to seed their
initial brush.

Axis auto-extent measurement checks the displayed domain directly: categorical
domains must be nonempty, and continuous domains must contain only finite values
with at least two distinct values. Usable partial domains can size labels while
other contributors are pending. Empty or degenerate domains cannot permanently
enlarge the grow-only extent. The deprecated public `isDomainInitialized()`
query retains its historical placeholder heuristic for embedding compatibility;
it is not used as an internal readiness or axis-measurement condition.

## Axis ownership

An `AxisResolution` references its scale and placement host directly.
`resolve.axis` controls placement; the scale must be available at that host or
an ancestor. Encoding members contribute options, titles, and visibility. The
axis lives until its host or scale is disposed. Explicitly typed scales and
their shared axes survive an empty container; encoding-inferred scales disappear
when their last member is removed.

## Interaction gesture ownership

The canvas interaction controller receives Pointer Events and routes them using
the event names used by specifications. It tracks touch contacts by pointer ID
and publishes pan and pinch gestures through the view hierarchy.

`startPointerDrag` owns canvas pointer capture, temporary listeners, and
balanced hover suspension. The initiating controller or view owns the returned
cancellation function and invokes it on disposal. Cancellation clears the active
gesture. Selection commits, pan inertia, and ruler clearing run on release.
Callers retain coordinate mapping and gesture state. `GridView` owns pan
sessions across child and gap surfaces.

## Dynamic view lifecycle

- Public mutations share one queue. An optional internal host callback encloses
  each operation and the outer transaction before layout suppression begins and
  after it ends. It receives the operation and, for removal, the subtree root;
  App uses this boundary for cohort lifecycle policy.
- Failed parallel construction settles all children and disposes successful
  siblings before rejecting. A factory also disposes a returned view whose child
  initialization fails; constructors own cleanup until they return an instance.
- Windowed URL sources abort publication and retain a local disposal-completion
  promise. Mutation cleanup waits for disposed sources' pending handle
  acquisitions and handle closure while preserving shared sources. Figwig reader
  closure cancels pending queries; ordinary view/dataflow disposal remains
  synchronous.
- Prefer `ViewFactory.createOrImportView`; some App views are still constructed
  directly and need equivalent lifecycle wiring.
- `src/data/flowInit.js` initializes encoders and semantic mark data after the
  view binding creates readouts. Renderer backends own resource lifetimes.
- `src/genomeSpy/viewDataInit.js` initializes visible views, creating the columnar
  binding on first use. `src/genomeSpy/viewDataVisibility.js` tracks pending loads
  and refreshes the existing binding after visibility changes.
- `disposeSubtree` walks post-order, unregisters resolution members, and prunes
  dataflow branches.
- `configureViewOpacity` runs in a separate post-resolution pass because dynamic
  opacity depends on resolved scales.

## Evolving dataflow concerns

- URL loaders for Arrow IPC, Parquet, CSV, and TSV can publish decoded columns.
  File and facet provenance must survive decoding and direct rendering.
- `DataSource` owns loader lifecycle and publishes file chunks or column blocks.
  The columnar graph owns downstream computation and replay.
- Categorical domains, indexers, and encodings are order-sensitive when domains
  change during the lifecycle.
