# PR 1 · Final collection in dataflow workers

[Tracker #900](https://github.com/genome-spy/genome-spy/issues/900) ·
[ID prerequisite #902](https://github.com/genome-spy/genome-spy/pull/902)

## Scope and ownership

Move eligible unit views' generated locus conversion, automatic record identity
and final grouping/sorting into the **existing** worker region. Keep this order,
even when ID order happens to match sort order. The worker's graph retains the
final snapshot. Return the completed table to the existing host readout. Local
execution, mixed consumers, Canvas, WebGL, WebGPU, SVG and the App keep
synchronous access. No renderer, public API, grammar or persistence change.
Leave domains, x indexes, GPU packing, readback, projection and omitting tables
to the later work in #900.

Start from
[Core dataflow ownership](../../packages/core/docs/architecture/views-and-dataflow.md#experimental-worker-execution).
Like the operator fusion described there and the
[VegaFusion task boundary](https://vegafusion.io/about/how_it_works.html), keep
operators synchronous, exchanging data only at a region boundary. Here an extra
small control exchange is needed because ID ownership spans workers and local
views. Keep transport out of the columnar engine and shared readouts.

- [ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
  owns the pool per visualization, determines identity requirements and
  preservation from the original primary path, resolves assemblies, diagnostics,
  grouping and sort fields, and retains host encoding rewrites.
- [Placement](../../packages/core/src/data/worker/placement.js) selects a fixed
  region before the first dispatch.
  [The runner](../../packages/core/src/data/worker/region.js) reconstructs the
  operations using the same factories, with private worker parameter slots for
  ID capacity. No views, symbols or callbacks cross threads.
- [Graph](../../packages/core/src/data/columnar/graph.js) already caches inputs
  and supports pending operators. Extend its readiness predicate with the
  primary input table. Keep the reservation protocol in the optional worker
  modules. Removing worker support should leave ordinary synchronous transforms
  and local allocation usable independently.
- [DeferredWork](../../packages/core/src/data/columnar/deferredWork.js) owns
  acceptance, supersession, progress and scheduling. Each job still has one
  final reply. An ID request neither settles the host nor changes accepted
  revisions. Existing reader traffic can interleave while a job waits.

## Evidence and decisions

A temporary Vite probe against the #902 tree ran the real NA12878 zoom in
headless Chrome with WebGPU. Five fresh pages needed 2–3 reservation round trips
through the first zoom, median 2.0 ms total worker wait, at most about 0.2 ms
host work per grant. Three repeat zooms needed none. Resumption only ran
identifiers and final collection. The pool used 72 worker blocks plus three
local ones. Reserving 128 worker blocks up front stranded 56. SharedArrayBuffer
was unavailable in the ordinary dev page. Large table decoding still took a
median 39.1 ms. This step makes later worker preparation possible. It cannot
establish a latency win on its own.

Use exact batched reservations. Check capacity before assigning rows. Preserve
inherited IDs and count only logical occurrences that need new IDs. Reuse
reservations for a producer's lifetime, including shrink and regrowth. Discard
the entire pool on teardown. Reusing removed producers' ranges can retarget live
point selections. The order of distinct producers' IDs is free. Keep assignment
before sort to preserve selection identity and avoid expanding storage after
file and facet splitting. A busy host can delay a grant. Independent deficits
should share one exchange, dependent ones may require another.

## Incremental delivery

### 1. Reserve whole ranges and share the identifier logic

- [x] Extend the
      [allocator](../../packages/core/src/data/columnar/kernels/identifierAllocator.js)
      with atomic contiguous range reservation, retaining the 10,000-ID block
      size, zero miss, unsigned sentinel and existing local replay. A rejected
      request must leave space for a smaller one. Keep one block list per
      producer.
- [x] Make
      [identifier assignment](../../packages/core/src/data/columnar/transforms/identifier.js)
      usable with supplied ranges and share the inherited-column test between
      demand and execution. Keep local assignment synchronous without extra
      per-row work. Verify boundaries, interleaved producers, partial
      inheritance, repeated selections, sparse storage, exhaustion and replay.
- [x] Internal only. Tentative commit
      `refactor(core): reserve record ID blocks in ranges`.

### 2. Batch grants inside one table job

- [x] Extend `ready` with the primary table. Bind a private readiness input per
      generated identifier only in the reconstructed worker graph. Keep host
      members ordinary so the region planner can defer them. Collect missing
      block counts per slot, leave those transforms pending and continue
      evaluating independent branches. Keep ordinary pending or failed inputs
      distinct.
- [x] In [tableRunner](../../packages/core/src/data/worker/tableRunner.js), keep
      the accepted revisions and active slots while waiting. Send all deficits
      before packing.
      [tableClient](../../packages/core/src/data/worker/tableClient.js) requests
      one range per producer from the binding pool. Return a first block or an
      exhaustion result per slot. Apply only those updates and settle again
      without resending the table, resident ID, sides or parameters. Never
      publish the intermediate pending state. Treat protocol errors as transport
      failures. Use the existing single in-flight job and disposal rules.
- [x] Exercise the actual message path with structured cloning, late activation,
      no grants on replay within capacity, branch-local exhaustion and recovery,
      and supersession/disposal during a grant. Check reader and control message
      routing. Adjust test workers that currently assume one message per job.
      Placement remains unchanged in this stage. No public changes. Tentative
      commit `feat(core): batch worker requests for record ID blocks`.

### 3. Place generated terminal operations and verify consumers

- [x] Use private recipe data for the fixed assembly, identity preservation and
      final collect options. Reuse ordinary operators and diagnostic origins.
      Include inherited leaves with no authored transforms. Keep explicit
      authored worker identifiers unsupported, preserving the existing
      validation and upstream host-authored IDs. Include the explicit facet
      view's upstream membership collect in the same region and expose its
      collector so descendants see the same facet partition, including cells
      emptied by child filters. Do not cross local facet merges.
- [x] Preserve the fixed-region boundary. Keep previously exportable authored
      leaves available as inactive slots when a generated tail consumes them.
      Keep internal authored relations private. A late generated-only child
      reads an available output locally. Preserve independent removal of
      inherited leaves by keeping installed terminal operations with the worker
      and the host collector with its view. Test late insertion, first show and
      removal. Keep local overrides, nested workers, inactive named relations,
      source-only paths and the host-input lone-filter selection optimization.
      Determine eligibility before appending generated steps. Keep generated
      work local for that fast path and for source-only URL and tile regions
      whose readers can supply a host-owned table. Check diagnostics for missing
      fields and rejected placement. Extend only a continuous path from a member
      or resident source. A branch or publish can leave the primary relation
      local. Do not introduce a second entry for that input.
- [x] Compare local and worker results through actual bindings. Check order,
      facets, file provenance, repeated rows, picks across workers and a local
      sibling, inherited IDs after CIGAR expansion, unchanged branches and
      delayed results. Review existing tests that count messages or assume
      particular recipe shapes.
- [x] Update the dataflow architecture guide, the execution JSDoc in
      `spec/view.d.ts`, [worker guidance](../../docs/api/worker-execution.md)
      and the existing unreleased worker changeset as appropriate. No migration.
      Tentative commit
      `feat(core): collect worker-backed unit views in the worker`.

## Integration and review

- [x] Repeat the
      [NA12878 example](../../examples/core/lazy-data/na12878-ont-pileup.json)
      with the initial domain from #900 and zoom to chr6:36,580,307–36,580,356,
      then repeat. Verify that final worker tables reach readouts, growth is
      batched and replay does not request blocks. Compare representative picks
      and rows on WebGPU, WebGL and Canvas. Check SVG output and a composed
      faceted example. Record limits on latency or coverage claims.
- [x] Run focused Vitest during development, then relevant Core and App suites,
      workspace type checks, lint, dataflow import checks and release checks.
      Compare production size before and after. Have an independent subagent
      review the finished branch and address substantive findings.

## Review findings and verification

The plan review identified the need to preserve late readers, detachable leaves,
the host filter shortcut and source-only paths. Those cases are included above.
The implementation review found three further problems. The reviewer verified
the following fixes with the same probes.

- [x] Count rows across sorted runs that share storage before deciding whether
      to gather columns. Two files of 4,096 interleaved rows went from 32,768
      transfer-list entries to zero. The clone shared two sets of typed columns.
      One local Node run took about 15 ms including worker preparation, down
      from 269 ms in the initial implementation.
- [x] Reuse the facet column compaction rule before allocating IDs and genomic
      coordinates. With an authored sort first, 2,048 interleaved rows needed 8
      KiB of IDs instead of 8 MiB. Both cases have regression coverage.
- [x] Capture the path and encoding diagnostic at binding time. A weak-reference
      probe confirmed the locator releases the view while preserving x and
      sample diagnostics. Installed output subscriptions can still process
      sibling updates until the worker is disposed.

The Core, App and dataflow benchmark suites passed 5,683 tests. Five faceted
renderer browser tests passed. Workspace type checks, lint, dataflow imports and
release checks passed. The final simplification uses the graph's primary path
for placement and sends field context with the original error. It reduced
growth by 44 lines. The change adds 399 and removes 130 lines of Core runtime
JavaScript relative to #902, including comments and whitespace.

Headless Chrome ran the NA12878 zoom twice on WebGPU, WebGL and Canvas. The
backbone had 541 rows at overview and 24,112 zoomed in. Sampled backbone records
and counts agreed, as did each renderer's own replay. All 27 overview and 33
zoomed ID lookups per visit succeeded. The mismatch summary received different
numbers across independent launches when grants arrived in a different order.
The worker obtained 72 blocks in two or three exchanges and needed no new ones
on replay. Each SVG parsed with 288 vector shapes and no image elements.

First access to the large intermediate message still took about 38–43 ms. This
confirms the remaining cost of returning full tables. Timing samples are
observations from these runs, with no end-to-end speedup claim.

Keep the plan on the implementation branch. Retire it in a separate commit
before merging a ready PR.
