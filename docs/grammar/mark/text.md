# Text

Text mark displays each row as text.

EXAMPLE examples/docs/grammar/mark/text/text-mark.json height=150

## Channels

Text supports primary and secondary [position](./index.md#channels) channels,
plus `fill`, `color`, `fillOpacity`, `opacity`, `text`, `size`, and `angle`.

The `fill` property or channel controls the text color. `color` remains an alias;
an explicit `fill` takes precedence.

## Multiple lines

Insert `\n` for an explicit line break, as in `"text": "TP53\n17p13.1"`.
[wrapText](../transform/wrap-text.md) wraps words to fit a width, and
[truncateText](../transform/truncate-text.md) shortens each line.

## Properties

SCHEMA TextProps

## Examples

GenomeSpy's text mark provides several tricks useful with segmented data and
zoomable visualizations.

### Ranged text

The `x2` and `y2` channels allow for positioning the text inside a segment. The
text is either squeezed (default) or hidden when it does not fit in the segment.
The `squeeze` property controls the behavior.

Squeezed text preserves its glyph proportions. Sequence-logo letters are
different: `logoLetters` stretches the measured glyph ink independently in each
direction so that it fills the encoded cell.

The example below has two layers: gray rectangles at the bottom and ranged
text on the top. Try to zoom and pan to see how they behave!

EXAMPLE examples/docs/grammar/mark/text/ranged-text.json height=250

### Truncated segment labels

To keep the font size fixed, give [truncateText](../transform/truncate-text.md)
a width field. Here, the formulas find the visible part of each segment,
convert its length to pixels and leave five pixels on each side. The text
mark uses only the midpoint. Zoom or pan to see the labels update.

EXAMPLE examples/docs/grammar/mark/text/truncated-segments.json height=250

### Sequence logo

The example below demonstrates the use of the `logoLetters`, `squeeze`, and
`fitToBand` properties to ensure that the letters fully cover the rectangles
defined by the primary and secondary positional channels. Not all fonts look
good in sequence logos, but _Source Sans Pro_ seems decent.

EXAMPLE examples/docs/grammar/mark/text/sequence-logo.json height=150
