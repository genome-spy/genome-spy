# Wrap Text

`wrapText` inserts line breaks between words and keeps each label in a
single string. Resize the plot to see the label reflow.

EXAMPLE examples/docs/grammar/transform/wrap-text/responsive-label.json height=120

Here, `width - 16` leaves eight pixels on each side. The transform and the
[text mark](../mark/text.md) share a [named style](../config.md#named-styles-and-resets)
called `caption` so they use the same font settings.

## How lines break

`wrapText` replaces spaces or tabs with a newline where the line breaks.
It preserves other spacing and existing line breaks. Long words can exceed
the limit. For a strict width, apply [truncateText](./truncate-text.md)
after wrapping with the same width and font settings.

## Font size and line height

Changing the font size reflows the text. Changing `lineHeight` adjusts the
spacing between lines. Wrapping leaves the plot height unchanged, so the
final `formula` keeps only complete lines that fit.

EXAMPLE examples/docs/grammar/transform/wrap-text/typography.json height=400

For a different width per row, set `limit` to a field name, as in the
[segment label example](./truncate-text.md#truncated-segment-labels).

## Parameters

SCHEMA StyledWrapTextParams field as limit font fontStyle fontWeight description

### With a named style

SCHEMA StyledWrapTextParams style fontSize

### With an explicit size only

SCHEMA SizedWrapTextParams fontSize
