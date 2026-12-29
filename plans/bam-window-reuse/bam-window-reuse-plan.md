# Reuse a covered BAM window (#890)

The experiment against 563729381 showed that a cache consulted after the
debounce still parsed 638 MD tags during the 700 ms ONT zoom. Selecting the
exact aligned interval before expansion reduced this to 138 in the prototype.

## Design and milestone

Target one Core performance change,
`perf(core): reuse covered BAM windows before mismatch expansion`.

- IntervalUrlSource owns the latest logical coverage and the debounce. Allow a
  source to satisfy a covered interval synchronously before debounce, cancelling
  obsolete work. Keep ordinary scheduling for all other requests.
- BamSource owns one accepted physical window. Invalidate it on changes to the
  backing data. Use the same logical interval and publication as a fresh query,
  selecting from the original block each time, including on zoom out. Restrict
  reuse to dynamic windows with no requested source statistics and single-contig
  integer coverage initially. Other cases take the normal path.
- Follow @gmod/bam appendInRange semantics, including reads crossing the left
  edge and zero-length spans. Preserve order and data using finishFilter. Apply
  selection wherever the block lives. For a worker, use the existing ordered
  resident acceptance channel with an optional reader-owned selector retained
  only for the accepted ID. Keep any unaccepted candidate separate. No graph,
  renderer, transform grammar or public API changes.
- On a miss keep the prior publication during normal loading. Never publish a
  subset as covering an interval outside the accepted one. Check whether
  parameter-only updates cause unnecessary work while waiting. Avoid changing
  general pending semantics. Validate stale requests, return to cached data,
  empty results, URL changes, projection, metadata and local/worker parity.
- Verify with focused Vitest tests and replay the ONT zoom and pan using the
  same cached HTTP ranges on WebGPU. Compare data, rendered output, compute,
  transfers and latency. Reject changes that only save network reads but retain
  overview expansion. Record limitations. Include a patch changeset.

## Outcome

Implemented as a reader-provided selection on an accepted window. The interval
loader keeps the coverage and selector together until invalidation, failure,
disposal or the next successful read. The worker keeps the selector separate
from pending reads. Returning to the cache cancels both queued and in-flight
I/O, including a queued read that also covers the new viewport. The public
grammar, graph and renderers are unchanged. See
[measurements and limits](journal.md).
