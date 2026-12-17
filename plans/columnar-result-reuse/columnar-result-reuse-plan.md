# Reuse intermediate columnar results

A replayed source can supply identical records in newly packed columns.
Matching by URL or coordinates risks stale values. Let the source identify
an immutable publication with an opaque object. Use weak keys so the graph
does not extend the lifetime of an evicted window.

## One milestone

Implement `perf(core): reuse intermediate columnar results on source replay`.
Keep the existing fast path for unchanged dependencies. Reuse a successful
table on replay only when its operator opts in and its side inputs and
parameters match. Give each new result a fresh downstream identity. Exclude
volatile expressions, deferred work and value outputs.

Verify a lookup, formula and aggregate pipeline across window changes.
Check fresh collector revisions, changed dependencies and random draws.
No new spec option or migration is required. The source controls retention.
Review how much extra memory the intermediate tables warrant, and which
additional operators can safely opt in.
