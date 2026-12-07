# Share prepared WebGPU columns across marks

## Workload and goal

The MERFISH yearbook's UMAP and tissue plots each use the UMAP and gallery
coordinates for drawing and linked brushing. A browser probe confirmed that
their separate readouts publish the same immutable block, the same full
draw-rank permutation, and the same picking ID column. The Arrow string
optimization is already in
[#807](https://github.com/genome-spy/genome-spy/pull/807).

Reusing four prepared coordinate arrays across the two marks saved about 117 ms
to first frame submission in a separate four-pair Chrome prototype comparison.
It avoids allocating about 60 MiB of duplicate CPU arrays for 3,936,337 rows.
The current renderer packs each mark separately. Sharing the same lanes on the
GPU would also avoid uploading and storing about 60 MiB of duplicate coordinate
data. Measure the effect on frame completion when that path exists.

For ordinary coordinates, aim for a published CPU column and a shared GPU
column. Preparing and retaining a second CPU array is useful as a first step. A
later upload writer can remove that intermediate where GPU drawing is its only
consumer.

A scatterplot matrix is a second use case. Each panel can bind two columns from
one table of shared coordinates. Ten variables across 90 off-diagonal panels
require 180 column copies with per-panel packing and 10 in an ideal shared
group. That ratio concerns coordinates. All panels still draw their points.

## Share prepared arrays in the Core adapter

Start with flat, direct quantitative fields from a single dense published block
and the existing scalar `f32` conversion.
[Column storage](../../packages/core/src/data/columnar/fields.js) and
[selection buffers](../../packages/core/src/data/columnar/block.js) already have
an immutable publication contract. Use the actual source column and the
selection object, or natural order, as the reuse key. Count is determined by the
full column or selection length. Keep one conversion contract in this cache.
Apply the existing quantitative normalization once and preserve the existing
narrowing to `f32`. Other accessor and conversion paths continue through the
ordinary series writer.

Put the cache beside the preparation code in the
[Core WebGPU adapter](../../packages/core/src/rendering/webgpu/webGpuMarkData.js).
Use weak keys for column and selection identity and a weak value for the
prepared array. A live mark configuration retains its arrays. The reuse cache
can then release the derived data even if a source publication stays alive.
Publish to the cache only once preparation succeeds. Cache hits use identity
alone.

Preserve each mark's existing series alias partition. The renderer fixes that
partition when it creates a mark and checks it on replacement. During config
preparation, if two otherwise independent lanes would get the same cached array,
let one borrow it and keep the other on its own prepared array. Existing
intentional aliases retain their current behavior. This lets the CPU milestone
use the current renderer replacement API even if a later encoding change makes
two lanes read different fields.

This cache is independent of collectors, field names, and mark-specific scales.
Each [packed mark](../../packages/core/src/rendering/webgpu/webGpuMarkData.js)
still owns its placement ranges and x index. Multiple blocks, expression
accessors, categorical IDs, and format-specific storage use the ordinary path.
For example, two marks with the same collector may pack its facets in different
placement orders. A row-order change requires a separate prepared array. A brush
or zoom that changes only renderer state can reuse the current array.

## Share immutable series in the renderer

The renderer owns the shared allocation, upload, input bindings, and cleanup.
Core decides when prepared inputs represent the same ordered rows. Start with
scalar `f32` lanes for analytic point marks and at most one shared group per
mark. Use one read-only storage binding for the group's contiguous columns.
Marks choose which columns to read and supply their own channel names and
scales. Keep unshared inputs in the existing
[packed series buffer](../../packages/webgpu-renderer/src/marks/programs/internal/seriesBuffers.js).

An explicit handle fits the renderer's existing resource APIs. For comparison,
[deck.gl's binary attributes](https://deck.gl/docs/api-reference/core/layer#dataattributes)
let a layer map a named accessor to a typed array or buffer descriptor.
GenomeSpy's shared handle can supply the offsets and ownership internally.

### Proposed renderer API

```ts
// SharedSeriesColumn is an opaque renderer-issued numeric series reference.
interface SharedSeries<K extends string> {
    readonly count: number;
    column(name: K): SharedSeriesColumn;
    release(): void;
}

// On Renderer
createSharedSeries<K extends string>(
    columns: Readonly<Record<K, Float32Array>>
): SharedSeries<K> | undefined;
```

`createSharedSeries` accepts a nonempty set of equally sized, nonempty arrays.
The caller supplies columns that share one row order and keeps those arrays
immutable while a shared handle or a consuming mark can use them for upload or
local packing. The renderer returns `undefined` when the shared allocation would
exceed a device size limit, so the caller can use ordinary arrays. Invalid input
is an error.

Extend numeric series channel `data` and the existing complete
[`mark.series.replace(series, count?)`](../../packages/webgpu-renderer/src/index.d.ts)
to accept an opaque column reference alongside typed arrays. Keep the existing
series replacement contract for ordinary arrays. For example, two panels can
bind different pairs from the same group.

```js
const shared = renderer.createSharedSeries({ a, b, c });

const ab = renderer.createMark(pointMark, {
  channels: {
    x: { data: shared?.column("a") ?? a },
    y: { data: shared?.column("b") ?? b },
  },
});
const bc = renderer.createMark(pointMark, {
  channels: {
    x: { data: shared?.column("b") ?? b },
    y: { data: shared?.column("c") ?? c },
  },
});
```

The handle belongs to one renderer. Validate group ownership and channel format
and components. For the initial shared path, require the mark's instance count
to equal the shared row count. Per-draw instance ranges can still select a
subset. Preserve the existing count rules for marks using only local arrays.

Check the device's buffer size, binding size, and per-stage binding budget under
[WebGPU limits](https://www.w3.org/TR/webgpu/#limits). Plan the complete layout
for normal rendering, picking, and compute before allocating shared storage. Use
local packing if sharing would exceed a limit or displace point compaction that
otherwise fits. The group retains its input arrays while owned so fallback uses
the same normalized data.

Use a fixed source layout for each retained program. Its shape includes shared
versus local inputs, group width, channel-to-slot mapping, and the local layout
and alias partition. A compatible replacement can change the group and row
count. The shader addresses each column by its slot and the replacement group's
backing row count. Bind the exact shared byte range. Rebuild the bind group for
a shared storage swap even when the local buffer stays the same. Changes to
source layout go through existing retained mark recreation in Core. Validate the
entire replacement synchronously before changing bindings, count, or resource
ownership. Device failures follow the renderer’s existing error handling.

### Resource lifetime and Core integration

The shared group holds immutable arrays and uploads once when first used by a
GPU consumer. The creator owns one reference, and each retaining mark owns one
reference per group. `release()` relinquishes the creator's reference and is
idempotent. After creator release, a retaining mark can keep an identical column
reference in its existing lane when it replaces private series. Reject new
consumers or new lane assignments using those references. The renderer destroys
the allocation on the last release once encoded work is submitted or discarded.
WebGPU preserves
[previously submitted uses](https://www.w3.org/TR/webgpu/#buffer-destruction).
Clear array and device references on final release so a stale column token can
outlive the group without retaining its resources. Renderer teardown disposes
its groups and invalidates their handles.

Core's
[WebGPU surface](../../packages/core/src/rendering/webgpu/webGpuSurface.js)
already synchronizes retained marks and releases resources through their
UnitView disposers. Give that surface a device-local lookup by a canonical tuple
of prepared array identities. Initially reuse a group when marks ask for the
same set of shareable inputs. Derive a stable slot order from array identities
during configuration and map each input to its slot. A mark with a new data or
packing revision acquires the replacement before releasing the old group. Remove
the surface's lookup and release its creator reference when the last retaining
mark leaves. A surviving view keeps its reference even if the first mark to draw
is removed. Update Core's series collection to pass opaque references through to
complete replacements for ordinary channels, conditional branches, and brush
inputs. Recognize them through the renderer's public contract.

Prepared arrays support the first array-based implementation and its local
fallback. The Core adapter's writer path below replaces that retention with
access to the published source data for any later fallback.

The renderer API supports a mark binding a subset of a group. That supports a
matrix of pairs independently of Core. Automatic grouping across partially
overlapping sets in Core can follow once there is a measured workload for it.
The yearbook needs only exact set sharing. Grouped uploads on data replacement
may briefly keep old and new storage resident. A single changed column may cause
the whole group to be uploaded again. Measure those costs before adding
incremental updates.

Keep the dataflow, specification, collector lifetime, and picking row semantics
in their existing owners. Sharing is removable from the WebGPU adapter and
renderer, with the local array and packing paths providing the existing
behavior.

## Fill shared upload storage directly

After measuring buffer sharing with arrays, extend `createSharedSeries` to
accept either `Float32Array` or a synchronous column writer:

```ts
interface Float32SeriesSource {
    readonly count: number;
    writeTo(target: Float32Array): undefined;
}

// On Renderer
createSharedSeries<K extends string>(
    columns: Readonly<Record<K, Float32Array | Float32SeriesSource>>
): SharedSeries<K> | undefined;
```

Core binds the writer to the immutable source column and row permutation of an
accepted publication. Choose the writer path before materializing or caching
prepared arrays. The writer applies the same quantitative normalization and
`f32` narrowing as the array path. Identify writer-backed groups by source
column, permutation, logical count, and conversion. A data update creates a new
descriptor for any changed input.

Validate and capture the count, layout, and binding budget before filling GPU
storage. The writer produces the same values on every permitted call, including
fallback. During the call it reads its captured inputs and fills the contiguous
destination of exactly `count` elements. The destination is scoped to the call
and renderer calls from inside the writer are unsupported. An `undefined` return
enforces synchronous writers in TypeScript. Check the return at runtime before
publishing the upload. A thrown error or invalid return releases any staged
allocation during mark creation or replacement. Prepare the upload before
changing live bindings or leases.

After a successful upload, a writer-backed group holds its GPU allocation and
layout. Keep a small writer with the group while it can serve late local
fallback. If the factory returns `undefined` for a device size limit, Core uses
ordinary prepared arrays for just the columns the mark needs. If an accepted
group later falls back at mark creation, materialize just that mark's referenced
columns. Reuse its local arrays until the corresponding shared reference changes
or the mark is disposed. Release the group's writer when the last user leaves.
Keep prepared arrays selectively where Core reads them, such as semantic-score
range resolution.

### Device loss

The renderer currently
[reports device loss and rejects queued picks](../../packages/webgpu-renderer/src/renderer.js)
and the
[Core surface reports the error](../../packages/core/src/rendering/webgpu/webGpuSurface.js).
Keep shared handles tied to one renderer and device. An invalidated device's
handles must be rejected even if the source columns are still available. Destroy
the lost renderer before replay so its groups release their writers and source
arrays. [WebGPU device lifetime](https://www.w3.org/TR/webgpu/#devices)

Preserve the ability for Core to create a fresh writer from its latest accepted
publication. A future recovery path could request a new device, rebuild the
renderer and its GPU resources, and replay the current scene while preserving
Core's views, data, scales, and brushes. That path can regenerate shared
coordinates from the dataflow without retaining prepared arrays for recovery.
The milestones below cover replay on a fresh renderer. Automatic recovery
belongs to separate work.

## Extend sharing to categorical columns

Once the shared `f32` path is verified, accept pre-encoded category IDs as
`Uint8Array`, `Uint16Array`, or `Uint32Array` in the same factory. Marks still
bind columns through `shared.column(name)`. Core can reuse a prepared category
series when the source column, logical row order, category indexer, missing
value handling, and integer width agree. A shared `cellGroup` color scale is a
yearbook candidate. Check the `subclass` brush inputs separately because
selection inputs can use their own indexers.
[Dictionary ID mapping](../../packages/core/src/rendering/dictionaryIds.js) and
[category series preparation](../../packages/core/src/rendering/webgpu/webGpuMarkAdapter.js)
already define those IDs.

Store `f32` coordinates and compact integer lanes in one read-only binding.
Align each column's start to a word and pad its tail as needed. Put the byte
offset and format in the group's layout so shader readers can extract narrow IDs
from the backing words. Keep each mark's palette, scale, and selection lookups
separate. A domain or palette change can reuse the binding when the encoded IDs
stay the same. If an update widens a column, create a group with the new layout
and use the existing mark recreation path for that shape change. Add matching
typed writers only after measuring the value of avoiding prepared category
arrays.

## Milestones and acceptance

1. **Share prepared arrays in the Core adapter.** Verify that two marks with the
   same block and permutation reuse one normalized series, and that another
   order of the same rows produces the correct distinct series. Rebind one of
   two same-field lanes within a mark and verify independent replacement.
   Compare missing-value and picking behavior with the ordinary path. Measure
   yearbook startup and CPU allocations independently of upload. Commit as
   `perf(core): reuse prepared WebGPU coordinate columns`.
2. **Add the renderer resource and adopt it in Core.** Test two point marks
   binding different subsets from the same group under default WebGPU limits.
   Test a shared-only swap and a grow and shrink at a nonzero column slot.
   Verify private updates after creator release and cleanup after view removal
   or failed replacement. Compare picking and compute visibility and exercise
   fallback when a device can fit compaction or sharing. Document the renderer's
   input and ownership contract and show a small matrix of pairs using the
   public API. Exercise the yearbook with a brush, zoom, source replacement, and
   an inserted mark. Remove the original uploader while the remaining marks draw
   and pick. Verify byte counts and that adding or removing compatible consumers
   performs zero additional coordinate uploads. Compare first GPU completion,
   subsequent brush frames, and peak memory during replacement with the CPU-only
   milestone. Include a layout with different packed row orders and smoke-check
   the existing WebGL path. Commit as
   `perf(webgpu-renderer): share immutable coordinate buffers`.
3. **Write ordinary coordinates directly into upload storage.** Verify that a
   shared group produces identical coordinate bits and picks with arrays or
   writers. Check both fallback cases and that later shared marks reuse the
   upload. Test failed writers during creation and replacement, including an
   async callback, and verify that the previous binding still works. Verify that
   updates use their accepted publication and that a fresh renderer can replay
   it. Check stale handles both on the lost renderer and on the new one, and
   confirm cleanup on destruction. Document writer replay and input ownership.
   On the yearbook, compare first GPU completion, retained CPU coordinate bytes
   in Core and the renderer, and source replacement against array-backed
   sharing. Commit as
   `perf(webgpu): write shared coordinate columns directly to upload storage`.
4. **Share compact category IDs after milestone 2.** Use the array-backed API.
   Verify that a group with both coordinate and category inputs packs narrow
   lanes when the row count is odd. Verify identical colors and brush membership
   for a shared mapping and independent results for different mappings of the
   same source column. Check a missing value and an update that widens an ID
   column. Compare yearbook upload bytes and rendering with coordinates alone
   shared, then document the accepted integer formats. Commit as
   `perf(webgpu): share packed categorical columns`.

## Implementation verification

- Chromium tests cover shared positions and narrow category IDs, picking,
  replacement across row counts, failed writers, creator release, and local
  packing when sharing would displace point compaction.
- A synthetic Arrow block with 1,000,001 rows and two circle marks used
  32,000,032 bytes of point-series buffers with local packing. The shared
  configuration used 17,000,032 bytes, including one mapped buffer for x, y, and
  packed category IDs. The control used the same build with shared uploads
  disabled, so it still reused prepared CPU columns. Four paired runs showed
  variable first GPU completion times.
- Inserting a third compatible mark and removing the first mark through Core's
  view API kept the shared upload count at one. The inserted mark remained
  pickable.

### Yearbook on master `711ae4bea`

Six interleaved Chrome 158 runs per build, with the HTTP cache disabled, loaded
all 3,936,337 rows. The median time from navigation to first GPU completion fell
from 2.08 s to 1.68 s. From the start of the first render, the corresponding
medians were 813 ms and 539 ms.

Point-series GPU buffers fell from 220,434,872 to 161,389,840 bytes. The branch
uploaded one 66,917,752-byte shared buffer for four coordinates and the packed
category column. The expression and tissue marks each used 47,236,044 bytes for
their private series.

Sampled row IDs and summary tables matched across builds. The same expression
brush selected 556,167 cells on both builds and produced identical summary
tables. Repeated canvas captures varied within each build.
