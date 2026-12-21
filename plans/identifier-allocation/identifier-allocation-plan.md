# Runtime record identifiers

Give each GenomeSpy instance its own bounded supply of unsigned 32-bit record
IDs. Halve the storage for newly generated ID columns and reclaim reservations
when their owners can safely release them. Each implementation step must work
with today's local and worker-backed tables and all renderers.

This prepares the identity work in
[worker-resident collectors (#900)](https://github.com/genome-spy/genome-spy/issues/900).
PR 1 assumed the worker needed ID blocks before sorting. Assignment order is
free, so first test whether the host can assign automatic IDs to the final
logical rows. Leave the worker protocol, column projection, domain planning, GPU
uploads and collector location unchanged.

## Contract and ownership

- **Uniqueness.** Each new logical occurrence gets a distinct ID across all live
  producers in one visualization, including local and worker-backed siblings.
  Numeric order, contiguity and uniqueness across independent instances are
  immaterial. A replay may reuse the producer's reservations as it does today.
  IDs are ephemeral.
  [Persistent selections](../../docs/grammar/transform/identifier.md) use
  `encoding.key`.
- **Shared identity.** An authored `identifier` assigns at its declared
  position. Branches and expanded pieces that copy `__uniqueId` deliberately
  refer to the same record. Keep the
  [binding's ancestry check](../../packages/core/src/data/columnarViewBinding.js)
  and
  [per-block preservation](../../packages/core/src/data/columnar/transforms/identifier.js).
  Generate replacements where the field was dropped. Retain
  [mark identity requirements](../../packages/core/src/marks/mark.js) for
  point-selection conditions even with picking disabled.
- **Lifetime.** Today the
  [allocator](../../packages/core/src/data/columnar/kernels/identifierAllocator.js)
  takes 10,000-ID blocks from a module counter. Reset replays its own blocks,
  even after a smaller result. Disposal never returns them. These reservations
  consume number space. The actual column buffers belong to published tables and
  remain read-only.
- **Range.** Reserve zero for misses and `0xffffffff` for the
  [WebGL](../../packages/core/src/rendering/webgl/gl/hashTable.js) and
  [WebGPU](../../packages/webgpu-renderer/src/utils/hashTable.js) selection
  tables. WebGPU also
  [adds one](../../packages/webgpu-renderer/src/marks/programs/pointProgram.js)
  before [readback](../../packages/webgpu-renderer/src/renderer.js), so an
  all-ones ID would wrap to a miss. Keep block zero unused. Admit a whole block
  only if its last ID is at most `0xfffffffe`. With today's size, the last full
  block is 429,495. Fail clearly on exhaustion before a typed write can wrap or
  collide.

## 0. Prototype before changing production code

### Prototype results

Ran temporary Node probes against `dfc7d6ef8` with the real collect, snapshot,
picking and parameter code. The u32 variant preserved logical rows, file and
facet membership and reverse lookups for filtered, permuted and repeated
selections. Explicit columns survived, and missing IDs were generated.

- **Keep assignment before sorting.** For 128 and 256 alternating rows from two
  files, early u32 storage used 512 and 1,024 bytes. Late assignment used 32,768
  and 131,072 bytes. Sixteen facets multiplied late storage by 16. Reversing the
  sort changed the selected x from 1 to 5 only with late IDs.
- **Defer implicit IDs.** Both ordinal schemes mapped 121,875 packed instances
  back into a 130,000-row snapshot with reordered and omitted facets. Only the
  block list allowed interleaved growth without moving a sibling. Raw rows still
  lacked IDs for CPU predicates and the shared-block cache cannot distinguish
  siblings. The extra mapping and separate readout semantics fail the simplicity
  criterion.
- **No unconditional recycling.** With a four-block test pool and real
  `ViewParamRuntime` aliases, removing a child and later its producer left both
  single and multi selections able to match a replacement. Withholding
  referenced blocks preserved sibling membership. Simulated pending picks needed
  invalidation even without a selection. The probe modeled rollback and removal
  checks separately from the real view lifecycle.

Three warm headless Chrome WebGPU zooms per variant after one warm-up, using the
procedure below. Values in milliseconds are median (min–max). The prototype
changed the generated array and picking fast paths in served JS. Counts are for
each matching worker reply. Logical and physical counts agreed.

| Window and storage | ID slots |  ID bytes |   Message decode | ID assignment | ID series fill |
| ------------------ | -------: | --------: | ---------------: | ------------: | -------------: |
| 100 kb Float64     |  489,893 | 3,919,144 | 36.5 (36.2–36.8) | 1.9 (1.9–1.9) |  1.4 (1.2–1.4) |
| 100 kb Uint32      |  489,893 | 1,959,572 | 36.8 (36.6–37.3) | 1.7 (1.7–1.9) |  0.4 (0.4–0.6) |
| 5 kb Float64       |  141,900 | 1,135,200 |    7.1 (6.8–7.3) | 0.6 (0.5–1.1) |  0.3 (0.1–0.5) |
| 5 kb Uint32        |  141,900 |   567,600 |    7.1 (6.9–7.5) | 0.6 (0.5–0.8) |    0.2 (0–0.2) |

Both variants plateaued at 75 blocks. The intermediate long task was 54 ms
(54–54) versus 54 ms (53–55). No detail task crossed 50 ms. First lookup index
builds summed over populated detail marks took 5.6 ms (5.0–7.6) versus 4.9 ms
(4.0–5.9). Proceed with bounded per-instance allocation and u32 storage. Message
decoding remains the main cost for #900.

### Procedure

Use temporary changes against the same checkout and inputs. Run each variant
separately. Record the baseline, observations and decisions here before starting
milestone 1. Discard the experimental code.

- [x] **Storage and placement.** Compare today's Float64 column, a Uint32 column
      in the same position, and host assignment after the unit view's final
      [sort and grouping](../../packages/core/src/data/columnar/transforms/collect.js).
      Simulate the future worker boundary with the sorted table. Include dense,
      filtered, permuted and repeated selections, many facets sharing one
      physical block and an inherited ID dropped on one branch. Sort rows from
      two files with alternating x values.
      [Ordered output](../../packages/core/src/data/columnar/blockRows.js) can
      retain a full physical block behind each one-row run. Double a small input
      and check allocation growth before trying large tables. Compare logical
      rows, facet keys, provenance, hit records and selection membership,
      ignoring numeric renumbering. Change sort order with a live selection and
      check that it still highlights the same record.
- [x] **Implicit terminal IDs.** For purely automatic IDs, try deriving each ID
      from the final logical ordinal `i`. Compare a contiguous `base + i`
      against `blocks[Math.floor(i / B)] * B + (i % B)`, where `B` is the block
      size. Force interleaved growth across a block boundary. Reverse a hit to a
      [snapshot](../../packages/core/src/data/columnar/collector.js) ordinal,
      check bounds and read the datum with its ID. WebGPU can
      [pack facets in placement order](../../packages/core/src/rendering/webgpu/webGpuMarkData.js).
      Reverse and subset the displayed facets without changing data. Verify hits
      and highlights against snapshot ordinals. Two siblings sharing one raw
      block must still resolve distinct generated IDs. A lookup cache keyed by
      block alone cannot distinguish their mappings. Count the mapping,
      predicate and series fill costs and any materialized fallback. Keep
      authored IDs explicit.
- [x] **Reuse.** Force a tiny pool. With two live producers, grow one, shrink,
      replay and remove it, then attach another. Run once with no selection and
      again with single and multi selections pushed to an outer slot, a
      surviving sibling and a delayed pick. Remove the last child pushing the
      selection, then separately remove its authored ID producer. Add a new
      child pushing to the same slot. Compare immediate reuse with withholding
      referenced blocks and invalidating old picks. Include rejected removal and
      failed attachment. Verify sibling selections and IDs survive and the new
      child never inherits a false match.
- [x] **Measure.** Run the
      [NA12878 pileup](../../examples/core/lazy-data/na12878-ont-pileup.json) on
      WebGPU in Chrome at 1600 × 950. Override the initial chr6 domain with
      zero-based inclusive positions 36501677–36601674 locally. After the
      overview settles, zoom over 700 ms to 36580306–36580355. Repeat warm runs
      and report median and range by accepted window (100 kb intermediate and 5
      kb detail). Record logical and physical counts, distinct ID buffer bytes,
      allocation high-water mark, assignment, first lookup, series fill and
      longest main-thread task. Separate message decoding from host work.
      Today's automatic IDs are added after receipt.

**How to decide**

| Candidate       | Acceptance criteria                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uint32 column   | Four bytes per physical slot at unchanged placement, same picks and selection membership.                                                                  |
| Late assignment | No storage growth proportional to facet or run count for fixed input. No selection retargeting or ID-dependent ordering.                                   |
| Implicit IDs    | Remove a measured pass or allocation and improve end-to-end results beyond run-to-run variation. Keep one identity contract across renderers and readouts. |
| Block reuse     | Repeated safe removals stop consuming new blocks. No stale pick or selection can target a replacement.                                                     |

Host assignment after sorting would cover the table path in #900 PR 1. For PRs
6–8, sketch how the host could supply a per-output block list after the worker
reports a row count. The worker could then fill the u32 series in placement
order and retain the inverse mapping with the accepted revision. Include the
extra round trip and lifetime of displayed and export-pinned revisions in the
tradeoff. Leave that protocol open until worker preparation is designed.
Rewriting the series on the host would restore a full row pass.

[deck.gl](https://deck.gl/docs/developer-guide/custom-layers/picking) derives
IDs from instance indices for one-to-one geometry and supplies explicit indices
for expansion. GenomeSpy also needs identity in CPU expressions and across
layers. [SlotMap](https://docs.rs/slotmap/latest/slotmap/) uses versioned keys
to prevent stale references after reuse. Packing generations into our shared u32
would reduce capacity and still require a wrap policy. Prefer proving release
safe at the existing lifecycle boundary.

Tentative branch commit `chore(core): record identifier prototype results`. Keep
only evidence and decisions. No shipped API changes.

## 1. Scope reservations to one visualization

Implemented with a pool per binding and a cursor per operation. The focused
allocator, worker and reactive pipeline suites passed (46 tests), as did Core
and dataflow-bench type checks.

- [x] Put the block supply on `ColumnarViewBinding`, shared by every identifier
      operation in that root. Supply an allocator explicitly to both automatic
      binding and
      [authored operator creation](../../packages/core/src/data/columnarOperators.js).
      Keep one cursor and list of reservations per operation. Reserve lazily,
      rewind on reset and discard the pool with the binding. Pass a standalone
      allocator in the
      [direct operator test](../../packages/dataflow-bench/src/reactiveInputs.test.js).
      Keep Core lifecycle concerns outside the columnar graph and renderers.
- [x] Guard fresh block acquisition in this instance's pool. Test the final
      legal block and exhaustion with a near-limit fixture. Ensure repeated
      attempts fail without advancing the cursor, reset can replay previously
      reserved blocks and another instance can still allocate.
- [x] Verify two roots can allocate independently. In one root interleave two
      worker results and a local sibling across several blocks. Replay with
      fewer and then more rows. Assert disjoint live allocations and bounded
      growth at the previous peak without asserting assignment order. Extend the
      [worker CIGAR test](../../packages/core/src/data/worker/tableWorker.test.js)
      for inherited versus newly generated identity. Keep rejection of authored
      identifiers inside
      [worker regions](../../packages/core/src/data/worker/placement.js).
      Document the runtime scope in the identifier guide. No key migration.

Tentative commit
`refactor(core): scope record ID allocation to the view binding`.

## 2. Store generated IDs as u32 and fix high-bit picking

- [ ] Generate `Uint32Array` in the existing transform, retaining
      [repeated-row separation and physical indexing](../../packages/core/src/data/columnar/block.js).
      Leave inherited columns untouched. Keep placement unchanged.
- [ ] Extend both Float64 fast paths in the
      [picking index](../../packages/core/src/data/pickingIndex.js) to Uint32.
      Preserve generic cell reads, sparse safe integers and the first logical
      occurrence of a repeated inherited ID. Verify the existing WebGPU series
      writer can copy dense u32 input and gather selected rows correctly. It
      still allocates a separate target.
- [ ] Decode
      [WebGL RGBA readback](../../packages/core/src/rendering/webgl/index.js) as
      unsigned with `>>> 0` on the combined value. Round-trip `0x80000000` and
      `0xfffffffe` as fixtures through picking and selection on WebGL, WebGPU
      and
      [Canvas](../../packages/core/src/rendering/canvas2d/picking/softwarePickingBuffer.js).
      Check zero misses, mixed storage, sparse IDs and duplicate lookup. Add a
      Core patch changeset for the visible WebGL fix. No spec migration.

Tentative commit `fix(core): preserve unsigned record IDs through picking`.

## 3. Reclaim blocks at safe disposal

- [ ] Track reservations with their producing handle in the binding. Release
      exactly once in `disposeViews` after successful graph disposal and readout
      teardown. Include attachment rollback. Hiding, moving, replaying,
      shrinking or rejecting removal must leave live reservations intact. Prefer
      returned whole blocks before advancing the counter.
- [ ] Graph dependency checks alone cannot prove safety. The
      [selection state](../../packages/core/src/selection/selection.js) holds
      numeric IDs, including values pushed to an
      [outer owner](../../packages/core/src/paramRuntime/viewParamRuntime.js).
      Inspect surviving values and pending targets at disposal. A plain outer
      parameter can retain membership after its last selection declaration
      disappears. Check the actual single ID and multi-selection map keys. Keep
      referenced or uncertain blocks reserved until root teardown. Avoid global
      selection resets and per-row tracking.
- [ ] Use the existing
      [presentation invalidation hook](../../packages/core/src/genomeSpyBase.js)
      before reuse. It invalidates pending requests and the framebuffer, but
      [clicks can read cached hover](../../packages/core/src/genomeSpy/interactionController.js).
      Test removal followed by a click before the next render in a browser.
      Discard retired hover and tooltip targets and reject picks against an
      outdated scene. Extend the
      [deferred pick probe](../../packages/core/src/data/columnarCoreProbe.test.js)
      to exercise removal and reinsertion through the mutation API. Repeated
      selection-free cycles must plateau. A late result must never target a
      replacement. Preserve unrelated selected records and verify key-based
      restoration through the embed API. Preserve the
      [scene-scoped hit ID contract](../../packages/core/src/types/embedApi.d.ts).
      If safe reuse requires a new ownership system, defer that case and record
      the retained capacity. Milestones 1 and 2 remain usable.

Tentative commit `refactor(core): reuse record ID blocks after safe disposal`.

## 4. Optional follow-up for final collection

**Discarded after stage 0.** The current binding cannot guarantee compact output
or stable membership on reordering. Revisit only when #900 has a concrete worker
output contract.

- [ ] Proceed only if the binding can prove eligibility locally and the move
      removes work or enables worker sorting. Start with automatic assignment
      after the unit sort, before the snapshot, for a single physical block with
      no grouping, inherited identity or ID-dependent ordering. If the shape is
      known only at runtime, keep today's placement until a worker can guarantee
      compact output. Avoid graph-wide analysis. Compare local and worker-backed
      sorted and faceted outputs, selection replay and picking using the same
      fixtures. No worker message or public API change. Leave implicit storage
      to a separate measured proposal if it changes the snapshot contract.

Tentative commit
`refactor(core): assign automatic record IDs after final sorting`.

## Integration and completion

- [ ] Run focused Vitest suites for touched contracts, workspace type checks and
      lint. Repeat the pileup trace and compare equal workloads. Verify hover,
      clicks, zoom and replacement on WebGPU, WebGL and Canvas. Export SVG and
      check that the same selected records retain their styling. Check the
      [lambda phage gene map](../../examples/docs/examples/genomic-data/lambda-phage-gene-map.json)
      for coordinated hover on arrows and labels. Separately check a mark with a
      point-selection condition and picking disabled. Keep
      [App persistence](../../packages/app/src/state/paramProvenanceBridge.js)
      keyed by record fields.
      [Undo timing (#881)](https://github.com/genome-spy/genome-spy/issues/881)
      is separate.
- [ ] Record measured wins, remaining capacity limits and the decision for #900.
      Mark deferred work explicitly and retire this plan before merge.
