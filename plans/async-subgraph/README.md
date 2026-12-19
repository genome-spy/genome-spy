# Async subgraphs in GenomeSpy

**Conclusion through checkpoint 17.** Keep worker execution experimental and
opt-in. A worker can run a single expensive transform or handle BAM reads and
transforms across several pileup layers. The strongest case is a large input
that stays in the worker across many interactions and produces small results. A
worker can keep the interface responsive even when it takes longer to produce
the final answer.

## What held up

A view requests a dedicated worker with `"execution": "worker"`. The unit of
work is a **fixed, connected part of the dataflow**. It can span several views.
Execution follows the primary data input, including a named table. A child can
return to the main thread or start a second worker. Data between workers
currently travels through the main thread.

The host resolves dependencies and parameter scopes when binding views. The
worker rebuilds the selected operations using the same synchronous columnar
engine. The host keeps viewport decisions, final collectors, axes, picking, GPU
buffer preparation and drawing. The brush can therefore follow the pointer
immediately while a histogram catches up.

The [sales example](journal.md#checkpoint-3e3-one-table-worker-for-three-demos)
combined a changing price list, a lookup and two summaries using the same worker
implementation as brushing. Later,
[BigBed](journal.md#checkpoint-14a-add-bigbed-without-changing-worker-scheduling)
joined FigWig, BigWig and BAM without changing the scheduler or message format.

## What the experiments taught us

**[Let work finish](journal.md#checkpoint-1-keep-the-count-visible).**
Invalidating every result on every pointer movement left a blank count
throughout a drag. Keeping one calculation running and only the latest request
queued gave useful intermediate results and the correct final count. A reply for
a replaced dataset or removed view must still be discarded.

**[Separate display from freshness](journal.md#checkpoint-3c-separate-display-from-freshness).**
Two histograms can briefly disagree without interrupting a gesture. A lookup
combining an old count with a new one can produce an answer that was never true.
Keep the last usable marks visible, require current inputs for joins, and make
synchronous data reads fail clearly while results are pending. Put related
summaries in one worker when they must advance together.

**[Test failures across placements](journal.md#checkpoint-13a-isolate-missing-worker-side-inputs).**
A missing price list once broke an independent count only when both branches
shared a worker. Returning each output's own success or failure in one reply
preserved the count. The
[first columnar prototype](journal.md#review-after-3e3-lessons-from-the-first-columnar-experiment)
had a similar failure with a formula after a fork. Moving the boundary should
preserve errors, recovery and surviving branches as well as final rows.

**Keep the reader close to the computation.** The host chooses and accepts a
genomic window. The worker retains the accepted data, so a late read cannot
displace the input of an ongoing filter change. In the
[24-file BigWig test](journal.md#checkpoint-10d-keep-the-accepted-window-in-the-worker),
165,083 intervals yielded 1,200 summary rows. Rebinning required no new read. A
raw table stays in the worker until an external reader requests it. Once
activated, that export remains active until disposal.

## Where the time went

| Experiment                                                                         | Observation                                                                                                                                                                                          | Implication                                                                            |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [Long-read quality changes](journal.md#checkpoint-11-where-long-read-frames-stall) | Before packing, median time to a current result was 141 ms locally and 310 ms in a worker. Across 36 continuous changes, the median run had 36 frame gaps over 50 ms locally and five with a worker. | Measure interaction and time to the final result separately.                           |
| [Unchanged sibling](journal.md#checkpoint-7-reuse-unchanged-worker-results)        | For 200,000 rows in ordinary arrays, reusing an unchanged table cut mean update time from 8.88 to 0.19 ms, excluding rendering.                                                                      | Compare with the last result the host accepted. A sent reply may have been discarded.  |
| [Long-read zoom](journal.md#checkpoint-16-compact-large-worker-replies)            | At 52 kb, packing reduced the maximum frame gap from 420 to 18 ms. Returning to 136 bp still showed gaps of 38–40 ms.                                                                                | Profile the first access to the message on the main thread, including deserialization. |

The [early BAM demo](journal.md#checkpoint-3b2-run-the-long-read-pileup)
projected fields and packed typed buffers. The general worker could send 22.6
million array slots behind just 4,483 logical rows. Gathering selected rows and
transferring fresh packed buffers recovered much of the smoothness without a
BAM-specific protocol. The zoom figures come from one Chrome run per variant on
a local slice. Frame gaps measure intervals between animation callbacks. GPU
completion and peak memory were outside the test.

## What to keep from the process

Small, playable checkpoints changed the design. Continuous dragging exposed
blanking that a final count assertion missed. Moving the same calculation
between threads exposed inconsistent failures. Repeating the zoom test on the
general implementation exposed a cost the specialized demo had hidden. Keep a
synchronous comparison and test a second, unrelated workload before turning a
successful experiment into a shared abstraction.

## Where to draw the line

- **Keep the synchronous path small.** The ES build loads the planner and
  scheduler on demand. At
  [checkpoint 15](journal.md#checkpoint-15-result-load-the-scheduler-with-placement),
  a small traversal probe was within 1% of master. Graph and view binding still
  accounted for 312 net production lines. Removing workers would also require
  revisiting readiness, mutation and App waits.
- **Respect ownership.** Live views can attach to existing outputs, including
  `publish`, but cannot splice new transforms into a running worker. A
  [CSV probe](journal.md#checkpoint-14b-can-an-eager-url-source-run-in-a-worker)
  showed why eager URL loading stays local. A shared source must outlive
  whichever view requested it first. Picking IDs likewise need a common host
  allocator. Temporary alignment numbers only group rows for computation.
- **Check lifecycle edge cases.** The
  [integration review](journal.md#checkpoint-12-integration-review-against-master)
  flagged two follow-ups. Showing a view again after a failed computation can
  leave it unreadable. Undoing a filter can lose a selection even in local
  execution.
- **Profile before moving more work.** Measure memory and investigate
  [typed columns through expansion](https://github.com/genome-spy/genome-spy/issues/879)
  before moving collectors or GPU buffer construction. Asynchronous row access
  and arbitrary asynchronous transforms remain open design questions.

## Further reading

- [Worker guide and runnable example](../../docs/api/worker-execution.md) ·
  [Current architecture](../../packages/core/docs/architecture/views-and-dataflow.md#experimental-worker-execution)
- [Original plan](async-subgraph-plan.md) ·
  [Initial investigation](investigation.md) · [Execution](execution.md) ·
  [Worker design](worker.md) · [Source experiments](sources.md)
- [Experiment journal](journal.md) records the measurements and decisions. The
  early demos and their private APIs live on `codex/async-subgraph-lab` at
  `59d0632d0`.
