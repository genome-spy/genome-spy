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

For a different width per row, set `limit` to a field name, as in the
[segment label example](../mark/text.md#truncated-segment-labels).

## Parameters

SCHEMA StyledTruncateTextParams field as limit ellipsis font fontStyle fontWeight description

### With a named style

SCHEMA StyledTruncateTextParams style fontSize

### With an explicit size only

SCHEMA SizedTruncateTextParams fontSize
