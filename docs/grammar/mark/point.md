# Point

Point mark displays each row as a symbol. Points are often used to create
a scatter plot. In the genomic context, they could represent, for example,
point mutations at genomic loci.

EXAMPLE examples/docs/grammar/mark/point/point-mark.json height=200

## Channels

In addition to standard [position and offset](./index.md#channels) channels and
`color`, `opacity`, and `strokeWidth` channels, point mark has the `size` and
`shape` channels.

The legacy point `dx` and `dy` channels remain supported for compatibility.
New specifications should use `xOffset` and `yOffset`. Unlike `yOffset`, where
positive values move down, positive legacy `dy` values move up. Do not specify
both forms on the same axis. Text-mark `dx` and `dy` properties are unrelated:
they remain glyph offsets applied after text rotation.

## Properties

SCHEMA PointProps

## Examples

### Plenty of points

The example below demonstrates how points can be varied by using
`shape`, `fill`, `size`, `strokeWidth`, and `angle` channels.

EXAMPLE examples/docs/grammar/mark/point/plenty-of-points.json

## Zoom behavior

Although points are infinitely small on the real number line, they have a
specific diameter on the screen. Thus, closely located points tend to overlap
each other. Decreasing the point size reduces the probability of overlap, but
in a zoomed-in view, the plot may become overly sparse.

To control overplotting, the point mark provides two zooming behaviors that
adjust the point size and visibility based on the zoom level.

### Geometric zoom

Geometric zoom automatically changes the size of points as you zoom in or out.
In the example below, the `size` property is set using an
[expression](../expressions.md) that calls `zoomLevel()`. The expression
`min(0.5 * pow(zoomLevel(), 1.5), 200)` means that as you zoom in, point size
increases, but the growth rate is controlled by the exponent. This helps keep
points visible and reduces overlap at higher zoom levels, while preventing them
from becoming too large. Use `zoomLevel("x")` when only horizontal zoom should
affect the size.

EXAMPLE examples/docs/grammar/mark/point/geometric-zoom.json

!!! tip

    You can use geometric zoom to improve rendering performance. Smaller points
    are faster to render than large points.

### Semantic zoom

Encode a score field in `semanticScore` to reveal lower-scoring points as you
zoom in. The `semanticZoomFraction` property sets the fraction eligible to draw
at the initial zoom. GenomeSpy converts that fraction to a score cutoff using
the mark's score distribution. As you zoom in, the cutoff relaxes.

The example below starts with about 0.2% of 200,000 points, ranked by score.
Zoom in to reveal more points.

EXAMPLE examples/docs/grammar/mark/point/semantic-zoom.json

!!! tip

    The score-based semantic zoom is great for filtering point mutations and
    indels that are scored using [CADD](https://cadd.gs.washington.edu/),
    for example.

#### Baseline and selected fractions

Use the object form of `semanticZoomFraction` to show more detail in an active
[appearance selection](../parameters.md#selection-and-semantic-zoom). Both
fractions use the whole mark's score distribution and scale with zoom.

SCHEMA SemanticZoomFractions

At the initial zoom, this mark can draw the highest-scoring 8% of its points.
It can also draw selected points whose scores fall in the top 12%.

```json
{
  "type": "point",
  "semanticZoomFraction": {
    "base": 0.08,
    "selected": 0.12
  }
}
```

Set both fractions to the same value below 1 to give all points the same
cutoff. Use an [expression reference](../expressions.md) for either fraction to
make it respond to a parameter, such as a brush-size estimate.
