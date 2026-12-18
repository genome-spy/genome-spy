# Asynchronous subgraphs in GenomeSpy

Implementation proposal for
[#782](https://github.com/genome-spy/genome-spy/issues/782).

**Let the host run a connected part of the columnar dataflow asynchronously
without changing what the operators compute.** A boundary can surround one
expensive transform, a branch, or a pipeline spanning several views. Ordinary
operators stay synchronous. Placement is optional and the same specification
must also work entirely on the main thread.

**Pause after checkpoint 1b for a hands-on review.** Each checkpoint ends with a
working browser demo, a launch command and URL, a short exercise and a
reviewable diff. Walk through the code and the demo together before deciding
whether to continue, revise the design or stop. Revisit the remaining
checkpoints after each review.

| Checkpoint         | Try it                                                  | Decision                                          |
| ------------------ | ------------------------------------------------------- | ------------------------------------------------- |
| 1. Selected count  | Drag a brush while a real worker is busy.               | Is the boundary small enough to keep?             |
| 2. Live histograms | Change placement and replace a layer mid-gesture.       | Can branches share inputs safely?                 |
| 3. Long reads      | Pan and zoom through BAM loading and publication.       | Does moving the dataflow keep interaction smooth? |
| 4. Distribution    | Run a standalone embed from a packed release candidate. | What should Core expose and support?              |

The [investigation results](investigation.md) describe what the probes already
established. [Execution and live views](execution.md) and
[worker implementation](worker.md) record candidate designs and failure cases.
The checkpoint descriptions below define what to build at each stop. Keep the
existing synchronous path as the baseline throughout.

## Checkpoint 1. Brush while a worker counts

Use the
[selection predicate example](../../examples/docs/grammar/transform/filter/selection-predicate-filter.json)
in a development page served by
[Core's Vite server](../../packages/core/vite.config.js). Keep controls and
placement choices in the page. Leave the shared spec unchanged.

```text
source ─┬─→ points and brush
        └─→ collect → [ filter by brush → aggregate ] → formula → text
                         one browser worker
```

### Try it

Run the development page from the repository root and open
[the demo](http://127.0.0.1:5182/).

```sh
npm exec -w @genome-spy/core -- vite async-demo --config vite.config.js --port 5182
```

The [page](../../packages/core/async-demo/main.js) selects the span on
`dataFlowBuilt`. A
[module worker](../../packages/core/async-demo/countWorker.js) owns the filter
and aggregate. The demo has its own Vite root so the page and worker stay
outside the published Core package.

1. Switch between synchronous and worker execution. Recreating the embed on mode
   or input-size changes is fine. Use the original data by default and offer
   larger deterministic inputs with the same fields.
2. Drag continuously at 300 ms delay. The points follow the brush immediately.
   Once visible, the count stays on screen and advances at the worker's pace.
   The intermediate counter shows how many counts completed with work waiting.
   Set delay to zero and increase the row count to exercise real computation.
3. Press Wide, then No matches within one delay interval. The count should
   advance from 3 to 16 to 0. Repeat with the main thread to compare the final
   result.

### Smallest implementation worth reviewing

- In [ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
  use a private hook to select this fixed pair of operators. Keep both in the
  logical graph. The development page may hardcode the placement. Keep example
  names and transform positions out of Core.
- Add just enough
  [deferred publication](execution.md#2-synchronous-evaluation-with-deferred-results)
  for one table, one scoped brush and one result. Dispatch after synchronous
  settlement and feed the completion through the next settlement. The existing
  formula, readout and text mark consume each published result normally.
- Start one persistent module worker from the page. Use the existing filter and
  aggregate factories in a worker-local graph. Clone the portable table once per
  revision, then send brush updates and return the small count table. Allow one
  active request and one replaceable next request. Dispose the worker with the
  embed. Surface failures in the demo.
- Defer general placement, graph edits, multiple outputs, packed buffers, BAM,
  packaging and public interfaces.

### Checkpoint 1b. Publish progress during continuous input

Dropping every superseded count left the branch blank until brushing stopped.
Keep the last successful table available to the local formula. Finish the active
request and publish its result if the underlying table is still current. Start
the latest requested brush in the same pass, skipping intermediate gestures that
never started. A superseded failure leaves the display alone. Replacing the
input or removing the branch invalidates old results.

This models a stream of completed counts. A ready readout can lag behind the
live brush. The demonstration has no downstream join with live parameters.
Before widening placement, decide how consumers that require fresh data can
distinguish progress from convergence.

### Verify and pause

Use [graph tests](../../packages/core/src/data/columnar/graph.test.js) to
control reply order, including a completion arriving with new input. Check
current failure, recovery, unrelated updates, disposal and a synchronous
sibling. In the browser verify the original count sequence **3 → 16 → 0 → 3**
from the
[probe](investigation.md#can-ordinary-operators-run-in-another-context). Use the
Initial, Wide, No matches and Initial buttons in order. Confirm that there is
one worker in browser developer tools, the table is sent once and the pending
count never exceeds two.

**Stop for review**

Trace one brush change from parameter to text. Inspect how much changed in
Graph, the binding and the ordinary synchronous path. Can the worker be removed
cleanly? Does the scheduler need less state? If the demo needs broad changes to
rendering or public APIs, revisit the cut before expanding it.

Tentative commit
`chore(core): prototype a worker branch for the selected count`.

## Checkpoint 2. Edit a live histogram

Extend the page with
[marginal histograms](../../examples/core/vertical-tracks/marginal-histograms.json).
Run both selected layers in the worker. Delay one result to check whether the
two selected distributions must advance together. Keep points, brushing and full
distributions local.

```text
shared input ─┬─→ points and brush
              └─→ bin ─┬─→ full histogram
                       └─→ [ filter by brush → aggregate ] → selected bars
```

**Try it**

Add buttons to remove, insert and recreate a selected layer in its mutable layer
parent. Replace it under the same name while a delayed request is pending. Move
the brush again. The new layer must reflect the latest brush and the other
histogram must keep updating. Compare moving just `aggregate` with moving both
operators. Measure how much data crosses the boundary on each gesture. Reuse the
same operators in both placements.

**First check the input identity rule from 1b.** Moving only the aggregate
leaves the filter on the host. Each brush then creates a new primary table.
Applying the current replacement rule unchanged would blank the histogram and
starve publication again. Track which source publication a selection came from
separately from its row indices. Allow progress for compatible selections of the
same source. A source swap must still reject earlier work.

**Build and verify**

Extend the
[binding tests](../../packages/core/src/data/columnarViewBinding.test.js) and
[mutation suite](../../packages/core/src/view/viewMutationApi.acid.test.js) for
[ordered additions and removals](execution.md#3-mutate-the-existing-graph). Keep
installed identities stable on reorder and retire them on removal. Check scoped
fields, attaching a local consumer to worker output, shared source reuse,
awaited transactions, rollback and last-owner cleanup. Deliver the removed
layer's reply last. Suspend and resume its only consumer during a reply. Drag
continuously with both placements, then replace the source while a request is
active. Check for intermediate bars and compare both final distributions against
the synchronous result. Record the observed ownership and readiness rules in
Core's dataflow notes.

**Stop for review**

Inspect the edits and the lifetime of a shared input. Does the same boundary
work across view instances? Is any complexity specific to this example? Decide
which additional edges and mutation cases deserve support before expanding the
protocol.

Tentative commit `feat(core): support live edits to worker-backed histograms`.

## Checkpoint 3. Pan through the long-read pileup

Open the [NA12878 pileup](../../examples/core/lazy-data/na12878-ont-pileup.json)
with the same execution switch. Move
[BAM acquisition](worker.md#move-bam-acquisition-through-the-same-boundary) and
the connected graph across views into one worker. Keep viewport scheduling, the
zoom message, scales, guides and rendering on the host.

```text
┌─────────────────────── one worker ────────────────────────┐
│ BAM → decode → shared filters ┬─→ depth and support       ├─→ coverage
│                               └─→ lanes, blocks and bases ├─→ reads
└───────────────────────────────────────────────────────────┘
```

**Try it**

Pan into a new window, reverse direction before it arrives, then change base
quality and zoom through the detail thresholds. Retain the delay control to
inspect pending frames. Turn it off for performance comparisons.

**Build and verify**

Start with a small region. Check generated coordinate, sort and identity
operations and the chromosome lookup. Extend
[BAM tests](../../packages/core/src/data/sources/lazy/bamSource.test.js) for
cancellation, interval edges, empty loads, failure, URL replacement and cleanup.
Test overlapping updates and discarded multi-output replies. Introduce
[owned buffers](worker.md#transfer-complete-logical-tables) and
[retained presentation](execution.md#4-present-a-coherent-revision) where the
workload needs them. Compare compact and shared representations. Verify held
snapshots, stable memory,
[readiness](../../packages/core/src/view/dataReadiness.test.js),
[picking identity](../../packages/core/src/view/recordIdentity.test.js) and
export during a delayed update. Document the trace procedure and results.

### Measure the pileup

Reproduce the baseline on the test machine. Issue #782 reports a median of 125
ms of processing over 12 pans. Compare the same long-read spec with synchronous
and worker placement.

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
  existing coverage, stop and hover a read before releasing the result. Verify
  that ticks and labels track the gesture, the tooltip matches the displayed
  read, and downstream computations wait for fresh data. Check again when the
  new frame appears.
- **Prove responsiveness.** Replay identical interactions on the same device and
  renderer. Test the default 200 ms BAM debounce and repeat at zero. Cross a
  loading boundary and continue panning inside the requested window. Require a
  trace showing that gestures overlap processing and publication. Separate cold
  loads from cached pans. Compare frame intervals (p95 and worst), missed
  frames, main-thread long tasks, memory and time to the first usable
  replacement frame. Include transfer, buffer filling and upload. Use a pan over
  already loaded data as a control. For a provisional target, let T be the
  median idle `requestAnimationFrame` interval. Replay the same 12 pans at least
  three times per placement after warm-up. Require fewer intervals above 2T than
  the synchronous run, p95 at most 2T, and no new main-thread task of 50 ms or
  more attributable to a worker reply. Report time to first usable data
  separately so skipping updates cannot count as success. If the loaded-data
  control already fails the frame target, isolate rendering cost before
  attributing the result to dataflow.

**Stop for review**

Inspect the trace together. Identify whether the next bottleneck is transfer,
buffer filling, upload or rendering. If interaction still stalls, evaluate
worker-resident collectors, renderer-provided buffer builders and asynchronous
picking before committing to a transport API. Keep renderer implementations
separate from Core's graph.

Tentative commit `feat(core): run the BAM pileup dataflow in a worker`.

## Checkpoint 4. Try the packaged embed

Use the evidence from the three demos to decide which placements, host services
and lifecycle guarantees to support. Replace the private development hook with
an [experimental host option](execution.md#1-bind-a-logical-graph-once) only if
justified. Keep the synchronous default and existing specs working.

**Try it**

Run the selected count in a clean consumer of the packed Core tarball with and
without a worker factory. Follow the
[distribution checks](worker.md#opt-in-distribution) for Vite and webpack. Check
startup failures, unsupported operations and diagnostic locations. Confirm the
default build emits no dataflow worker.

**Build and verify**

For the supported operations, cover side inputs, published values, delayed
replay, URL error attribution, named data and visibility waits. Verify coherent
reads in App and both renderers. Run focused Vitest suites with
`--reporter=agent`, `npm run check:dataflow`, Core type and browser checks,
minimal bundle and packed-consumer checks. Update architecture notes, embedding
documentation and release notes for shipped behavior. Check that operator APIs,
bookmarks and saved specs remain independent of placement.

**Stop for review**

Decide whether to ship, narrow the supported surface or keep the experiment on
the branch. Treat public grammar, multiple workers and a stable interchange
format as separate decisions. Grouped FUSE remains a candidate for testing
independent per-group computation.

Tentative commit `feat(core): expose opt-in worker execution to embedders`.
