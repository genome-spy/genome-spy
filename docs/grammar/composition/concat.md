# View Concatenation

The `vconcat` and `hconcat` composition operators place views side-by-side
either vertically or horizontally. The `vconcat` is practical for building
genomic visualizations with multiple tracks. The `concat` operator with the
`columns` property produces a wrapping grid layout.

The spacing (in pixels) between concatenated views can be adjusted using the
`spacing` property (Default: `10`).

## Example

### Vertical

Using `vconcat` for a vertical layout.

EXAMPLE examples/docs/grammar/composition/concat/vertical-concat.json

### Horizontal

Using `hconcat` for a horizontal layout.

EXAMPLE examples/docs/grammar/composition/concat/horizontal-concat.json height=200

### Grid

Using `concat` and `columns` for a grid layout. For simplicity, the same
visualization is used for all panels in the grid.

EXAMPLE examples/docs/grammar/composition/concat/grid-concat.json height=400

### Separators

You can draw separators between child views using the `separator` property.
Separators are centered within the spacing gaps and do not affect layout. Use
`true` to enable the defaults or provide a [`rule` mark](../mark/rule.md) style
object. Use `includePlotMargin: false` to keep the separators inside the plot
area. The default, `true`, includes the local grid margins.

EXAMPLE examples/docs/grammar/composition/concat/concat-separators.json height=280

In nested stacks, set `includePlotMargin: "aligned"` on each separator to
extend the rules to a common outer edge. In the [margin titles example](../title.md#margin-titles),
the separator between the two signal tracks reaches as far left as the one
above them. This also works without titles. Reserved group titles, legends
and neighboring panels limit how far the rules extend.

Set spacing and enable separators for all three layouts with `config.concat`.
The built-in `separator` style draws a dashed gray line. For example, to put
a solid line between adjacent plots, set `strokeDash` to `null` in
`config.style.separator`.

```json
{
  "config": {
    "concat": {
      "spacing": 0,
      "separator": { "zindex": 1 }
    },
    "style": {
      "separator": { "strokeDash": null }
    }
  }
}
```

On an individual layout, `separator: { style: "emphasis", color: "gray" }`
applies the named style after `separator` and overrides its color. Set
`separator: false` to hide the lines for that layout.

## Child sizing

The concatenation operators mimic the behavior of the CSS
[flexbox](https://css-tricks.com/snippets/css/a-guide-to-flexbox/). The child
views have an absolute minimum size (`px`) in pixels and an unitless `grow`
value that specifies in what proportion the possible remaining space should be
distributed. The remaining space depends on the parent view's size.

In the following example, the left view has a width of `20` px, the center view
has a grow of `1`, and the right view has a grow of `2`. If you resize the web
browser, you can observe that the width of the left view stays constant while
the remaining space is distributed in proportions of 1:2.

EXAMPLE examples/docs/grammar/composition/concat/child-sizing.json height=50

### SizeDef

SCHEMA SizeDef

The size may have both absolute (`px`) and proportional (`grow`) components.
When views are nested, both the absolute and proportional sizes are added up.
Thus, the width of the above example is `{ "px": 40, "grow": 3 }`. The spacing
between the child views is added to the total absolute width.

Views' size properties (`width` and `height`) accept both SizeDef objects and
shorthands. The SizeDef objects contain either or both of `px` and `grow`
properties, and may constrain the final size with `minPx` and `maxPx`. Numbers
are interpreted as absolute sizes, and `"container"` is the same as
`{ grow: 1 }`. A SizeDef with only `minPx` or `maxPx` also uses `{ grow: 1 }`.
Undefined sizes generally default to `"container"`. Expression references may be
used where the resolved value is a number or `"container"`.

Concatenation operators can nested flexibly to build complex layouts as in the
following example.

EXAMPLE examples/docs/grammar/composition/concat/sizedef-layout.json height=150

### Step sizing

For a view with a discrete positional scale, `width` or `height` can specify a
step size instead of a fixed total size. The view derives its size from the
scale's domain and reserves the specified number of CSS pixels for each base
step. The step may also be an expression reference.

```json
{
  "width": { "step": 20 }
}
```

Scale padding determines the cell width within each step. For example, a 20 px
band step with `paddingInner: 0.2` has a 16 px cell width.
[Grouping gaps](../scale.md#grouping-gaps) add their pixel widths to the plot
size without changing the base step. Four unpadded band categories at a 20 px
step with one 8 px grouping gap need an 88 px plot width, excluding guides and
view padding. Four unpadded point categories have three intervals and need 68 px
with the same step and gap.

For nested categories, `for` chooses between
[primary and offset steps](../scale.md#nested-offset-scales).

SCHEMA Step

### Scrollable viewports

Sometimes the contents of a view are so large that they do not fit into the
available space. In such cases, the view can be made scrollable by setting an
explicit size for the view using the `viewportWidth` and `viewportHeight`
properties. They accept the same values as `width` and `height` except for step
sizes, plus the content-based option described below. These **layout viewports**
are useful for showing categorical rows or columns at a fixed step size. Band
and point scales can alternatively use
[scale viewports](../scale.md#categorical-scale-viewports) for zooming and
panning within the available plot size.

Step-based `width` and `height` determine the full content size, including any
grouping gaps. The viewport dimensions control how much of that content is
visible at once.

Besides using the scrollbars, you can scroll a viewport by dragging its content.
Scrolling differs from panning: panning changes a continuous scale's domain or a
band/point scale's viewport. Scrolling moves a layout viewport over content that
is already laid out, leaving the scales unchanged. A drag pans along axes that
have a zoomable scale and scrolls along axes that don't. For example, in a tall
stack of tracks with a genomic x axis and a `viewportHeight`, dragging sideways
pans the genome and dragging up or down scrolls through the tracks.

Once a drag can scroll, it follows its main direction after the first few
pixels, so scrolling vertically does not also pan horizontally.

EXAMPLE examples/docs/grammar/composition/concat/scrollable-viewports.json height=200

Customize the draggable part of each scrollbar with the
[`config.style["scrollbar-thumb"]` style](../config.md#named-styles-and-resets).
For example, set `fill` to change its color or `strokeWidth` to `0` to remove
the white outline.

To keep content next to a lower track, set `anchor: "end"` in the
`viewportHeight` size object. For `viewportWidth`, `"end"` selects the right
edge. The default `"start"` selects the top or left edge. For example:

```json
{
  "height": { "step": 20 },
  "viewportHeight": { "px": 200, "anchor": "end" }
}
```

The view opens at the selected edge and preserves its pixel distance from that
edge when content or viewport dimensions change. Manual scrolling changes that
distance. Content smaller than the viewport aligns to the same edge; if the
scroll range disappears, subsequent growth starts at that edge again. Anchors do
not reverse data or scale order. They apply only to viewport dimensions.

The
[Lambda phage gene map](../../examples/genomic-data/lambda-phage-gene-map.md)
uses bottom anchoring to keep product labels next to the gene arrows as zooming
changes the number of label lanes.

The following grid opens at its bottom-right corner:

EXAMPLE examples/docs/grammar/composition/concat/viewport-anchors.json height=160

#### Fit the viewport to the content

Use `"basis": "content"` to let a viewport grow with its rows or columns. For
example, `"viewportHeight": { "basis": "content", "maxPx": 200 }` shows three 20
px rows in 60 px. After ten rows the viewport stays at 200 px and the remaining
rows scroll into view. With just `{ "maxPx": 200 }`, the viewport grows with the
available space even when there are only a few rows.

Change **rows** in the heatmap below. The column labels follow the bottom of the
viewport. When the rows overflow, `"anchor": "end"` keeps the last row next to
the labels until you scroll away from it.

EXAMPLE examples/docs/grammar/composition/concat/content-viewport.json height=260

With `"basis": "content"`, the only other options are `minPx`, `maxPx` and
`anchor`. All three are optional. Adding `"minPx": 80` to this example would
leave 20 px above three rows without changing the row spacing.

The content must have a size that can be measured independently along the
scrolling axis. Use a fixed size, a step, a numeric expression or a nested
composition with a measurable extent. The other axis can still grow. Keep size
expressions independent of the arranged `width` and `height`. For nested
compositions, check this yourself in the child views. GenomeSpy checks the
viewport owner's expressions only.

Set the viewport on a child of a concat or another parent that supports
scrolling. The App's sample scroller has its own sizing rules.

## Aspect ratio

Set an explicit `width` and omit `height` to let `aspectRatio` derive the
plotting area's height from its width. Set
`"width": "container", "aspectRatio": 1` on each plot in an `hconcat` to keep
the plots square as they resize. An auto-height embed lets the page grow, and a
chart below in a `vconcat` can keep a fixed height.

The ratio is width divided by height. Axes, legends, titles, and padding reserve
their own space. Vertical side legend groups stack in one column beside
aspect-ratio plots and their enclosing grids.

Use `aspectRatio` on standalone plots or plots inside concatenations. For
layered or multiscale plots, set it on the outer plot.

Set `viewportHeight` on the plot or a nested concat to scroll vertically. The
ratio still applies to the full plotting area. Omit `viewportWidth` on the plot
and all enclosing concats.

## Collapsed overhang

Axes, titles, and legends normally reserve space outside the plot area. A view
can disable reservation on selected edges with the "overhang" property:

```json
{
  "overhang": { "top": false }
}
```

The element remains visible, but may overlap adjacent content. This is useful
for dense composed layouts where the author controls the overlap. Missing edges
retain the default reservation behavior. Explicit "padding" remains reserved and
can be used to add a deliberate safety margin.

## Render order

Concat children render in declaration order by default. Set `zindex` on a child
to override its render order without changing its layout position. Higher values
render later, and children with equal values retain declaration order.

This is useful when unclipped marks extend into an adjacent track. For example,
a middle protein track can render after lollipop tracks above and below it:

```json
{
  "vconcat": [
    { "name": "upper-lollipops", "mark": "rule" },
    { "name": "protein", "zindex": 1, "mark": "rect" },
    { "name": "lower-lollipops", "mark": "rule" }
  ]
}
```

Axes, titles, backgrounds, and other view decorations have their own `zindex`
settings relative to composition content.

## Track annotations

`vconcat` and `hconcat` can draw annotations using ordinary marks and layers
across their visible tracks with the `annotate` array. Annotations require an
aligned scale shared across all visible tracks: `x` for `vconcat`, `y` for
`hconcat` (the default in both cases). Annotation layers cannot define their own
positional scales or request an independent or excluded shared scale.

Annotation positional fields do not expand the shared track domain. Other
encodings, such as color, remain ordinary data-driven encodings. Annotations
span the gaps without reserving layout space. They are clipped to the bounding
area of the visible track plots, excluding outer axes and titles, and render
after the tracks, so they remain in front of track marks even when a track has a
higher `zindex`.

Annotation legends appear around the whole concat using its usual legend
regions. Non-positional scales, such as color and size, are shared among
annotation entries and remain independent of track scales by default. The
concat's `resolve.scale.color: "shared"` makes tracks and annotations use the
same color scale and, by default, one legend.

Sharing is per channel, even when annotations encode different fields. An
annotation's `resolve.scale.color: "excluded"` isolates its color scale from
siblings and tracks. An explicit layer entry with
`resolve.scale.color: "independent"` gives its children separate color scales.
Legend resolution follows the scale unless configured otherwise.

The example below uses translucent rectangles to mark regions across two tracks:

EXAMPLE examples/docs/grammar/composition/concat/track-annotations.json height=300

## Resolve

By default, `vconcat` shares the `x` scale across its children and `hconcat`
shares the `y` scale. All other scales and all axes are independent by default.

### Shared axes

A shared axis requires a shared scale on the same channel. GenomeSpy draws the
axis line, ticks and labels once per row or column and the grid lines in each
participating view.

EXAMPLE examples/docs/grammar/composition/concat/shared-axes.json height=350

## Connecting adjacent plots

A positional encoding can reference an adjacent view's scale with
`scale.neighbor`. This allows the two endpoints of a mark to use different
coordinate systems, such as positions in two genomes.

To use different scales, set the resolution of the aligned channel to
`"independent"` on the enclosing concat.

| Layout    | Set to `"independent"` | Channels  | `scale.neighbor`     |
| --------- | ---------------------- | --------- | -------------------- |
| `vconcat` | `resolve.scale.x`      | `x`, `x2` | `"above"`, `"below"` |
| `hconcat` | `resolve.scale.y`      | `y`, `y2` | `"left"`, `"right"`  |

Each [ribbon](../mark/ribbon.md) below connects matching blocks on two tracks.
Zoom either track to see how its end of each ribbon follows the scale. The third
block runs in opposite directions on the two tracks, so its ribbon twists.

EXAMPLE examples/docs/grammar/composition/concat/synteny.json height=200 spechidden

The ribbon reads the scale above on `x` and the scale below on `x2`. Each
interval end inherits the scale of its start. The example uses `"clip": "x"` to
clip panned blocks at the left and right edges while keeping the ribbons flush
with the tracks.

```json
{
  "x": { "field": "aStart", "scale": { "neighbor": "above" } },
  "xEnd": { "field": "aEnd" },
  "x2": { "field": "bStart", "scale": { "neighbor": "below" } },
  "x2End": { "field": "bEnd" }
}
```

By default, a secondary channel uses the primary channel's scale. An explicit
`scale.neighbor` on the secondary channel overrides that default. Configure the
scale and axis on the referenced view.

Neighbor references are supported on Cartesian `point`, `rule`, `arrow`, `link`
and `ribbon` marks. The following constraints apply.

- The referenced view must be the immediate sibling in declaration order. For a
  mark inside a layer, adjacency is relative to the outermost layer.
- A referenced layer or nested concat must have a single shared scale on the
  aligned channel. Plot edges must align, and neither view can scroll along that
  dimension.
- Hiding the referenced view also hides the connecting mark.
  [Structural edits](../../api/views.md#mutating-views) must preserve the
  reference.
- A `rule` or `arrow` with both `x` and `y` requires at least one secondary
  endpoint. For a brush selection on a rule with different endpoint scales,
  specify the endpoint with [`project`](../conditional-encoding.md). For
  example, `"project": { "y": "y2" }` selects the right endpoint in the parallel
  coordinates plot below.

### Parallel coordinates

In a parallel coordinates plot, each vertical axis represents a different
variable. Each `rule` segment uses the local `y` scale for its left endpoint and
`"scale": { "neighbor": "right" }` on `y2` for its right endpoint. Zero spacing
and [collapsed left overhang](#collapsed-overhang) ensure that adjacent segments
meet at the axis.

Zoom the Horsepower axis to see how both adjoining segments change.

EXAMPLE examples/docs/grammar/composition/concat/parallel-coordinates.json height=300 spechidden

!!! disclaimer ""

    Based on [Vega's parallel coordinates example](https://vega.github.io/vega/examples/parallel-coordinates/)
    using `cars.json` from [vega-datasets](https://github.com/vega/vega-datasets).
    The example filters out cars without horsepower or fuel economy and extracts
    the year from each date.

### Mapping navigation between plots

The `mapNavigation` property synchronizes panning and zooming between plots with
independent scales. Each row of the connector's data defines a pair of
corresponding positions. Navigation is bidirectional and propagates through
chains of connected plots.

In this synthetic linkage disequilibrium (LD) example, the mapping relates
unevenly spaced genomic positions to evenly spaced matrix columns. Zoom in near
position 500, then drag the matrix to pan the genomic track.

EXAMPLE examples/docs/grammar/composition/concat/mapped-ld.json spechidden

Set `"mapNavigation": true` on a unit view directly between the two plots in a
`vconcat` or `hconcat`. Both endpoints must reference the adjacent plots' scales
on the aligned channel. Dragging or zooming within the connector applies the
gesture to the nearer plot. The initial pointer position determines which plot
receives the entire drag.

#### Scale and data requirements

Both scales must be zoomable and of type `linear`, `locus` or `index`. Use the
default band centers and padding. Zoom extents must be finite, except for a
complete, zero-based index with `"zoom": { "extent": "unbounded" }`, whose
bounds GenomeSpy can infer.

Positions must be strictly increasing on both sides in the connector's
transformed data. Repeated positions make the mapping ambiguous. Ribbons connect
intervals and do not support `mapNavigation`.

Filtering the connector changes the mapping. Hiding it preserves the mapping.
For a windowed matrix, provide the complete correspondence table separately from
the loaded cells and use global row and column origins.

#### Interpolation and transitions

The `mapNavigation` object configures how GenomeSpy interpolates between
corresponding positions and animates the other plot. In the example below,
linear interpolation assumes constant speed between consecutive checkpoints.
With `"transition": false`, both axes update immediately.

EXAMPLE examples/docs/grammar/composition/concat/mapped-checkpoints.json height=150 spechidden

SCHEMA NavigationMapping

##### Navigation transition

SCHEMA NavigationTransition type halfLife

#### Initialization, reset and bookmarks

GenomeSpy selects a reference scale for each group of connected plots. The order
of preference is explicitly named scales, automatically named scales, then
unnamed scales. Ties are resolved in declaration order. For a matrix with
changing column indices, give the genomic scale an explicit name so that the
genomic interval remains the reference.

If the connector has fewer than two rows, navigation is independent. When enough
data is available again, GenomeSpy realigns the plots to the reference scale,
even if the last interaction was on another plot.

During a transition, bookmarks record the target domain of the reference scale.
Restoring a bookmark can shift the other plot slightly because genomic intervals
cover whole bases and index intervals span at least one column.
