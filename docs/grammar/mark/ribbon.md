# Ribbon

A `"ribbon"` connects two intervals with a filled band. Each row specifies where
the band starts and ends and how wide it is at each end. Use ribbons to show
matching regions in two genomes or flows between nodes in a Sankey diagram.

## Synteny

One side of the ribbon joins the two starts and the other joins the two ends.
Reverse one interval to show an inversion. In the third block below, the upper
interval runs from 44 to 72 and the lower one from 103 to 75. Picking either
half of the twist returns the same row.

EXAMPLE examples/docs/grammar/composition/concat/synteny.json

The tracks have independent scales. The ribbon borrows them with
[`scale.neighbor`](../composition/concat.md#connecting-adjacent-plots). For
genomic coordinates, use `chrom` and `pos` on each boundary and specify the
assembly on each track's locus scale.

## Channels

| Orientation          | Source interval | Target interval | Default placement |
| -------------------- | --------------- | --------------- | ----------------- |
| `vertical` (default) | `x` → `xEnd`    | `x2` → `x2End`  | Top to bottom     |
| `horizontal`         | `y` → `yEnd`    | `y2` → `y2End`  | Left to right     |

Specify all four boundaries. Set the type, scale and axis on `x` or `y`. The
secondary position (`x2` or `y2`) uses the same scale unless you specify a
different neighbor. Each `End` channel takes its coordinate system from the
corresponding start. For index and locus scales, use half-open intervals, as for
[rectangles](rect.md). A zero-width interval makes a pointed tip. If both
intervals have zero width, use a [link](link.md) to connect the points.

Vertical ribbons default to `y` = 1 and `y2` = 0. Horizontal ribbons default to
`x` = 0 and `x2` = 1. These values are fractions of the view. Encode these
channels to place the ends elsewhere. [Offsets](index.md#offset-channels) move
both boundaries of the corresponding interval together.

Use `color` and `opacity` to style the band, or set `fill`, `fillOpacity`,
`stroke`, `strokeOpacity` and `strokeWidth` separately. Set
`"linkShape": "line"` for straight sides.

A brush tests the interval starts. When the starts use different scales, choose
one with
[`project`](../conditional-encoding.md#testing-different-link-endpoints). For
example, `"project": { "x": "x2" }` tests the lower block's start.

## Sankey diagrams

Compute node positions and stack the flows at each node before drawing. In this
example, the lower left node spans 0 to 48. Its two outgoing flows occupy 0 to
22 and 22 to 48. The second flow arrives at 40 to 66, preserving its thickness
of 26.

EXAMPLE examples/docs/grammar/mark/ribbon/sankey.json

The [rectangles](rect.md) and ribbons share both scales. Each flow runs from the
right edge of its source node (`x`) to the left edge of its target node (`x2`).
If your layout supplies a center and a width at each end, use
`center - width / 2` and `center + width / 2` as the interval boundaries.

## Properties

SCHEMA RibbonProps
