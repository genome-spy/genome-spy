# Asynchronous subgraphs in GenomeSpy

## Final disposition for PR #880

This plan closed at checkpoint 17. See the [summary](README.md) for conclusions,
the [journal](journal.md) for evidence and the
[worker guide](../../docs/api/worker-execution.md) for the supported contract.
The checkpoint instructions below record the original experiments. This
disposition also covers the companion execution, worker and source plans.

- **Completed, checkpoints 1–9.** Tested progress during brushing, shared
  summaries, live edits, joins, failure isolation and long-read navigation.
  Kept explicit view placement, fixed worker regions, the synchronous graph,
  current versus displayable results and on-demand exports. Retired the
  private placement APIs and demo-specific transports to the lab.
- **Completed, checkpoints 10–17.** Moved four interval readers into the same
  worker as their transforms. Kept window acceptance and picking IDs on the
  host. Verified the package and bundler paths, isolated scheduling, packed
  large replies and enabled opt-in execution in Playground and the dev hosts.
  The eager CSV experiment demonstrated the unresolved ownership cost of
  shared sources. Eager loading stays local.
- **Discarded for this integration.** Per-operator placement, automatic
  partitioning, worker pools, cross-worker display barriers, live edits to
  installed worker internals, worker ID reservations, remote final collectors,
  GPU buffer construction, general asynchronous operators, alternative wire
  formats and a FUSE integration are outside the experimental contract.
  No additional formats or performance targets are required by this plan.
- **Tracked separately.** Further column storage work belongs to
  [#879](https://github.com/genome-spy/genome-spy/issues/879). Selection
  restoration and repeated visibility failures also reproduced on master.
  [#881](https://github.com/genome-spy/genome-spy/issues/881) and
  [#882](https://github.com/genome-spy/genome-spy/issues/882) record those cases.

**Lab archive.** The demo paths and run instructions through checkpoint 8
refer to `codex/async-subgraph-lab` at `59d0632d0`. Use that checkout to
run the experiments. The integration branch retains the view grammar and
the [worker tests](../../packages/core/src/data/worker/tableWorker.test.js).

Implementation proposal for
[#782](https://github.com/genome-spy/genome-spy/issues/782).

**Let the host run a connected part of the columnar dataflow asynchronously
without changing what the operators compute.** A boundary can surround one
expensive transform, a branch, or a pipeline spanning several views. Ordinary
operators stay synchronous. The same specification can run locally when
workers are disabled. Future intrinsically asynchronous operators may
still need to await a result when running locally.

**Pause after checkpoint 4a for a hands-on review.** Each checkpoint ends with a
working browser demo, a launch command and URL, a short exercise and a
reviewable diff. Walk through the code and the demo together before deciding
whether to continue, revise the design or stop. Revisit the remaining
checkpoints after each review.

At each checkpoint, record the experiment, evidence, decision and open questions
in the [experiment journal](journal.md). Commit the implementation, tests and
journal entry together after verification and review, before pausing for
hands-on feedback.

| Checkpoint        | Try it                                                  | Decision                                                    |
| ----------------- | ------------------------------------------------------- | ----------------------------------------------------------- |
| 1. Selected count | Drag a brush while a real worker is busy.               | Is the boundary small enough to keep?                       |
| 2a. Placement     | Move the worker boundary in the count demo.             | Does each placement preserve progress and the final answer? |
| 2b. Coherence     | Delay one of two selected histograms.                   | Which results must advance together?                        |
| 2c. Live edits    | Replace a layer mid-gesture.                            | Can branches share inputs safely?                           |
| 2d. Async join    | Delay one branch of a lookup on the main thread.        | Can the display advance without mixing revisions?           |
| 2e. One worker    | Edit two histograms sharing one worker graph.           | Can a fixed set of exports replace reply coordination?      |
| 3a. Fixed BAM     | Filter a retained 10 kb window and inspect reads.       | What does a worker-owned source cost through first draw?    |
| 3b. Long reads    | Pan and zoom through BAM loading and publication.       | Does moving the dataflow keep interaction smooth?           |
| 3c. Freshness     | Reverse a pan before new data arrives.                 | Can strict readers wait while marks stay visible?           |
| 3d.1. Bound span  | Delay the native CIGAR summaries together.             | Can an unchanged spec use a resolved graph region?          |
| 3d.1b. Display    | Change MAPQ while watching the summaries.              | Can the reads advance while the old summaries stay visible? |
| 3d.2. Transport   | Run the bound summary region in a module worker.        | Can the same graph run remotely at a reasonable copy cost?   |
| 3d.3. Acquisition | Pan with BAM acquisition and summaries in workers.     | Can native lazy sources keep control of the viewport?       |
| 3d.4a. Full graph | Run every authored BAM transform in one worker.        | Do captured inputs and native lookup preserve the outputs?   |
| 3d.4b. Residency  | Keep packed BAM with the graph.                          | Can we avoid the raw handoff while preserving native demand? |
| 3e.1. Convergence | Edit the histograms using the same runner as the pileup. | Can an unrelated workload use the same bound graph recipe? |
| 3e.2. Core        | Brush, edit and pan after retiring the old BAM lab.      | Can scheduling live outside synchronous traversal?         |
| 3e.3. Reuse       | Filter sales and replace a price list mid-computation.  | Can a new workload use the worker without an adapter?      |
| 3e.4. Outcomes    | Break a lookup in one branch and repair its side table. | Does moving the worker boundary preserve sibling results?  |
| 3e.5. Operators   | Compare brushing, pricing and pileup with Core.         | Can workers reuse construction without importing views?    |
| 4a. Distribution  | Run brush and count from an installed tarball.           | Can browser and bundler users load the same worker?          |
| 4b. Placement     | Move execution between views in the spec.               | Is view-level placement sufficient?                         |
| 4c. Integration   | Exercise live views, App and rendering backends.        | Which guarantees are ready to ship?                         |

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
[module worker](../../packages/core/src/worker.js) owns the filter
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
input invalidates outstanding replies. Removing the branch retires its display.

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

## Checkpoint 2a. Move the boundary

Use the [count demo](http://127.0.0.1:5182/) and its launch command above. Keep
the brush and final text formula local. Select the worker span in the
development page. Recreate the embed on placement changes and preserve the
brush. Keep the existing operator factories and the same input records in every
mode.

| Placement      | Main thread          | Worker               | Per-gesture exchange after setup     |
| -------------- | -------------------- | -------------------- | ------------------------------------ |
| Synchronous    | Filter and aggregate | None                 | None                                 |
| Both           | Display              | Filter and aggregate | Brush out, count back                |
| Aggregate only | Filter               | Aggregate            | Selected row indices out, count back |
| Filter only    | Aggregate            | Filter               | Brush out, selected row indices back |

**Build and verify**

Support a single operator or a pair with at most one external parameter.
Separate the input publication that changes with each gesture from the
publication that owns the columns. For a local filter, use the pre-filter
publication as the basis for accepting progress. A new basis must invalidate
earlier requests even when its rows are identical. Keep this rule explicit and
limited to a filter that only selects rows.

Send the backing table once per revision. Exchange only owned copies of row
indices for each selection. Preserve the difference between selecting every row
and selecting none. Show the index bytes in each direction and distinguish them
from the initial table and scalar messages. Exercise both cases and
noncontiguous selections on real operators.

Drag continuously at 300 ms delay in each worker placement. After the first
count, expect intermediate results and no blanking. Compare the final count
against the synchronous result. Repeat with zero delay and a large input.
Replace a dataset while an aggregate is pending in a graph test. Check that the
old result is rejected and the replacement settles.

The [placement results](journal.md#checkpoint-2a-move-the-boundary) compare the
bytes exchanged for the same selection in all four modes.

**Stop for review**

Compare the diffs in Graph, the binding and the transport. Can the scheduling
logic be isolated? How much work moves to the main thread in each case? Record
what this experiment can demonstrate before generalizing it.

Tentative commit `chore(core): compare worker placements in the brush demo`.

## Checkpoint 2b. Coordinate two histograms

Open [Linked histograms](http://127.0.0.1:5182/histograms.html) on the same Vite
server. The page uses the
[marginal histograms](../../examples/core/vertical-tracks/marginal-histograms.json).
Keep points, brushing and full distributions local.

```text
shared input ─┬─→ points and brush
              └─→ bin ─┬─→ full histogram
                       └─→ [ filter by brush → aggregate ] → selected bars
```

**Placement.** Keep coordination in the development page for this experiment.
Give each selected span a worker running the existing count module. Key work by
output in [Graph](../../packages/core/src/data/columnar/graph.js) and let
[the binding](../../packages/core/src/data/columnarViewBinding.js) submit a
batch of completions to one settlement. Keep one active and one waiting request
per span. The demo can hold the first reply until its peer finishes, which also
makes both workers sample the next gesture together. This relies on two
always-present branches with a common input lifetime and brush. Revisit that
assumption in 2c.

**Try it.** Keep the depth delay at 400 ms and drag continuously. In Together
mode the two histogram numbers should match each other even when they trail the
live brush. Switch to Independently and repeat. The top histogram can now outrun
the left one. The total waits for both to match the live brush. Switch to
Synchronous to check the same selection with no workers. The initial brush
selects 126 penguins, Wide selects 307, No matches selects zero and Clear
selects all 342 with both measurements.

**Build and verify.** Extend the
[binding tests](../../packages/core/src/data/columnarViewBinding.test.js) to
cover scoped fields, the two selected distributions and a shared input. Use the
same brush revision to coordinate compatible results across the two branches.
Test unrelated changes and one failed branch. Preserve progress during sustained
gestures and verify both final distributions against the synchronous result.
Record the freshness and grouping policy in the execution notes.

**Stop for review.** Decide whether grouping is necessary for the two displays,
how to keep strict consumers from mixing revisions and how to avoid blocking
unrelated branches.

Tentative commit
`chore(core): coordinate worker publications across histograms`.

## Checkpoint 2c. Edit a live histogram

Open [Linked histograms](http://127.0.0.1:5182/histograms.html) on the same Vite
server. Leave Together selected and increase the depth delay to 1,000 ms.

1. Add labels and move the depth layer behind the full distribution and back.
   The instance and table counters should stay fixed.
2. Press Wide, then Remove before depth replies. Length should catch up on its
   own. Insert depth and check that it uses the current brush.
3. Press Clear, then Replace and change the brush again. The replacement should
   get a fresh instance, catch up and resume paired updates. A newly created
   depth worker receives its own copy of the binned table.

**Approach.** Place new spans when the binding has wired the inserted views and
before their first settlement. Keep the existing mutation queue and register
each runner with its owning view. An eager inserted collector waits for its
first compatible result, so continued gestures can advance during the
transaction. An existing accepted result is sufficient for a local consumer.
Test first-result failure through the ordinary insertion rollback.

Make the selected depth bars a child of a mutable layer that owns the worker
span. Insert local labels under that layer. On removal, release a surviving
reply after teardown. Let the replacement run independently until both
histograms show the live brush, then resume paired publication. Keep the demo
limited to primary input paths and fixed, eager sources. Revisit arbitrary side
inputs, lazy readiness and worker-side source reuse separately.

**Build and verify.** Extend the
[mutation suite](../../packages/core/src/view/viewMutationApi.acid.test.js) for
[ordered additions and removals](execution.md#3-mutate-the-existing-graph). Keep
installed identities stable on reorder and retire them on removal. Check
attaching a local consumer to worker output, shared source reuse, awaited
transactions, rollback and last-owner cleanup. Deliver the removed layer's reply
last. Suspend and resume its only consumer during a reply. Record the ownership
and readiness rules in Core's dataflow notes.

**Stop for review.** Inspect the lifetime of the shared input. Decide which
additional edges and mutation cases deserve support before moving on to BAM.

Tentative commit `chore(core): exercise live edits to worker-backed histograms`.

## Checkpoint 2d. Join a delayed result on the main thread

The 2c review reproduced a wrong answer when a live parameter and its delayed
copy met again. A paired worker also lost synchronization when demand diverged.
Separate when work finishes from where it runs. Defer the multi-worker grouping
proposal in [execution](execution.md) and try a single async operator first.

```text
points → brush filter ┬→ delayed aggregate → publish → progress label
                      │                         └→ side table ┐
                      └→ live aggregate → live label          │
                                        └→ lookup ←───────────┘
                                             └→ comparison
```

**Try it.** Start [the same server](#try-it) and open
[Async lookup](http://127.0.0.1:5182/join.html). Drag continuously with a delay,
then stop. Compare live and delayed counts. Add or remove a progress label while
the operation runs. Keep the lookup installed. Waiting for its first current
result during insertion could starve the mutation queue. Check that the join
waits even when two different selections yield equal counts. Include an empty
selection.

**Build and verify.** Reuse the existing private dispatch and completion hooks
in [the binding](../../packages/core/src/data/columnarViewBinding.js) with a
promise and a controllable delay. Keep timers and I/O out of
[Graph](../../packages/core/src/data/columnar/graph.js). Preserve logical
dependencies through named datasets and side inputs. Keep one active request and
replace only the waiting request. Carry progress through single-input transforms
that depend solely on the displayed table. Gate joins and live parameters on
current inputs. Reject downstream `values` for now. Its consumers can otherwise
read the last value when the producer is pending. A conservative wait can delay
a safe join with static metadata. Measure the complexity before refining it.

Exercise the real binding, scoped brush, named table, lookup and mutation API.
Check a late reply, source replacement, a changing parameter reached twice,
cache reuse, current failure and recovery, and uninterrupted sibling updates.
Compare settled results to synchronous execution. Recheck the existing worker
examples. Record evidence and limits in the journal. Keep the experiment out of
the grammar, public API and renderer.

**Stop for review.** Decide whether a worker can run the same graph with these
semantics. Before moving a branching pipeline, require explicit exports for
interior consumers and reject overlapping placements. Leave arbitrary worker
coordination and GPU or server integration for later experiments.

Tentative commit
`chore(core): exercise asynchronous dependencies through a lookup`.

## Checkpoint 2e. Share a filter across views in one worker

Add a retained worker option to
[Linked histograms](http://127.0.0.1:5182/histograms.html). Use the same server
as checkpoint 1. Compare it to the existing synchronous and paired modes. The
paired workers each received a table and sampled the brush separately. Try one
worker graph with a fixed set of exported relations.

```text
parent → bin both measurements → brush filter → publish
                                                 ├→ length aggregate → local bars
                                                 └→ depth aggregate  → local bars
```

**Build.** Keep both bin grids tied to the full input, including their upper
edges. Place the shared branch in the parent and the two reductions in distinct
views. Keep the producers installed while editing local consumers. Reuse
[Graph](../../packages/core/src/data/columnar/graph.js) in the worker and keep
logical edges and ownership in the host. Share one active request, latest demand
and acceptance decision across the exports. Keep all results for a sample even
if a consumer is temporarily absent. An independent async operation can still
use its own boundary. Keep recipes and transport private to the demo.

**Verify.** Check histogram bins and counts against synchronous execution, one
input upload per source publication, one filter pass per sampled brush and no
execution of placed operators on the host. Exercise continuous brushing, an
empty result, suspension, consumer insertion, replacement and removal during a
delay, source replacement, errors and disposal. Reattach after a brush change
with no new job. Fail both outputs together and discard superseded results
together. Reject overlapping placements, unexported interior consumers and
partial producer teardown before mutation. Retain existing synchronous and
single-output behavior, including 2d's join. Check in Chromium and record
evidence in the journal and architecture notes.

**Stop for review.** Fixed membership trades some unused computation for simpler
consistency. Review the cost and removal path before BAM. Leave changes to the
worker topology, side inputs inside a region, automatic placement and public
configuration open.

Tentative commit
`chore(core): share a retained worker graph across histogram views`.

## Checkpoint 3a. Explore one fixed BAM window

For checkpoints 3a through 3c use the [historical BAM lab](journal.md#historical-bam-lab).
Serve `bam.html` with the checkpoint 1 command.
Use the indexed NA12878 HLA slice when available and offer the public BAM from
the [pileup example](../../examples/core/lazy-data/na12878-ont-pileup.json).
Read chr6 [32,581,500, 32,591,500) once, including alignments crossing the left
edge. Keep navigation inside that interval. Compare the same graph on the main
thread and in a module worker. Change minimum mapping quality during a pan,
hover a read and zoom back out.

**Build.** Use the same BAM reader, Core's column packer and native operators in
both modes. Keep the packed source and retained graph in the chosen realm.
Filter reads, assign lanes, expand CIGAR once and export aligned blocks and
depth. Bound the exported rows to the window. Transfer owned columns, leaving
cached input intact. Coalesce quality changes behind the active job. Retain the
last complete display until both tables are ready. Validate both column sets
before the transaction. Retire replies and failures when replacing a session.
Show requested and displayed quality separately.

Take the opportunity to test the named-source alternative from the 2c review.
The worker owns the entire upstream graph in this experiment. Deliver both
exports via the existing `setColumns` API in one parameter runtime transaction.
No placeholder source, grammar change or renderer dependency is needed. This
severs automatic host dependency inspection across the boundary. Keep this
adapter in the demo and compare it with the 2e placement mechanism before
generalizing. Preserve the normal lazy source path.

**Verify.** Check exact depth for a left-crossing read with a deletion and a
second overlapping read. Compare both tables including coordinates, lane
identity and depth, empty selections, repeated filtering and recovery after
replacement. Check one host publication with no half-pair visible to observers.
Verify loading, pan, zoom, tooltips and filter changes in Chromium. Separate
fetch/decode, packing, graph evaluation, export, message delivery, host
installation and first draw submission. Record limitations and measurements in
the journal. Check the existing BAM source and the 2e graph.

**Stop for review.** Decide whether result preparation or rendering dominates.
Keep dynamic loading, full pileup detail, arbitrary graph serialization,
distributed scheduling and public API decisions for later.

Tentative commit `chore(core): explore a worker-owned fixed BAM window`.

## Checkpoint 3b. Pan through the long-read pileup

### 3b.1. Replace the loaded window

First keep the two 3a exports. Use the x scale's linear domain and Core genome
interval conversion on the host. Quantize like IntervalUrlSource, with a
10 kb grid for this step. Keep navigation live during delayed loads. One
session owns the indexed file, one active job and only the latest demand.
Discard a completed job outside the requested window. Within one window allow
progressive quality updates. Preserve the last complete pair while pending,
identify displayed coverage and clear it beyond the loading limit. Abort on
replacement and dispose listeners. Test reversal, zoom limits, empty data,
late errors and simultaneous quality changes. Record the browser run in the
journal. Tentative commit `chore(core): follow the viewport in the BAM worker lab`.

### 3b.2. Use the pileup spec

Reuse that session. Derive a fixed recipe from the example's authored
transforms, retaining native operators and their dependency graph. Include
the genome side table for the lookup. Send the effective data controls and
project only columns needed by the original layers, including tooltips.
Use one publication for all exports. Keep automatic coordinate conversion,
picking IDs, layout and axes on the host. Compare with the original spec.
Measure the cost of this separation before considering a generic compiler.
Both steps stay in the lab and use existing contracts. No change to public
syntax, synchronous graph execution or other lazy sources is planned.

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

Tentative commit `chore(core): exercise the long-read pileup in the worker lab`.

## Checkpoint 3c. Separate display from freshness

While a replacement runs, keep drawing a coherent result and let intermediate
replies advance it. A lookup with a live threshold must wait for current input.

- Reuse the progress tracking in [Graph](../../packages/core/src/data/columnar/graph.js)
  for both a deferred transform and the BAM lab's named tables. The lab owns
  demand and window coverage. Mark its bound sources in the same transaction
  as a demand change or table replacement, including reversals with no new rows.
  Only fixed unary transforms may propagate progress. Treat the assembly used
  by generated locus projections as fixed metadata. Keep side and live inputs
  strict. A pending lookup has no display. Reject downstream scalar publishers
  on opt-in and on later attachment, even across a side input. Pending scalar
  publishers otherwise supply their previous values to live consumers.
- Try a smaller split than [the original proposal](execution.md#4-present-a-coherent-revision).
  Keep `completed` for the installed display snapshot and use
  `isPublicationReady()` for strict reads and readiness. Verify domain inputs,
  picking and WebGPU use the display. Notify outcome waiters on freshness
  changes without repacking unchanged data. Keep lazy waits scoped to lazy data.
- Exercise a genomic mark and a dependent lookup through both paths with
  delayed and superseded updates. Check observer order, revisions, final empty
  data and failures. Test the delayed pileup in WebGL and WebGPU, including
  returning to a displayed window. Record findings in the journal before
  deciding whether the split suffices for callers beyond the lab.

Keep this private. No spec changes, prefetching, extra caches or packaged API.

Tentative commit `chore(core): track freshness separately from async display updates`.

## Checkpoint 3d.1. Delay a bound branch in the native pileup

Start the lab with the checkpoint 1 command. Open the
[native pileup](http://127.0.0.1:5182/region.html?local&delayed) and compare the
2.2 kb and MAPQ buttons with a one-second delay. See the
[journal](journal.md#checkpoint-3d1-delay-a-bound-branch-in-the-native-pileup)
for the observed difference.

Can the same deferred boundary used in the histogram lab run a real branch of
the original [long-read spec](../../examples/core/lazy-data/na12878-ont-pileup.json)
with no substitute datasets, transform switch or window scheduler?

- Fix the 3c demand observer in the [historical lab](journal.md#historical-bam-lab) first.
  A domain event runs after graph settlement. Subscribe to the domain reference
  and check that panning cannot publish a new viewport with the previous reads.
- Select the shared CIGAR expansion and the depth and insertion summary exports
  after [view binding](../../packages/core/src/data/columnarViewBinding.js).
  Reuse the validated fixed primary paths, captured parameter and already bound
  operators. Run a private, delayed same-thread graph, including both exports
  in one completion. Keep the current single-parameter and fixed-lifetime limits.
  Never execute a second copy of this branch in the host.
- Keep the actual BAM source, root filter, other layers, locus projection and
  rendering synchronous with their normal host lifecycle. Preserve source
  coverage and lazy waits. A local demo may substitute the fixture URL only.
  Distinguish an in-flight load from a replaced input. Check what remains
  visible on a new publication before changing the display policy.
- Compare both results with synchronous Core. Exercise startup, panning,
  reversal, rapid parameter changes, stale replies, failure, empty results and
  disposal. Include a live sibling. Try the original spec in Chrome and record
  the controls, results and limits in the journal. Make no speedup claim.

**Stop for review.** Revisit the boundary if this needs a second binder or
source scheduler. Leave worker transfer for 3d.2 and source placement for
3d.3. Keep the lab private and the grammar and synchronous default unchanged.

Tentative commit `chore(core): defer the bound CIGAR summaries in the native pileup`.

## Checkpoint 3d.1b. Keep the last display across input replacement

In the [native pileup](http://127.0.0.1:5182/region.html?local&delayed), set the delay
to 1200 ms and switch to MAPQ ≥ 55. The reads should update immediately and
the summaries should stay visible until the new pair arrives. Pan 10 kb right
and back after the new reads appear. Check that a late reply cannot overwrite
the displayed pair and that the final results match synchronous Core.

Let each region advance independently. Keep the last installed batch as
progress when a new ready input arrives. The exports of one request still
advance together. A lookup or lazy-data wait must wait for current results.
Keep the existing rules for initial load, unavailable input, failure, empty
results and disposal. Leave axes synchronous.

**Stop for review.** Check [the observations](journal.md#checkpoint-3d1b-keep-the-last-display-across-input-replacement)
before moving the branch into a worker in 3d.2.

## Checkpoint 3d.2. Run the bound region in a module worker

In the [native pileup](http://127.0.0.1:5182/region.html?local), compare the
worker against synchronous Core and delayed local execution. Keep BAM loading,
the root filter, sibling tracks, locus conversion, axes and rendering on the
host. Keep the spec and public API unchanged.

- Derive a small recipe from the bound primary paths in
  [the lab](../../packages/core/async-demo/region.js). Replace graph handles
  with local indices and send authored transform specs once. Build a retained
  [Graph](../../packages/core/src/data/columnar/graph.js) using the existing
  operator factories. Share the path traversal and installation with the
  same-thread runner. Keep this limited to the supported fixture operations
  and a captured scalar. Reject unsupported placement. Avoid a second binder,
  a hand-written copy of the topology or serialization of executable code.
- Let the binding own demand, readiness, coalescing and completion. Use a
  dedicated module worker for the lifetime of the fixed region. Clone only
  the required columns of a new input with selections and facet structure.
  Reuse the installed table for cutoff changes. Return both complete tables
  in one reply. Never detach host or worker cache storage. Measure cloning
  before deciding whether to pack buffers. Leave source placement for 3d.3.
- Exercise the real spec and local slice on WebGL and WebGPU. Compare results
  and observe messages, cost and display during rapid MAPQ changes, zoom,
  pan and reversal. Cover empty inputs, errors and teardown. Check the
  neighboring async lookup still works. Record evidence, unsupported cases
  and the next decision in the journal. Keep the demo private.

**Stop for review.** Use the [measurements](journal.md#checkpoint-3d2-run-the-bound-region-in-a-module-worker)
to decide whether the transport cost or operator binding changes the direction
before trying worker-owned loading.

Tentative commit `chore(core): run the bound pileup summaries in a worker`.

## Checkpoint 3d.3. Move native BAM acquisition to a worker

Try [the native pileup](http://127.0.0.1:5182/region.html?local&reader)
with the source and summaries in separate workers. Compare with 3d.2 and
synchronous Core. Keep the spec unchanged. Use the existing lazy source
registry in the private lab. No worker imports in the normal Core path.

- Keep [IntervalUrlSource](../../packages/core/src/data/sources/lazy/intervalUrlSource.js)
  responsible for the domain, debounce, descriptor cache, abort signal,
  coverage, loading status and publication. Share BAM defaults, header and
  chromosome mapping, discrete range reads and packing with
  [BamSource](../../packages/core/src/data/sources/lazy/bamSource.js).
  Keep worker transport and disposal in the lab. Resolve relative URLs
  before dispatch. Support explicit indexes, requested fields and tags.
- Give one source worker its file handles and cancellable range reads.
  Omit the nested decompression pool. Forward progress and ignore late
  replies. Verify disposal during open and read. Restrict this trial to
  columnar consumers without a metadata parameter.
- Exercise the explicit local consumer case from [the worker plan](worker.md#move-bam-acquisition-through-the-same-boundary).
  The read tracks need a real native BAM block. Export it once per accepted
  window, making lazy string backings cloneable. Keep the root filter and
  read tracks on the host. The 3d.2 region still receives its small projection.
  This tests independent placement without adding remote source keys,
  coordination between workers or a second window scheduler.
- Compare WebGL and WebGPU with the synchronous control. Check load,
  zoom, rapid filter changes, reversal with a late reply, error, empty
  data and teardown. Check normal BAM sources and neighboring lazy sources.
  Record handoff cost and what remains on the host in the journal.

**Stop for review.** Use the [profile and measurements](journal.md#checkpoint-3d3-move-native-bam-acquisition-to-a-worker)
to decide whether to colocate the graph with its source and which outputs
actually need to cross the boundary.

Tentative commit `chore(core): load native pileup windows in a worker`.

## Checkpoint 3d.4a. Run all authored pileup transforms in one worker

Compare [the full graph](http://127.0.0.1:5182/region.html?local&full)
with synchronous Core. Keep the 3d.3 acquisition path as a separate worker
for now. Keep the normal grammar, source lifecycle and synchronous execution.

- Extend [deferred regions](../../packages/core/src/data/columnar/deferredRegion.js)
  to capture multiple external parameters by handle and direct source side
  inputs. Wait for current inputs. A replaced primary or side publication
  disqualifies late replies. Keep one active and one latest invocation.
  Reject transformed side inputs, value producers and hidden consumers.
- Resolve the fixed span from the root filter to the ten authored outputs.
  Rebuild all 50 operations in the worker from bound paths and local slots.
  Supply the native chromosome lookup table. Keep generated locus conversion,
  axes, picking and rendering local. Check same-named inputs in different scopes.
- Reuse the earlier lab's projection and transfer of owned buffers. Cloning
  ten complete native tables cost 242–269 ms in a four-reply Chrome probe.
  Preserve explicit tooltip fields and calculate the insertion preview in
  the worker. Limit projection to this single-file, single-facet fixture.
  Avoid changing the general collector or renderer contract.
- Verify all exports against synchronous execution, including a nonempty
  lookup, filtering, empty data, rapid changes, disposal and failures. Check
  WebGL, WebGPU, existing smaller regions and synchronous consumers. Record
  interaction, transport and remaining costs in the journal.

**Stop for review.** Confirm the binding and worker recipe before changing
source storage. Tentative commit `chore(core): run the bound pileup graph in a worker`.

## Checkpoint 3d.4b. Keep the packed window in the graph worker

Use the [source ownership experiment](worker.md#move-bam-acquisition-through-the-same-boundary)
to remove the raw block round trip for a fully remote graph. Keep native
viewport demand and an accepted window usable through cancellation. Preserve
3d.3 for local raw consumers. Verify A → B → A, cleanup, replacement,
projection, picking and parity with 3d.4a before deciding on a wider API.
Try [resident BAM](http://127.0.0.1:5182/region.html?local&resident)
against [two workers](http://127.0.0.1:5182/region.html?local&full).

- Keep the 3d.4a split between source acceptance and graph publication.
  [IntervalUrlSource](../../packages/core/src/data/sources/lazy/intervalUrlSource.js)
  remains the sole owner of viewport coverage and cancellation. A reversal
  before acceptance reuses A. After B is accepted the host may load A again,
  even during B's computation. This intentionally relaxes the combined
  acceptance proposal in worker.md. Use native graph readiness for the marks.
- Share one ordered worker session between the source and region in the lab.
  Keep one accepted block and at most one candidate. Promote a candidate only
  in publishInterval. Retain the last accepted block through cancellation.
  Keep the lazy string decoders in the worker.
- Publish a private window reference with the native file and coverage.
  Guard the direct source against local consumers, including later additions.
  The lab selects this placement explicitly. Keep the existing placements,
  projection limits and renderer path. No new public API or grammar.

**Stop for review.** Record evidence and limitations. Tentative commit
`chore(core): retain packed BAM input with its worker graph`.

## Checkpoint 3e.1. Reuse the bound graph runner for brushing

Following the [review](journal.md#review-after-3d4b), try the
[editable histograms](http://127.0.0.1:5182/histograms.html) and the
[selected count](http://127.0.0.1:5182/). Compare them with their
synchronous controls. Keep the resident pileup as the other consumer.

- Keep placement and publication policy in each demo. Derive the worker
  recipe from ColumnarViewBinding.defer in all count placements. Use
  [the same runner](../../packages/core/src/data/worker/region.js) as the
  pileup to bind inputs, reconstruct operators, settle and read outputs.
  Remove the manually rebuilt count graph. Resolve the histogram span
  by its endpoints without transcribing intermediate operations.
- Keep a small worker entry for the brush operators. Preserve the existing
  transfer of selected row indices for partial placements and full native
  aggregate tables for local consumers. Avoid importing BAM or the renderer
  into the count worker. Check that the retained graph survives layer edits
  and that only one copy of the input is sent per worker.
- Keep Core, the grammar and public distribution unchanged. Check boundaries
  around publish, scoped filters, empty results and rapid brushing. Compare
  the two histograms with synchronous Core, exercise local edits and smoke
  test the resident pileup. Inspect a Vite worker build and record remaining
  transport differences and unresolved review issues in the journal.

**Stop for review.** Decide whether sharing more transport logic pays for
itself. Resolve the outstanding lifecycle and correctness questions before
a public API. Tentative commit
`chore(core): run brush demos through the bound region runner`.

## Checkpoint 3e.2. Isolate deferred settlement

Keep the existing brush and native pileup placements playable. Measure
cached and parameter-driven synchronous settlement before and after the
change. Compare the size of Graph, its helpers and the binding together.

- Let Graph pull dependencies and install results. Move request identity,
  coalescing, completion and publication state into one object per region.
  Preserve the last displayable batch, strict joins, late replies during
  suspension and atomic exports. Keep ordinary graphs free of worker state.
- Retire the earlier named-data BAM lab and its special Core hooks. Keep
  useful parity checks on the native pileup. Link to the historical commit
  for the old demo. Keep the two worker protocols separate.
- Refresh dependency caches at placement. Wait for deferred lookup sides
  during eager branch insertion and require private sources and their
  regions to leave together. Keep observer failures local to the host.
  Track the independent lazy interval retry bug separately.
- Exercise the failure and mutation cases headlessly. Compare the brush
  placements with synchronous results and smoke test the resident pileup
  in Chrome. Record remaining limitations in the journal.

**Stop for review.** Reassess the cost to synchronous Core before sharing
messaging or changing the representation of worker results. Tentative
commit `chore(core): isolate deferred graph settlement`.

## Checkpoint 3e.3. Place ordinary table transforms without a custom worker

**Try it.** Filter [200,000 simulated orders](http://127.0.0.1:5182/sales.html).
Replace a named price list
while work is pending and compare two grouped summaries with synchronous Core.
Use the same module worker for the selected count and editable histograms.

**Acceptance criterion.** Given a supported region, the host specifies its
boundaries and uses the worker's available operators. Adding the sales example
requires no workload-specific worker, messages, serialization or settlement
code. Keep delay, instrumentation and paired publication optional. Preserve
selection-index transfers for the two partial count placements.

- Follow the [investigation](investigation.md#which-ideas-carry-over) on explicit
  inputs at the cut. Use the existing [binding](../../packages/core/src/data/columnarViewBinding.js)
  for graph ownership, scheduling, invalidation and atomic publication. In
  the lab, adapt [the span worker](../../packages/core/async-demo/spanWorker.js)
  to accept a bound recipe, values and changed primary and side tables by slot.
  Install one region per worker. Use ordinary structured clone for cloneable
  tables. Never detach published buffers. Dispose with the owning view.
- Use the [bound runner](../../packages/core/src/data/worker/region.js) and native
  operators for direct lookup, formula, expression and interval filters, bin,
  publish and aggregate. Keep the supported set explicit. Reject unsupported
  operations. Avoid pulling BAM, views or renderers into the module. Leave
  special BAM acquisition and projection, the grammar, distribution, App and
  synchronous execution unchanged.
- Verify initial, changed, empty and rapid input, including a lookup replacement
  during an outstanding request. Compare both exports with native Core, check
  which tables cross the boundary and exercise disposal and brush layer edits.
  Inspect the built worker, document evidence and limitations in the journal
  and update the worker notes. Reassess how much example-specific glue remains.

**Stop for review.** Decide whether another workload would need additional
infrastructure. Tentative commit
`chore(core): share a table worker across sales and brush demos`.

## Checkpoint 3e.4. Preserve independent outcomes across placement

**Try it.** Start the same demo server as checkpoint 1. In
[independent orders](http://127.0.0.1:5182/sales.html?fork) choose
**Duplicate SKU** and change the minimum quantity. Only revenue needs a
price. Choose **Sale** to recover. Repeat with the
[shared lookup](http://127.0.0.1:5182/sales.html), where both charts
depend on the price.

Use the [columnar retrospective](journal.md#review-after-3e3-lessons-from-the-first-columnar-experiment)
to test the [publication contract](execution.md). Compare one graph in a
focused test synchronously, with only a lookup deferred and with the entire
fork deferred. The independent count should remain readable and the error
should identify the lookup in all three cases.

- Return an outcome for each export in the same reply. Map a failing step
  back to its bound transform. Install all outcomes in one settlement.
- Check a shared sales failure reaches both descendants and reports once.
  A superseded parameter may still yield useful progress, but its errors
  must stay hidden. Replacing a side table invalidates the entire old reply.
  Check recovery and the compact pileup transport. Keep invocation
  failures such as a dead worker distinct from operator failures.
- Keep host input readiness and explicit pair coordination unchanged.
  Exercise the sales, brushing and resident pileup demos.

**Stop for review.** Inspect the cost to synchronous execution and the lab.
Next investigate sharing operator construction without importing host services
or BAM into the table worker. Defer publication optimizations and automatic
placement. Tentative commit
`chore(core): preserve independent worker outcomes`.

## Checkpoint 3e.5. Share operator construction

**Try it.** Compare [editable histograms](http://127.0.0.1:5182/histograms.html),
[the sales fork](http://127.0.0.1:5182/sales.html?fork) and the
[resident pileup](http://127.0.0.1:5182/region.html?local&resident) with
their synchronous controls. Exercise empty and active selections, a broken
lookup, replacement inputs and changing quality thresholds.

- Share selection predicate construction, the empty selection rule and
  eligibility for the numeric fast path. Keep category diagnostics and
  parameter resolution in Core. The table worker continues to accept
  interval selections only. Exercise `empty: false`, clearing the brush
  and overlapping ranges.
- The other cases already call the same native constructors. Keep each
  entry's supported set explicit. A trial union brought ten extra transform
  modules into the table worker. Avoid a registry, dispatch chain or new
  capability system. Keep generated coordinates, picking, source acquisition,
  facet bindings, scale helpers, transport and the grammar unchanged.
- Compare worker module contents and compressed sizes before and after.
  Check the six table transform modules stay isolated from BAM, views,
  sources and renderers. Run focused Core and demo tests, type, dependency
  and browser checks. Record the results and costs in the journal and
  update the worker notes.

**Stop for review.** Can we delete the demos and retain a natural Core
binding? Review any new dispatch or bundle costs before extending support.
Tentative commit `refactor(core): share selection filter construction with the table worker`.

## Checkpoint 4a. Distribute the worker

**Try it.** Install a packed Core tarball outside the monorepo. Use the
existing brush and count example and its private placement hook. Compare
initial, wide, empty and cleared brushes with local execution. Leave the
grammar and public placement API unchanged until 4b.

- Reuse the table worker, its bound graph runner and the host scheduler.
  Keep operator selection, message handling and teardown identical across
  builds. Keep the BAM experiment and fixture-specific placement in the lab.
- Give the prebuilt ES browser bundle a built-in lazy worker factory and a
  matching module asset. Test a nested base path and cross-origin loading.
  The UMD build stays synchronous and needs no worker support.
- Give source consumers a separate worker entry. The application owns the
  static URL and supplies a factory returning a fresh worker. The default
  and minimal source imports must have no worker construction or worker
  assets in their bundle graphs.
- Follow the [distribution checks](worker.md#opt-in-distribution) for Vite
  and webpack 5, including worker startup failure and cleanup. Inspect the
  tarball, exports, declarations and generated assets. Document how to
  reproduce the experiment, record results and assess release impact.

**Stop for review.** Inspect the consumer code, build changes and bundle
costs before connecting a spec to this mechanism. Tentative commit
`feat(core): package the experimental table worker for browser and source consumers`.

## Checkpoint 4b. Select regions through views

**Try it.** Put `"execution": "worker"` on the count view. Compare inherited
placement across the sales fork with a child explicitly returning to
`"main"`. Test a nested explicit worker, a sibling with independent data
and the resident BAM case where supported.

- Add the experimental [view property](execution.md#1-bind-a-logical-graph-once)
  to the view types and generated schema. No transform or source property.
  Keep the graph's finer-grained endpoint API internal. Use the same
  binding for initial and newly inserted views.
- Inherit along data ancestry. An independent source starts locally unless
  its view explicitly requests a worker. Explicit worker placement starts
  a distinct logical region, even under an existing worker. Keep guides,
  generated picking and rendering local. Derive exports from consumers.
- Resolve placement separately from worker construction. Test explicit
  local execution, unavailable workers, unsupported transforms and clear
  diagnostics. Preserve the existing synchronous path for unmarked specs.
  Resolve unsupported boundaries explicitly before dispatch. Avoid
  automatic graph recognition, pool scheduling and direct worker links.
- Verify placement and disposal with the real examples, document supported
  behavior and update release notes. Do not promise every source or every
  nested topology before verifying their lifetimes and transport costs.

**Stop for review.** Decide whether any real example needs finer grammar
control. Tentative commit `feat(core): select worker regions at view boundaries`.

## Checkpoint 4c. Validate integration

Verify side inputs, published values, delayed replay, URL error attribution,
named data, visibility waits, dynamic insertion and disposal. Check coherent
reads in App and both GPU renderers. Run focused Vitest suites with
`--reporter=agent`, `npm run check:dataflow`, Core type and browser checks,
minimal bundle and packed-consumer checks. Update architecture notes,
embedding documentation and release notes for shipped behavior. Check
bookmarks and saved specs remain portable.

**Stop for review.** Decide whether to ship, narrow support or keep the
experiment on the branch. Consider column reuse and remote reads only if
measurements justify them. Grouped FUSE remains a candidate for testing
independent per-group computation. Tentative commit
`test(core): verify worker execution across embedding and rendering paths`.

## Checkpoint 5. Consolidate before widening support

The [4c review](journal.md#architectural-review-after-4c) identified six
open cases. Preserve the existing synchronous engine, local collectors,
view grammar and one active job per region. Do not add a separate executor
or transport. Record evidence and decisions in the journal at each step.

- **5a.** Only current computations may publish errors. Test a rapid cutoff
  reversal through a local and nested lookup, failed first show followed
  by insertion, removal during a public wait, and a delayed URL side input.
  Keep input identity with the binding. Commit `fix(core): settle worker
  failures and readiness across live updates`.
- **5b.** Plan each authored region from its member set once. Separate
  experimental endpoint placement from the grammar path. Keep the existing
  histogram, partial count and resident BAM experiments working. Check
  disposal and rejection of invalid cuts. Commit `refactor(core): plan
  worker regions from their bound members`.
- **5c.** Carry resolved expression bindings into the worker. Compare
  grouped summaries, local shadowing and regrouping with synchronous App.
  Update the embedding notes. Commit `fix(core): preserve facet bindings
  in worker expressions`.
- **5d.** Measure clone and host publication costs for large and unused
  exports and for unchanged siblings. Separate these costs from explicit
  transfers. Commit `chore(core): measure worker export costs`.
- **5e.** Review scope and deletability again. Verify Core and App, both
  GPU backends, packed consumers and synchronous traversal against master.
  Record what is ready to ship and which experiments should stay private.
  Commit `chore(core): record the worker integration decision`.

## Checkpoint 6. Activate named worker outputs on demand

The 5d probe measured an unused named table crossing the boundary. Keep
the worker recipe and eligible slots fixed. In `worker/placement.js`, mark
authored publications as eligible even when consumed inside the worker.
In `columnarViewBinding.js` reuse the post-placement dependency walk of
new readouts. Activate named exports reached from outside the region,
including via another worker. Ordinary leaves and explicit lab spans
retain their existing behavior.

Capture the active slots with each `DeferredWork` request. Adding a reader
must schedule work even with unchanged inputs. A previous reply can still
advance existing readers. The new reader waits for a reply containing its
slot. Install worker collectors only as needed and keep subscriptions
until region disposal. Avoid a new transport, grammar changes, worker
restarts and individual unsubscribe handling.

Check unused and internally consumed publications, a late reader with
unchanged inputs, attachment during a running job, and removal. Repeat
the export probe in Chrome, compare counts and check both renderers.
Update embedding and architecture notes. Commit `perf(core): activate
named worker exports on demand`.

## Checkpoint 7. Reuse unchanged worker exports

The 6 probe still copied a full sibling on every update. Keep the existing
request, slot order and one active job. In `columnar/deferredWork.js`, capture
the worker revisions of successful host results at dispatch, after accepting
any preceding reply. Pass those revisions to the table worker in stable
output slots. In `worker/tableRunner.js`, compare each active collector's
snapshot revision with its own accepted revision. A match can return a
small marker. Retain the host publication and let normal progress handling
wake strict readers. Always send new outputs and failures. Avoid relying
on the last result sent, which may have been discarded on either side of
a live update.

The table client already retains input revisions. Preserve parameter
identity in the worker when another parameter changes, including a brush
object. Keep this input optimization separate from output acceptance.
Keep standalone selection transfer and private BAM transport unchanged.
No new public API, equality scans over rows, or persistent host table cache.

Check unchanged sibling notifications, discarded mixed replies, object
selections, recovery and newly activated names. Compare the Chrome export
probe with checkpoint 6. Verify both renderers, App and Core, update
architecture and embedding notes. Commit `perf(core): reuse unchanged
worker exports across updates`.

## Checkpoint 8. Activate every output through its readers

Keep fixed slots and have the binding activate all view outputs through
the existing graph dependency walk. Ordinary leaves can remain unread
just like named tables. Preserve append-only subscriptions, active job
identity, and eager explicit spans until the lab splits off. Verify unused
formula leaves, late readers, lookups, nested workers, and both renderers.
Update embedding and architecture guidance. Commit `perf(core): activate
worker outputs only when read`.

## Checkpoint 9. Separate the lab from integration

Preserve the running experiments at checkpoint 8 on a lab branch. Move
the worker grammar tests into Core. Exercise the same worker factory for
insertion and rollback as for ordinary binding. Retain the fork failure
and recovery comparison and the direct scheduling tests. Commit the
test migration separately.

Remove the demo tree, manual span planner, exclusive BAM source, selection
inputs, paired replies and probe instrumentation from integration. Keep
the same view grammar, ES default, custom factory, worker entry, compact
filter replies, and shared graph. Leave the independent interval retry fix.
Verify full unit coverage, types, lint, dependency rules, packaging and
both renderers. Record size and remaining limitations in the journal.
Commit `refactor(core): remove experimental worker placement paths`.

## Checkpoint 10. Run interval data sources in workers

See the [source investigation and implementation checkpoints](sources.md).
Pause after the FigWig execution probe. Source and transform co-location
and a second reader are now integration requirements. GPU buffers can wait.
