# Wrap Text

Use `wrapText` to break a label into lines that fit the available width.
The transform inserts newlines in one string per row, so picking any line
selects the same datum.

Resize the plot to see the annotation reflow. The expression `width - 16`
uses the plot's inner width and leaves eight pixels on each side.

EXAMPLE examples/docs/grammar/transform/wrap-text/responsive-label.json height=120

## Choosing a width

Set `limit` to a number of pixels or an expression independent of the current
row. Use a finite value. A zero or negative limit produces an empty string.
When the width grows, the transform wraps the original input again.
Allow enough height for the expected lines. Wrapping does not resize the view.

Use the same [named style](../config.md#named-styles-and-resets) on the
transform and the [text mark](../mark/text.md) to share font settings.
A size encoding on the mark has no effect on the transform. Line breaks
can vary with the renderer's font metrics.

## How lines break

Each line takes as many whole words as fit. The transform breaks at spaces
and tabs, removing the whitespace where it inserts a newline. It preserves
other spacing, nonbreaking spaces and explicit line breaks, including blank
lines. Long words such as genomic identifiers can exceed the limit.

For a strict width, follow wrapping with
[truncateText](./truncate-text.md) on the output field using the same limit
and font settings. [measureText](./measure-text.md) then gives the width of
the widest displayed line.

Use `as` to keep the source field for tooltips, grouping and scales.
For a nested input such as `meta.description`, choose a flat output name
such as `label`. Null and undefined values become empty strings. The input
field must exist. Format numbers before wrapping and omit `format` on the
text encoding so it displays the resulting string directly.

## Font size and line height

Try the sliders below. Changing the font size moves the line breaks because
`wrapText` and the text mark share the same style. Changing `lineHeight`
adjusts the spacing between lines. The final `formula` keeps only the
complete lines that fit in the plot.

EXAMPLE examples/docs/grammar/transform/wrap-text/typography.json height=400

## Parameters

SCHEMA StyledWrapTextParams field as limit font fontStyle fontWeight description

### With a named style

SCHEMA StyledWrapTextParams style fontSize

### With an explicit size only

SCHEMA SizedWrapTextParams fontSize
