# Truncate Text

`truncateText` adds an ellipsis to lines it shortens to fit the available
width. Lines that already fit stay intact. If the ellipsis alone is too
wide, the line becomes empty.

```json
{
  "type": "truncateText",
  "field": "description",
  "as": "label",
  "style": "caption",
  "limit": { "expr": "width - 16" }
}
```

The example uses `caption` as the name of a [custom style](../config.md#named-styles-and-resets).
You can share any named style with the [text mark](../mark/text.md) or set
`fontSize` directly.

To keep more of a long label, [wrap it first](./wrap-text.md) and truncate
only the lines that still exceed the limit.

## Truncated segment labels

Set `limit` to a field name to give each label its own width. Here, the
formulas convert the visible length of each segment to pixels and subtract
five pixels of padding on each side. Zoom or pan to see how the labels
stay centered at a fixed font size.

EXAMPLE examples/docs/grammar/transform/truncate-text/truncated-segments.json height=250

!!! warning "Performance when zooming and panning"

    The transforms in this example depend on the visible range, so they run
    every time you zoom or pan. For large amounts of text,
    [ranged text](../mark/text.md#ranged-text) is more efficient.

## Parameters

SCHEMA StyledTruncateTextParams field as limit ellipsis font fontStyle fontWeight description

### With a named style

SCHEMA StyledTruncateTextParams style fontSize

### With an explicit size only

SCHEMA SizedTruncateTextParams fontSize
