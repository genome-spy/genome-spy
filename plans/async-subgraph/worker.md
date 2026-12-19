# Worker implementation

**Historical experiments.** Use `codex/async-subgraph-lab` at `59d0632d0`
for the demos and private placement APIs below. For current worker setup,
see [experimental worker execution](../../docs/api/worker-execution.md).

Companion to the [implementation plan](async-subgraph-plan.md) and
[execution contract](execution.md). Keep a module worker alive between updates.

**Checkpoints 1 and 2a.** The development page starts a worker and installs the
chosen span on the first request. Its only possible operators are the example's
interval filter and count aggregate. The host tracks one in-flight request by
identity. The worker replies in order. Changing placement recreates the embed
and terminates the worker.

Clone the underlying table once per publication. When only one operator runs in
the worker, the
[selection transport](../../packages/core/src/data/worker/selection.js) sends
physical row indices in facet and block order. Each transferred buffer owns a
copy of the active indices. A missing vector means the entire physical block,
while a zero-length vector means no rows. Reuse the receiving side's columns.
Decode replies against the dispatched input before settling the graph, since
settlement can start another request.

**Checkpoint 2b.** Reuse the same module for two independent worker instances.
Each receives its own locally binned table once and runs a selection and grouped
aggregate. Points, full distributions and binning stay local. The paired mode
coordinates replies on the host. A common upstream source in the host does not
imply shared worker memory. This experiment neither schedules a worker pool nor
moves the common prefix across the boundary.

The full command set below describes later experiments. Add extension and
pruning for live edits, then window commands and packed transfers for BAM. Defer
the package entry to checkpoint 4.

**Checkpoint 3e.1.** The count, editable histograms and native pileup use
[one recipe and runner](../../packages/core/src/data/worker/region.js). The host
chooses endpoints and Core resolves the paths and input slots. Each worker
entry supplies its supported operator factory. The brush entry uses the
first captured interval to compile the selection predicate. Later requests
reuse the graph and supply current values. Selection indices, projected
pileup columns and resident window references stay in their respective
transport adapters. The [journal](journal.md#checkpoint-3e1-converge-on-one-bound-graph-runner)
records the comparison.

## Placing a table region in the lab

**Checkpoint 3e.3.** For a supported span the common path is

```js
placeTableWorker(binding, { first, last }, { workerFactory, report });
```

The [host helper](../../packages/core/src/data/worker/tableClient.js) takes existing
graph handles. `last` can name one output or an ordered list. The binding
traces the intervening graph and captures scoped parameters and direct side
sources. The root owns the worker by default. Pass the removable parent as
`owner` for a shorter-lived region. The [sales placement](../../packages/core/async-demo/salesPage.js)
selects the root lookup and the two child aggregates. It requires no custom
message handler. The histogram experiment also has an optional host callback
for publishing a pair of independent worker replies together.

The [table worker](../../packages/core/src/worker.js) receives
the recipe once. Each job supplies current parameter values and any changed
primary or side tables in their assigned slots. An omitted table means reuse
the installed one. An empty table is a replacement. The recipe omits the
lookup source declaration, including inline rows. A self-lookup instead
reads the primary input. A lone filter can return selection indices, and
`selectedInput` enables the inverse optimization for a local interval
filter. All other results use structured clone. Only copies of selection
indices are detached.

The [factory](../../packages/core/src/data/worker/tableRunner.js) selects operators
at build time. It handles collect, bin, lookup, formula, expression and interval
filters, publish and aggregate. Operator installation errors stop the
region. An operator execution error belongs to its request. Use only
cloneable tables and values with this entry. Expressions needing live
scale or facet services, lazy column accessors and worker-owned files
remain outside this path. BAM still uses a separate worker entry for
source acquisition and compact projected results.

## Build the same operators in each context

**Checkpoint 3e.5.** Core and both worker entries already call the same
native operator factories. The host resolves scoped parameters, diagnostics,
facet bindings, dictionary hints and scale dependencies. Each worker entry
explicitly imports the constructors it can use. The table worker omits
alignment transforms, collect, stack and window. In a trial build,
admitting both sets increased the gzipped table worker by 9,309 bytes.

Core and the table worker use
[`selectionFilterOptions`](../../packages/core/src/selection/selection.js)
to construct the predicate, share the empty selection rule and decide when
the numeric interval fast path applies. The worker takes the interval shape
from the first capture. Current bounds always come from the parameter slot.
The host also supports point and category selections. Keep the table worker
restricted to interval selections until another use case requires more.

**Future placements.**

1. Keep parameter slots tied to resolved graph dependencies. A new table
   revision is sent once. A brush update normally carries just its value.
2. Generated coordinates and picking still run locally after the authored
   pileup transforms. Moving them would require passing the assembly map
   and existing-ID preservation flag explicitly. Keep
   [axisGenome](../../packages/core/src/data/sources/lazy/axisGenomeSource.js)
   local and ship its chromosome table once as the soft-clip lookup side input.
3. Validate capabilities before dispatch. Direct scale helpers capture live
   resolutions. Detect them via
   [expression analysis](../../packages/core/src/utils/expression.js) and keep
   those operations local. Initially keep operators with an independent
   `ready()` predicate on the host as well. This ensures each runnable worker
   output ends in success or failure. Host-derived scalar inputs such as
   `minIndelLength` can cross. Leave font metrics, animation hooks, guides and
   other unsupported services local. Explicit unsupported cuts fail at binding.
   Do not add a generic service RPC layer or import the FUSE branch.

Keep graph execution inside the existing adapters or a narrowly named worker
adapter added to the [dependency rules](../../.dependency-cruiser.dataflow.js).
The engine must remain free of worker globals, views, sources and renderer
imports. Use the existing source registration mechanism in the host. A worker
entry registers only its required readers and operator factories.

## Commands and scheduling

Use a private discriminated message union with a protocol version. The binding
maps per-embed worker and partition instances, node IDs and output invocations
back to their owners. Each worker installation has its own graph.

| Direction     | Message                                                   | Effect                                                                                                                       |
| ------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Host → worker | Install or extend                                         | Ordered recipes, input IDs and requested exports. Validate references and capabilities, then acknowledge before first use.   |
| Host → worker | Run                                                       | Supply changed input revisions, table payloads or resident keys, parameter values and requested output tickets. Settle once. |
| Worker → host | Result                                                    | Echo instance and tickets with one outcome per requested output, including coverage and explicit error origin.               |
| Host → worker | Prune                                                     | Remove exports and unowned handles, close last-owned readers and acknowledge cleanup.                                        |
| Both          | Window request, progress, staged window, release or abort | Use a separate source request ID and abort signal. Keep raw reads local.                                                     |

Use one active CPU invocation per partition and one replaceable set of latest
inputs. Recompute the changes to send against the last inputs delivered to the
worker. Never lose an earlier table update when a later brush update coalesces
with it. Preserve structural command order. An edit that references new handles
must be acknowledged before use. A synchronous CPU loop cannot be interrupted by
a queued cancel message. For the brush demo, let the active computation finish
and publish its result before moving to the latest parameter. Match the reply to
its request and check the table identity during settlement. Drop superseded
errors and invalidated replies. A cancelled BAM window is invalid even when the
previous window remains on screen.

Track accepted output versions separately from delivered input versions. Send
all requested outcomes in one envelope. Keep a worker collector alive for each
subscribed export so a later host consumer can read the current result even when
the previous message was rejected. Preserve error name, message, node ID and
authored [spec location](../../packages/core/src/utils/specError.js). Route
failures through the existing binding error paths. A worker startup failure,
message decoding error or fatal crash rejects all pending operations and waiters
for that instance. Keep synchronous siblings live. No silent fallback or
automatic restart.

## Transfer complete logical tables

Use GenomeSpy's [native tables](../../packages/core/src/data/columnar/README.md)
as the internal contract. Build snapshots in the receiving graph. A
[collector](../../packages/core/src/data/columnar/collector.js) contains methods
and a graph-local revision. Avoid an Arrow dependency or a row round trip.

- Initially clone small portable tables for the brush tests. Visit nested
  columns explicitly and reject unsupported values with the input location.
  Preserve facet keys and metadata, empty facets, file identity, root lists,
  logical order, repeated indices and holes versus explicit undefined or null.
  WeakMap density and ordering hints can be lost. Re-certify only proven facts.
- For large outputs, memoize columns, dictionaries, selections and backing
  objects across the entire envelope. Use
  [existing column forms](../../packages/core/src/data/columnar/nestedColumns.js)
  for dense numeric arrays, repeated labels and sparse or boolean data.
  Normalize
  [lazy strings](../../packages/core/src/data/columnar/lazyStringColumn.js) once
  per shared backing. Keep the row mapping. Repeating an entire sequence for
  each CIGAR event can multiply memory use by orders of magnitude.
- Copy borrowed, cached and subarray storage into exact-sized owned views.
  [Transfer](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects)
  each owned buffer once. Never detach `setColumns` input, published tables or
  held snapshots. Do not assume a filter's view length is its backing size. Use
  `gatherFields` to compact sparse selections when the shared storage retained
  across outputs costs more. Compare both paths with the
  [measured cases](investigation.md#how-expensive-is-the-pileup-boundary).
- Test logical parity through ordinary field readers, lookup, sorting,
  aggregates, picking and export. Include separate messages for the same input
  and identical labels with different dictionaries. Verify stable file identity
  where downstream operators compare files by reference. Keep live file IDs
  scoped to the retained input revision.

### Reusing columns across replies

The [column sharing probe](journal.md#column-sharing-across-worker-boundaries)
found that structured cloning preserves shared references within one reply.
Each separate message creates fresh copies. Per-export BAM projection can
duplicate values even before transport.

If measurements justify it, try session-scoped IDs for immutable columns.
Reuse columns already held by the host, including original inputs. Return
selection vectors and newly computed columns alongside references to known
columns. Preserve logical row order and each export's own selection.

A sent reply may be discarded. Only reference columns the receiver has
confirmed it retains. Test a discarded first reply, source replacement,
removing one of two consumers and worker disposal. A surviving view must
keep its backing data. Check that obsolete columns can be released after
the last consumer and any in-flight use are gone.

## Move BAM acquisition through the same boundary

[Checkpoint 3d.4b](journal.md#checkpoint-3d4b-keep-bam-in-the-graph-worker)
uses the existing source acceptance point. The combined source and output
commit in steps 3 and 4 below remains an alternative if reloading an already
replaced window proves costly. A reversal before source acceptance reuses
the accepted window. A reversal after that point can trigger a read.

[SingleAxisLazySource](../../packages/core/src/data/sources/lazy/singleAxisLazySource.js)
and
[IntervalUrlSource](../../packages/core/src/data/sources/lazy/intervalUrlSource.js)
already own visibility, domain observation, quantization, debounce, descriptor
resolution, progress and cancellation. Keep these decisions on the host.

1. Extract reader operations from
   [BamSource](../../packages/core/src/data/sources/lazy/bamSource.js). Reuse
   local open, range read and packing functions on both paths. Use the existing
   handle cache with remote handle IDs. Resolve URLs against the document before
   dispatch. Preserve explicit BAI, chromosome-prefix mapping, skipped
   descriptors, requested fields and tags. Send discrete chromosome intervals
   covering the full requested window so spanning reads survive.
2. In the worker, use a request-local AbortController. Stage the packed
   [source publication](../../packages/core/src/data/sources/sourcePublication.js)
   under an opaque key. Reply with the key, request ID and candidate coverage.
   Use the key as a versioned input for CPU work. No BAM records or dummy tables
   cross this boundary. A local consumer of raw input needs an explicit table
   export. Initially reject placement of a source with `metadataParam`.
   Supporting metadata-driven expressions requires staging those values with the
   same window and publishing them only on acceptance.
3. Keep the candidate request active through computation. Add a remote
   publication path alongside `#publishLoaded`, which currently writes coverage
   before synchronous publication. Commit the key, coverage, quantized interval
   and window size with the current outputs before notifying observers. Complete
   loading and call `onWindowReady` only then. On abort revoke the candidate
   immediately, even during CPU work. Gate progress and errors on the request
   ID. Keep the last accepted input and at most one candidate per source.
   Release both on URL invalidation or disposal and await reader closure through
   `whenDisposed()`.
4. Test **A → B → A**. Accept A, stage B and pan back before B's CPU reply.
   `getChangedWindow` can skip a new request because A already covers the
   viewport. Restore A's readiness directly if its dependencies still match,
   otherwise run its resident table with the latest controls. Ensure changing a
   filter during B cannot strand A in pending. Deliver a late success and
   separately a late error for B. Neither can replace A or change its status.
5. Start with decompression inside the dataflow worker by omitting the optional
   [BGZF pool](../../packages/core/src/data/sources/lazy/bgzfRead.js) there. The
   installed library's shared pool is per realm and can spawn nested workers.
   Keep the existing synchronous baseline unchanged. Record the pool
   configuration and compare like-for-like decompression when attributing gains.

## Opt-in distribution

Use one table worker runtime. Separate the decision to place a region from
how its worker gets created. The runtime owns message handling and termination.
Each factory call returns a new worker. The count fixture retains the private
placement decision for 4a.

- **Prebuilt browser ES module.** Supply the worker factory with the bundle.
  Resolve the prebuilt worker relative to the bundle, including under a nested
  path. Verify an independent CDN origin. Account for the [worker origin
  restriction](https://developer.mozilla.org/en-US/docs/Web/API/Worker/Worker)
  and document CORS and CSP limits. Avoid loading the worker until requested.
- **Source consumers.** Keep a static worker URL in the application and a
  single import of `@genome-spy/core/worker` in its worker module. Pass the
  application factory to the host. Test the [Vite](https://vite.dev/guide/features.html#web-workers)
  and [webpack](https://webpack.js.org/guides/web-workers/) forms in a clean
  installation. Other bundlers may provide their own construction mechanism.
- **UMD.** Retain local execution. No worker bootstrap or configuration.
  Synchronous consumers of the default and minimal source entries should
  emit no dataflow worker either.

Check the [prepack rewrite](../../packages/core/scripts/prepack.mjs),
emitted JS and declarations. Use Vite dev and production under a nested base,
then webpack 5, with and without the factory. Check worker boot, split chunks,
module resolution, failure reporting and disposal. Keep the lab outside
published source entries. Coordinate with [#827](https://github.com/genome-spy/genome-spy/issues/827)
without making App packaging a prerequisite.

## Reproduce checkpoint 4a

At commit `64f0ed04c`, the [count demo](../../packages/core/async-demo/main.js) places the
region during `dataFlowBuilt`. Its private adapter accepts a zero-argument
factory. Each call creates a fresh dedicated worker. The adapter owns the
handlers, retained inputs and termination. Both ends must use the same Core
build. The message format is internal.

For a source build, the application provides two small files. The first is
[tableWorker.js](../../packages/core/async-demo/tableWorker.js).

```js
import "@genome-spy/core/worker";
```

The other is [workerFactory.js](../../packages/core/async-demo/workerFactory.js).
Keep the URL expression inside the constructor so the bundler sees it.

```js
export function workerFactory() {
    return new Worker(new URL("./tableWorker.js", import.meta.url), {
        type: "module",
    });
}
```

For direct ES use, serve the entire `dist/bundle` directory and replace
`workerFactory.js` with this re-export. Load Core from the same module.

```js
export { createDataflowWorker as workerFactory } from "./bundle/index.es.js";
```

A same-origin deployment uses the emitted module worker directly. With
a CDN, the [factory](../../packages/core/src/browser.js) starts a small
blob module that imports the worker from the bundle origin. The CDN must
allow cross-origin module requests. A restrictive content security policy
must allow that script origin and `blob:` workers. Host the files locally
if that is unacceptable.

### Packed consumer check

1. From the repository root run `npm -w @genome-spy/core run build` and
   `npm pack -w @genome-spy/core --pack-destination /tmp`. Install the
   resulting tarball into an empty project outside this repository.
2. Copy `index.html`, `style.css`, `main.js`, `spanWorker.js` and the two
   source files above from `packages/core/async-demo`. In the copy, replace
   `../src/index.js` with `@genome-spy/core` and `../src/data/` with
   `@genome-spy/core/data/`. Serve the [spec](../../examples/docs/grammar/transform/filter/selection-predicate-filter.json)
   and [CSV](../../examples/data/sincos.csv) under their original
   `/examples/` paths or inline the spec and its 17 numeric rows.
3. Try Vite dev and production with a nested base, then webpack 5 with
   `main.js` as the entry, automatic public path and `asset/inline` for SVG
   and WebP. Serve the HTML and CSS alongside webpack's output. Repeat
   without importing the factory or adapter and select only synchronous
   placement. Check the emitted chunks for the worker entry.
4. For direct ES, bundle only the private `spanWorker.js` adapter as an ES
   library. Use the browser re-export above and import Core in `main.js`
   from `./bundle/index.es.js`. Repeat with both URLs pointing to a second
   origin. For UMD, load `bundle/index.js` as a classic script and use
   `genomeSpyEmbed` in the synchronous copy.
5. Check the counts for Initial, Wide, No matches and Clear. Switch back to
   synchronous placement and inspect termination. Block the worker script
   in the network panel, reload and verify that the failure is visible and
   switching to synchronous execution still works.

## View placement in checkpoint 4b

The default [count demo](../../packages/core/async-demo/main.js) puts
`execution: "worker"` on the view that contains collect, filter, aggregate
and formula. Its partial-pipeline controls still use the internal API.
The [sales demo](../../packages/core/async-demo/salesPage.js) selects one
shared worker, a local order summary, a separate worker for that summary
or entirely local execution.

For the packed check above, use the [embedding example](../../docs/api/worker-execution.md#enable-workers-in-an-embed)
with the existing count spec and mark its first child for worker execution.
Remove the lab instrumentation and the partial-placement controls. The
application needs no adapter or subclass. Direct ES callers can omit the
factory. Test both `embed()` and `new GenomeSpy()`. Check a clean Vite dev
cache when replacing a local tarball with the same package version.

## Checkpoint 16. Compact large worker replies

Reading a worker message stalled long-read zooming for hundreds of
milliseconds. Filtered CIGAR branches carried the physical arrays of
the expanded alignments, including millions of unselected cells.

Keep this change on the outgoing side of `worker/tableRunner.js`.
After skipping unchanged exports and the existing index-only filter
path, use Core's gather helpers to compact large record blocks when
less than roughly two thirds of the rows survive. Preserve facet and
file metadata, row order, repeats, sparse fields and nulls. Reuse
the dictionary encoder and pack dense numeric columns and lazy string
indices into typed arrays. Share conversions by column identity within
a reply. Transfer only fresh buffers. The retained graph must be able
to retry with the same input after a transfer.

Keep the existing table contract, fields and local execution. Avoid a
BAM-specific format or a second decoder. The thresholds are experimental.
Extra packing time, duplication across selected siblings and temporary
memory are the main risks. Check real structured-clone transfers, cached
replay and mixed columns. Compare row samples, renders and frame gaps
during long-read zooms against the unmodified host. Update the journal
and existing release fragment. Leave broader tuning for review.

`perf(core): compact selected rows and transfer packed worker results`
