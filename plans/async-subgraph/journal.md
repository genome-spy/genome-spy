# Async subgraph experiment journal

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
