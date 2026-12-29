# Truncate Text

Use `truncateText` to fit each line of a label into a pixel width. It keeps
short lines intact and appends `ellipsis` to shortened lines. If the ellipsis
alone is too wide, the line becomes empty.

```json
{
  "type": "truncateText",
  "field": "description",
  "as": "label",
  "style": "caption",
  "limit": { "expr": "width - 16" }
}
```

Define `caption` in [config](../config.md#named-styles-and-resets) and use it
on the text mark too. The same [font settings](./measure-text.md) apply to
both transforms. Changes to the view width or font size recompute the label
from the input. Omit `limit` to keep the whole string. A zero or negative
limit produces an empty string.

Use `as` to keep the original field for tooltips. Null and undefined input
values become empty strings. The input field must exist.

To keep more of a long label, [wrap it first](./wrap-text.md) and truncate
only the lines that still exceed the limit.

## Parameters

SCHEMA StyledTruncateTextParams field as limit ellipsis font fontStyle fontWeight description

### With a named style

SCHEMA StyledTruncateTextParams style fontSize

### With an explicit size only

SCHEMA SizedTruncateTextParams fontSize
