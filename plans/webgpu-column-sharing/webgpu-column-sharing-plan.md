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
Publish to the cache only once preparation succeeds. Cache hits need no contents
comparison or scan.

This cache is independent of collectors, field names, and mark-specific scales.
Each [packed mark](../../packages/core/src/rendering/webgpu/webGpuMarkData.js)
still owns its placement ranges and x index. Multiple blocks, different
selections, expression accessors, categorical IDs, and format-specific storage
use the ordinary path. For example, two marks with the same collector may pack
its facets in different placement orders. A row-order change requires a separate
prepared array. A brush or zoom that changes only renderer state can reuse the
current array.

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
immutable for the lifetime of the handle and its consumers. The renderer returns
`undefined` when the shared allocation would exceed a device size limit, so the
caller can use ordinary arrays. Invalid input is an error.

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

The handle belongs to one renderer. Validate group ownership, channel format and
components, and a common instance count across shared and local series. The
renderer chooses the local packing path for a mark if its complete layout lacks
a spare storage binding. A column reference retains its source array so that
fallback can use the same normalized values. Check the actual buffer size,
binding size, and per-stage binding budget under
[WebGPU limits](https://www.w3.org/TR/webgpu/#limits).

Use a fixed source layout for each retained program, including the shared
channel-to-slot mapping and the local packed layout. A compatible replacement
can change the group and row count. The shader must derive each column offset
using the current row count and slot, while the binding exposes the exact shared
range. Changes to source layout go through existing retained mark recreation in
Core. Validate the entire replacement before changing bindings, count, or
resource ownership.

### Resource lifetime and Core integration

The shared group holds immutable arrays and uploads once when first used by a
GPU consumer. The creator owns one reference, and each retaining mark owns one
reference per group. `release()` relinquishes the creator's reference and is
idempotent. Existing marks may keep their current bindings. A released handle is
unavailable for new bindings. The renderer destroys the allocation on the last
release once encoded work is submitted or discarded. WebGPU preserves
[previously submitted uses](https://www.w3.org/TR/webgpu/#buffer-destruction).
Renderer teardown disposes its groups and invalidates their handles.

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
is removed.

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

## Milestones and acceptance

1. **Share prepared arrays in the Core adapter.** Verify that two marks with the
   same block and permutation reuse one normalized series, and that another
   order of the same rows produces the correct distinct series. Compare
   missing-value and picking behavior with the ordinary path. Measure yearbook
   startup and CPU allocations independently of upload. Commit as
   `perf(core): reuse prepared WebGPU coordinate columns`.
2. **Add the renderer resource and adopt it in Core.** Test two point marks
   binding different subsets from the same group under default WebGPU limits.
   Verify compatible replacement, capacity fallback, picking and compute
   visibility, and correct release for early creator release, view removal, and
   failed replacement. Document the renderer's input and ownership contract and
   show a small matrix of pairs using the public API. Exercise the yearbook with
   a brush, zoom, source replacement, and an inserted mark. Remove the original
   uploader while the remaining marks draw and pick. Verify byte counts and that
   adding or removing compatible consumers performs zero additional coordinate
   uploads. Compare first GPU completion, subsequent brush frames, and peak
   memory during replacement with the CPU-only milestone. Include a layout with
   different packed row orders and smoke-check the existing WebGL path. Commit
   as `perf(webgpu-renderer): share immutable coordinate buffers`.
