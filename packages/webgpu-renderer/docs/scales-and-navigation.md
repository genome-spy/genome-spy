# Scales and navigation

Scale configs describe a domain-to-range mapping evaluated on the GPU. Use
viewport-local logical pixels for position ranges. The host computes tick
values, inverse mappings, and any domain changes driven by interaction.

## Choosing inputs for band and index scales

Use a band scale for categories. Supply an explicit domain of unique unsigned
integer IDs, with `0xffffffff` reserved. Map string categories to those IDs
before passing them to the renderer.

Use an index scale for ordered integer coordinates where enumerating the domain
would be impractical. Set `type: "u32"` on the channel for both input formats.

- For ordinary indices, supply `Uint32Array` data with `inputComponents: 1`.
- For larger indices, supply `Float64Array` data with `inputComponents: 2`. The
  renderer packs each coordinate into two unsigned words. The packed format
  supports nonnegative integers below 2^44. Hosts that already hold packed
  coordinates can use the `high-precision` entry point.

## Updating a viewport

Pan or zoom a mark-local continuous or index scale with `setDomain()`. For a
mark-local band scale, keep the category domain and use
`setViewport({ interval: [start, end] })` to display a continuous, half-open
rank window over it. Fractional ranks let the window cut through a band. Pass
`null` to show the full domain. Use `setDomain()` to change category membership
or order.

Scale updates preserve the mapping's structure. For example, you can move a
threshold without changing the number of stops. To add or remove a threshold or
a piecewise stop, recreate the mark with the new scale configuration.

## Sharing a scale across marks

For tracks that should stay aligned during pan or zoom, call
`renderer.createSharedScale(config)` and assign its handle to `scale` on each
channel that should use the mapping. `shared.update({ domain })` changes the
domain for all those channels. For a shared band scale, pass `viewport` to
`shared.update()` to change the visible rank window while keeping category IDs.
Use independent scales when tracks need different domains or ranges.

Shared scales support linear, index, and band configurations with an explicit
domain and two finite numeric range endpoints. The factory returns `undefined`
when the scale type or the shape of the domain or range is unsupported. Destroy
the shared scale after its consuming marks.

## Grouping gaps

Band and index scales can reserve fixed-width gaps before group boundaries.
`gapPositions` takes integer category ranks for a band scale and integer
coordinates for an index scale. `gapWidth` is measured in logical pixels and
stays fixed during navigation. If gaps take up the entire visible extent, the
affected marks are hidden until there is room again.

For example, display `[0, 10)` next to `[10, 20)` with an eight-pixel gap. Use
the first scale on the start channel and the second on the exclusive end
channel. `gapBefore: true` puts an end at 10 on the near edge of the gap while
the second interval starts on the far edge. An interval spanning 10 can remain
whole.

```js
const options = {
  domain: [0, 20],
  range: [0, 500],
  gapPositions: [10],
  gapWidth: 8,
  band: 0,
};
const startScale = indexScale(options);
const endScale = indexScale({ ...options, gapBefore: true });
```

During zoom, update both domains together to keep the endpoints aligned.
[Index gap example](../examples/indexGapScene.js)

Set `gapEnabled: true` at creation if you need to add gaps later and start with
no cuts or zero width. For mark-local scales, update cuts and width with
`setGapPositions()` and `setGapWidth()`. For shared scales, use
`shared.update({ gapPositions, gapWidth })`.

When a viewport edge falls partway through a gap, supply fractional cut ranks to
keep that partial gap visible.

- For an index scale, pass the ranks as the second argument to the mark-local
  `setDomain(domain, gapRanks)` call or as `gapDomain` with the shared domain
  update.
- For a band scale, include `gapRanks` in the viewport object and pass it to
  `setViewport()` or `shared.update({ viewport })`.

The categorical example shows how band navigation and category reordering retain
the original IDs. [Categorical gap example](../examples/bandGapScene.js)
