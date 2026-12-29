# Text

Text mark displays each row as text.

EXAMPLE examples/docs/grammar/mark/text/text-mark.json height=150

## Channels

Text supports primary and secondary [position](./index.md#channels) channels,
plus `fill`, `color`, `fillOpacity`, `opacity`, `text`, `size`, and `angle`.

The `fill` property or channel controls the text color. `color` remains an alias;
an explicit `fill` takes precedence.

## Multiple lines

Use `\n` in a JSON string to start a new line. For example,
`"text": "TP53\n17p13.1"` places the cytogenetic band below the gene.
Field values and expression results can also contain line breaks. To keep
a label on one line, replace embedded breaks with spaces in the input.

Each line follows `align`. The `top`, `middle` and `bottom` baselines position
the whole block. The alphabetic baseline anchors its last line.

Set `lineHeight` to a positive multiple of the font size. The default is
`1.2`. For example, a 20 px label with `"lineHeight": 1.5` has 30 px between
baselines. You can also use an expression such as `{ "expr": "leading" }`
to adjust spacing without changing where the words wrap.
[Try changing the font size and line height](../transform/wrap-text.md#font-size-and-line-height).

Blank lines count, and long lines do not wrap automatically. Ranged text scales
the block as a unit. Sequence logos require a single line.

Use [wrapText](../transform/wrap-text.md) to break a field at word boundaries
or [truncateText](../transform/truncate-text.md) to shorten each line.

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

### Sequence logo

The example below demonstrates the use of the `logoLetters`, `squeeze`, and
`fitToBand` properties to ensure that the letters fully cover the rectangles
defined by the primary and secondary positional channels. Not all fonts look
good in sequence logos, but _Source Sans Pro_ seems decent.

EXAMPLE examples/docs/grammar/mark/text/sequence-logo.json height=150
