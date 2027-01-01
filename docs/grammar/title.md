# Titles

A title labels a plot, a track or a composed view. A string is enough for
a simple heading.

```json
{ "title": "Copy number" }
```

A title object can add a subtitle, as in the example below. By default,
the subtitle sits below the heading. Both can contain
[explicit line breaks](mark/text.md#multiple-lines).

EXAMPLE examples/docs/grammar/title/basic-title.json height=240

## Placement

Choose the side of the plot with `orient` and the position along that side
with `anchor`. Above and below the plot, `start` is on the left. To place
a title at the top of the left edge, choose `end`. On the right, choose
`start`.

![Title anchors run left to right above and below the plot, upwards on the left and downwards on the right.](../img/title-anchors.svg)

By default, titles reserve space outside the axes and legends. The
`frame` determines which edges the title lines up with.

- `"group"` uses the plot area.
- `"bounds"` includes axes, legends and other reserved space.
- [`"margin"`](#margin-titles) aligns titles at the outer edge of a row or column.

For an overlay, set `reserve` to `false` and keep the default `"group"` frame.
The built-in `"overlay-title"` style also moves the title inside the plot.

### Margin titles

Set `frame: "margin"` to line up track titles even when the axes have
different widths. In this example, **Regulatory elements** uses the space
above the numeric axis labels. Each row needs room for its own title, gap
and axis. The widest combination sets the margin for the whole stack.

EXAMPLE examples/docs/grammar/title/margin-titles.json spechidden

The title is horizontal by default in a margin. `anchor` positions the
whole block along the edge, while `align` positions the lines within it.
For example, `align: "right"` lines up the right ends of **ATAC-seq** and
**Read count**.

When a row gets too short, the subtitle disappears first, then the heading.
The margin still accounts for both lines so the plots stay aligned.
[Aligned separators](./composition/concat.md#separators) can extend to
the same edge across nested stacks.

## Title backgrounds

A fitted box keeps **Cosine** and its stacked subtitle legible over the
data. **Sine** reserves a full band above the plot and places its subtitle
on the same line with `subtitleLayout: "inline"`.

EXAMPLE examples/docs/grammar/title/backgrounds.json height=300

As the available width shrinks, the inline subtitle shortens, then
disappears with its gap before the heading shortens. This also works
without a background.

A fitted box moves with the text. A full band spans the chosen frame even
when the text moves along the edge. For example, a top margin band spans
the plot width, while a band with `frame: "bounds"` also spans the guides.

## Styling

Set defaults in `config.title` or select a named style with `title.style`.
The example shows the default `"group-title"`, a `"track-title"` based on
`"side-title"`, an `"overlay-title"` and a custom style.

EXAMPLE examples/docs/grammar/title/title-styles.json height=280

To style subtitles independently, override `config.style["group-subtitle"]`.
See [Title defaults](./config.md#title-defaults) for how styles and
configuration interact.

### Reuse title text

A view with `"title": {}` inherits its heading from `config.title.text` or
a named style. Each plot evaluates the expression in its own scope, so
these headings read **A coverage** and **B coverage**.

```json
{
  "config": { "title": { "text": { "expr": "sample + ' coverage'" } } },
  "data": { "values": [{}] },
  "vconcat": [
    {
      "params": [{ "name": "sample", "value": "A" }],
      "title": {},
      "mark": "point"
    },
    {
      "params": [{ "name": "sample", "value": "B" }],
      "title": {},
      "mark": "point"
    }
  ]
}
```

An explicit string or `title.text` overrides the inherited heading. An empty
string clears either part independently. A view without a `title`
declaration stays untitled.

## Properties

The same properties apply to view titles, `config.title` and named title styles.

SCHEMA Title

### Background properties

SCHEMA TitleBackground
