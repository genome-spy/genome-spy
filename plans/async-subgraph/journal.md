# Async subgraph experiment journal

The [plan](async-subgraph-plan.md) describes the next experiments. This journal
records what happened and why we changed direction. The first entries were
reconstructed on 2026-12-18 from the [initial probes](investigation.md),
implementation reviews and browser runs.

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

2026-12-18 · [Brush and count](http://127.0.0.1:5182/)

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
