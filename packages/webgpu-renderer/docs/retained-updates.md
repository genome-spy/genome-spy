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

Use `renderer.createSharedSeries({ x, y, groupId })` when fixed-circle marks
read the same rows. Bind any subset through `data: shared.column("x")` on scalar
channels and predicate inputs. Each series on a borrowing mark comes from that
group. Scales, constant channels, and selections belong to each mark.

The renderer packs the arrays during creation. Supply the same positive row
count in each `Float32Array`, `Uint8Array`, `Uint16Array`, or `Uint32Array`. If
the packed buffer exceeds the device's byte limit, the factory returns
`undefined` and callers can supply arrays directly.

Create a new group and new marks when replacing shared data. Call
`shared.release()` when all borrowers have been created. Existing marks hold the
buffer until they are destroyed.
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

GPU compaction can apply to an unplaced circle mark that appears once in the
frame. Active `order` can trigger it for a full draw. Use `compactVisibility` to
request compaction for a draw with many invisible points, including a draw with
a partial instance range. With `"scissor"`, the scan skips quads whose padded
bounds miss the draw's clip. The cutoff is 100,000 candidate instances, subject
to the device's compute and buffer limits.

The renderer classifies each candidate once and draws the survivors together,
preserving each partition's paint order. This reduces redraw work when both a
score cutoff and the viewport limit which points are visible.
