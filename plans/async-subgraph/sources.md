# Worker-resident interval sources

Continue the [async subgraph plan](async-subgraph-plan.md) after checkpoint
9b. Keep the feature experimental. Do not merge before a source and its
downstream transforms can share a worker without bringing the input table
through the host. GPU buffers and final collectors remain local.

## Decisions to test

The [binding](../../packages/core/src/data/columnarViewBinding.js) creates
sources before it places transforms. The source owns a view, resolution,
listeners, parameter expressions and loading state. Keep those on the host.
[IntervalUrlSource](../../packages/core/src/data/sources/lazy/intervalUrlSource.js)
already normalizes URLs, handles skipped descriptors, invalidates coverage,
debounces requests, discards aborted results and disposes pending handles.
Keep one implementation of those rules. The unit of remote execution is a
read against a retained reader, with a window described by plain values.

For FigWig, open a reader and keep the bin cache beside it. Return small
header facts for host planning. Resolve parameters and chromosome spans
on the host. Run track selection, batched reads, aggregation, clipping and
packing together. Do not clone reader objects, closures, progress callbacks
or live signals. A window plan can cross a message channel. Its executor
gets a local signal and progress hooks. A local call uses the same executor.
Keep one cache budget per source. Exercise A to B to A URL changes
with identical coordinates because cached bins do not include a reader
key. Preserve exact and summary mode, missing values, finite zero, track
order and descriptor fields.

The host owns visible coverage and metadata. FigWig can publish a second,
larger window from background work. Keep checks for cancellation, current
resolution, active window identity, visibility and domain coverage at
publication. A failed prefetch does not poison foreground status. A failed
read is retryable. Reader lifetime extends beyond any individual read.

The [BAM lab](journal.md#checkpoint-9b-separate-the-lab-from-integration)
demonstrated why accepting a read and using it in a computation are
separate. A late read must never overwrite a resident input still used
by a parameter update. Use one ordered channel per region. Bind a job to
the accepted window identity and retain the prior window until replacement
is accepted or the source closes. Preserve the existing graph scheduler.
Do not pass a fake empty table to graph consumers or invent a parallel
renderer readout. An empty successful window is real data.

## Checkpoints

### 10a. Simplify the existing worker dispatch

Keep the active job and replaceable queued demand private to DeferredWork.
The binding needs a dispatch or an idle transition for URL attribution.
Do not announce each replacement of the queued request. Check the brush,
suspension, transport failure, nested lookup, current URL failures and
unchanged exports. No public changes.
`refactor(core): keep queued worker demand inside the scheduler`

### 10b. Prove the FigWig execution boundary before adding a protocol

Extract one view-independent execution path shared with the existing
FigWig source. Run existing loader tests and a worker probe using actual
data, comparing columns, summaries, cache reuse, bytes and a downstream
reduction. Measure repeated requests separately from opening. Check that
the worker import does not register a source or pull in the view hierarchy.
Keep large inputs and temporary probes out of the repository. Record the
evidence and pause to review the boundary before wiring placement.
`refactor(core): separate FigWig window execution from viewport demand`

### 10c.1. Place a FigWig reader through the view grammar

Allow `execution: "worker"` on a view owning a FigWig source, including
a view with no authored transforms. Preserve existing behavior for other
sources with worker transforms. Keep axis data local. Reject unsupported
ownership combinations clearly before I/O. Use the existing worker factory
and lazy module loading. Start with one owner, one reader session and one
worker. Open handles separately and pass an ordered list of handle IDs
with each read. Retain the descriptor cache and skip decisions in the
controller. Resolve relative URLs against the document before opening.
For this checkpoint return the packed block to the host even when the
same worker then runs transforms. This extra round trip is temporary.
Bind placement before source activation. Keep synchronous paths
free of worker message handling. Test current and aborted results, URL
replacement, failure, progress, prefetch, disposal and a hidden first show.
Update grammar guidance and the existing changeset. Demonstrate zooming,
panning and track changes with a real source.
`feat(core): execute FigWig window reads in a view worker`

Pause for a playable demo and architecture review before continuing.

### 10c.2. Validate multiple handles with BigWig

Place a whole logical source in one worker. Have the host plan one
window from the per-file reduction levels. Read concurrently and pack in
descriptor order. Check overlapping URL sets, descriptor fields, partial
open failures with skip enabled, cancellation, different zoom levels,
metadata and the empty selection. A subsequent Tabix reader must still
be able to publish distinct files. Keep the existing file semantics.
Review how much format-specific transport was necessary and simplify
before adding more readers. Update the supported sources in the docs.
`feat(core): read multi-file BigWig windows in a worker`

### 10d. Keep the raw table with the worker graph

A worker source supplies the retained graph directly. A raw consumer is
an ordinary eligible export. Activate it only on external demand, using
the same slots as derived outputs. The runner already assigns the
input slot zero. Preserve file provenance and loaded domain. A compact
filter reply needs a local backing table. Return a self-contained result
when the input is resident. Verify source-only, aggregate-only,
a late raw reader and a nested worker. Inspect messages in both directions
and compare to local rows. Exercise A to B to A navigation, changing
parameters during a read, removal, failure and retry. Preserve host
coverage, source metadata and strict readout freshness. Document ownership
and the rollback point. Stop if this needs a second scheduler or a second
dataflow engine.
`feat(core): retain source windows alongside worker transforms`

### 10e. Apply the same mechanism to BAM before integration

Reuse the reader lifetime and request channel with BAM's index, chromosome
mapping, field projection and packing. Compare a local pileup and the
private long-read case. Check lazy imports and decompression concurrency.
Avoid importing the lab's private handles or its custom placement API.
Document supported operators separately from supported sources.
`feat(core): run BAM window processing in source workers`

For the integration decision compare CPU time on the host, long frames,
transfer volume, retained memory and time to the current result. Check
App sample visibility and grouping, restored selections, both renderers,
browser ES, source bundlers, no new UMD requirement, full tests and release
checks. Revisit shared sources, unsupported transforms and cancellation
granularity explicitly. Revert the placement adapter if needed while
retaining the independent readers and existing table workers.

## Checkpoint 14. Check generality before a merge

### 14a. Add BigBed to the existing window readers

Move opening, range reads and both BED parsers into a view-independent
reader. Keep descriptor ownership, the genome, status, cancellation,
metadata and publication in BigBedSource and IntervalUrlSource. Preserve
the fast single-file columns and the fallback's chromosome and file
order, descriptor fields and sparse values. Check real BED array fields
before selecting the scalar fast path. Use the existing packer for
row results and keep the explicit row consumer path testable. Reuse
the existing reader slots and acceptance handshake. No new graph,
scheduler or renderer behavior. Compare local and worker results for
a single file and multiple files, including a summary that leaves the
input in the worker. Exercise a real BigBed locally in Chrome. Update
embedding guidance, execution JSDoc and the existing feature note.

`feat(core): read BigBed windows in a view worker`

### 14b. Probe an eager CSV source

Try a real fetch, parse and aggregate with a built-in CSV reader in
a dedicated worker. Compare local rows and summary, failed loads and
replacement. Reuse the column parser and the retained worker graph.
Inspect what crosses the boundary, especially file identity and the
absence of a loaded domain. Eager URLs can share a source by identifier,
unlike the private interval readers. Preserve existing sharing, parameter
scope, progress and attribution. Do not silently duplicate a shared
fetch or route arbitrary registered readers to another runtime.

This is a feasibility decision. Keep a narrow probe outside production
if fitting eager loads would require fake windows, changes to sharing
or a second implementation of URL semantics. Record the evidence,
what can be reused and what remains missing. If production integration
is small, test the real placement through the spec and document exactly
which inputs qualify. The plan review identified file identity, optional
coverage and shared URL ownership as the decisive checks.
Verify the packed worker and run the relevant
repository checks before reassessing the experimental merge.

`chore(core): record the eager source worker experiment`
