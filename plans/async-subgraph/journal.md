# Async subgraph experiment journal

**Lab archive.** The demo paths and run instructions through checkpoint 8
refer to `codex/async-subgraph-lab` at `59d0632d0`. Use that checkout to
run the experiments. The integration branch retains the view grammar and
the [worker tests](../../packages/core/src/data/worker/tableWorker.test.js).

The [plan](async-subgraph-plan.md) describes the next experiments. This journal
records what happened and why we changed direction. Use
`git log --oneline -- plans/async-subgraph/journal.md` to find checkpoint
commits. The first entries were reconstructed on 2026-12-18 from the
[initial probes](investigation.md), implementation reviews and browser runs.

## Checkpoint 1. Keep the count visible

2026-12-18 · [Brush and count](http://127.0.0.1:5182/) · `6c28378ca`,
`f10e4fd0f`

**What failed.** A new brush position invalidated the displayed count. During a
continuous drag the worker could finish many computations without showing a
single one. Waiting for the brush to stop hid the trend the user wanted to see.

**What worked.** Keep one request running and replace only the waiting brush.
Publish a successful result while its input is still valid. Start the newest
waiting request in the same settlement. With 300 ms of artificial delay, the
points followed the brush immediately, the count advanced during the drag and
the final answer matched synchronous execution. On the original 17 rows, Initial
→ Wide → No matches → Initial produced 3 → 16 → 0 → 3.

**Decision.** A visible result can lag the live brush. Keep the last successful
result through superseded failures, retain a reply while the consumer is
suspended and discard work for a retired branch. Keep axes, brush feedback and
other frame-sensitive work synchronous.

**Next question.** If the filter runs locally, each gesture produces a new input
for the worker. How can we distinguish a changed selection from replaced data?

## Checkpoint 2a. Move the boundary

2026-12-18 · [Brush and count](http://127.0.0.1:5182/) · `7fdbfa21e`

**Experiment.** Set the delay to zero, choose 500,000 rows and press Wide. All
four placements selected 477,465 rows. The table shows row-index payloads for
that update after the initial table was installed.

| Worker placement     | Host to worker | Worker to host |
| -------------------- | -------------: | -------------: |
| Synchronous          |            0 B |            0 B |
| Filter and aggregate |            0 B |            0 B |
| Filter only          |            0 B |    1,909,860 B |
| Aggregate only       |    1,909,860 B |            0 B |

The split placements transferred four bytes per selected row. Keeping both
operators together exchanged only the brush and the aggregate result after
setup. Clear and No matches both used zero index bytes. An absent vector selects
the whole block and an empty vector selects nothing.

**Decision.** Track the publication that owns the columns separately from the
changing row selection. Replacing that publication invalidates earlier work even
when the new rows look identical. Copy only the active indices before
transferring their buffers so the sending side can reuse its data.

**Limits.** The byte counts exclude the initial clone, message metadata and
scalar values. They support keeping the two operators together for this
workload. We still need latency and memory measurements on larger pipelines.

**Next question.** Can two related branches show progress together when their
workers finish at different times?

## Checkpoint 2b. Coordinate two histograms

2026-12-18 · [Linked histograms](http://127.0.0.1:5182/histograms.html) ·
`556c3ba3a`

**Experiment.** Drag across the penguin scatterplot with a 400 ms delay on the
depth worker. Each worker receives its own binned input. Both selected
histograms use the same scoped brush. A mixed frame shows histograms from
different brush positions.

| Policy        | Mixed frames in one Chromium drag | Distinct positions shown by length / depth |
| ------------- | --------------------------------: | -----------------------------------------: |
| Together      |                          0 of 132 |                                      7 / 7 |
| Independently |                        103 of 108 |                                     36 / 6 |
| Synchronous   |                          0 of 133 |                                    36 / 36 |

Final bin edges and counts matched across all three modes. Frame counts vary
with timing. The important observation is that the paired bars advanced during
the drag and stayed consistent with each other while trailing the live brush.

**Decision.** Install a batch of replies before notifying any observer. Keep the
choice of which replies belong together in the demo. Holding the faster reply
lets both workers sample the next gesture together. The strict total waits until
both displayed distributions match the live brush. A common settlement alone
cannot establish that they used the same brush.

**Failure checks.** A failed computation rejects the pair and a later brush can
recover. A broken transport retires both paired workers. Independent workers
keep publishing through a sibling failure and the error stays visible. The
[execution notes](execution.md#2-synchronous-evaluation-with-deferred-results)
describe how the demo checks freshness.

**Next question.** The pair assumes both branches stay present. In 2c, remove a
layer while a reply is waiting, then recreate it under the same name. The
surviving layer must keep updating and the replacement must ignore old replies.

## Checkpoint 2c. Edit a live histogram

2026-12-18 · [Linked histograms](http://127.0.0.1:5182/histograms.html)

**Experiment.** Remove, insert, replace and reorder the depth layer with a 400
ms delay. Add local count labels while its output is in use. The browser checks
exercised Together, Independently and Synchronous. With workers, the depth
instance and table counts stayed at one through label insertion and reordering.
Removing depth left the original length worker running. Inserting and then
replacing depth brought both depth counters to three. The original brush still
returned the five depth counts 46, 42, 19, 15 and 4.

**What worked.** The existing mutation queue supports awaited inserts inside a
transaction. The shared input on the host survives replacement. Each inserted
span gets a fresh output handle, even under the same view name. A controlled
test delivered the removed layer's reply after its replacement had published.
The new result survived. A local child could read the current worker output
without starting a new computation.

**What needed care.** A paired worker can already be waiting for the layer we
remove. Release the surviving reply after teardown. Let a replacement publish
independently until both histograms match the live brush. In Chromium, a
replacement during a continuous drag left length responsive. Both histograms
settled at 295 penguins and the next gesture advanced as a pair.

**Decision.** Wait for the first compatible eager result during insertion.
Waiting for the latest gesture could starve the mutation queue. Review caught
another risk. A throwing observer could prevent a later readiness callback from
running. The binding now rejects that wait during notification. Tests cover
rollback on computation and observer failures, subsequent mutations, pending
disposal and cleanup of the last source owner.

**Limits and next question.** A new worker still needs its own binned table.
These tests cover eager primary paths. Before BAM, review which lifecycle rules
belong in Core, which belong to the runner, and how to keep a long-lived worker
source when its set of consumers changes.

## Checkpoint 2d. Join a delayed result on the main thread

2026-12-18 · [Async lookup](http://127.0.0.1:5182/join.html)

**Question.** Can a transform finish later while its synchronous siblings stay
responsive? In review of 2c a delayed copy of 1 and a live value of 2 produced a
sum of 3. That sum described neither input state. Pairing workers also failed
when one consumer paused. Moving the entire graph into a worker would leave the
same problem if a transform there waited for a GPU or a server.

**Experiment.** One filter feeds two counts. The delayed aggregate runs after a
promise resolves on the main thread. Both branches publish named tables. A third
view joins on a constant key, so a mismatch would be visible. The same binding
hooks used for workers delivered the completion. Ordinary operators and graph
traversal stayed synchronous. This tests waiting and consistency. The aggregate
itself still occupies the main thread when it runs.

**What worked.** In Chromium with 400 ms delay, two frames in one drag showed
live and delayed counts of 59 and 0, then 149 and 72. The comparison waited.
Both settled at 180 and switching to synchronous execution gave the same pair.
Switching between two selections of 50 also made the lookup wait. Inserting a
label during an update showed twice the delayed count and followed it to zero.
The headless test covers that edit, removal, lookup failure and recovery. The
existing worker count and linked histogram pages still produced results.

**Decision.** Track progress only during a graph settlement. Recompute that
status even for a cached table. A formula or named publication with only that
input can still serve the display. A side input, a live parameter or another
deferred operation must wait for current data. This conservative rule can also
hold back a safe join with static metadata. Reject downstream value producers
such as `values` because their consumers can read the previous value while the
producer is pending. The prototype still exposes progress to ordinary readouts.

**Cost.** Graph grew from 695 to 754 lines. Much of the addition checks the
unsupported value path in both binding orders. In a Node probe comparing 2c and
2d, three synchronous chains of 32 trivial parameterized operators took 6.11 and
6.35 µs per cached settlement, or 13.46 and 13.36 µs with a parameter change.
These are medians of 17 alternating batches after warm-up. They exclude view
binding and rendering.

**Limits and next question.** A reviewer made an ordinary debounced sibling
retain input 1 while the async branch completed input 2. That lookup could still
publish the pair (1, 2). The rule here tracks only outstanding async work.
Before offering arbitrary placement, decide what a held debounce means to a
join. Also test a retained worker graph with a shared filter and multiple
exports, including a consumer attached to an intermediate relation. The current
placement hook still allows that relation to execute on the host.

## Checkpoint 2e. Share a filter across views

2026-12-18 · [Linked histograms](http://127.0.0.1:5182/histograms.html) · One
shared worker

**Experiment.** The parent bins both measurements, filters once and publishes
the selected rows. Each marginal view groups those rows by its own bin edges.
One worker keeps this graph and the input table. It returns both reductions for
each sampled brush. The background histograms, scales, guides and editable
layers remain local. Try removing depth, pressing Wide and inserting depth
again. Watch the table and job counters.

**Evidence.** In Chromium, removing depth and pressing Wide changed the count
from 126 to 307. Insertion restored the second histogram with one table sent and
two jobs total. Replacing the layer during No matches settled at 0. Adding
labels, reordering and clearing the brush gave 342. A subsequent drag at 400 ms
delay showed 56 live positions and eight paired positions including the initial
position. None of 162 frame samples showed different brush IDs. It settled
at 310. Temporary browser instrumentation counted one worker, one table upload,
11 jobs, 11 filter runs and 11 paired replies for that entire sequence. Timing
and sample counts vary. The four modes agreed on the initial 126.

The headless test compares bin edges and counts with the original synchronous
spec, including an empty selection and an exact upper edge. Binning the full
input before selection preserves the original grid. Graph tests exercise absent
and suspended consumers, invalidation of both tables on source replacement,
failure, recovery and disposal. Review found two additional cases. A selection
also needs the backing table for its indices. Placement now checks that edge in
either installation order. An incomplete superseded result leaves the last good
pair visible.

**Decision.** Share one request and one acceptance decision for this fixed set
of outputs. Keep the two-worker coordinator as a comparison in the demo only.
The shared mode never waits for a second message. Reattaching a local consumer
needs no worker edit. The cost is computing and returning depth even while its
consumer is absent. Core grew by 88 net runtime lines, including a separate
placement check. Ordinary operators, grammar and renderers stayed unchanged.

**Limits and next question.** A region still has one primary input, at most one
external parameter, a fixed recipe and fixed exports. Interior consumers,
overlapping placement and partial producer teardown are rejected. The worker
here receives its input from the host. For the next experiment, try one fixed
BAM window with worker-owned data and two exports. Measure packing, transfer,
installation and time to the first usable rendered frame before tackling
viewport churn or generalizing the recipe.

## Historical BAM lab

The named-data demo used for 3a through 3c was retired in 3e.2. To reproduce
those runs, use commit `4233ac778` with the [checkpoint 1 command](async-subgraph-plan.md#checkpoint-1-brush-while-a-worker-counts)
and the relative paths below. The [native pileup](http://127.0.0.1:5182/region.html?local&resident)
is the current demo.

## Checkpoint 3a. One fixed BAM window

2026-12-18 · Local slice `bam.html?local` ·
Public BAM `bam.html`

**Try it.** Drag minimum mapping quality while panning. Compare One worker
and Main thread. Toggle Full window and 400 bp. Hover a block to see the read,
strand and lane. The local option needs the indexed NA12878 HLA slice under
`private/long-reads/`. The NCBI option uses the pileup example's URL and has
a roughly 54 MB index. Measurements used the local slice.

**Boundary.** The selected realm loads chr6 [32,581,500, 32,591,500) once
using @gmod/bam with in-realm decoding and Core's packer. It owns the retained
Graph, filters secondary and low-quality alignments, assigns lanes and expands
CIGAR once for both branches. A sorted sweep computes depth across aligned
bases. The two exports clip spanning intervals and transfer fresh coordinate,
lane and depth buffers together. Read names, mapping qualities and strands
travel as cloned arrays for local picking and color. The host checks both
tables and sets two named datasets in one transaction. Scales, guides,
geometry, GPU upload, drawing and tooltips remain on the host.

**Evidence.** A synthetic deletion and overlapping reads checked exact
coordinates and depth independently. A headless observer saw both tables
change together, including an empty result. In Chromium both modes agreed on
every exported value at thresholds 0, 20, 60 and back to 0. The 214 records
produced 34,088 blocks and 8,082 depth intervals at 0, down to 25,488 and
7,606 at 60. Navigation kept the job count at one. Filtering made no further
BAM requests. A 60-step slider sweep settled at 60 with intermediate updates.
Rapid reloads left one worker. A missing index reported failure and reloading
after restoring it recovered. The retained results identify their own source,
mode and quality during replacement.

**Timing.** One local worker load in headless Chromium with software WebGL
spent 33 ms reading and decoding, 7 ms packing, 22 ms evaluating and 4 ms
exporting. The 494 KiB of typed buffers exclude cloned labels and quality.
The initial 833 ms to draw included Vite worker startup. In a warm run with
15 changes cycling through 20, 60 and 0, median times in milliseconds were

| Placement | Input handler | Graph + export | Install + draw | Request to draw |
| --- | ---: | ---: | ---: | ---: |
| Worker | <0.1 | 12.0 | 3.3 | 42.2 |
| Main thread | 14.4 | 12.1 | 3.9 | 50.8 |

The input handler includes synchronous work. Draw ends when renderAll returns,
before GPU completion. Total includes scheduling. With 150 ms between changes
the medians to draw were 42 ms in the worker and 16 ms on the host. A separate
worker with no publication took about 2 ms to deliver and 2 ms to read the
message. In the full-window UI a trace showed 43–59 ms before handling warm
replies and 2–3 ms reading them. The delivery counter includes queueing.
These timings show an input responsiveness benefit and variable latency.
They do not establish a frame rate or explain the entire delay.

**Decision.** Named datasets are enough for a source-owned region with fixed
exports and explicit controls. This demo adds only an internal packer export
to Core. It bypasses automatic dependency tracking across the boundary and
does not replace 2e for an expensive middle branch. Keep the two cases distinct
for now. Try viewport replacement with these two outputs before adding all the
pileup layers. Measure scheduling and presentation on hardware WebGL before
deciding whether to move geometry construction.

## Checkpoint 3b.1. Replace the viewport window

2026-12-19 · BAM viewport `bam.html?local`

**Try it.** Set Delay reply to 400 ms. Step 10 kb right, reverse and
change MAPQ. The displayed window stays labelled until the replacement
is drawn. The 150 kb button exceeds the loading limit. Return with 400 bp.

**Boundary.** The host quantizes the live domain on a 10 kb grid, clamps
to available data and splits the interval at chromosome boundaries. A view
crossing a grid edge may need two tiles. A session owns one indexed reader
and caches the most recently computed window and graph. The host tracks
the displayed pair separately. It coalesces demand, allowing an active job
to finish and discarding obsolete windows. Source or mode replacement
retires the session. A slow obsolete fetch can still delay the next one.

**Evidence.** A delayed reversal in Chromium settled on the initial 215
records with 28,748 blocks and 7,811 depth intervals at MAPQ 45. The next
window gave 17,426 and 5,556 in both placements. Reversing the filter back
to its displayed value no longer publishes a stale intermediate result.
Zooming out during a delay cleared both tracks. Testing exactly 10 kb
caught an inclusive public zoom endpoint that had requested 10,001 bases.
The corrected preset crossed two grid tiles and returned 295 records.
Review also caught the need to clear on an initially out-of-bounds session.

**Decision.** Reuse the same host scheduler for the full spec. Keep cache
ownership independent of what was last displayed. A request always identifies
its target even when it appears to be a filter-only change.

## Checkpoint 3b.2. Run the long-read pileup

2026-12-19 · WebGL `bam.html?local&pileup` ·
WebGPU `bam.html?local&pileup&webgpu`

**Try it.** Step 10 kb, reverse and change minimum mapping quality. Open
Pileup settings for base quality, soft clips, read filtering and debounce.
Compare 400 bp, 10 kb, 50 kb and 150 kb. A 2 s reply delay makes it easy
to inspect pending frames. Use zero for timing.

**What moved.** The lab splits the original NA12878 spec at ten named
outputs feeding twelve marks. It builds a fixed recipe from the authored
transform lists with Core operators, including the pre-expansion identifier
and the chromosome lookup. The first request supplies the chromosome side
table. Each subsequent job snapshots all effective controls. Changes to
width, zoom and lane height that leave those inputs and the window unchanged
issue no job. The graph reuses cached operators within one window, including
mismatch extraction on a base-quality change. It reprojects all ten tables
on each reply. A complete reply makes discarding a superseded window safe.

The worker copies selected fields into owned uint32 arrays, dictionary-coding
labels and nullable values. It evaluates the insertion preview before transfer.
The implicit deletion, skip and soft-clip tooltips show projected fields only,
omitting raw sequence and intermediate fields. The host expands codes, installs
one batch and handles coordinate conversion, generated picking IDs, guides,
geometry, upload and drawing. The experiment is confined to the lab.

**Checks.** An independent headless run of the original spec on a small
fixture matched all projected fields across two quality thresholds. The test
also checks the deletion connector and bridged backbone, clipped bases,
duplicate read names and empty replacement. Worker and main-thread runs over
the local BAM matched every projected column and dictionary at the initial
position, base Q 25, MAPQ 20 with soft clips, a second window and return.
The initial 215 records gave 378,964 exported rows and 13,318 KiB of typed
buffers. At 50 kb with soft clips, one run exceeded a million output rows.
The local slice is marked partial when a read extends into a viewport crossing
its boundary. Outside the displayed window apparent depth can be incomplete.
The neighboring unmodified HG002 example gave 9,083 → 9,359 → 9,083 depth
intervals on pan and return, then 9,080 at MAPQ 60.

Both hardware WebGL and WebGPU retained a usable read tooltip during a
delayed MAPQ change. Once initial layout settled, the raster export hashes
matched before and during the delay within each renderer. The read backbone
stayed at revision 5 and 60,443 blocks until the change to 53,619 blocks.
The new export changed. A pan inside the loaded window kept the job count
at three. Changing base quality to 25 during a delayed window update gave the same
194,400 rows as reloading at that threshold. Changing a pending debounce to
zero now starts immediately.

**Timing.** Headless Chrome with ANGLE Metal on Apple M5, WebGL, 1080 × 875,
local slice, default filters, no artificial delay. Warm up one step out and
back, then click six 10 kb steps right and six left, three times per mode.
Wait for Current after every job and allow 30 ms before the next step.
Sample consecutive requestAnimationFrame callbacks and observe long tasks.
Idle frame intervals were 16.6–16.7 ms. The frame column gives the range of
per-run p95 values. The last column is median step to Current, including
debounce and polling. All times are milliseconds.

| Debounce | Placement | Frame p95 | Worst | Above 2× idle | Tasks ≥50 ms | To Current |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 200 | Worker | 22–24 | 36 | 3 | 0 | 385 |
| 200 | Main | 151–158 | 221 | 36 | 36 | 384 |
| 0 | Worker | 27–30 | 34 | 3 | 0 | 157 |
| 0 | Main | 147–154 | 178 | 36 | 36 | 158 |

Median worker times with 200 ms debounce were 102 for graph execution,
26 for projection, 0.2 for delivery, 17 for installation and 22 for draw
submission. Draw excludes GPU completion. This test measures responsiveness
during discrete steps. It cannot predict every continuous gesture or network
delay. Post-GC memory after each of three four-step return trips was 59, 60,
60 MB on the page and 56 MB of heap plus 37 MB backing storage in the worker.
This short check excludes GPU resources.

To inspect placement, record Chrome Performance with JS samples while changing
MAPQ and stepping right, then drag during the load. The dedicated worker
profile contained @gmod/bam, packing, flattenCigar, coverage, aggregate,
alignmentMismatches and pileup. The renderer main thread included host Graph,
linearizeGenomicCoordinate, identifier and dataToVertices.

**Decision.** This boundary improves responsiveness with similar final latency.
The comparison uses identical projection in both modes. The result supports
source-owned regions with explicit inputs. Core's host readout still reports
ready during the delay. The lab knows the desired window and controls, but
a downstream consumer cannot distinguish displayed from fresh through the
named datasets alone. Resolve that contract before exposing placement to
arbitrary consumers. Projection and host preparation still deserve measurement
on dense views. No public grammar or renderer API follows from this trial.

## Checkpoint 3c. Separate display from freshness

2026-12-19 · WebGL `bam.html?local&pileup` ·
WebGPU `bam.html?local&pileup&webgpu` ·
[Genomic lookup test](../../packages/core/async-demo/freshness.test.js)

**What failed.** A generated locus transform treated fixed chromosome offsets
as a live parameter. An intermediate deferred result disappeared on its way
to the mark. The named dataset path kept the mark but let a lookup see old
rows with a new threshold. In a headless probe, even one microtask of delay
before invalidation was enough to let the mixed result escape.

**Decision.** Use the graph's existing progress tracking for both paths. The
BAM lab resolves demand after derived parameters settle and before the
binding settles the graph. The producer marks the whole group provisional or
current in the same transaction as installation. A retained revision can
become current again without new rows. Only outcome observers need that
notification. No extra snapshot, worker message or per-row flag is needed.

A complete display snapshot supports mark preparation, scale domains, picking
and export. Strict reads use `isPublicationReady()`. Fixed projections,
including generated locus conversion, can advance during replacement. A
lookup or transform with live inputs has no output until its inputs are
current. Downstream scalar publishers remain unsupported because consumers
could reuse their previous scalar. A terminal source failure clears the
display and reports the error through the readouts.

**Evidence.** With MAPQ values 5, 15 and 60, both the deferred filter and
named source showed 3 → 3 → 2 → 1 rows as requests for 10 and 20 overlapped.
The lookup observer saw only the final threshold 20 and a missing match for
the read at 15. A successful empty result replaced all rows. Reversing a
pending window woke waiters without changing the display revision or
notifying mark observers.

In Chrome, set Delay reply to 1200 ms and change Minimum MAPQ from 0 to 10
and then 55 before the first reply. Both renderers gave these counts for
the local pileup's read backbone.

| Displayed MAPQ | Requested MAPQ | Blocks | Strict read ready |
| ---: | ---: | ---: | :--- |
| 0 | 0 | 60,443 | Yes |
| 0 | 55 | 60,443 | No |
| 10 | 55 | 58,494 | No |
| 55 | 55 | 53,619 | Yes |

The initial and pending raster exports matched byte for byte within each
renderer. Panning 10 kb right and back during the delay kept the original
revision, even after the late reply. A stationary tooltip stayed visible
during filtering, disappeared when no reads matched and returned after
clearing the filter. A simulated missing BAM index produced a failed readout
and Reload recovered. Changing MAPQ through the runtime updated the slider.

**Limits.** Freshness describes the requested result within the source's
bounds. A fresh local slice can still cover only part of the viewport. The
lab labels that condition separately. The source group is fixed and its
producer owns demand, cancellation and reload. The hook does not manage
arbitrary replacement of the named sources. Before exposing this in App,
audit bookmark restoration in
[paramProvenanceBridge](../../packages/app/src/state/paramProvenanceBridge.js)
and selection expansion for display-only reads and retries on outcome changes.
Keep prefetching a separate source optimization.

## Checkpoint 3d.1. Delay a bound branch in the native pileup

2026-12-19 · [WebGL](http://127.0.0.1:5182/region.html?local&delayed) ·
[WebGPU](http://127.0.0.1:5182/region.html?local&delayed&webgpu) ·
[Synchronous control](http://127.0.0.1:5182/region.html?local&sync)

**Try it.** Set a 1200 ms delay. Switch between 2.2 kb and Initial window,
then try MAPQ ≥ 55. Pan 10 kb right and back before a load finishes. Repeat
after the new reads appear. The row counts show a dash when a summary is
unavailable and zero for a completed empty result.

**What worked.** The [lab runner](../../packages/core/async-demo/region.js)
selects three handles from the graph Core already bound. One input feeds
`flattenCigar`, then two paths lead to depth and insertion support. The
runner reuses the actual operators in a retained Graph. Shared expansion
runs once per input and the insertion filter sees the cutoff captured at
dispatch. The original host graph still owns the edges, demand, disposal,
readiness and atomic installation. The existing lookup lab now uses the
same runner. No transform switch, substitute datasets or second viewport
scheduler were needed. The local demo changes only the BAM URL.

**What the delay revealed.** The source can keep the previous window during
a fetch. Returning before replacement restored readiness without a new
summary job. A zoom that changed the insertion cutoff on the same input
kept both summaries visible. At 1080 × 875 in Chrome, a cutoff of 1 → 5 → 1
gave 21,428 → 712 → 21,428 insertion sites, even when the last zoom arrived
before the first reply. Depth stayed at 40,910 intervals, but both readouts
advanced revisions on each batch.

A new BAM publication or a new root filter result replaces the input. Both
summaries then disappear until their replacement arrives. The sibling read
track already shows the new reads. This is a visible cost of the current
invalidation rule. Decide separately whether to retain an earlier complete
display across these replacements and how to identify what it describes.

**Verification.** On the local NA12878 slice in WebGL, every ordered depth
interval and insertion count matched synchronous Core at MAPQ 0 and 55.
At 55 the host drew 53,619 read blocks while the delayed pair was pending.
The native lazy wait stayed open for the pair, which published 39,567 depth
intervals and 20,075 insertion sites together. Rapid filter changes and
A → B → A with a late result converged. WebGPU also showed the cutoff change
and tolerated destruction during a pending job. A missing index reported a
load failure. A simulated summary failure left reads visible and the next
input recovered. The binding now reports a deferred failure once per origin
in a settlement. Failure attribution still uses the first export.

The separate 3c named-data lab now watches the domain reference directly.
A regression test saw an erroneous ready notification before pending with the
old event listener. The new observer saw only pending, then ready on reversal.

**Decision.** Proceed to a transport experiment only after review. The bound
operators contain closures and cannot cross a worker boundary directly.
3d.2 needs portable construction for this small set of operations and a
measurement of sending the required input columns. Keep worker-owned loading
separate. All delayed transforms here still execute on the main thread.

## Checkpoint 3d.1b. Keep the last display across input replacement

2026-12-19 · [WebGL](http://127.0.0.1:5182/region.html?local&delayed) ·
[WebGPU](http://127.0.0.1:5182/region.html?local&delayed&webgpu) ·
[Synchronous control](http://127.0.0.1:5182/region.html?local&sync)

**Decision.** Allow independent regions to display results from different
inputs while catching up. Keep the last installed batch when another ready
input arrives. Existing progress tracking keeps that batch out of lookups
and lazy readiness. The graph still discards late replies for replaced
inputs. No extra snapshot, coordination between regions or renderer change
was needed. Depth and insertion summaries still arrive in one batch.

**Try it.** Set a 1200 ms delay and click MAPQ ≥ 55. Amber counts identify
the retained summaries. Chrome showed the same sequence in both renderers
using the local slice at 1080 × 875.

| State | Read blocks | Depth intervals | Insertion sites |
| --- | ---: | ---: | ---: |
| MAPQ ≥ 0 | 60,443 | 40,910 | 21,428 |
| New reads, previous summaries | 53,619 | 40,910 | 21,428 |
| MAPQ ≥ 55 | 53,619 | 39,567 | 20,075 |

**Verification.** Both final summaries matched synchronous Core row for row
at each threshold. Rapid filter changes and a 10 kb pan followed by a return
after the new reads appeared converged. The headless test retained the same
snapshots through the late reply without notifying mark observers. Lazy
readiness waited for the replacement. An injected summary failure cleared
both counts, left the reads visible and recovered on the next filter change.

**Limits.** Old marks use the current scales. Newly exposed coordinates may
lack data until the new batch arrives, and the reads and summaries can
temporarily disagree. The first request still has nothing to display. This
demo delays work on the main thread. Worker transfer remains open for 3d.2.

## Checkpoint 3d.2. Run the bound region in a module worker

2026-12-19 · [WebGL](http://127.0.0.1:5182/region.html?local) ·
[WebGPU](http://127.0.0.1:5182/region.html?local&webgpu) ·
[Delayed main thread](http://127.0.0.1:5182/region.html?local&delayed) ·
[Synchronous control](http://127.0.0.1:5182/region.html?local&sync)

**Try it.** Start the lab with the [checkpoint 1 command](async-subgraph-plan.md#checkpoint-1-brush-while-a-worker-counts).
Set Summary delay to zero. Alternate MAPQ ≥ 55 and MAPQ ≥ 0, then switch
between 2.2 kb and Initial window. The timings below the counts show which
updates sent input columns. Increase the delay to see the last installed
summaries remain visible as the reads change.

**What moved.** The [lab](../../packages/core/async-demo/region.js) traces
the primary paths between the chosen handles. It numbers six steps across
three views, sharing the CIGAR expansion between two exports. Local execution
uses bound operators. The [worker](../../packages/core/async-demo/regionWorker.js)
receives the original transform specs and indices once and rebuilds those
operators with the same factories used in the worker-owned BAM lab. Both
paths install the same topology in a retained Graph. Placement, input
projection and the supported operations are still private to the lab.

The [host](../../packages/core/async-demo/regionClient.js) sends only the
columns required by the first transform, preserving physical indices, row
selection and facet structure. At MAPQ 0 and 55 the selection changed from
200 to 149 of 215 reads. Each new input sent chrom, start and cigar again.
Changing only the insertion cutoff reused the installed table. Replies
cloned both complete tables, including unchanged depth on cutoff updates.
The binding already handled demand, progress and publication. This experiment
needed no production Core changes.

**Cost.** In one headless Chrome run with WebGL at 1080 × 875 on the local
slice, I alternated MAPQ between 55 and 0 and zoomed between 2.2 kb and
400 bp in the same loaded window. The table shows medians in milliseconds
for ten requests of each kind after startup with no artificial delay.

| Update | Host postMessage | Worker computation | Host first read of event.data | Send to receipt |
| --- | ---: | ---: | ---: | ---: |
| MAPQ | 0.05 | 13.65 | 0.85 | 40.50 |
| Cutoff only | 0.00 | 1.20 | 0.80 | 16.35 |

The post measurement covers the native call alone. The demo also includes
projection in its host timing. Values near zero are limited by timer resolution.
The first read samples lazy deserialization. Elapsed time includes scheduling,
cloning and any wait for the busy main thread, and ends before publication
and rendering. These figures do not isolate transfer cost or establish a
frame-rate improvement. The input copy was small here. Sending the depth
table again on a cutoff change deserves attention if output costs grow.

**Checks.** In Chrome on WebGL and WebGPU, every depth interval and insertion
count matched synchronous Core at both MAPQ thresholds. Rapid filter changes
and a 10 kb pan followed by a return converged. With a delayed reply, cutoff
1 → 5 → 1 showed 21,428 → 712 → 21,428 insertion sites with no input resend.
A blocked worker left the read tracks responsive. Injecting invalid CIGAR
data failed both summaries and a new valid input recovered. An empty selection
cleared both summaries. Destroying the view during a pending job terminated
the worker. The neighboring delayed lookup also reached a current result.

**Decision.** Keep native table cloning for this cut. The fixed fixture has
one external scalar and no view-dependent expression helpers or side inputs
inside the worker. Arbitrary transforms still need explicit construction and
capability checks. BAM loading, the root filter, read packing, locus projection
and renderer preparation still run on the host. For 3d.3, investigate whether
a worker can own the source and more of the graph while retaining native
viewport demand, cancellation, readiness and disposal.

## Checkpoint 3d.3. Move native BAM acquisition to a worker

2026-12-19 · [WebGL](http://127.0.0.1:5182/region.html?local&reader) ·
[WebGPU](http://127.0.0.1:5182/region.html?local&reader&webgpu) ·
[Summary worker only](http://127.0.0.1:5182/region.html?local) ·
[Synchronous control](http://127.0.0.1:5182/region.html?local&sync)

**Try it.** Start the lab with the [checkpoint 1 command](async-subgraph-plan.md#checkpoint-1-brush-while-a-worker-counts).
Select BAM + summaries, set Summary delay to zero and step 10 kb at a time.
Compare with Worker summaries. Use the delay to see independent publication.

**What moved.** The [lab source](../../packages/core/async-demo/workerBamSource.js)
registers for the BAM declaration during launch. The native source and lab
share [BAM settings, schema, reading and packing](../../packages/core/src/data/sources/lazy/bamSource.js).
The [reader worker](../../packages/core/async-demo/readerWorker.js) owns
file handles, range I/O, decompression and packing. It decompresses locally.
The regular source still uses its shared BGZF pool. The host retains the
native descriptor cache, domain observation, debounce, quantization,
cancellation, loading state, accepted coverage and publication. There is
no second viewport scheduler.

A request ID from a successful open identifies the handle for later reads.
Panning can abort a read while leaving the open intact. Disposing the source
rejects pending requests and terminates the worker even during header loading.
The trial requires columnar consumers and excludes a metadata parameter.

**Why raw columns cross.** The root filter and individual read tracks still
run on the host. A window returns a real native BAM block. The worker decodes
the lazy name and sequence backings before cloning because the decoders are
functions. The host sends the small CIGAR projection to the separate 3d.2
worker after filtering. Changing MAPQ and the insertion cutoff reuses the
accepted BAM window. This exercises the local consumer case. A placement
with no local read consumers should avoid this round trip.

**Checks.** With the local HLA slice, Chrome in WebGL and WebGPU produced
the same serialized source columns, ordered depth intervals and insertion
counts as synchronous Core at MAPQ 0 and 55. Rapid filtering and panning
away and back converged. Zooming to 2.2 kb and back gave 21,428 → 712 →
21,428 insertion sites. An empty selection cleared all counts. A missing
index reported a loading error. Destroying the embed during a read closed
both workers. The headless tests also exercise a stalled header, explicit
index resolution, field projection and a late error after cancellation.

Holding a completed worker reply for 1200 ms made a reversal deterministic.
The host opened once, loaded A, requested B, then aborted B. It returned to
Current without requesting A again. B's late success left the original
depth and read revisions unchanged.

**Cost.** The initial 215 reads contained 2,184,569 quality bytes alone.
In Chrome at 1080 × 875, the observed handoff to the host was 3.8–5.6 ms
for that window across both renderers, including the return trip after
a pan. The neighboring 105-read window took about 2.2 ms. These samples
measure from immediately before posting to first access to the block.
They include scheduling and exclude prior packing, decoding of lazy strings
and subsequent publication.

In a separate WebGL check with zero debounce and delay, warm up one step
out and back. Step 10 kb right six times and left six times. Sample animation
frames through two frames after Current and wait 30 ms between steps.
The following times are milliseconds from one run per placement.

| Placement | Median longest frame gap per step | Worst gap | Median time to observe Current |
| --- | ---: | ---: | ---: |
| Summary worker only | 106 | 144 | 114 |
| Reader and summary workers | 93 | 124 | 110 |

The small difference cannot be attributed to thread placement alone because
the decompression pool differs. Both placements still stall during pans.
A separate main-thread CPU profile of the same two-worker exercise had 698
samples under Graph and 237 under renderer paths. CIGAR expansion, mismatch
processing and aggregation were prominent. The summary worker covers only
one of the paths that expand reads.

**Decision.** Preserve native source scheduling. Next investigate keeping
the packed window with the read and mismatch branches in the same worker.
First identify what those branches need from host parameters and side tables
and which columns need to come back for marks and picking. Compare with
the [earlier worker-owned pileup](#checkpoint-3b2-run-the-long-read-pileup)
before adding new graph or renderer interfaces.

## Checkpoint 3d.4a. Run the entire bound pileup in a worker

2026-12-19 · [WebGL](http://127.0.0.1:5182/region.html?local&full) ·
[WebGPU](http://127.0.0.1:5182/region.html?local&full&webgpu) ·
[Previous placement](http://127.0.0.1:5182/region.html?local&reader) ·
[Synchronous control](http://127.0.0.1:5182/region.html?local&sync)

**Try it.** Start the lab with the [checkpoint 1 command](async-subgraph-plan.md#checkpoint-1-brush-while-a-worker-counts).
Select Full graph. With the default 600 ms reply delay, switch MAPQ between
0 and 55. All three counters turn amber and keep the previous values until
the whole pileup advances. Set the delay to zero for normal navigation.
Pan by 10 kb, reverse, then zoom and change the soft clip display.

**Placement.** The BAM reader still sends packed reads to the host. For each
accepted window the host forwards the block to a separate graph worker.
The worker reconstructs the 50 authored BAM transforms from the native
binding and adds one formula for the insertion tooltip preview. The graph
retains its input and chromosome lookup across parameter changes. Ten
outputs come back together. Generated locus conversion, picking, axes,
buffer generation and rendering stay local.

The new graph machinery is independent of BAM. Each captured handle gets
one slot, so identical parameter names in different scopes stay distinct.
Every output waits for the lookup even though only soft clips need it.
Replacing the lookup invalidates outstanding work just like replacing the
primary source. Side inputs must be direct sources for this experiment.

**Transport.** Cloning ten unprojected tables took 242–269 ms in a preliminary
Chrome probe. Reuse the 3b projection and transfer only freshly allocated
integer and dictionary index buffers. The initial result had 13,637,424
bytes in these buffers, excluding dictionary labels and metadata. The
projection is specific to one facet and file. Explicit tooltips keep their
fields. Implicit tooltips show only projected columns. The host still needs
the input facet and file identity to reconstruct the returned tables.

**Checks.** In Chrome WebGL and WebGPU, the ordered projected values of all
ten outputs matched synchronous Core on the local HLA slice. Compare the
initial state, MAPQ 55 with minimum base quality 20 and soft clips enabled
(251,914 bases), zoom, pan and an empty filter. Include the preview derived
from each insertion sequence. With a 1200 ms delay the previous counts stayed
visible until publication. Rapid MAPQ changes and A → B → A converged.
A blocked worker surfaced a startup failure. A failed computation cleared
the batch and the next filter recovered. Disposing during work closed both
workers. Headless checks cover scoped inputs, lookup replacement and input
reuse in both placements.

**Cost.** Repeat the 3d.3 WebGL pan exercise with the same window, zero delay
and zero debounce. Times are milliseconds. Each row represents one run.

| Placement | Median longest frame gap per step | Worst gap | Median time to observe Current |
| --- | ---: | ---: | ---: |
| Reader and summary workers (3d.3) | 93 | 124 | 110 |
| Reader and full graph workers | 47 | 58 | 144 |

The main thread stalled less during these steps, but fresh data arrived
later. Worker computation including projection took 74–126 ms per step.
The frame gaps still exceed a 60 Hz frame budget.

**Decision.** Pause for hands-on review. The binding can describe this
branching graph without a second transcription of its topology. The lab
still selects the span, operators and output fields. Before adding a public
API, try keeping BAM with the graph worker in 3d.4b. Preserve the accepted
window across cancellation and carry file identity and coverage separately
so publication no longer depends on a raw host copy.

## Checkpoint 3d.4b. Keep BAM in the graph worker

2026-12-19 · [Resident BAM](http://127.0.0.1:5182/region.html?local&resident) ·
[WebGPU](http://127.0.0.1:5182/region.html?local&resident&webgpu) ·
[Two workers](http://127.0.0.1:5182/region.html?local&full) ·
[Synchronous control](http://127.0.0.1:5182/region.html?local&sync)

**Try it.** Start the lab with the [checkpoint 1 command](async-subgraph-plan.md#checkpoint-1-brush-while-a-worker-counts).
Set Reply delay to zero. Step 10 kb right and back, then change MAPQ.
The timing line switches from Window reference to Parameters only. Hover
over read blocks. Compare Resident BAM with Full graph in the selector.

**Placement.** The source owns one worker session. It opens the BAM, reads
the requested interval, packs the block and retains the lazy string decoders
alongside the bound graph. The worker stages a candidate and acknowledges
the read with an ID. Only the host's native publishInterval accepts it.
Acceptance and computation use the same ordered channel. The worker checks
the key before installing a new input. A missing key stops the session so a
later filter cannot accidentally run against an older window.

The host graph receives a private one-row window reference with the native
file and coverage. Exclusive placement rejects both initial and later raw
consumers. Local consumers of exported tables still work. The original
two-worker placement remains available for graphs with local read tracks.
The shared worker entry loads both reader and graph modules in each lab
worker. Ordinary Core imports neither.

**Cancellation.** Keep source acceptance separate from output publication.
The source owns coverage and the graph owns the displayed batch and its
freshness. Withhold the read acknowledgement for B, reverse to A, then
deliver B. A kept its coverage and snapshot revision. Repeat with the
host paused after the read acknowledgement but before publication. In both
cases the host sent an abort, and filtering A succeeded without another read.
Once B was accepted, returning to A during a delayed compute reply requested
A again. The late B reply did not replace the display. This is the cost of
retaining native source scheduling instead of a joint commit protocol.

**Checks.** All ten projected outputs matched synchronous Core in Chrome
WebGL and WebGPU for the initial window, soft clips and quality filters,
zoom, pan and an empty filter. Read tooltips showed the same read in both
renderers and changed after MAPQ filtering. Rapid changes converged. The
mode selector switched between one and two workers. An injected unknown
key failed the region. Disposing during a delayed reply closed the worker.
Headless tests cover exclusive placement, cancellation, replacement and the
empty window for a skipped descriptor.

**Cost.** The initial trace showed open, read, accept and compute. No raw
block crossed the boundary in either direction. Ten projections still
returned 13,637,424 bytes of typed buffers plus labels and metadata. The
reader holds one accepted window and at most one candidate. A retained
graph may also hold a previously installed input until it runs again or
the session closes.

Repeat the 3d.3 WebGL pan exercise in the same Chrome session with both
placements. Each row represents twelve steps after warmup. Times are in ms.

| Placement | Median longest frame gap per step | Worst gap | Median time to observe Current |
| --- | ---: | ---: | ---: |
| Resident BAM | 47.5 | 63.9 | 161.6 |
| Separate reader and graph workers | 49.5 | 59.9 | 160.3 |

**Decision.** The raw round trip can be removed without changing viewport
scheduling or the renderer. These runs show no clear interaction speedup.
The host still unpacks projected columns, generates coordinates and picking
IDs, builds buffers and renders. Review the private window reference and
the application-specific projection before choosing a distribution API.

## Review after 3d.4b

2026-12-19 · Three independent reviews of `7d4dfb775`

**Direction.** Keep fixed regions, coherent exports, one active invocation
plus the latest waiting input, and separate display and freshness checks.
The ordinary operators still run synchronously. The complexity is in graph
settlement and view lifecycle. Across the branch, Graph grew from 514 to
880 lines and ColumnarViewBinding from 1,111 to 1,294. The histogram and
pileup workers still construct their graphs differently. Before packaging,
try running the editable histogram through the bound region runner. Keep
BAM loading and its projected fields out of that path. Revisit the older
named-data bridge and isolate deferred scheduling once the shared needs
are clearer.

**Reproduced failures.** These remain open at this checkpoint.

- A throw from a local depth observer after a valid reply permanently stops
  the whole region. The [client](../../packages/core/async-demo/regionClient.js)
  catches publication errors together with transport failures. Separate them.
- Load A, fail the read of B, then return to A. The existing
  [interval loader](../../packages/core/src/data/sources/lazy/intervalUrlSource.js)
  clears coverage but remembers A's quantized interval. A stays visible and
  unready. Invalidate the cached interval or restore the accepted coverage.
  This differs from cancelling B.
- Querying [source dependencies](../../packages/core/src/data/columnarViewBinding.js)
  before placement can cache a list that omits a sibling's lookup source.
  Refresh dependencies when the region is installed.
- An eager lookup can be waiting solely on a deferred side input. The
  first-result check follows primary edges only. A dynamic insertion can
  finish before failure and escape rollback. Cover this case or reject it.
- Removing an exclusive region while retaining its source leaves that source
  permanently private. Require joint disposal or restore ownership explicitly.

**Before widening scope.** App bookmark restoration currently treats a
displayable snapshot as current. It needs strict readiness and notifications
when freshness changes without a new snapshot. The pileup's projected
exports also omit fields such as sequence. A later consumer needs either
complete data or an explicit check for unavailable fields.

**Cost.** Changing minimum base quality affects only two mismatch branches.
All ten exports are repacked and republished. From the initial row counts and
projection, unchanged branches account for 7.48 MB of 13.64 MB. Decoding the
full batch takes about 1.90 million array assignments, even before obsolete
replies are rejected. Compare retaining native dictionaries and reusing
unchanged exports against the last accepted batch. Profile the first drawn
frame separately from readout readiness. Operator caches can temporarily
retain a previous input in addition to the accepted and candidate windows.

An in-memory Vite build of source entries produced a 137,587-byte gzipped
region worker and a 51,845-byte count worker. The former imports BAM even
for summary work. Keep worker dependencies selectable and verify a packed
consumer separately. No public API or distribution decision yet.

## Checkpoint 3e.1. Converge on one bound graph runner

2026-12-19 · [Editable histograms](http://127.0.0.1:5182/histograms.html) ·
[Selected count](http://127.0.0.1:5182/) ·
[Resident BAM](http://127.0.0.1:5182/region.html?local&resident)

**Try it.** Start the lab with the [checkpoint 1 command](async-subgraph-plan.md#checkpoint-1-brush-while-a-worker-counts).
Choose One shared worker, raise the delay and change the brush. Replace
the depth layer during a pending job. Remove it, change the brush and
insert it again. The layer rejoins the retained result with one table
upload. Compare the distributions with Synchronous.

**What converged.** The hand-built count graph is gone. The brush and
native BAM demos use the same [workerRecipe and buildRunner](../../packages/core/src/data/worker/region.js)
for graph topology, scoped parameter slots, operator installation,
settlement and ordered exports. The histogram chooses only the first
shared bin and the two reductions. The actual recipe captured two bins,
the brush filter, a named publish and two aggregates across views.
No Core or grammar change was needed.

One important detail surfaced. An operator's diagnostic name can include
the published dataset. Use the authored transform type and let the worker
factory check support. The [interval filter factory](../../packages/core/src/data/worker/tableRunner.js)
uses the initial selection in the filter's bound slot to compile the
expression. Subsequent requests change values without reinstalling it.

**Checks.** In Chrome the shared, independent and paired workers matched
both synchronous histograms bin for bin. Initial, wide, empty and cleared
brushes selected 126, 307, 0 and 342 rows. The three count placements
matched 3, 16, 0 and 17. Rapid changes converged. A shared-worker run
including label insertion, reordering, replacement, removal and reinsertion
finished with ten jobs, one worker and one table upload. The resident
pileup smoke check reproduced the three counts at MAPQ 0 and 55.
All 23 lab tests passed.

The seven touched runtime files shrank from 1,192 to 1,147 lines. A Vite
source-entry build of the brush adapter produced a 145,556-byte worker
(51,999 bytes gzipped, up 154 bytes from the review probe). The emitted
worker included the common runner and no BAM or renderer modules. This
was an in-memory source build. Packed distribution remains untested.

**Decision.** Share graph reconstruction and execution. Keep the two
transports separate for now. Brushing can transfer just the indices of
rows selected from retained columns. The BAM session also handles opens,
cancellation, accepted windows and projected columns. Combining the
protocols would make the simple case depend on the source lifecycle.
Selection compilation and the pileup operator list still depend on the
fixtures. The [review findings](#review-after-3d4b) remain open.
Before expanding the API, investigate whether the deferred scheduling
state can move out of Graph without changing synchronous traversal or
publication semantics.

## Checkpoint 3e.2. Isolate deferred settlement

2026-12-19 · [Editable histograms](http://127.0.0.1:5182/histograms.html) ·
[Resident BAM](http://127.0.0.1:5182/region.html?local&resident)

**Try it.** Start the lab with the [checkpoint 1 command](async-subgraph-plan.md#checkpoint-1-brush-while-a-worker-counts).
Select one shared worker, raise the delay and replace the histogram layer
while a brush update is pending. Remove it and bring it back. In the pileup,
change MAPQ and pan away and back. Watch the counts while a request runs.

**What changed.** [Graph](../../packages/core/src/data/columnar/graph.js)
pulls dependencies, decides where progress can propagate and installs
exports in one pass. Each placed region has one [DeferredWork](../../packages/core/src/data/columnar/deferredWork.js).
It owns the running and waiting requests, a reply held across suspension and
the last displayable batch. Ordinary graphs allocate none of these objects.
We retired the [historical BAM lab](#historical-bam-lab) and both special
Core hooks for tracking externally computed named datasets. The native
pileup test now compares all ten projected exports with synchronous Core
through the bound runner and structured clone.

**Regressions.** Each of the four cases failed before the fixes. Placement
now invalidates cached source lists when sibling lookups add dependencies.
An eager insertion whose only worker input is a lookup side waits and rolls
back on failure. A private window source and its region must be removed
together. A throwing host observer reports an error and the worker can still
process the next MAPQ change.

The separate loader fix in `c79755b12` uses published coverage for window
reuse. In Chrome, forcing the second resident read to fail kept the original
counts visible. Returning to the original window issued a third read and
restored Current. The earlier cache suppressed that read indefinitely.

**Synchronous cost.** A temporary Node 26.8.1 probe compared `4233ac778`
with this checkpoint in alternating order. Each graph had 32 collectors
behind four pass-through transforms per branch with one shared parameter.
The table had one row to emphasize traversal. Median microseconds per
settlement over 17 timed batches after five warm-ups were as follows.

| Work per settlement | Before | After |
| --- | ---: | ---: |
| Cache hits, 2,000 passes per batch | 8.84 | 8.91 |
| Parameter changed, 1,000 passes per batch | 22.79 | 22.62 |

Both differences are within 1% and comparable to run-to-run variation.
This measures traversal relative to 3e.1. It cannot establish the total cost
of the experiment relative to an unmodified Core or predict frame times.
Graph fell from 880 to 731 lines. Graph, the binding and helpers together
went from 2,278 to 2,271. Retiring the old demo saved a net 1,037 lines of
runtime JavaScript in the lab.

**Checks and decision.** All 268 focused tests passed. Chrome matched both
synchronous histograms and the selected count in all placements. Layer edits
kept one worker and one table upload. The independent review found no blocker.
Keep scheduling per region. The remaining work includes reducing redundant
publication, checking the limits of projected fields and validating App
bookmark readiness. Compare the two messaging paths before deciding what to
share. No public placement API or distribution change yet.

## Checkpoint 3e.3. One table worker for three demos

2026-12-19 · [Sales](http://127.0.0.1:5182/sales.html) ·
[Brush and count](http://127.0.0.1:5182/) ·
[Editable histograms](http://127.0.0.1:5182/histograms.html)

**Try it.** Use the [checkpoint 1 command](async-subgraph-plan.md#checkpoint-1-brush-while-a-worker-counts).
Enable the 500 ms delay, click $100 and immediately change Regular to Sale.
Both charts should keep the old results until the new price list is applied.
Watch the table counters, drag the minimum and compare with Synchronous.

**What generalized.** A new [sales spec](../../packages/core/async-demo/sales.js)
selects its root lookup and two child aggregates. The binding finds the
formula and reactive filter between them. The [shared placement helper](../../packages/core/async-demo/spanWorker.js)
owns dispatch, completion, disposal and failures. The example uses its
optional counters and delay. It contains no worker entry, serialization,
message handling or manual settlement. The previous count worker and
brush-only factory are gone. The count placements and all histogram modes
use the same [table worker](../../packages/core/src/worker.js).
Pairing two independent workers remains a histogram host policy.

**Evidence.** In Chrome all grouped rows matched synchronous Core in eight
states including empty results, rapid filtering and price changes. Starting
at $50 produced 99,997 orders and $10,052,863 in revenue. At $100 the regular
list matched 39,997 orders. Sale matched 13,332 orders and $1,919,808. When
we switched lists during the delayed filter job only the sale result
published. The initial job sent 200,000 orders and six prices. Subsequent
filter jobs sent values alone. Price changes resent only the six-row side
table alongside the current values. A burst of six filter updates ran the
first and last jobs.

A duplicate lookup key failed one computation. Both totals cleared and the
next valid list restored them using the same installed graph. Independent
review also caught duplicate transmission of inline lookup rows. The
[recipe](../../packages/core/src/data/worker/region.js) now retains only the match
options and self-lookup flag. A two-lookup test checks separate slots and
the absence of source declarations. Both brush demos still matched their
synchronous controls. Shared layer edits kept one table upload. The
resident BAM demo retained its counts before and after the MAPQ change.

**Cost and limits.** The previous brush path plus the shared runner and
pileup factory grew from 1,223 to 1,297 runtime lines. The sales example
adds 230 lines of JavaScript. No synchronous Core change was necessary.
An in-memory Vite build emitted a 151,309-byte worker (54,049 gzipped)
without BAM, view or renderer modules. All 138 focused tests passed.

**Decision.** This meets the reuse criterion for the supported operators
and cloneable tables. Available operators are still chosen in the worker
entry. Placement still uses internal handles. Host-dependent expressions,
worker-owned sources and compact BAM projections need separate treatment.
Keep the [table contract](worker.md#placing-a-table-region-in-the-lab)
small. The main open performance question is whether unchanged exports can
stay installed when a new batch arrives. The answer must account for
discarded replies before reusing prior results.

## Review after 3e.3. Lessons from the first columnar experiment

The closing notes on `codex/columnar-dataflow-poc` are in
`plans/columnar-restart/{architecture-review,experiment-lessons}.md` at
`e79ea68e3`. The prototype demonstrated fast replay and broad rendering
parity. At `82a287a81` nine planner files already totalled 4,083 lines.
Routing by source, transform sequence and view shape led to separate rules
for caching, replay and failure. Some blocks still depended on live rows.
Sharing fast kernels left those differences intact.

The most useful regression was a CSV fork. Moving an aggregate across the
fork changed whether the first child survived a formula error in the second.
We reproduced the same class of problem at `21d4e7a27` with a shared publish
followed by a count and a price lookup. With duplicate prices, synchronous
execution and deferring just the lookup preserved the count and identified
the lookup. Deferring the entire fork failed both outputs and attributed
the error to the aggregate. All three recovered on valid prices.

**Decision.** Check placement against the same executable graph, including
failure and recovery. Install a reply together while retaining each output’s
own result and the original failing step. Then investigate the separate
operator switches in `columnarOperators.js`, `tableRunner.js` and
`pileupOperator.js`. Keep placement explicit. Avoid graph shape heuristics
and fallback execution paths. Revisit skipping unchanged exports only after
these checks pass. An independent count currently republishes on price
changes, even when its value is unchanged.

## Checkpoint 3e.4. One settlement with independent outcomes

**Change.** The [region runner](../../packages/core/src/data/worker/region.js)
reads every export from the worker graph. Each carries either a successful
result or an error with the failing transform’s recipe slot. The host resolves
the slot to the original graph handle. [DeferredWork](../../packages/core/src/data/columnar/deferredWork.js)
installs the outcomes together. Several descendants of a failed lookup
report its error once in a settlement. A superseded parameter request can
advance a successful sibling without exposing an obsolete error. Changing a
side table discards the whole in-flight reply.

**Try it.** Start the lab with
`npm exec -w @genome-spy/core -- vite async-demo --config vite.config.js --port 5182`.
In the [independent fork](http://127.0.0.1:5182/sales.html?fork), choose
**All orders**, **Duplicate SKU**, then **4 items**. Chrome showed the count
changing from 200,000 to 79,994 while revenue was unavailable. Selecting
**Sale** restored $5,639,508. Synchronous and worker execution agreed. In
the [shared lookup](http://127.0.0.1:5182/sales.html) both summaries cleared
on duplicate prices and recovered together.

**Evidence.** A headless test runs the same sales fork synchronously, with
only the lookup deferred and with the whole fork deferred. All three identify
the lookup and preserve the count. The original publish probe also passed
independent review. Another test fails coverage in the compact pileup worker
and checks that insertions and reads survive. Review caught a telemetry bug
where a failed batch still counted as successful. The callback now checks
each export. All 143 focused tests passed, along with Core and lab types,
lint on changed JavaScript, dependency and release checks. Chrome also
matched the eight ordinary sales states and the brush placements, including
layer edits. The resident BAM demo updated after a MAPQ change.

**Cost and limits.** Runtime JavaScript grew by 22 lines in Core and 82 in
the lab, including the interactive exercise. The synchronous operator path
is unchanged. Missing or failed host inputs still block the entire region.
A broken transport retires the region. Explicitly paired histogram workers
still share failure by choice. Unchanged exports can still republish.
Investigate sharing operator construction next, keeping host services and
BAM dependencies out of the table worker.

## Checkpoint 3e.5. Share selection filter construction

**Finding.** Core and the workers already use the same factories for
aggregate, lookup and other ordinary operations. The two worker switches
also constrain what goes into each bundle. Independent review identified
one substantive duplication. The table worker had its own implementation
of the interval filter's empty selection and numeric fast path rules.

**Change.** Core and the table worker now use
[`selectionFilterOptions`](../../packages/core/src/selection/selection.js).
The selection shape determines the predicate once. Bounds and active state
come from the current parameter value. The host still resolves scoped
references and handles category diagnostics. The table worker accepts
interval selections only. Removing the lab would leave a selection helper
used by Core, with no worker dispatch or state. Runtime code across the
three affected modules shrank by nine lines.

**Cost.** In-memory Vite builds of the worker entries used ES modules,
minification and the esnext target. The trial gave the original table worker
access to the pileup operator list as well. It included ten more transform
modules even without importing a BAM reader.

| Table worker | Minified bytes | Gzip bytes | Transform modules |
| --- | ---: | ---: | ---: |
| Before | 150,603 | 54,175 | 6 |
| Trial with both operator lists | 177,858 | 63,484 | 16 |
| Shared selection logic | 150,648 | 54,198 | 6 |

The final table worker contained no BAM, source, view or renderer modules.
The pileup worker stayed at 138,256 bytes gzipped.

**Evidence.** A worker test covers activating and clearing a brush with
`empty: false`. Review found that ordinary arrays bypass the scalar fast
path. A separate typed-column test now checks that a range starting outside
the brush still matches by overlap. All 215 focused tests passed along with
Core and lab types, lint on changed JavaScript, dependency and release checks.
Chrome matched the synchronous counts and histograms in all brush placements,
including empty results and recovery. The sales fork retained its independent
count through duplicate prices. Resident and synchronous BAM had identical
counts for depth, insertions and reads before and after the MAPQ change.

**Decision.** Leave each entry's imports explicit. Revisit shared construction
when a new case duplicates binding logic. The next open question is how a
consumer can select and bundle a worker without depending on private graph
handles. Test a minimal packaged consumer before committing to a public API.

## Column sharing across worker boundaries

**Probe at `b25438f16`.** Two filters read the same `Uint32Array` column
`start = [10, 20, 30, 40]`. One selected values up to 30, the other values
from 20 onward. We sent the results through a Node `MessageChannel` and
compared column and buffer identities on receipt.

- The [table worker](../../packages/core/src/data/worker/tableRunner.js) returned
  both tables in one message. They shared one cloned column and backing
  buffer, with selection vectors `[0, 1, 2]` and `[1, 2, 3]`. The sender
  retained the original. Sending the same reply again created another copy.
- The [BAM projection](../../packages/core/async-demo/pileupColumns.js)
  packed each export separately. The receiver got distinct arrays
  `[10, 20, 30]` and `[20, 30, 40]`. Transferring detached both new buffers
  on the sender. The original 16-byte buffer remained intact. The overlapping
  values had already been duplicated during projection.

**Open question.** Can we reduce repeated transfers while keeping final
view collectors and synchronous lookup of picked rows on the host? The
[filter-only demo](../../packages/core/src/data/worker/selection.js) already
reuses host columns by returning row indices. Compare that approach with
compact projections on real workloads before moving final collectors.
Measure bytes sent, retained memory and processing time. Sparse selections
can make compact copies cheaper than keeping an entire backing column.

## Async access to worker-resident rows

Keep synchronous readouts for local data. If a real workload benefits from
leaving rows in a worker, try one async operation first, such as fetching a
tooltip datum for the displayed revision. Discard stale replies. Synchronous
access to remote-only rows should fail immediately with a clear error so
callers can distinguish unavailable data from a missing row.

Defer a broader API until another consumer needs it.

## Checkpoint 4a. Distribute the table worker

**Decision.** Separate worker creation from placement. The lab passes a
factory to the same host adapter for the count, histogram and sales demos.
The [entry](../../packages/core/src/worker.js), table processor, selection
transport and bound graph runner now ship in Core. BAM still supplies its
own worker and operators. The synthetic delay stays in the lab. No view
grammar or public placement hook changed.

**Packed experiment.** Installed the tarball outside the repository. Ran
the [consumer check](worker.md#packed-consumer-check) in Chrome under
nested paths, using the original 17 numeric rows. Every case returned
3, 16, 0 and 17 for Initial, Wide, No matches and Clear.

| Consumer | Worker result |
| --- | --- |
| Direct ES, same origin | One module worker relative to the bundle |
| Direct ES, second origin | One blob worker importing the remote module |
| Vite 8.3.5 dev and production | Application-owned worker entry |
| webpack 5.101.3 production | Application-owned entry with a split dependency chunk |
| Vite dev and production, webpack production without the factory | No worker started or emitted |
| UMD | Synchronous, no factory |

**Cost and failures.** The ES worker asset was 151,838 bytes, about 54 kB
gzipped. Importing the browser module alone fetched no worker. The first
build incorrectly requested the asset from the site root. A relative Vite
base fixed both nested and cross-origin cases. Blocking the asset reported
an error and terminated the worker once. Switching to synchronous execution
restored the initial count. Normal disposal also terminated each instance
once. webpack needed the usual SVG and WebP handling and warned about the
existing renderer's dynamic import in both builds.

**Review and verification.** Guard the side-effect import before assigning
message handlers on an application page. Generate browser declarations
from the ES wrapper and omit its Vite-specific source from the archive.
A separate TypeScript consumer resolved the browser factory and worker
entry and rejected the factory on the default entry. Core and lab
type checks, lint on touched files, 216 focused tests, dependency checks,
minimal bundle verification and release checks passed. The live lab also
passed rapid brushing, editing histograms during work and changing the
resident BAM filter.

**Next review.** Keep the package boundary this small. For 4b, resolve
view placement during binding and give the host the selected factory.
Keep endpoint selection internal. Revisit the lab adapter's instrumentation
and paired publication only where a real placement needs them.

## Checkpoint 4b. Select worker regions through views

**Try it.** In [Brush & count](http://127.0.0.1:5182/), the default
placement marks the entire count view. Increase the row count and drag
continuously. The points remain local and the worker retains the input.
The two partial placements still demonstrate finer control through the
private endpoint API.

In [Sales](http://127.0.0.1:5182/sales.html), change the execution menu and
enable the delay. The shared worker returns two small summaries. Returning
the orders child to the main thread also exports the filtered orders.
Starting a second worker sends that table back through the host on every
accepted update. The second worker has no direct connection to the first.
Compare with the [independent fork](http://127.0.0.1:5182/sales.html?fork)
where only revenue depends on prices.

**What changed.** The binding records the requesting view, following
primary data ancestry and named publications. Independent inputs reset the
choice. The [placement module](../../packages/core/src/data/worker/placement.js)
loads only for worker views. Graph finds the common first transform, leaves
and intermediate outputs used outside the region. The [client](../../packages/core/src/data/worker/tableClient.js)
sends the same recipe and updates as the earlier lab. Artificial delays,
message counters, manual placements and paired publication stay in the lab.
The ES bundle supplies the factory for both public entry points. Source
consumers pass `dataflowWorkerFactory`. The grammar has no per-transform
setting. Loading, generated transforms and rendering stay local. The
resident BAM experiment still uses its specialized path.

**What the review caught.**

- An inherited transform revealed after installation cannot join an
  existing worker. Validating after marking the view ready left a blank
  view on the second attempt. Reserve the batch during placement, release
  it on failure and restore a rejected first-show override. A new explicit
  worker or local transform can attach to an existing export.
- Giving a second worker intermediate input could surface a superseded
  duplicate-key error. Converting that input to pending blanked the second
  summary. Instead, keep its displayed result and wait for current upstream
  input before advancing the second worker. This can delay the downstream
  update until a continuous gesture slows down. Prefer the shared worker
  for interactive chains.
- An unused table publication is still a leaf. Exporting it keeps its
  transform in the installed graph and lets later local readers attach.
  This can cost a full table transfer. Revisit it if large unused
  publications are common.

**Evidence.** In Chrome with 200,000 orders and 500 ms delays, rapid
changes kept the count visible in all four modes. All settled at 200,000
orders and $12,899,584 for the unfiltered data. The live brush, histogram
edits and resident BAM checks passed. The packed count returned 3, 16, 0
and 17 using same-origin ES, cross-origin ES, Vite and webpack, matching
local execution including UMD. The public ES `embed()` also counted three
input rows and terminated its worker on finalization.
Blocking the worker asset reached the error callback. The ES worker
weighed 160,360 bytes (about 57 kB gzipped) and the lazy placement chunk
3,867 bytes (about 1.8 kB gzipped).

The generated schema accepted both view modes and rejected an invalid mode
and a transform-level setting. A packed TypeScript consumer compiled both
embedding forms. The 348 focused tests, including Core and App visibility
and lifecycle cases, passed along with Core and lab types, lint, dependency
rules, minimal bundle verification and release checks.

**Decision for 4c.** Keep the view-level grammar. The only demonstrated
need for a finer cut is the transport experiment comparing selection
indices with whole tables. Verify mixed-source readiness, error attribution,
App integration and both renderers before widening the supported set.

## Checkpoint 4c. Check integration and stop for review

**Decision.** Keep view-level execution experimental on this branch. The
same placement works for brush summaries, lookups, named tables and
faceted marks. Keep the current subset and local final collectors. The
strongest reason to pause is the cost of tracking readiness across App
and Core. Review the startup and publication contracts before expanding
the operator set, moving collectors or adding another transport.

**What the review exposed.** A complete snapshot can be displayed while
its replacement runs. Sample discovery, actions and bookmark restoration
each made a different assumption about that snapshot.

- App extracted an empty set of sample IDs once and kept it forever.
  Launch now waits for a first compatible result from each running eager
  worker. This can delay the first frame. A failed side input must release
  its consumer even if a worker reply never changes that failure.
- Zoom can reveal an uninitialized track. Await its existing initialization
  before checking viewport coverage and worker readiness. With two samples,
  threshold changes now yield counts of 0 and 1 instead of the previous
  1 and 1. Both the pre-action and post-action checks wait.
- A saved point key could bind permanently to an old row. Wait for a
  current outcome, including a change in readiness without new rows. In
  Chrome, restoring a JSON bookmark in a second App instance during data
  replacement left selection empty at first, then selected the replacement
  row. Both instances terminated their workers. The saved action contained
  the key, with no worker state. Bookmark completion is still a synchronous
  propagation barrier, so callers cannot assume that every selection is
  immediately available.

**Errors and replay.** One worker can have several exports. Its scheduling
dependencies include every lookup table, but diagnostics must follow the
failing step's own inputs. Retain the current URL load signal through
worker completion and disregard aborted loads. A duplicate-key error on
inline input no longer marks a sibling's valid price file as failed. A
failed URL-backed lookup leaves its plain sibling readable. A debounced
host filter dispatched only its final replay. Publishing a table works,
while publishing parameter values downstream of workers remains rejected.

**Validation.** All 449 focused Vitest cases and 100 Core browser cases
passed. WebGL and WebGPU rendered, picked and exported the same facet
positions before and after named data replacement. Immediate API reads
rejected provisional rows. The packed same-origin and cross-origin ES
bundles, Vite development and production, and webpack 5 all returned the
same counts (3, 16, 0, 17) as local execution, including UMD. Blocking the
worker asset reported a startup error. Switching to local execution
recovered. The packed TypeScript consumer, minimal bundle, dataflow
dependency rules, Core and lab types, App types and focused lint passed.
Webpack still warns about the renderer's dynamic import and asset sizes
in both builds.

**Review questions.** Is the first-frame wait acceptable for eager views?
Do bookmark callers need an explicit way to await current selections?
Measure those costs before adding another readiness API. The resident
BAM path and partial placements remain separate experiments.

## Architectural review after 4c

Three independent reviews of `f71bddc46` against `master` (`99448d166`)
recommend keeping fixed worker regions and revising the implementation
before merging. The brush, histogram, sales and pileup experiments reuse
the columnar engine. Keep synchronous operators, explicit view placement,
one active request plus the latest demand, and local final collectors.
The main risk is how many places decide whether a result is current.

### Six open regressions to cover

1. **A superseded error can clear a healthy display.** Put a self-lookup
   on the main thread after a worker filter. Change the cutoff from 1 to 2
   and back to 1 before the first update returns. Only cutoff 2 admits a
   duplicate key. The local lookup publishes that obsolete failure and
   rejects the readiness wait even though the final result succeeds.
2. **A second worker can retain a stale failure.** Move that lookup into
   a downstream worker. Let cutoff 2 fail, then restore 1. A new wait
   immediately rejects with the old error while the parent is catching up.
   [Graph](../../packages/core/src/data/columnar/graph.js) skips the child
   during provisional input, bypassing the usual retry behavior in
   [DeferredWork](../../packages/core/src/data/columnar/deferredWork.js).
3. **Failed first show can corrupt subsequent edits.** A hidden local
   child requests an intermediate table the worker never exported. The
   rejection is expected. Retrying reports a false cycle and inserting an
   unrelated mark then fails. [Binding](../../packages/core/src/data/columnarViewBinding.js)
   registers a partial owner before placement rollback begins. Cleanup
   must cover the whole binding attempt and preserve existing owners.
4. **Removal can strand a readiness wait.** Share a remote interval source
   between two views. Start `awaitVisibleLazyData()` while the worker is
   busy and remove its view. A fresh call resolves but the original call
   stays pending. Disposal clears the readout listeners. Recheck the
   surviving subtree on committed removal.
5. **Grouped summaries lose facet bindings.** In Chrome, a child of a
   local `aggregateSamples` layer evaluated `datum.x / sampleCount` as
   0.5 and 1 locally. Worker installation failed with a missing parameter
   binding. The [runner](../../packages/core/src/data/worker/tableRunner.js)
   rebuilds formulas and expression filters without the host's facet map.
   Preserve resolved bindings, including local parameter shadowing, or
   reject unsupported expressions before dispatch.
6. **URL attribution depends on timing.** Reloading duplicate prices while
   a parent worker is busy reports the child lookup error to the host and
   leaves the URL marked complete. The same reload with an idle parent
   correctly reports a processing error on the URL. The binding tracks
   dispatches and can miss a side input that arrives before dispatch.

### Cost and scope

Production JavaScript grew by 1,097 net non-comment lines across Core and
App, excluding tests, declarations, tooling and demos. New files accounted
for 648 lines. Of the 449 added to existing files, 217 were in `graph.js`
and 198 in `columnarViewBinding.js`.

A Node 26.8.1 probe alternated master and 4c for 30 timed batches after
eight warm-ups. Each graph had 32 collectors, four pass-through transforms
per branch, a shared parameter and one row. Median settlement time went
from 9.16 to 9.20 µs for cache hits and from 22.74 to 22.97 µs for parameter
changes. This measures synchronous traversal only. Browser frame time,
startup and memory remain separate questions.

In a filter → publish → aggregate probe, selecting one row and then two
from a 200,000-row Float64 column cloned the entire 1.6 MB backing column
on each reply. The unused publication remains available for future local
readers. The transfer counter reported zero because it excludes structured
clones. Measure cloning and host publication costs alongside transfers.

### Recommended next steps

- **5a.** Make one rule apply across placements. Intermediate successes
  may advance the display. Only current results may satisfy strict reads
  or publish failures. Cover recovery, removal, rollback and URL timing.
- **5b.** Plan from the known member set once. Isolate the lab-only
  `selectedInput`, `exclusiveSource` and `onViewsBound` paths.
- **5c.** Share resolved operator bindings and test grouped summaries.
- **5d.** Measure export costs, including unchanged branches and unused
  named tables, before changing transport.
- **5e.** Review the resulting scope and decide what to ship. Defer
  worker pools, remote collectors and further grammar controls.

## Checkpoint 5a. Keep failures current across worker boundaries

All five new regression cases failed at 4c. A local projection that fails
on provisional rows now keeps its last successful result without caching
the error. A nested worker and a local cache hit apply the same display
rule during recovery. The cutoff sequence 1 → 2 → 1 works with both
placements, and a real duplicate-key failure still reaches strict waits.

Binding tracks newly appended owners, including recursively bound inputs,
so rejecting an unexported first-show input leaves existing views and the
mutation queue usable. A detached readout wakes subtree observers before
discarding listeners. Removing a busy worker now releases a public wait
even when a sibling keeps the remote source alive.

Resolve URL dependencies at installation. Capture the latest load signal
on arrival so a child blocked by its parent retains side-input attribution.
No per-frame graph traversal is needed. The 454 focused cases passed,
including all five regressions, along with Core and lab types and lint.
The grouped expression case belongs to 5c.

## Checkpoint 5b. Plan from bound members

Placement passes the authored handles directly to the graph. One ordered
scan per region assigns slots, validates the single entry and finds external
readers, including collectors and selection backing tables. Leaves stay
exported for future readers. Only the lab traces endpoints and requests
selection indices or private source ownership. Its internal `onViewsBound`
callback still handles live histogram insertion before source evaluation.

The five production files total 2,545 lines, down from 2,547. The benefit
is one membership decision and fewer scans. There is still a full graph
scan per region. The 454 focused tests passed, including invalid cuts and
disposal. Chrome matched synchronous counts and histograms in every
placement during rapid changes. Editing the shared histogram kept one
worker and one upload. Resident BAM changed from 40,910 to 39,567 reads
when filtered. Core and demo types and lint passed.

## Checkpoint 5c. Keep expression scope across placement

The new App parity case failed on 5b at worker installation. Recompiling
a filter treated `sampleCount` as a missing parameter. Pass the facet
bindings resolved at the expression's original view to the same formula
and filter factories in the worker. Values still come from each facet's
metadata, so a group change needs no new recipe.

The test covers a hidden summary, two groups, a member without rows, a
shadowing parameter, dataset replacement and ungrouping. A separate App
launch in Chrome returned [0.5, 1] both locally and with a real worker.
The 466 focused tests, Core and lab types, App types and lint passed.
Sample merging and coverage remain local. The embedding guide describes
where to place a worker in the summary.

## Checkpoint 5d. What actually crosses the boundary

[Export probe](../../packages/core/async-demo/exportCosts.js) in headless
Chrome 159 on this Mac, with a real Core module worker. Run in the console
of an idle async demo served by Vite.

```js
const { measureExports } = await import("./exportCosts.js");
for (const typed of [false, true]) {
    for (const scenario of ["count", "unused", "unchanged", "selection"]) {
        console.log(await measureExports(scenario, 200000, 100, typed));
    }
}
```

Ten warm-ups, then 100 serial changes alternating between two rows and one
row from a resident 200,000-row column. The probe checks every result.
Times are mean microseconds per update in one run. The two byte columns
describe the last reply. Buffer counts include shared backing storage once
and exclude ordinary arrays and object overhead.

| Column | Output | Buffer bytes | Transferred bytes | Worker | Read event.data | Publish | Total | Local clone |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Array | Count | 0 | 0 | 152 | 1 | 12 | 197 | 2 |
| Array | + unused publish | 800,000 | 0 | 148 | 4,397 | 9 | 8,474 | 8,334 |
| Array | + unchanged sibling | 0 | 0 | 132 | 4,276 | 607 | 8,733 | 8,020 |
| Array | Selection only | 4 | 4 | 132 | 2 | 41 | 212 | 1 |
| Float64 | Count | 0 | 0 | 234 | 2 | 8 | 275 | <1 |
| Float64 | + unused publish | 2,400,000 | 0 | 231 | 171 | 6 | 755 | 415 |
| Float64 | + unchanged sibling | 1,600,000 | 0 | 237 | 135 | 573 | 1,060 | 235 |
| Float64 | Selection only | 4 | 4 | 221 | 2 | 43 | 289 | 1 |

Total covers parameter change through strict readiness and reading the
count, excluding drawing. Publish times the synchronous Core reply handler.
Reading the message measures the work Chrome does on access. A separate
`structuredClone` of the final outcome estimates copying cost. It is
outside the total and does not isolate the browser's wire serialization.

One selected row can retain the whole column and an 800,000-byte index
buffer. A standalone filter instead transfers compact indices. The unchanged
full-table sibling notified its local collector 100 times in both runs.
These are real costs even when the explicit transfer count is zero.

Prefer small summaries at the boundary. Keep named leaves available to
future readers for now. If larger results matter, try skipping unchanged
exports while preserving the previous local snapshot, then compare projection
or compaction costs. There is no evidence here for a new transport or pool.

## Checkpoint 5e. Integration decision

**Offer fixed table regions as an experimental opt-in.** All three reviewers
supported this scope after revisiting scheduling, App lifecycle and the
planner. Keep one running job and the latest queued demand per region.
Only current results can fail strict reads. Prefer small outputs. A worker
can reduce computation on the main thread while increasing time spent
copying data back. The embedding guide now explains that tradeoff and
the limits on attaching new readers.

Keep manual spans, selection inputs, paired replies and resident BAM in
the lab. Keep final collectors local. Defer splitting one region across
workers, remote reads and new transport formats. If repeated exports become
the bottleneck, compare against the last revision the host accepted and
include object-valued selections in the measurement.

**What the review changed.** The original cases passed on replay. A new
case failed when a hidden lookup rejected its first worker computation
after binding marked the view initialized. Restore the previous override
on a rejected transition to visible. The test and packed ES embed now
both observe the duplicate-key rejection and a hidden view. Visibility
rollback does not reset a failed computation. After a runtime error, a
later show can still expose that failed readout. Re-embed to start fresh.
Another shared diagnostic limitation remains. If two URLs load together,
a failing lookup can mark the first input as failed in either placement.

**Cost of removal.** The graph and binding grew by 532 lines together
against master. Production JavaScript grew by 1,120 non-comment lines
across Core and App, excluding tests, test helpers and the demo. The
planner, worker entry and table client have distinct boundaries.
Removing the feature would also touch graph evaluation,
readout freshness, visibility and App waits. Before deleting the lab,
move its grammar and lifecycle tests next to the worker implementation,
then remove the private span adapter and insertion callback. Leave the
synchronous engine in place.

**Verification.**

- Node 26.8.1, same 32 × 4 traversal probe as 4c against master
  `99448d166`. Median cache hits took 9.33 µs on master and 9.55 µs here.
  Parameter invalidation took 23.27 and 22.92 µs. Paired median differences
  were +0.54% and −1.02%. These observations cover traversal only.
- 6,265 unit tests and 100 browser tests passed. WebGL and WebGPU rendered,
  picked and refreshed worker facets. The raster brush test sometimes
  dragged while the canvas was scaling in. Requesting reduced motion in
  that test fixed the moving coordinates in six repeated WebGPU runs.
- Core, demo and App type checks, lint, dependency rules, minimal bundle,
  build, changeset validation and release status passed.
- Packed ES, cross-origin ES, Vite development and production, and webpack
  returned counts 3, 16, 0 and 17. Synchronous consumers and UMD created
  no workers. Blocking the worker script reported failure. Switching to
  main restored the count. The consumer type check passed. Webpack still
  warns about renderer resolution and asset size.
- App restored a saved selection key against new rows after the worker
  replied. Both worker instances terminated on teardown.

## Checkpoint 6. Activate named exports on demand

The worker's transforms and eligible output slots stay fixed. New readouts
walk their scheduling dependencies once at attachment. This finds both
inputs of a local lookup and follows the primary input of a nested worker.
A publication used entirely inside a worker needs no export collector.
The first external reader activates its slot and schedules a request even
if the inputs have stayed the same. The worker appends the collector to
its retained graph.

The request holds an immutable list of active slot indices. In the lookup
test, the pending count advanced from one to two while the new reader
waited. The next reply returned the count of three and both named tables.
An independent review checked the dispatch identity and result mapping.
The eight production files grew from 2,961 to 3,005 lines. Removing the
prototype would affect placement, readout attachment, request capture
and result routing. The grammar and synchronous evaluation are unchanged.

**Repeat of the [5d probe](../../packages/core/async-demo/exportCosts.js).**
Same Chrome version, 200,000 rows, ten warm-ups and 100 measured serial
updates. Mean milliseconds per update, excluding rendering.

| Output | Array before | Array now | Float64 before | Float64 now |
| --- | ---: | ---: | ---: | ---: |
| Count | 0.197 | 0.185 | 0.275 | 0.284 |
| Count with unused publication | 8.474 | 0.184 | 0.755 | 0.267 |
| Count with unchanged sibling | 8.733 | 8.879 | 1.060 | 1.045 |

The unused publication now costs about the same as the count alone.
The Float64 reply's backing buffers dropped from 2,400,000 bytes to
zero. An unchanged full-table sibling still published on all 100 updates.

**Lifetime tradeoff.** An activated slot stays active until region disposal.
The public embed probe in Chrome showed a hidden reader, hid it, changed
the cutoff, then showed it again. The worker received the input and recipe
once. It returned one count followed by two batches, including the update
while the reader was hidden. The reader saw the new rows immediately.
The headless test also removed the only reader and attached a different one.

The 468 focused tests passed, including live insertion during computation.
Worker facet rendering, picking and refresh passed in WebGL and WebGPU.
Core and demo types, changed-file lint, dependency rules, minimal bundle
and release checks passed.

## Checkpoint 7. Reuse unchanged worker results

Each dispatch carries the worker revisions still held in the host's fixed
output slots. The worker sends an unchanged marker when the corresponding
collector has the same revision. The host checks it and retains the result
object, snapshot and local revision. Readiness can still advance. No extra
host table cache or comparison of row contents is needed.

An input change counts when its message is sent. An output counts only
when the host accepts it. The table client sends changed parameter slots
to preserve a stable selection's identity across unrelated updates. The
host derives its acknowledgements after processing the preceding reply,
even when the next request was already waiting. An obsolete price lookup
illustrates why this matters. Its count changed from 24 to 12, but the
host discarded the batch. The next price update had to send 12 again.

**Repeat of the [export probe](../../packages/core/async-demo/exportCosts.js).**
Same Chrome version, 200,000 rows, ten warm-ups and 100 serial updates,
in mean milliseconds per update excluding rendering.

| Output | Array at 6 | Array at 7 | Float64 at 6 | Float64 at 7 |
| --- | ---: | ---: | ---: | ---: |
| Count | 0.185 | 0.196 | 0.284 | 0.262 |
| Count with unused publication | 0.184 | 0.215 | 0.267 | 0.264 |
| Count with unchanged sibling | 8.879 | 0.188 | 1.045 | 0.266 |

The unchanged sibling notified its collector zero times, down from 100.
Its Float64 buffer previously added 1,600,000 bytes to each reply. A
recomputed table can still carry whole backing columns even if its rows
compare equal. Local parameterized transforms and lookups may still
recompute after provisional inputs settle.

The public embed probe returned a new named table and reused the count
on first show. Changing the cutoff then sent both tables. In Chrome the
sales demo settled on the same totals in all four placements without
blanking. Count, edited histograms and resident BAM also passed. All
469 focused tests, WebGL and WebGPU worker checks, type checks for Core,
the demo and App, changed-file lint, dependency rules, minimal bundle and
release checks passed.

The four production files grew by 57 lines, including protocol type
documentation. Removing this optimization would touch deferred reply
handling, graph types and the table client and runner. Independent review
found no blockers. Keep the existing scheduler and collector ownership.

### Trim after checkpoint 7

The retained graph now owns the worker's parameter values. The client
sends a map of changed slots and the runner consumes slot/value entries
directly. The lab passes entries from its dense arrays. This removes a
second parameter cache and avoids replaying stable parameters at every
settlement. The host still tracks sent inputs separately from accepted
outputs so a discarded reply cannot suppress a later export.

The trim removed 19 lines net, bringing checkpoint 7 to 38 added physical
lines net across five production files. The 469 focused tests, Core and
demo type checks, changed-file lint, both renderer checks, dependency
rules and minimal bundle check passed. The Chrome probe again saw zero
repeat publications of the unchanged table for both column types over
100 updates each. Late subscription and resident BAM filtering also passed.

## Deletion review after checkpoint 7

Reviewed `72ff101c6` against `master` (`99448d166`). Keep fixed table
regions experimental. The most useful simplification is to let readers
determine which eligible outputs start computing. Then separate the lab
from the integration branch. Keep the BAM and histogram experiments
runnable at their existing revision.

### An unused branch can still ship its entire table

In Chrome 159 I used 5,000 rows, a common filter `datum.x >= minX`, a
`branch` computing a formula and a main count. I changed `minX` from 0
to 1. Every count changed correctly from 5,000 to 4,999. These are the
physical block lengths in each worker reply. A filtered block can retain
all 5,000 backing rows.

| Side branch | Initial reply | After cutoff change |
| --- | --- | --- |
| Ends in unread `publish` | 1 | 1 |
| Ends in an unused formula | 5,000 and 1 | 5,000 and 1 |
| Unread `publish` followed by an unused formula | 5,000 and 1 | 5,000 and 1 |
| Published table with a local reader | 1 and 5,000 | 1 and 5,000 |

[The planner](../../packages/core/src/data/columnar/deferredRegion.js)
makes leaves eligible, then starts all ordinary outputs. Only named
outputs wait for a reader. Revision reuse cannot help when the filter
changes the unused leaf's inputs.

**First cut to try.** Keep eligible slots and fixed membership so late
consumers can still attach. Start view placements with no active slots.
Use the existing `Graph.attachDeferredInputs` walk for ordinary and named
outputs alike. Keep subscriptions append-only and preserve the original
slot mapping of running jobs. This deletes the special initial activation
rule. It does not require automatic partitioning, pruning the recipe or
tracking reader counts. Verify the four cases above, a late reader during
an active job, both inputs of a local lookup and a nested worker. Direct
graph tests and manual placements currently assume eager outputs.

### What can leave the integration branch

1. **Rescue tests first.** The 34 files under `packages/core/async-demo`
   total 5,319 lines, including a 1,035-line
   [worker suite](../../packages/core/async-demo/tableWorker.test.js).
   Move the spec-driven cases and their controlled worker next to
   `src/data/worker`. Keep cloning in both directions. Use that worker
   through `dataflowWorkerFactory` for the insertion and rollback tests in
   `viewMutationApi.acid.test.js`. They currently inject `onViewsBound`
   after normal placement and bypass reader activation. Convert graph and
   binding tests for shared behavior to member sets. Preserve the fork
   failure, recovery, stale reply and unchanged publication cases.
2. **Remove manual placement together with its callers.** Drop
   `ExperimentalSpan`, `traceSpan`, `onViewsBound`, the histogram reply
   callback and private source ownership. Without selection inputs,
   `DeferredRequest.base` is just `input`. Remove the second dependency,
   its guards and input packing. Retain the compact single-filter **reply**
   and batch settlement across outputs. The shared BAM source class and
   worker reader exports can go with the resident experiment. Keep the
   independent interval retry fix (`c79755b12`) and its regression test.
3. **Shrink the shipped surface.** Only probes consume worker timing and
   transfer byte counts. Remove those fields with the probes. Derive the
   single-filter reply mode once from the installed recipe. The browser
   bundle alone calls `createDataflowWorker` in this repository. Consider
   keeping it private before release. Preserve the automatic ES default,
   source factory option and worker module entry. UMD needs no default.

### Cost that remains

The production-line counter found 1,331 additions and 137 deletions across
Core and App source JavaScript including 23 added App test-helper lines.
Excluding those helpers gives **+1,171 net**. Tests, declarations, demos,
build scripts and comments are excluded. Of that net growth, 730 lines
are in the new worker, browser, deferred region, work and result modules.
The existing graph and binding account for 405 together. Checkpoint 7
including the trim accounts for 17 net non-comment lines.

Removing worker support entirely would also touch the grammar, packaging,
URL attribution, mutation rollback, readiness and App selection restoration.
Preserve the distinction between a displayable snapshot and current data.
WebGPU and domains need the former. Strict reads and App actions need the
latter, including when a reply advances readiness without new rows. Keep
the single scheduler and the host's accepted revisions. A second execution
engine would duplicate the failure and freshness rules.

The 32 × 4 synchronous traversal probe on Node 26.8.1 gave median cache
hits of 9.00 µs on master and 9.06 µs here. Parameter invalidation took
22.66 and 23.08 µs respectively. This measures graph traversal only.
The shared lifecycle code is the larger review burden.

## Checkpoint 8. Activate every output through its readers

View placements start with no active outputs. The binding already walks
the dependencies of each new readout, including lookup sides and nested
workers. This activates the necessary slots without guessing from the
shape of a branch. Explicit lab spans still use their declared outputs.

The new regression test received two tables per reply before the change
and one afterwards. In the four Chrome cases above, each unread branch
now returns just the count on both requests. The local reader still gets
the full table. All four final counts were 4,999. All 470 focused tests,
Core and lab types, changed-file lint, both renderer checks and release
policy checks passed.

This checkpoint is the fork point for `codex/async-subgraph-lab`.
Use that branch for earlier demo paths, figures and run instructions.

## Checkpoint 9a. Keep integration coverage outside the lab

The [worker tests](../../packages/core/src/data/worker/tableWorker.test.js)
run the table processor with cloned messages. They include shared brush
publication, locus freshness, late readers, nested workers, URL attribution
and the sales fork. The intermediate sales placement now runs the revenue
branch in its own worker, a placement expressible in the grammar. The
private single-lookup span comparison remains on the lab branch.

The mutation tests inject a worker factory and hold real replies. This
covers first publication, reorder, local insertion, disposal, rollback
and a late reply after replacement. Graph tests use member sets. Removed
cases specific to private input storage and paired worker completion.

All 75 tests across the five affected suites passed, along with Core
type checking and changed-file lint. The separate lab worktree served
the count and resident BAM demos on port 5182. In Chrome, changing the
quality filter reduced visible reads from 40,910 to 39,567.

## Checkpoint 9b. Separate the lab from integration

The integration branch now has one placement path. A view requests a
fixed region. Readouts activate outputs. Each request carries its primary
input, parameters, side inputs and active slots. Removing the manual
selection input also removed the separate backing-table dependency.
A single filter can still reply with just row indices. The worker decides
that from the installed recipe.

The lab branch retains manual spans, editable paired histograms, exclusive
BAM storage and the timing probes. Integration keeps the standard BAM
source and the independent interval retry fix. The ES bundle selects its
own worker privately. The earlier experimental `createDataflowWorker`
re-export is gone. Source integrations use `dataflowWorkerFactory` and
`@genome-spy/core/worker`. Use matching versions of the host and worker.

From the deletion review through this checkpoint, Core production source
shrank by 168 physical lines net, excluding tests. Across Core source,
tests and the demo tree, the reduction was 4,570 lines. Compared with
master, the graph and binding still add 496 physical lines together.
The remaining cost includes progress display, strict reads, error
ownership and insertion rollback. Activated outputs still stay active
until disposal. An unread branch can still contribute side dependencies
to the region even though it sends no result.

Verification passed for all 6,249 unit tests, WebGL and WebGPU worker
facets, Core and App types, lint, dependency rules, minimal bundles,
Core build, release checks and a packed TypeScript consumer. In Chrome,
same-origin and cross-origin ES embeds both uploaded the input once.
A late reader received rows 0 and 1 while the count was reused. The next
cutoff returned rows 0, 1 and 2 and a count of 3.

## Checkpoint 10a. Simplify dispatch before adding readers

See the [source plan](sources.md). Replacing a queued request no longer
allocates a work record or invokes a transport callback. The graph emits
a dispatch with accepted revisions or an idle transition. The latter
releases URL load attribution on completion, invalidation and failure.
The one-running, latest-waiting policy and display progress are unchanged.
All 137 focused tests passed, with Core types and changed-file lint.

The plan review identified two constraints. Keep the bin cache budget per
source even though handles are retained by descriptor. A compact filter
reply depends on host storage, so a filter over a worker-only input needs
a self-contained result. Test both before integration.

## Checkpoint 10b. Read FigWig windows independently of views

[FigWigSource](../../packages/core/src/data/sources/lazy/figWigSource.js)
plans chromosome spans, bin resolution, track names and prefetch order.
It owns cancellation, coverage and publication. The [window reader](../../packages/core/src/data/sources/lazy/figWigWindow.js)
selects tracks, reads and caches bins, clips and packs a block. Its request
contains plain values. Progress, cancellation and speculative work checks
are local. Recheck the active window after awaiting a wider result.
A regression test switches A to B to A at the same coordinates and checks
scores and closure of both readers. The production change adds 39 physical
lines net. There is still just one execution path, called locally by Core.

A temporary Chrome module worker ran that same reader against a local
256-track mouse chromatin FigWig over HTTP range requests. The bundle
included the table runner and no view, renderer or lazy source registry.
Starting at chr1 position 50,331,648, request 16 blocks of 64 bins per
track, first at 32 bp exact, then at 16,384 bp using summaries. Local and
worker results matched for all 262,144 rows in each case, including
dictionaries, reverse-order prefetch and a separate reversed 12-track
selection with a descriptor field. The existing aggregate operator in
the worker returned 256 means, checked against the local operator and
direct sums. Repeated reads including the subset made no HTTP requests.

Warm medians in milliseconds for 21 requests per case after three warmups
include packing and, for worker cases, message delivery.

| Output | Exact | Summary |
| --- | ---: | ---: |
| Local block | 1.2 | 1.6 |
| Cloned worker block | 2.8 | 2.3 |
| Transferred worker block | 1.3 | 1.3 |
| Worker means only | 6.1 | 5.6 |

A block has 4.5 MiB of numeric buffers plus its dictionaries. With the
original JS score array, cloning took 14.0 and 14.5 ms end to end in
a shorter run. Packing directly into Float64Array keeps precision.
One short exact transfer run took 7.9 ms, almost all inside the worker.
Prefer cloning for retained raw exports initially. Only transfer buffers
when no graph or cache needs them again. Avoid exporting the block at
all for a summary.

Opening the reader and track list took about 5 ms after module startup.
The first exact read took about 125 ms on either thread. The largest
gap in a 4 ms main-thread timer dropped from 17.4 to 5.6 ms during that
read. This is a local scheduling observation. It excludes view updates,
GPU work and rendering. The probe did not exercise worker placement,
live cancellation or acceptance of competing reads through the grammar.

All 158 lazy source tests passed, along with Core types, changed-file
lint, dependency rules and minimal bundle verification. The next review
point is [10c](sources.md#10c1-place-a-figwig-reader-through-the-view-grammar).
Keep reader lifetime separate from any single read. Preserve one cache
budget per source and invalidate it on descriptor changes.

## Reader design before 10c

A source originates demand and may publish twice for the same viewport.
Its controller needs the live view. A file reader needs neither the view
nor the graph. Use the same reader locally and remotely, and let the
existing source decide which window to accept. Leave synchronous axes,
legends, named data and inline values alone.

FigWig supports integer, float32 and float64 signals. The 256 tracks in
the probe file declare float32. Tile sums use float32, zoom sums use
float64 and the reader computes means in float64. Preserve those means
for transforms, expressions and readout.

One source can refer to many URLs. IntervalUrlSource already normalizes
and deduplicates descriptors, caches handle promises separately from
window cancellation, evicts failed opens and applies the skip policy
when opening files. Keep that behavior. A worker can retain several
handles, receive their ordered IDs together and perform concurrent I/O.
BigWig needs header facts per file to plan a common window and packs one
block. Tabix preserves file boundaries, fields and order. The worker
transport should make neither decision. Defer distributing files across
workers. Validate the design with BigWig after the FigWig demo, before
keeping raw inputs in a worker graph.

## Checkpoint 10c.1. A FigWig reader in the view worker

An explicit worker on a FigWig owner now runs file opening, fetching,
track selection, binning, caching and packing. The existing source plans
windows, checks foreground and prefetch replies and publishes the same
columns and metadata. One lazy worker serves the reader and any table
transforms. A source-only view needs no deferred graph region. Other
source types and the synchronous graph need no new scheduling logic.

Reader messages use independent call IDs. Open returns a handle ID and
header facts. Each read names the handles in order and has its own abort
signal in the worker. The host resolves relative paths against the page
before opening a file. Navigation can abandon a reply without closing
the file. Disposal rejects outstanding calls, including a pending open,
and terminates the worker. Only local readers need explicit file closure.
The worker can finish speculative I/O during a debounced viewport change
before it receives cancellation. The host checks relevance again before
publishing the wider window.

Chrome ran a temporary heatmap against the same local 256-track file
using the production ES bundle and WebGL, plus a separate WebGPU check
in the Vite development build. The first 1,200 rows matched local reads
at both 16,384 bp summary and 64 bp raw resolution. The raw display
expanded to 491,520 bins with prefetch. A delayed request canceled on
return to the previous viewport. A bad track name produced an error
and a valid selection recovered on the same open handle. Forwarding each
range produced 162 progress messages through the expansion to all tracks.
Throttling before posting reduced that run to four. A filter and reader
shared one worker. The demo and data remain outside the repository.

This adds 213 physical production lines net. The reader client and runner
account for 162. Removing them would leave local FigWig reads intact and
would require reverting the placement and entry wiring, with no change to
graph evaluation. All 238 focused tests passed along with Core types,
lint on changed JavaScript, dependency rules, ES and schema builds,
minimal bundle verification and release policy checks.

Review before 10c.2. The reader transport still names FigWig types and
the worker opens only that format. Exercise ordered multi-file reads with
BigWig before settling the contract. Raw columns still go through the
host even with transforms in the same worker. Leave that cost visible
until 10d can bind a computation to the accepted resident window.

## Checkpoint 10c.2. Multi-file BigWig

A single worker serves one logical source. IntervalUrlSource still owns
descriptor identity, reuse, skip policy and window acceptance. The host
chooses a reduction level per file and a common window. The worker reads
the files concurrently and packs the result in region order, then in
descriptor order within each region. A later collector may sort by
genomic position. Canceling a window aborts its reads together and
leaves the handles available for the next selection.

BigWig and FigWig now share handle storage and the same open, read and
cancel messages. Only open needs a format tag. Concurrent opens share
one reader initialization promise. The transport leaves the request
and result types to the reader, so BigWig's choice to combine files
does not require a future Tabix reader to combine them. No scheduler
changes. Net growth was 67 physical production lines, including two
in the BigWig files. Removing worker support for BigWig would leave
the same window code available locally.

In Chrome the ES bundle opened 24 local ENCODE H3K27ac files in one
worker and requested 12 distinct scales at the overview. All 16,817
overview rows and 165,083 detail rows matched local execution. The
detail mixed 14 summarized files and 10 raw files. Reversing the file
order, narrowing to eight and then two files, and restoring all 24
needed no further opens. The demo and data remain outside the repo.

All 239 focused tests passed, including cancellation during a selection
change, skipped opens, empty selection, metadata and file labels across
chromosomes. Core types, changed JavaScript lint, dependency rules, ES
and schema builds, minimal bundle and release checks passed.

A filter shared the worker and returned the expected 16,817 rows. That
run also confirmed the remaining round trip through the host. Checkpoint
10d should keep the accepted raw window in the worker and send it to the
host only when a consumer needs it.

## Checkpoint 10d. Keep the accepted window in the worker

The worker now sends the row count and reader metadata after packing.
The host checks coverage and accepts the candidate by read ID, with
file identity and loaded domain. The same ordered channel carries the
dispatch that installs it. Keeping acceptance separate matters when
a job is still running, a readout is suspended or prefetch starts
before dispatch. A canceled or discarded read cannot replace the
input used by a filter change. The processor assumes a single current
read or prefetch per source. Independent concurrent windows would need
a different lifetime rule.

The existing scheduler takes a resident reference as a primary input.
Ordinary operators and collectors still receive tables. The distinction
between a scheduling dependency and an active export is important.
Walking a worker transform's dependencies must reach the source for
readiness without activating raw input slot zero. A late raw consumer
activates that slot through the same mechanism as a published table.
As with other exports, it stays active after the reader leaves. A
standalone filter on resident input returns its backing columns too.
A source-only view now waits for an export after accepting the window.

Chrome with the production ES bundle and WebGL read 24 ENCODE BigWigs.
At Ascl1 detail the raw export contained 165,083 intervals and 2,311,162
bytes of ArrayBuffer storage. Grouping by sample and 10 kb start bin
and taking maximum score yielded 1,200 rows and 9,600 buffer bytes.
These counts exclude ordinary arrays, strings and message overhead.
Neither the window notice nor the dispatch carried column buffers.
Switching to 1 kb bins yielded 11,573 rows without another read. Raw,
filtered and aggregated results matched local execution. The demo
computes maxima over the selected BigWig levels. These may already
contain summaries. The temporary demo and data stay outside the repository.

Holding the next chromosome's requests, changing bin width and returning
to the first viewport canceled the read. A full trip to the other
chromosome and back reproduced the first result. FigWig published both
foreground and prefetched windows. Headless checks also held a packed
reply, changed a parameter, exercised failure and retry, and attached
and removed a second worker that read the raw data without another
file request.

Net growth was 130 physical production lines. All 6,257 tests passed,
as did workspace type checks, changed JavaScript lint, dependency rules,
the ES build, minimal bundle verification and release policy. Reverting
this checkpoint restores 10c.2's host round trip with both readers
intact. The next test is whether BAM can use the same acceptance and
export path without more scheduler changes.

## Checkpoint 10e. BAM shares the resident window path

The same reader session, acceptance, graph and export logic handled BAM
without scheduler changes. The host resolves the BAM and index URLs,
maps reference prefixes and requests fields and tags. The reader imports
the decoder at open time. Local reads use the existing shared BGZF pool.
A worker decompresses on its own thread. Chrome showed one worker for
the entire alignment track and four pool workers for the local version.
Packing now happens during the read, so packing errors can surface as
read failures before publication.

Two boundaries needed attention.

- Read names and sequences can carry decoder functions. Before sending a
  table in either direction, materialize just the lazy backings reachable
  from that table, including gathered strings. A selected column can still
  require the whole backing. Projecting it away before export matters.
- Each realm starts its own picking ID counter. A read expanded into
  multiple CIGAR blocks can retain its authored identifier all the way
  to picking. Reserve a disjoint range on the host for each worker
  identifier and reuse it across runs. The experimental limit is one
  million rows per operation per run, before expansion when placed ahead
  of flattenCigar. Reservations consume the host's signed ID space for
  the module lifetime. Reconsider this for many short-lived placements.
  Two successive embeds with overlapping local and worker marks produced
  six distinct IDs. Exhaustion and reuse also have regression coverage.

Chrome with the ES bundle and WebGL ran both existing pileups with local
BAM slices. The HG002 window had 10,117 reads and 12,570 CIGAR operations.
The NA12878 HLA window had 215 reads and 190,880 operations. The two
recipes had 35 and 50 steps respectively. Metadata, sampled rows and
viewport readouts where supported matched local execution across 13 and
14 unit views, normalizing generated ID labels but preserving equality.
Changing mapping and base quality reused the window. Moving 10 kb loaded
a new one. Neither dispatch uploaded a raw table. The temporary demo and
data stay outside the repository.

In one headless Chrome run, changing minimum mapping quality on 36
successive animation frames on the long-read track produced 4 frame gaps
over 50 ms with a worker and 36 locally. Both peaked at 167 ms. The worker
ran five updates after initial load and took another 508 ms after the
input loop to observe current readouts. The local run was already current.
Elapsed frame time including settlement was 1.38 s versus 5.13 s. This
exercise measures coalescing as well as computation. It does not isolate
cloning, host collectors, buffer preparation or drawing. Profile those
costs before making an integration decision.

Net growth was 162 physical production JavaScript lines. Enabling the
alignment and table operators grew the ES worker entry by about 7.3 kB
gzipped. The BAM reader and decoder are lazy. All 6,259 tests passed,
as did changed JavaScript lint, workspace type checks, dependency rules,
minimal bundle verification, the ES build, schema generation and release
policy. Reverting this checkpoint leaves the two signal readers and
resident graph intact.

### 10e review. Picking identity and alignment numbering

The fixed ID reservation in 10e must be removed before integration. It
caps each worker identifier at one million rows and consumes a permanent
range even for a short-lived view with a handful of rows. Increasing the
reservation would exhaust the host's ID space sooner.

Preserve inherited picking IDs. An explicit `identifier` before a branch
or expansion lets several graphical primitives represent one composite
mark. Carrying `__uniqueId` into the derived rows lets a point selection
refer to the whole object. Generating a fresh ID for every primitive at
the end of the pipeline would lose that behavior.

The two BAM examples use ID comparisons to detect alignment boundaries
after CIGAR expansion. Even alignments with identical read names need to
remain distinct. A temporary row number within the input window suffices
for this computation. Try `window` with `row_number` before `flattenCigar`,
carry an ordinary `_alignmentId` through the expansion and use it in the
neighbor comparisons. Check block boundaries, arrowheads and tooltips
in both examples. This substitution alone gives no shared picking
identity to the resulting primitives.

Keep automatic picking IDs on the host. For now, reject explicit
`identifier` inside a worker region. A host transform upstream of the
worker can still supply shared IDs if the intervening transforms retain
the column. Creating composite marks entirely from worker-resident data
remains open. Revisit allocation when a concrete use case needs it.

These are follow-up decisions. The 10e implementation and measurements
above still use fixed reservations.

## Checkpoint 10f. Keep picking IDs on the host

Removed the fixed reservation and restored the allocator, identifier
operator and worker recipe to their pre-10e versions. Explicit worker
`identifier` now fails at placement. The host can still assign an ID
upstream of the worker. A regression test selected one host read and
matched its three expanded operations after a round trip through a
worker. A second read stayed unselected.

Both BAM examples now assign a temporary `_alignmentId` with
`window` and `row_number` before CIGAR expansion. This preserves
alignment boundaries and leaves the individual pieces pickable. The
number can change after filtering. Sharing a picking ID across pieces
of an alignment that originates entirely inside a worker remains open.

Compared worker output in Chrome and WebGL with both the new local
specs and the previous local specs. Sampled data and viewport rows
matched at initial load, after quality filtering and after moving 10 kb,
excluding temporary IDs and sequence and quality arrays. Initial
viewport checks covered 263 HG002 blocks and 385 NA12878 blocks,
including arrowhead decisions. Hovered read names matched the picked
data and the tooltip formatter's 30-character display. Each worker
reused its window during filtering and read once more on navigation.

Removed 39 production JavaScript lines. All 72 focused tests passed,
along with Core type checking, changed JavaScript lint, formatting,
dataflow dependency rules, the ES build and release policy.

## Checkpoint 11. Where long-read frames stall

**The largest measured pause is the first access to the worker reply.**
A full mapping-quality change on the NA12878 example took longer to
settle in a worker than locally. During continuous changes the worker
kept the input loop moving by coalescing requests. Individual replies
still stalled the main thread.

### Method

Profiled `35530c5d0` with the 10e local slices, headless Chrome 159,
WebGL and a 1290 × 810 viewport. A temporary Vite build timed operations
on the production ES path. Timed the synchronous worker job up to
`postMessage`, the call itself, the first host read of `event.data`,
Core's reply handler and WebGL mark updates. Used the renderer's existing
profiler for draw submission. All timings below are elapsed milliseconds.
Reading the message captures work Chrome does on access. It does not
isolate all browser transport costs. Buffer updates and draw submission
measure CPU time in the calls, with no GPU completion fence.

Alternated minimum MAPQ between 45 and 0 four times after loading 215
reads. No file requests occurred. Measured from the parameter write
through the first animation callback observing current readouts on all
14 unit views. The gap is the longest interval between animation
callbacks in a trial, including three more frames after readiness.
Medians of eight trials per placement follow.

| Placement | Time to current | Longest gap | Host graph | WebGL mark updates |
| --- | ---: | ---: | ---: | ---: |
| Main thread | 141 | 141 | 104 | 30 |
| Worker | 310 | 152 | 21 | 32 |

The worker spent 87 ms computing and 75 ms posting. Reading the reply
took 85 ms on the host. The subsequent 27 ms reply handler included the
host graph. Coordinate conversion took 10 ms, collect operators 6 ms and
generated identifiers 2 ms. Snapshot creation, installation and observer
notification together stayed below 1 ms. The 32 ms of mark updates
included 3 ms in buffer updates. Draw submission took about 3 ms.
Timings overlap and individual medians need not sum to the total.

- Changing base quality between 0 and 27 refreshed only two of ten
  outputs. First access took 12–13 ms. With MAPQ all ten changed.
- Animated 125 bp pans reused the window with no worker traffic and a
  median longest gap of 19 ms. Moving 10 kb loaded 105 reads, then
  returning restored 215. The median longest gaps were 82 and 124 ms.
- Changed MAPQ once per frame for 36 frames using `(i * 5) % 61` for
  i from 1 through 36. Across three sweeps the median worker run had
  five replies, five gaps over 50 ms, a 161 ms worst gap and 1,317 ms
  to current, including 376 ms after input. The local run had 36 gaps
  over 50 ms, a 142 ms worst gap and 4,701 ms to current.

### What crossed the boundary

The initial batch contained about 7.30 million slots in ordinary arrays
longer than 100, counting shared references once and including holes.
The union of the CIGAR branches accounted for 5.72 million. For example,
the backbone selected 60,443 of 184,463 physical rows. The deletion and
insertion outputs shared the expanded columns. Counting only distinct
ArrayBuffers yielded 5.97 MB and missed the ordinary arrays entirely.

### Temporary export experiments

In a separate run, varied just the outgoing message after computation.
Alternated 45 and 0 five times per variant, discarded the first pair and
took medians of the next eight changes. Reused each converted column by
identity within a reply. The graph retained its original columns.

| Reply | Pack | Post | First access | Longest gap | Time to current |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unmodified | 0 | 75 | 85 | 150 | 305 |
| Drop ten helper fields | 0 | 57 | 64 | 130 | 267 |
| Dense numeric arrays as Float64 | 24 | 50 | 54 | 112 | 267 |
| Also use Core string dictionaries | 33 | 31 | 33 | 82 | 226 |
| Also transfer the new buffers | 32 | 27 | 31 | 82 | 223 |
| Also drop the ten helper fields | 30 | 14 | 17 | 65 | 192 |

Tried ordinary top-level arrays with at least 1,024 entries. Numeric
conversion required a number in every slot. Used Core's existing
`encodeStringColumn` with one dictionary budget per reply. The two
conversions allocated about 24 MB of fresh buffers per full update.
The field removal experiment omitted alignment numbering, neighbors,
intermediate block starts and clip flags. This changes public readout
fields and requires an explicit projection. Sampled rows agreed across
variants on retained fields at initial load and after replay.

In three more sweeps per variant, numeric and dictionary conversion
without transfer reduced the median longest gap from 153 to 88 ms and
time to current from 1,327 to 951 ms. Both still had five gaps over
50 ms. The smaller HG002 case improved only from 37 to 34 ms to current.

**Decision.** Investigate column representation before moving buffer
construction off the host. Try producing suitable native columns at
their source and compare against conversion at export. Preserve sparse
rows, nulls, shared columns and unchanged outputs. Measure memory and
synchronous workloads before introducing any conversion by default.
Keep explicit projection available to authors. These measurements do
not justify a BAM-specific format, a transfer protocol or a renderer
redesign. The temporary probes and bundles stay outside the repository.

## Checkpoint 12. Integration review against master

Three independent reviews covered architecture and deletability, lifecycle
and correctness, and production readiness. Compared `665c5eda1` with
`master` at `99448d166`. Keep the opt-in design. Hold the merge for three
correctness fixes. Reproduce each at the public boundary before changing
the implementation. The review probes were temporary.

### Comparison with the first columnar prototype

The worker runs the same Graph and operators. The host chooses placement
explicitly, retains the final collectors and runs ordinary transforms
without awaiting a worker. The genomic readers share the window path. Adding a reader
does not require recognition of another spec shape in Graph. The first
prototype accumulated competing ways to execute a spec. We have avoided
that split so far. We did repeat one observable failure. Moving a boundary
can change which siblings survive an error.

Production JavaScript grew by 1,480 non-comment lines across Core and App
using the repository counter, excluding tests and test helpers. Core
accounts for 1,473, including 691 in `data/worker`, 176 net in Graph and
200 net in ColumnarViewBinding. Removing the worker directory would still
leave scheduling, readiness and view lifetime changes to unwind. The
checkpoint 7 traversal timings covered a small synchronous graph. They
say little about the cost of first show, mutation or large replies.

### Before merge

1. **Isolate a missing side input.** In Chrome with the ES bundle, give
   two inline rows a shared filter, an aggregate count and a sibling
   lookup whose URL returns 404. With both local, with only the lookup
   in a worker, or with the lookup forced back to main, the count is 2.
   Put both branches in one worker and both strict reads fail. Headless
   inspection showed zero jobs dispatched. `DeferredWork.advance` fills
   every output from the unavailable side before the worker graph can
   isolate it. Duplicate keys inside the worker already behave correctly.
   Try carrying side states through existing graph source slots and
   returning the original failure by slot. Keep region-wide failures for
   lost transport and shared primary input. Check pending, failure and
   recovery, including a lookup with no active reader. Avoid splitting
   the graph by spec pattern or adding a second scheduler.
2. **Preserve local encodings on rejected placement.** Show a hidden
   layer containing a local locus point and a worker child with an
   unsupported identifier transform. After rejection, hide the child and
   show the parent again. The point references `_linearized_chrom_pos`
   without its transform. Hiding the child first yields coordinate 9.
   ColumnarViewBinding applies the encoding rewrites during binding and
   disposes the batch on placement failure. Keep the rewrites with the
   batch until placement succeeds, then apply before initializing views.
3. **Release cancelled App actions.** Reveal a hidden sample track, hold
   the first worker reply and abort the action. The caller stays pending
   because SampleView waits for the entire initialization batch before
   its abort-aware readiness check. Reuse `awaitWithAbort` from
   `utils/readyGate.js` for that wait. Verify a later intent can proceed
   while the shared initializer remains alive for other consumers.

### Follow-ups and limits

- A rejected first computation restores visibility but leaves the view
  initialized. A second show with unchanged duplicate lookup keys succeeds
  with unreadable data. This reproduces the checkpoint 5e limitation.
  Guard repeat shows against the same failure and check recovery with
  corrected inputs. Treat this separately from failed placement.
- Undoing a filter can restore both rows and lose the selection of row 2.
  Local execution also lost the selection. ParamProvenanceBridge resolves
  stored keys against a ready snapshot before the new filter propagates.
  Investigate App ordering separately, including bookmark restoration.
- Simplify the duplicated recipe conversion and single versus multiple
  output reply shapes. Keep the compact filter result. Release cached
  inputs and parameters on terminal client failure. Remove the obsolete
  lab demo reference in the architecture notes.
- Vite built the source worker with both default and ES worker formats.
  The default build bundled readers together. ES produced lazy chunks.
  Retain the experimental placement limits and explicit errors. Repeat
  the package smoke checks after the fixes.
- Keep large reply optimization in [#879](https://github.com/genome-spy/genome-spy/issues/879).
  Checkpoint 11 measured fewer stalls during continuous interaction and
  substantial remaining host work on a full reply. Leave GPU buffer
  creation and collector ownership alone for this integration.

## Checkpoint 13a. Isolate missing worker side inputs

A missing lookup URL used to fail an unrelated output before dispatch.
Reproduced with a shared filter and two children. Explicit worker placement
on the lookup would start a second worker and mask the bug, so the test
inherits placement. The existing worker graph now propagates pending and
failed side sources. The host resolves a failed slot to its original error.
Only a missing primary or a broken transport blocks the region as a whole.

Readiness follows the view's own lineage. A running sibling cannot keep
initialization waiting for a source that has yet to publish. A source
reset can dispatch a pending update before the replacement arrives.
The job still covers the region and its successful outputs can retain
their snapshots. The client remembers one sent request for all deltas
and releases it on disposal.

Verified the 404, pending reload, recovery and independent snapshot in
the headless engine. The two focused suites passed 44 tests. Core
TypeScript and lint on the changed files passed.

## Checkpoint 13b. Keep locus rewrites with the binding batch

The regression test showed a hidden layer with a local locus point and
an unsupported worker identifier. After rejection, hiding the worker and
retrying exposed a missing generated field in the local point's accessor.
The binding now collects the rewrites during the synchronous walk and
applies them after successful placement, before initializing marks.
Concurrent batches keep separate arrays across the lazy import.

The accessor now returns coordinate 9. The focused worker, binding and
mutation suites passed 99 tests. Core TypeScript and focused lint passed.

## Checkpoint 13c. Cancel the caller waiting for first show

Held a hidden sample track's first worker reply. Aborting the first
action left it waiting for the initialization batch. Reused the App's
abort-aware promise helper around that wait. Cancellation now rejects
before the held reply arrives. A subsequent action succeeds with the
original reply and sees the track's row.

The four focused suites passed 34 tests. App source, test and public
TypeScript checks and focused lint passed.

## Checkpoint 13d. Simplify the worker boundary

Recipe construction now reads the authored transform and facet bindings
directly from the origins available at placement. The binding no longer
builds an intermediate recipe with operator objects. A successful job
returns an array in collector order, even for one output. An execution
error affects the job. Failures within the array affect individual
outputs. Compact filter replies still transfer selections and the client
reconstructs the single result against the sent request.

The seven touched runtime modules went from 2,921 to 2,904 physical
lines. The main gain is removing an intermediate conversion, one
retained request reference and the special case for single results in
the graph. The 218 focused tests and Core TypeScript passed. All 6,262
workspace tests passed, along with lint, the dataflow dependency check
and release checks. The existing experimental feature changeset covers
the fixes and the fixed release group retains its minor bump.

## Checkpoint 13e. Verify the packed worker

The package build picked up the columnar worker test fixture. Its mock
inferred a private Vitest type that could not be named in declarations.
Excluded test directories from source copying and declaration generation.
Development TypeScript checks still include the fixtures.

Built Core and unpacked the npm tarball. Verified the worker entry and
declarations were present and the fixture directory was absent. Vite
built the packed source worker in IIFE and ES formats. Webpack also
built it. Chrome ran the packed ES bundle with WebGL and a real worker.
The independent count was 2 in all four placements from checkpoint 12
during a lookup 404. Only the dependent lookup was unreadable.

The three integration blockers are addressed. Repeated visibility after
a failed computation, App selection restoration across filter changes,
and large worker replies remain separate follow-ups.

## Checkpoint 14a. Add BigBed without changing worker scheduling

BigBed used the same placement, reader channel, resident input and
acceptance as the other three interval formats. Only the format union
and lazy reader switch needed entries outside the source implementation.
Moved the coordinate writer beside its sole caller so the worker does
not need IntervalUrlSource. The source and reader total 456 lines,
compared with 454 in the old source, and the move removed 14 lines from
IntervalUrlSource. No new graph, scheduler or message behavior.

The single-file fast path still writes typed coordinates and numeric
fields directly. Mixed schemas and multiple files use the existing row
packer, preserving missing fields, region order and descriptor order.
The review found that scalar writers could misread AutoSQL integer
arrays even on the local row path. Routed arrays through the BED parser
and removed the parser mock. The two-file test covers sparse fields,
array values, metadata and order on both sides. A summary test checks
that raw feature columns stay in the worker. As with other resident
windows, host dictionary hints do not run on the raw input.

Chrome used WebGL and the packed ES bundle with a localhost range
server reading the existing 3.4 GB ENCODE BigBed in place. For chr17
7,664,000–7,706,000 with a 50 kb window grid, both placements made ten
range requests and returned 4,390 features with minimum start 7,650,037
and maximum end 7,749,984 in the loaded window. The worker ran the
aggregate. This checks parity, not throughput.

Passed 201 lazy source and worker tests, Core TypeScript, focused lint,
dataflow import checks, the package build, schema and release checks.
The experimental feature note now includes BigBed. A separate Core
patch note covers the array correction. The release group remains minor.

## Checkpoint 14b. Can an eager URL source run in a worker?

**Yes for computation. The open question is which object owns the
worker when several views share a URL.** Keep eager URL loading local
in this release. The four interval readers can proceed as experimental
support. Their ownership does not change with the order of URL consumers.

### Browser experiment

Used temporary copies of the packed sources from `7719231ec`, Vite,
Chrome, WebGL and a localhost HTTP server. The control was the unmodified
packed ES bundle. The probes used the normal view spec, placement,
UrlSource, worker graph, readouts and public mutation API. No probe
code or additional grammar is in the package.

For a single built-in CSV, the host normalized descriptors, resolved the
fetch URL relative to the document, chose the format and controlled the
load signal. The experiment extracted the existing `loadResponse` and
used `readDelimitedColumns` inside the worker. A read needed no open file
handle. The existing channel carried request IDs, cancellation, activity
and acceptance. A read returned the count and an ID. Acceptance attached
the original file URL to the worker block and omitted genomic coverage.
The same graph dispatched a filter and an aggregate over that resident
input. No changes were needed to Graph or DeferredWork.

The input had columns x and name with x from 0 through 49,999. A filter
of x >= 0 returned count 50,000 and sum 1,249,975,000. Moving the cutoff
to 5 returned 49,995 and 1,249,974,990 without another fetch. Replaced
a delayed response with a gzip CSV. Count 3 and sum 24 survived the late
response. A 404 reported the request phase, and a subsequent URL returned
count 2 and sum 23. Both probes matched local execution. The worker
probes logged the load error twice. Loader errors already reported on
the host must be distinguished from deferred transport errors before
shipping. A source-only read preserved the file URL and returned both
rows with their names.

### What sharing changes

Observed messages for the first 50,000-row summary. A transfer here
means a table in a message, independent of how the browser clones it.

| Placement | Workers | Full tables sent | Final result |
| --- | ---: | --- | --- |
| Current host loader and worker transforms | 1 | Host to worker | One row |
| Reader and transforms in the declaring view's worker | 1 | None | One row |
| Source-owned reader and separate transform worker | 2 | Worker to host, then host to worker | One row |

- Two independent view declarations with the same literal URL normally
  share a single source. The control made one request and let the user
  remove the summary while a raw view continued to read both rows. This
  worked in either declaration order and with a late raw consumer.
- For the combined worker probe, relaxed the unshared-source guard.
  With the summary first the raw view activated a second export without
  another fetch. A late reader also worked. Removing the summary then
  failed because the surviving source still depended on the aggregate's
  fixed region. Declaring the local reader first, or requesting a second
  worker on the same URL, failed placement. These failures belong to the
  probe. They are reasons to keep the current ownership check.
- In the second probe the source registered its own worker disposer and
  occupied a region by itself. Both orders, a late reader and two worker
  declarations shared one download and allowed removal of the summary.
  A summary alone still paid for sending all the rows in both directions.

### Decision

Use the shared execution engine. Keep source lifetime and placement
separate. A private source can share a region with its transforms. A
shareable source cannot safely belong to the first view that happens
to request it. Counting consumers at launch misses later insertions.
For a future eager implementation, start with an explicitly private
source or an existing scope that already guarantees private ownership.
Preserve the current path for shared URLs until a source-owned design
justifies the transfer cost. Compare that cost with local parsing before
adding another default worker.

The probes covered single-file CSV, including URL expression changes.
They did not establish support for arbitrary registered readers, skipped
or multi-file descriptors, projected binary reads, dictionary hints or
progress timing. The current acceptance message assumes one block.
An eager production path would need to preserve the ordered file and
block structure of `sourcePublication.js`. No reason emerged to add
file-format logic to the scheduler or move final collectors.

## Checkpoint 15 baseline. Cost of removing worker support

At `2c08c06fd` relative to `99448d166`, Core and App runtime JS grew
by 1,476 production lines (+2,499 / −1,023). This excludes tests and
helpers, types, configuration, comments and blank lines. Of those, 737
belong to worker modules and entry points and 214 to dedicated columnar
modules. Of the remaining 525, Graph accounts for 179, ColumnarViewBinding
189 and sources 117. Shared reader extractions can survive removal.

In a local Node microbenchmark with 32 collectors, four transforms per
chain and one row, median cache hits were 1–5% slower over three runs.
Parameter invalidation varied within 1.4% in either direction. The
absolute differences were under half a microsecond per pass. These are
graph traversal measurements only.

## Checkpoint 15. Make deferred execution easier to remove

The shared Graph pulls inputs and owns caches, value safety, dependency
walks and publication in one synchronous settlement. Keep that contract
for the host and the graph used inside a worker. Keep the existing
displayable versus current distinction for mixed local and remote chains.
Avoid a parallel graph, an interface per scheduler phase or a second
binding. The placement import is already conditional.

- Let placement supply the region planner to Graph when it installs a
  region. Keep graph maps private and check inputs before attaching any
  boundary. Let DeferredWork own request and reply types and the logic
  that advances all slots on a pull. Check whether ordinary ES imports
  and the worker itself can drop the deferred scheduler.
- In ColumnarViewBinding try moving the per-region callbacks, completion
  queue and URL attribution across replies into the lazy placement code.
  Keep a single owner of flush, publication, observer errors and teardown.
  Prefer removing state over adding a host interface. Reject extra
  indirection if it just redistributes the same decisions.

Compare the production line diff against master and the total change
against 2c08c06fd. Check static imports, synchronous traversal, nested
workers, suspended consumers, failed sends, URL replacement, insertion
rollback, App readiness and disposal. Build and exercise the packed ES
bundle with a real BigBed reader and its local equivalent. Update the
architecture note and journal with the remaining removal steps.
No grammar, public API, transport or source changes.

`refactor(core): load deferred execution with worker placement`

## Checkpoint 15 result. Load the scheduler with placement

Kept one synchronous graph and one publication pass. Placement now
supplies the region planner at installation. The planner builds a
candidate with its slots. Graph checks value dependencies before
assigning ownership. DeferredWork owns the reply types and publishes
its slots together. The table client takes a recipe plan and a completion
callback and no longer needs the view binding.

The plan review called out late local lookups that activate two existing
exports. WorkerBindings therefore lives across batches. Disposal removes
only the affected handles. It tracks callbacks and URL attribution. Keep
the completion queue with other pending inputs so failed sends can request
settlement without flushing recursively. Keep the first-publication wait
by readout notification for observer failures and insertion rollback.
The binding reuses the already resolved source or producer for placement
and coordinate lookups. Local-only bindings allocate none of the three
worker maps.

### Cost and verification

- Graph shrank by 21 production lines and ColumnarViewBinding by 35.
  Against master the pair now contributes 312 net lines, down from 368.
  Outside the dedicated modules the branch adds 469. The isolation costs
  25 net lines overall, bringing Core and App runtime JS to +1,501 by
  the baseline counting policy.
- In Chrome the packed ES bundle loaded the planner and scheduler only
  in the placement chunk. The main-thread BigBed case fetched 1,233,836
  bytes of uncompressed JavaScript, down 4,283. The worker entry shrank
  by 3,603 bytes. UMD still inlines the dynamic import. Both placements
  in both builds read ten ranges and agreed on 4,390 features with
  bounds 7,650,037 and 7,749,984.
- A repeat of the traversal probe was within 1% of master for both cache
  hits and parameter invalidation. The full suite passed (6,265 tests),
  along with Core and App type checks, lint, dependency rules, Core build,
  package and release checks.

### Removal decision

Keep this split. It removes an actual import from two execution paths.
Stop short of abstracting traversal, settlement or the binding lifecycle.
To withdraw worker support, first retire the experimental execution
property, factory, package entry and browser wiring. Remove placement,
clients and deferred modules along with graph installation, region
traversal, resident inputs, completions and progress. Simplify the binding
and readout waits, including App consumers of strict readiness. Preserve
ordinary debounced replays, the shared source readers and independent
source fixes. Deleting the worker directory alone would still leave
incorrect publication and lifecycle assumptions in shared code.

## Checkpoint 16. Compact large worker replies

In the long-read App example, crossing a detail threshold could return
4,483 logical rows backed by 22.6 million slots in ordinary arrays.
Chrome spent 387 ms reading that message on the main thread. The earlier
lab demo projected fields and packed typed buffers specifically for BAM.
The general worker had retained the whole physical storage of selections.

The [reply packer](../../packages/core/src/data/worker/packTable.js)
now gathers rows from record blocks of at least 512 rows when fewer
than two thirds survive. It packs large dense numeric arrays, eligible
string dictionaries and lazy string row mappings. Only fresh buffers
are transferred. Identical columns with the same selection share the
packed result in a reply. Different selections can each require a copy.
Nested and lazy columns can still retain their backing data. The lone
filter over host storage continues to send just its indices.

Plan review identified sparse numeric arrays and signed index overflow.
Use indexed reads to detect holes and Float64 for mappings that can
contain both negative padding and unsigned row numbers. A structured
clone test checks shared exports, a second selection, file provenance,
repeated rows, missing cells, nulls and another reply from retained data.

### Zoom check

Ran App in headless Chrome at 1460 × 840 with the same local NA12878
slice. Timed consecutive animation callbacks during seven 270 ms zooms
with 1.4 seconds after each for the worker and subsequent frames. Compared
the previous worker with the branch on separate local Vite hosts.

| Target span | Previous maximum gap (ms) | Packed maximum gap (ms) |
| ---: | ---: | ---: |
| 3.4 kb | 89 | 18 |
| 13 kb | 151 | 18 |
| 52 kb | 420 | 18 |
| 9 kb | 400 | 18 |
| 136 bp | 139 | 40 |
| 2.5 kb | 91 | 18 |
| 136 bp | 125 | 38 |

At 52 kb the first read of the full reply went from 390 to 0.9 ms.
Separate runs matched screenshots, counts and sampled rows across all
ten exports at launch, 52 kb, 9 kb and the return to 136 bp.

These are single-run frame gaps. They do not measure GPU completion,
peak memory or general throughput. A separate gather-only probe still
had a 132 ms gap on return to 136 bp. Packing dense results takes
additional worker time and temporary memory. Keep the thresholds
experimental. [Issue #879](https://github.com/genome-spy/genome-spy/issues/879)
tracks the upstream opportunity to preserve typed columns through expansion.

## Checkpoint 17. Playground and development servers

Playground and the Core and App development pages, including both screenshot
harnesses, pass a Vite worker factory to embed. Placement stays opt-in. The
library entries still leave deployment to embedders. Playground builds ES
module workers so that the dataflow worker can import readers on demand.

In Chrome, the ordinary point example started no dataflow worker in any of
the three hosts. Both BAM examples made range requests in the worker when
given `"execution": "worker"`. The local demo middleware supplied specs and
BAM URLs only. Both screenshot harnesses reached ready with the short reads.
A production Playground build served under a nested path fetched the BAM
index and ranges and released the dataflow worker after an edit. The editor
language service stayed alive. A Playwright test checks a formula's resulting
scale domain and worker disposal when replacing the preview.

## Final review before retirement

Headless checks against the tree of master at `164562a18` and the integration
branch at `6d2f180b3` reproduced both remaining lifecycle issues with local
execution. The integration branch also reproduced them with simulated worker
transport. Undo and saved-state restoration kept the key but resolved it
before the filter exposed its row ([#881](https://github.com/genome-spy/genome-spy/issues/881)).
A second show after a duplicate-key failure resolved with unreadable data
([#882](https://github.com/genome-spy/genome-spy/issues/882)). The branch
restores the original visibility on first failure. Correcting the input
restored readable data in all three cases.

The [final disposition](async-subgraph-plan.md#final-disposition-for-pr-880)
closes the experiment. Keep these notes in PR history and use the
[worker guide](../../docs/api/worker-execution.md) for current behavior.
