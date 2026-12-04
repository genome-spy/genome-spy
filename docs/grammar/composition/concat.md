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

### Aspect ratio

Set `aspectRatio` to derive a plot's height from its allocated width. For
example, `"width": "container", "aspectRatio": 1` makes a responsive square
plot. Put those properties on each plot in an `hconcat` to make the plots share
the width and grow vertically. A separate chart below them in a `vconcat` can
still specify its own fixed height. Use an auto-height embed container to let
the page grow with the plots.

The ratio is plot width divided by plot height. Axes, legends, titles, and
padding have their own space. Vertically arranged side legend groups stack in
one column beside ratio plots and their enclosing grids. Set an explicit
`width` and leave `height` out. For layered or multiscale plots, set the ratio
on the outer plot. The layout supports standalone plots and plots nested in
concatenations without scrollable viewports.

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
