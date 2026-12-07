# Retained updates

A mark created with `renderer.createMark()` keeps its data and the resources
needed to draw it across frames. The handle exposes update slots for the parts
of the configuration that can change. Submit a frame after applying updates.

## Updating values and scales

Set `dynamic: true` on a constant channel that needs to change after creation.
Update it through `mark.values`. Update a mark-local scale through
`mark.scales`. When the same scale is shared across marks, update it through its
shared handle.
[Sharing a scale across marks](scales-and-navigation.md#sharing-a-scale-across-marks)

A conditional channel can have a `default` slot for its unconditional branch and
`conditions[index]` slots for individual conditions. A branch gets a value slot
when its value is dynamic and a scale slot when it has a mark-local scale.
`mark.properties` exposes typed setters for mutable non-channel options such as
an arrow's head angle.

Use `batchUpdates()` when several values change together. Uniform-backed setters
consume numeric inputs during the setter call, so scratch arrays can be reused
even inside a batch.

```js
// The mark was created with a scaled x channel and a dynamic size channel.
mark.batchUpdates(() => {
  mark.scales.x.setDomain([0, 10]);
  mark.values.size.set(120);
});
```

## Replacing data

Pass all series-backed logical channels to `mark.series.replace()`. The row
count can change. Preserve the configured channel shape and any sharing between
channels. If two channels used the same typed array at creation, give them the
same replacement array. Recreate the mark when those structural requirements
change or when one channel has multiple series-backed branches.

The renderer infers the instance count from series data. Value-only marks
normally draw one instance and take an explicit `count` for another count.

Packed series data can exceed the device's storage binding limit even when each
source array fits individually. Mark creation and replacement report the
required and available capacity when the packed data exceeds the limit.

### Sharing columns across circle marks

Use `renderer.createSharedSeries({ x, y, groupId })` when several fixed-circle
marks use immutable data in the same instance order. Each mark can bind any
subset through `data: shared.column("x")` on a scalar channel or predicate
input, and can supply its own arrays for other channels. For example, a scatter
plot matrix can bind a different pair of columns in each cell.

All columns need the same positive row count. The group accepts `Float32Array`,
`Uint8Array`, `Uint16Array`, and `Uint32Array`. A float column can also use
`{ count, writeTo(target) { … } }`. Fill every element synchronously, leave the
return value undefined, and use the destination only during the call. Keep the
arrays and the writer's source data unchanged while the group is in use. The
renderer can replay a writer to pack a column locally when a mark has no spare
storage binding. If the group itself exceeds the device's byte limit,
`createSharedSeries()` returns `undefined` and callers can supply arrays
directly.

Replace a publication by creating a new group and passing its columns and any
mark-local arrays to `mark.series.replace()`. Keep the group layout and column
slots compatible. Call `shared.release()` when no new marks or replacements will
bind that group. Already-bound marks keep their references until replaced or
destroyed. For a new renderer, create a group from the source data again.
[Scatter plot matrix example](../examples/sharedSeriesScene.js)

### Text strings

Text marks take strings, and each position or style series has one entry per
string. Draw ranges also count strings. Load the font before creating the mark,
for example with `loadDefaultFont()` from
`@genome-spy/webgpu-renderer/fonts/default`. Replace strings and their
series-backed channels together with `labels.series.replace({ text, x, y })` for
a mark with those three series. If `text` is a single string to repeat, pass the
repeat count as the second argument. [Text example](../examples/textScene.js)

### Raster tiles

Raster marks take `data: { tiles, cells }`. The `tiles` arrays give each tile's
edges, row and column counts, and offset into the cell fields. Each field in
`cells` stores values in row-major order within a tile. Tile edges are in
viewport-local logical pixels unless a `position.x.scale` or `position.y.scale`
maps them from data units. A channel can read a field with `input`, such as
`fill: { input: "signal", scale: colorScale }`. To change tile sizes or cell
counts, replace `{ tiles, cells }` together while preserving field names and
array types. For per-instance placement, pass a top-level `placementIndex` array
with one entry per tile. If tile picking was enabled, include `tiles.pickingIds`
in every replacement. [Raster example](../examples/rasterScene.js)

## Updating selections

Selection predicates test data values before scales map them. Use them to switch
channel encodings, control visibility, or paint a matching partition first or
last. Update the selection through `mark.selections[name]` without replacing the
mark's data. Non-visual `inputs` let predicates read columns that have no visual
encoding.

- A `single` selection matches one nonzero `uniqueId`. Set it to `0` to clear
  it.
- A `multi` selection matches a set of IDs. `input` can bind membership to a raw
  scalar `u32` channel or non-visual input. Use a consistent input binding
  wherever the same set name is used.
- An `interval` selection tests half-open bounds. Projections bind each named
  interval component to the inputs it tests. Each `set()` call replaces the
  whole selection. For a two-axis brush, pass both bounds as
  `mark.selections.brush.set({ x: [0, 10], y: [2, 8] })`. Omitting either
  component deactivates it.

This point mark highlights selected IDs in blue. The condition's `empty: false`
keeps the default gray fill when the set is empty.

```js
const mark = renderer.createMark(pointMark, {
  channels: {
    x: { data: new Float32Array([60, 120, 180]), type: "f32" },
    y: { value: 80 },
    size: { value: 100 },
    uniqueId: { data: new Uint32Array([1, 2, 3]), type: "u32" },
    fill: {
      value: [0.65, 0.65, 0.65, 1],
      conditions: [
        {
          when: { selection: "highlighted", type: "multi", empty: false },
          value: [0.1, 0.4, 0.9, 1],
        },
      ],
    },
  },
});

const highlighted = mark.selections.highlighted;
if (highlighted.type === "multi") {
  highlighted.set(new Uint32Array([2]));
}
renderer.render({ draws: [{ mark }] });
```

Pass an empty `Uint32Array` to the same slot to clear the set. A visibility
predicate affects drawing and picking.
[Selection predicates example](../examples/selectionPredicateScene.js)

### Ordering large circle marks

GPU compaction can apply when `order` is active and an unplaced circle mark
appears once in the frame as a draw of its full instance range. The current
cutoff is 100,000 instances, subject to the device's compute and buffer limits.
The renderer classifies each point once and draws both partitions together,
preserving each partition's paint order. This reduces redraw work during
brushing and highlighting, especially when viewport culling is enabled.
