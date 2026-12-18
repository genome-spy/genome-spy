# Asynchronous subgraphs in GenomeSpy

High-level proposal for
[#782](https://github.com/genome-spy/genome-spy/issues/782).

**Let the host run a connected part of the columnar dataflow asynchronously
without changing what the operators compute.** A boundary can surround one
expensive transform, a branch, or a pipeline spanning several views. Ordinary
operators stay synchronous. Placement is optional and the same specification
must also work entirely on the main thread.

The first backend is one persistent worker. Prove that the boundary composes
with synchronous work and survives live view edits. Then use the long-read BAM
pileup to find out whether it keeps interaction smooth under load.

## Three placements to prove

The host can keep working while each enclosed group runs. Its outputs can feed
ordinary downstream operators.

```text
Within a pipeline
  collect → [ filter by brush → aggregate ] → format count → text

On one branch
  shared input ─┬─→ points and brush
                └─→ bin ─┬─→ full histogram
                         └─→ [ filter by brush → aggregate ] → selected bars

Across views
  ┌─────────────────────── one worker ────────────────────────┐
  │ BAM → decode → shared filters ┬─→ depth and support       ├─→ coverage
  │                               └─→ lanes, blocks and bases ├─→ reads
  └───────────────────────────────────────────────────────────┘
```

1. In the
   [selection predicate example](../../examples/docs/grammar/transform/filter/selection-predicate-filter.json),
   first move only `aggregate`, then include the filter. Keep the final formula
   local. Compare sending filtered row indices on each gesture with sending the
   input once per revision and updating only the brush.
2. In
   [marginal histograms](../../examples/core/vertical-tracks/marginal-histograms.json),
   delay the selected counts. Points, brushing and the full distribution must
   remain usable. Confirm that shared input stays readable and the two histogram
   instances resolve the correct fields and scoped parameters.
3. In the
   [NA12878 pileup](../../examples/core/lazy-data/na12878-ont-pileup.json),
   install one graph for both tracks. Keep the shared input and intermediate
   results in the worker. The independent zoom message and guides stay local.

The small examples test semantics. Use a larger input to measure when
computation justifies the cost of crossing the boundary.

## Execution contract to investigate

- **Describe the cut.** Derive a serializable plan during
  [dataflow binding](../../packages/core/src/data/columnarViewBinding.js).
  Follow data parents, named relations and dependencies across views. List
  primary and side inputs, scoped values, required host services and outputs,
  including generated transforms. Keep placement separate from operator
  registration. Identify which cuts require extra round trips or create cycles.
  Investigate how an embedding override can select a span inside a transform
  list as well as a pipeline rooted at a view.
- **Keep settlement synchronous.** Each context runs ordinary
  [`Graph.settle()`](../../packages/core/src/data/columnar/graph.js) passes. On
  invalidation, affected outputs become pending and independent branches can
  publish. After settlement the host dispatches ready work and owns
  cancellation, transport and cleanup. Coalesce obsolete viewport requests while
  preserving
  [debounce and replay semantics](../../packages/core/docs/architecture/reactivity.md).
  Keep `whenPropagated()` local to synchronous propagation. Investigate how a
  caller waits for particular asynchronous outputs.
- **Accept current results.** In a later settlement apply input changes first.
  Accept results and errors only for the live instance, invocation and
  dependency revisions. Unrelated changes leave work eligible. Preserve the
  [publication rules](https://github.com/genome-spy/genome-spy/blob/b9334ffdd5ae2fafa619c566c2398cf63d4cbbd6/plans/columnar-restart/engine-design.md#future-asynchronous-subgraphs)
  for empty tables, failures and value outputs. `Graph.settle()` reports changes
  since its previous pass. The host may have discarded that pass's results.
  Compare complete replies with changes relative to the host's last accepted
  revision per output.
- **Separate display from readiness.** Keep gestures, live scales, ticks, labels
  and layout on the main thread in the same frame. A pending
  [readout](../../packages/core/src/data/columnarReadout.js) loses snapshot and
  picking access. Investigate retaining the displayed revision for drawing and
  picking within its coverage while dependent computations
  [wait for fresh data](../../packages/core/src/view/dataReadiness.js). Publish
  related domains, geometry and picking IDs together. Check ID uniqueness across
  contexts given the
  [allocator's module-local counter](../../packages/core/src/data/columnar/kernels/identifierAllocator.js).

## Mutating a live hierarchy

Preserve the [view API](../../packages/core/src/types/embedApi.d.ts) for mutable
containers. The
[mutation queue](../../packages/core/src/view/viewMutationApi.js) orders edits,
but results can arrive during an edit. Track changes to an affected graph's
structure separately from input revisions. Give each live instance an identity
that survives reordering and cannot be reused by a replacement with the same
name.

- **Insert or reveal a consumer.** Attach to the producer's accepted input or
  pending load without restarting it. If the consumer needs an intermediate
  result inside the worker, decide whether to expose a new output or extend the
  worker graph. Check when `insert()` can resolve and which failures must
  trigger
  [insertion rollback](../../packages/core/src/view/containerMutationHelper.js).
- **Remove a branch.** Keep `Graph.assertCanDispose()` effective across the
  boundary, including side inputs and published values. Invalidate removed
  endpoints before accepting late results or errors. Release subscriptions,
  cached data and source handles after their last owner leaves. Preserve
  siblings and shared work.
- **Move or batch edits.** A same-parent reorder should preserve execution state
  when dependencies are unchanged. Respect ordered `views.transaction()` calls,
  including awaited insertions. Investigate when worker edits can be batched
  without making an operation wait for its own transaction to finish.

An unrelated edit must leave a pending result eligible. Compare replacing just
the affected partition with applying ordered additions and removals to its
running graph. Replacement simplifies coordination but can lose caches and
reopen sources. Measure both costs on an insertion into a busy branch. Specify
how to reject an unsupported edit before disturbing the live graph. Avoid
imposing a global restriction on mutation.

## Worker and packaging questions

Start with a host-supplied worker factory and locally registered operators. Keep
the worker entry out of the default import graph. Resolve live views, closures
and services in their owning context. Report unsupported dependencies at the
authored operation. Check packed consumers in development and production
alongside [#827](https://github.com/genome-spy/genome-spy/issues/827).

Return columnar tables to downstream operators or main-thread collectors.
Preserve logical row order, missing fields, facets and file metadata. Transfer
only owned buffers. Shared inputs and held snapshots must remain readable.
Compare materializing required fields with reconstructing readers for
[lazy strings](../../packages/core/src/data/columnar/lazyStringColumn.js) that
capture decoder functions. Measure copied bytes as well as transfer time.

## Designs worth comparing

- [Pekko Streams](https://pekko.apache.org/docs/pekko/current/stream/stream-flows-and-basics.html#operator-fusion)
  groups synchronous operators between explicit async boundaries.
  [VegaFusion](https://vegafusion.io/about/how_it_works.html) identifies the
  datasets and signals that cross a partition. Investigate both for placement.
- [MapLibre](https://github.com/maplibre/maplibre-gl-js/blob/main/src/source/worker.ts#L191-L232)
  updates worker-side layers separately from source disposal.
  [GStreamer](https://gstreamer.freedesktop.org/documentation/application-development/advanced/pipeline-manipulation.html)
  coordinates edits with in-flight data. Where can GenomeSpy discard an obsolete
  snapshot instead of draining a stream?
- [Differential Dataflow](https://timelydataflow.github.io/differential-dataflow/chapter_5/chapter_5_3.html)
  shares maintained data across new queries. Compare its reuse model with
  [Incremental](https://blog.janestreet.com/introducing-incremental/) and
  [Observable](https://github.com/observablehq/runtime/blob/main/README.md) for
  changing dependencies and observer lifetimes.
- [React Suspense](https://react.dev/reference/react/Suspense) illustrates
  coordinated display updates while fresh results are pending.
  [JBrowse](https://github.com/GMOD/jbrowse-components/blob/v5.0.0-rc.2/packages/product-core/src/pluginInput.ts#L40-L62)
  documents the bundler costs of enabling workers by default.

## Proposed milestones

1. **Exercise both small placements with a controllable runner.** Check
   synchronous siblings, downstream formulas, out-of-order results and errors,
   simultaneous and unrelated updates, delayed replay and recovery to an empty
   result. Record the contract in Core's dataflow notes. Tentative commit
   `feat(core): accept asynchronous subgraph publications`.
2. **Exercise edits while a result is pending.** Extend the
   [mutation tests](../../packages/core/src/view/viewMutationApi.acid.test.js)
   with shared input, failed insertion, removal and reinsertion under the same
   name. Deliver the old reply last. Check source load counts, collector
   identity and cleanup. Document readiness and disposal for API callers.
   Tentative commit `feat(core): support live edits to asynchronous subgraphs`.
3. **Run both placements and the edit cases in a real worker.** Verify output
   parity, ownership of retained buffers and reuse across brush updates.
   Document host setup and confirm a synchronous consumer needs no worker
   configuration or spec migration. Tentative commit
   `feat(core): execute selected columnar operators in a worker`.
4. **Run one worker across the pileup views.** Separate scale observation and
   [window scheduling](../../packages/core/src/data/sources/lazy/intervalUrlSource.js)
   from
   [BAM access and packing](../../packages/core/src/data/sources/lazy/bamSource.js).
   Trace field pruning, progress, abort, handle reuse and the existing
   [BGZF pool](../../packages/core/src/data/sources/lazy/bgzfRead.js). Supply
   chromosome sizes for the soft-clip
   [lookup](../../packages/core/src/data/sources/lazy/axisGenomeSource.js).
   Document the comparison below. Tentative commit
   `feat(core): run the BAM pileup dataflow in a worker`.

## Integration and performance criteria

**First prove composability.** Run the same specs with and without placement.
Insert a synchronous consumer of an asynchronous result during a brush gesture,
then remove and recreate it while an update is pending. Move the brush again and
deliver the superseded result last. The new consumer must keep the latest count
and the untouched branch must continue updating. Changing placement must require
no changes to the transform implementations.

**Then measure the pileup.** Reproduce the baseline on the test machine. Issue
#782 reports a median of 125 ms of processing over 12 pans. Compare the same
long-read spec with synchronous and worker placement.

- **Check reuse and missed updates.** Send `minIndelLength` only when it
  changes. Keep lane-height animation local. Change base quality after the
  worker finishes a new window but before the host accepts it. Reuse extracted
  mismatches and verify that the host also receives the new depth and lanes.
- **Prove placement.** Capture a browser trace showing BAM access, decoding,
  column packing and both summary and read pipelines executing off the main
  thread. Check for accidental synchronous fallback and duplicate work.
- **Prove correctness.** Compare settled outputs, domains, lanes and tooltip
  values with the synchronous run. Pan rapidly, reverse direction, zoom through
  the default 5, 20 and 100 kb windows and beyond the loading limit, change
  filters and toggle soft clips. Check that a deletion connector disappears in
  the same frame that the backbone bridges it. Repeat panning and quality
  filtering with the fixed-window
  [HG002 example](../../examples/docs/examples/genomic-data/bam-read-alignments.json).
- **Check pending frames.** Delay a result in both WebGL and WebGPU. Pan within
  existing coverage and hover a read. Verify that ticks and labels track the
  gesture, the tooltip matches the displayed read, and downstream computations
  wait for fresh data. Check again when the new frame appears.
- **Prove responsiveness.** Replay identical interactions on the same device and
  renderer. Test the default 200 ms BAM debounce and repeat at zero. Cross a
  loading boundary and continue panning inside the requested window. Require a
  trace showing that gestures overlap processing and publication. Separate cold
  loads from cached pans. Compare frame intervals (p95 and worst), missed
  frames, main-thread long tasks, memory and time to the first usable
  replacement frame. Include transfer, buffer filling and upload. Set the frame
  budget from the display refresh rate and compare against a pan over already
  loaded data. Success requires fewer stalls during interaction and coherent
  frames through publication. A faster worker with the same dropped frames would
  fail this test.

If receiving tables still stalls interaction, investigate worker-resident
collectors, renderer-provided buffer builders and revision-aware asynchronous
picking next. Keep renderer implementations separate from Core's graph. Defer
public grammar, multiple workers and a stable interchange format. Use grouped
FUSE later to test reuse of cached hierarchies across independent sample groups.
