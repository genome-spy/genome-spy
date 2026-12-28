# Arrow

The `"arrow"` mark displays each row as a directed line or ranged
segment. It supports horizontal, vertical, and diagonal arrows, making it useful
for genomic and protein annotations where span and direction both carry meaning,
such as genes, transcripts, alignments, and directional protein domains, and for
general directed relationships.

EXAMPLE examples/docs/grammar/mark/arrow/arrow-mark.json height=200

## Channels

The arrow mark supports the primary and secondary [position](./index.md#channels)
channels, the `direction` channel, and the `color`, `stroke`, `fill`,
`opacity`, `strokeOpacity`, `fillOpacity`, and `strokeWidth` channels.

The position channels define the arrow endpoints. Axis-aligned arrows can use
only `x` and `x2`, or only `y` and `y2`; diagonal arrows use both `x`/`x2` and
`y`/`y2`. By default, the arrowhead points from the primary endpoint (`x`, `y`)
toward the secondary endpoint (`x2`, `y2`). The `direction` channel can
override this and is often the most convenient way to map strand-like values
such as `+` and `-` to `"forward"` and `"reverse"`. The `"both"` direction
places equivalent arrowheads at both endpoints. Automatic direction scales use
only `"forward"` and `"reverse"`. Select `"both"` or `"none"` with an explicit
mark value, encoding value, or scale range.

Use `"none"` for a flat-ended stem. It skips arrowheads, repeated heads, and
the start notch. A mark with `direction: "none"` and `stem: false` is invisible.
You can mix `"none"`, `"forward"`, and `"reverse"` in one encoded layer to
place a head on just the terminal segment of a multi-part shape.

With `headSpacing`, heads repeat from the arrow tip by default. Set
`headAnchor: "viewport"` to keep the pattern stationary while panning and
zooming. Head centers align with multiples of the spacing along the arrow,
measured from the plot's top-left corner. Opposite strands share the same
positions. Short segments may show only the stem when no complete head fits.

For a bidirectional arrow, `headSpacing` and `startNotch` are suppressed because
neither a repeated direction nor a unique start is meaningful. Other head
properties apply symmetrically. In particular, `headPlacement: "inside"` keeps
both heads within the encoded interval, while `"outside"` extends both ends.
`headNotchAngle` controls the concavity of both triangle heads; open heads use
`headAngle` for their inner edges as they do for one-way arrows.

Shape is controlled with mark properties. The `size` mark property controls the
stem thickness. Numeric `size` values are pixels. For axis-aligned arrows,
`size: { "band": 0.8 }` uses a fraction of the perpendicular band width. If the
perpendicular channel has no band-like scale, the fraction is resolved against
the perpendicular view span. Band-relative size is not supported for diagonal
arrows.

`headWidth` is a multiplier of the resolved `size`. Values above `1` make the
arrowhead wider than the stem.

## Properties

SCHEMA ArrowProps

## Examples

### Built-in Styles

Built-in styles provide common arrow shapes:

- `"arrow-transcript"` draws a thin transcript-like line with repeated heads.
- `"arrow-block"` draws a thick filled segment with an arrowhead.
- `"arrow-block-notch"` draws a thick filled segment with an arrowhead and a
  start notch. Its arrowhead is placed outside the encoded segment, leaving the
  block span available for the notched stem.

EXAMPLE examples/docs/grammar/mark/arrow/arrow-styles.json height=240 spechidden

### Arrow Playground

The arrow shape parameters and direction can be adjusted interactively. Select
`"both"` to see how repeated heads and the start notch are suppressed:

EXAMPLE examples/docs/grammar/mark/arrow/arrow-playground.json height=600 spechidden
