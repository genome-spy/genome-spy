# Frames and picking

## Drawing a frame

The host builds the draw list and decides when to submit it.
`renderer.render({ draws })` paints draws in the order supplied. Each draw
references a retained mark and can select a viewport, a scissor rectangle, or a
range of instances. A mark can appear more than once in a frame. Calling
`renderer.render()` draws all retained marks in creation order using the full
canvas viewport.

On resize, set the canvas backing width and height in physical pixels and call
`renderer.updateGlobals({ width, height, dpr })` with its logical CSS-pixel
size. Draw viewports and scissors are in canvas-relative logical pixels.
Position scale ranges are relative to the viewport origin. The viewport places
geometry and the scissor clips it. The optional `xClampRange` and `yClampRange`
channels constrain the projected positions used to build geometry, which can
still extend beyond those bounds.

Pass `onInvalidate` to `createRenderer` to schedule a new frame when
asynchronous work, such as text atlas preparation, completes. The host submits
that frame.

## Turning a draw

Choose an orientation for each draw. The local origin lands at a different
corner of the viewport for each turn.

| Orientation          | Local origin | Local x increases |
| -------------------- | ------------ | ----------------- |
| `identity` (default) | Top left     | Right             |
| `rotate-90-ccw`      | Bottom left  | Up                |
| `rotate-180`         | Bottom right | Left              |
| `rotate-90-cw`       | Top right    | Down              |

A retained mark can appear in both a horizontal and a vertical panel. These
draws use the same local coordinates, 240 pixels across and 60 pixels down. The
second draw turns the entire geometry a quarter turn counterclockwise. A
right-pointing triangle points up and its local origin moves to the bottom left
of the second viewport.

```js
renderer.render({
  draws: [
    { mark, viewport: { x: 20, y: 20, width: 240, height: 60 } },
    {
      mark,
      viewport: { x: 280, y: 20, width: 60, height: 240 },
      orientation: "rotate-90-ccw",
    },
  ],
});
```

Specify scale ranges and directional visibility in local pixels. Keep the
viewport, scissor, compositing bounds and picking coordinates in canvas pixels.
A draw does not rescale retained pixel ranges to fit a new panel. Placement
rectangles and clipping axes turn with the mark. For example, clipping to local
`"x"` limits the vertical extent of a quarter-turned placement.

## Reusing marks across panels

Use `renderer.createPlacementSet({ rectangles })` to retain normalized
`[x, y, width, height]` rectangles relative to a viewport. The host supplies the
panel layout and the data ranges. A mark with
`placementIndex: { source: "draw" }` selects a rectangle from each draw's
`placement: { set, index }`. A mark with `placementIndex: { data, type: "u32" }`
reads one rectangle index per instance from `data`, a `Uint32Array`, and takes
the set from `placement: { set }`.

Update rectangles through the placement set's `replace` method. A zero-area
rectangle suppresses its placement for drawing and picking. To clip geometry to
the rectangle, set `clipToPlacement` to `"x"`, `"y"`, or `"xy"` on the draw's
`placement`.

## Compositing scopes

Use `renderer.render({ items })` to mix draw commands with nested render scopes.
Each scope has logical-pixel `bounds`, ordered `items`, and optional `opacity`.
Scope opacity applies once to the combined contents, so overlaps inside the
scope are composited before the scope fades.

## Picking

For most marks, give each pickable instance a `uniqueId` channel value. Raster
marks take one picking ID per tile through `data.tiles.pickingIds`. `pick(x, y)`
takes canvas-relative CSS-pixel coordinates and resolves to an ID or `null`.

By default, picking uses the flattened list from the latest visible frame, which
omits zero-opacity scopes. Supply a flat list to
`renderer.renderPicking({ draws })` to control which draws can be picked,
including draws in a zero-opacity scope. To match visible clipping, intersect
any scope bounds that clip the draw with its scissor in the picking list.

In this example, `points` is a point mark with `uniqueId` values. The same draw
works in both lists because its scissor already matches the scope bounds.

```js
const plot = { x: 20, y: 10, width: 400, height: 120 };
const pointDraw = { mark: points, viewport: plot, scissor: plot };

renderer.render({
  items: [{ bounds: plot, opacity: 0.6, items: [pointDraw] }],
});
renderer.renderPicking({ draws: [pointDraw] });

const id = await renderer.pick(80, 60);
```

Refresh an explicit picking list when its layout or paint order changes.

## Exporting to another canvas

An export target can draw the live renderer's retained marks. Set the export
canvas's backing width and height in physical pixels, then pass that canvas and
its logical size and pixel ratio to
`renderer.createDetachedTarget(canvas, { width, height, dpr })`. Call
`target.render(frame)`, then await `target.onSubmittedWorkDone()` before reading
the canvas. Destroy the target after export.

## Resource lifetime

Release a mark with `renderer.destroyMark(mark.markId)` when its owner removes
it. Destroy a placement set once its draws no longer need it. Call
`renderer.destroy()` when the integration ends.

Unexpected device loss is terminal for that renderer. Pass `onDeviceLoss` to
receive the browser's loss information and let the host handle it.
