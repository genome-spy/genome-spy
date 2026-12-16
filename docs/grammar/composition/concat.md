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
`true` to enable the defaults or provide a
[`rule` mark](../mark/rule.md) style object.
Use `includePlotMargin: false` to keep the separators inside the plot area.

EXAMPLE examples/docs/grammar/composition/concat/concat-separators.json height=280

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
properties, and may constrain the final size with `minPx` and `maxPx`.
Numbers are interpreted as absolute sizes, and `"container"` is the same as
`{ grow: 1 }`. A SizeDef with only `minPx` or `maxPx` also uses `{ grow: 1 }`.
Undefined sizes generally default to `"container"`.
Expression references may be used where the resolved value is a number or
`"container"`.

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

Scale padding determines the cell width within each step. For example, a
20 px band step with `paddingInner: 0.2` has a 16 px cell width.
[Grouping gaps](../scale.md#grouping-gaps) add their pixel widths to the plot
size without changing the base step. Four unpadded band categories at a 20 px
step with one 8 px grouping gap need an 88 px plot width, excluding guides and
view padding. Four unpadded point categories have three intervals and need
68 px with the same step and gap.

For nested categories, `for` chooses between
[primary and offset steps](../scale.md#nested-offset-scales).

SCHEMA Step

### Scrollable viewports

Sometimes the contents of a view are so large that they do not fit into the
available space. In such cases, the view can be made scrollable by setting an
explicit size for the view using the `viewportWidth` and `viewportHeight`
properties. They accept the same values as `width` and `height` properties except
for the step size. These **layout viewports** are useful for showing categorical
rows or columns at a fixed step size. Band and point scales can alternatively
use [scale viewports](../scale.md#categorical-scale-viewports) for zooming and
panning within the available plot size.

Step-based `width` and `height` determine the full content size, including any
grouping gaps. The viewport dimensions control how much of that content is
visible at once.

Besides using the scrollbars, you can scroll a viewport by dragging its content.
Scrolling differs from panning: panning changes a continuous scale's domain or
a band/point scale's viewport. Scrolling moves a layout viewport over content
that is already laid out, leaving the scales unchanged. A drag pans along
axes that have a zoomable scale and scrolls along axes that don't. For example,
in a tall stack of tracks with a genomic x axis and a `viewportHeight`, dragging
sideways pans the genome and dragging up or down scrolls through the tracks.

Once a drag can scroll, it follows its main direction after the first few
pixels, so scrolling vertically does not also pan horizontally.

EXAMPLE examples/docs/grammar/composition/concat/scrollable-viewports.json height=200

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
scroll range disappears, subsequent growth starts at that edge again. Anchors
do not reverse data or scale order. They apply only to viewport dimensions.

The [Lambda phage gene map](../../examples/genomic-data/lambda-phage-gene-map.md)
uses bottom anchoring to keep product labels next to the gene arrows as zooming
changes the number of label lanes.

The following grid opens at its bottom-right corner:

EXAMPLE examples/docs/grammar/composition/concat/viewport-anchors.json height=200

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

Set `viewportHeight` on the plot or a nested concat to scroll vertically.
The ratio still applies to the full plotting area. Omit `viewportWidth` on
the plot and all enclosing concats.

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
retain the default reservation behavior. Explicit "padding" remains reserved
and can be used to add a deliberate safety margin.

## Render order

Concat children render in declaration order by default. Set `zindex` on a
child to override its render order without changing its layout position. Higher
values render later, and children with equal values retain declaration order.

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
area of the visible track plots, excluding outer axes and titles, and render after
the tracks, so they remain in front of track marks even when a track has a
higher `zindex`.

Annotation legends appear around the whole concat using its usual legend regions.
Non-positional scales, such as color and size, are shared among annotation entries
and remain independent of track scales by default. The concat's
`resolve.scale.color: "shared"` makes tracks and annotations use the same color
scale and, by default, one legend.

Sharing is per channel, even when annotations encode different fields. An
annotation's `resolve.scale.color: "excluded"` isolates its color scale from
siblings and tracks. An explicit layer entry with
`resolve.scale.color: "independent"` gives its children separate color scales.
Legend resolution follows the scale unless configured otherwise.

The example below uses translucent rectangles to mark regions across two tracks:

EXAMPLE examples/docs/grammar/composition/concat/track-annotations.json height=300

## Resolve

By default, all channels have `"independent"` scales and axes. However, because
track-based layouts that resemble genome browsers are such a common use case,
`vconcat` defaults to `"shared"` resolution for `x` channel and `hconcat`
defaults to `"shared"` resolution for `y` channel.

### Shared axes

Concatenation operators support shared axes on channels that also have shared
scales. Axis domain line, ticks, and labels are drawn only once for each row or column.
Grid lines are drawn for all participating views.

EXAMPLE examples/docs/grammar/composition/concat/shared-axes.json height=350

### Connecting adjacent plots

A connector can read a different scale at each end. In this example, the upper
tracks share a locus scale. The matrix below uses an index scale. Variants B and
C share a genomic position and connect to separate diagonal cells. Zoom either
plot to see the links follow it.

EXAMPLE examples/docs/grammar/composition/concat/variant-columns.json spechidden

The middle plot draws one curved link per variant. Each link reads the genomic
position and column index from the same row. The neighboring plots supply the
mappings and keep control of their domains, axes and navigation.

```json
{
  "x": { "chrom": "chrom", "pos": "pos", "scale": { "neighbor": "above" } },
  "x2": { "field": "index", "scale": { "neighbor": "below" } },
  "y": { "value": 1 },
  "y2": { "value": 0 }
}
```

Set the outer concat's aligned scales to `"independent"` to give the plots
different coordinate systems. In a `vconcat`, `x` and `x2` can reference
`"above"` or `"below"`. In an `hconcat`, `y` and `y2` can reference `"left"` or
`"right"`. A secondary data position follows the primary scale unless it
specifies its own neighbor.

For parallel coordinates, each segment owns the scale on its left and reads the
next plot's scale on its right. Zero spacing and collapsed left overhang place
the ends together. Zoom the Horsepower axis to move both adjoining ends.

EXAMPLE examples/docs/grammar/composition/concat/parallel-coordinates.json height=460 spechidden

!!! disclaimer ""

    Based on [Vega's parallel coordinates example](https://vega.github.io/vega/examples/parallel-coordinates/)
    using `cars.json` from [vega-datasets](https://github.com/vega/vega-datasets).
    The example filters out cars without horsepower or fuel economy and extracts
    the year from each date.

Neighbor references work on Cartesian rule, arrow, link and point marks.
Enclosing layers use the same neighbor. The target must be the immediate sibling
in declaration order within the nearest concat. A layer or nested concat can
supply one shared scale across aligned tracks. Keep plot edges aligned, with
no scrolling along the borrowed dimension. For a rule or arrow with both
`x` and `y`, specify at least one secondary endpoint. Hiding the target hides the
connecting mark. [Structural edits](../../api/views.md#mutating-views) must
preserve the reference.

When a brush tests a rule whose endpoints use different scales, choose the
endpoint explicitly with [`project`](../conditional-encoding.md), for example
`"project": { "y": "y2" }` to test the right endpoint.

### Mapping navigation between plots

Add `"mapNavigation": true` to a connector to pan and zoom from either plot.
You can also drag or zoom anywhere on the connector. The nearer plot drives
the gesture. A drag keeps controlling the same plot even if the pointer
crosses the midpoint.

The connector's rows tell GenomeSpy which positions correspond. In this
synthetic linkage disequilibrium (LD) example, unevenly spaced genomic
positions correspond to evenly spaced matrix columns. Zoom in on the cluster
near position 500, then drag the matrix to move along the genome.

EXAMPLE examples/docs/grammar/composition/concat/mapped-ld.json spechidden

Place the connector directly between two plots in a `vconcat` or `hconcat`.
Borrow both neighbors' independent, zoomable scales on the aligned axis.
Each neighbor can be a layer or a nested concat with a shared scale.
A chain of connectors lets any plot drive all the others.

Supply a complete table with strictly increasing positions on both sides.
GenomeSpy uses the transformed rows, so filtering the connector changes
the mapping. Hiding it preserves navigation. In the earlier example, B and C
have the same genomic position. That ambiguity prevents two-way navigation.

Linear, locus and index scales support mapping. Use default band centers
and padding, with finite zoom extents. A complete index numbered from zero
can supply its own bounds with `"zoom": { "extent": "unbounded" }`.
For a windowed matrix, keep the full correspondence table separate from
the loaded cells and use global column and row origins.

By default, GenomeSpy interpolates smoothly between positions and eases
the following plot toward its destination. Here, straight-line interpolation
between checkpoints assumes constant speed on each segment. Try zooming
either vertical scale. The other responds immediately.

EXAMPLE examples/docs/grammar/composition/concat/mapped-checkpoints.json height=320 spechidden

SCHEMA NavigationMapping

For initialization, reset and bookmarks, GenomeSpy prefers an explicitly
named scale, then an automatically named scale, then an unnamed one.
Ties follow plot order. Name the stable coordinate system if ranks change
when new data arrives. If a connector has fewer than two rows, the plots can
move independently. When the rows return, the plots realign to the reference,
even if you moved a disconnected plot more recently.

Bookmarks save the reference target during motion.
Restoring can shift the other plot slightly because a genomic interval covers
whole bases and an index window spans at least one column.
