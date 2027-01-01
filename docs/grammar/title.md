# Titles

View titles label complete views, tracks, and composed layouts. A title can be
given as a string shorthand or as a title object:

```json title="String title shorthand"
{
  "title": "Copy number"
}
```

```json title="Title object"
{
  "title": {
    "text": "Copy number",
    "subtitle": "Segment mean\nLog ratio",
    "orient": "top",
    "anchor": "start"
  }
}
```

### Example

EXAMPLE examples/docs/grammar/title/basic-title.json height=240

## Placement

Choose the side of the plot with `orient` and the position along that side
with `anchor`. Above and below the plot, `start` is on the left. Beside the
plot, the direction depends on the side. To place a title at the top of
the left margin, set `anchor: "end"`. On the right, set `anchor: "start"`.

![Title anchors run left to right above and below the plot, upwards on the left and downwards on the right.](../img/title-anchors.svg)

## Reserved and overlay titles

By default, titles reserve space outside the axes and legends on their side
of the plot. The `frame` determines where the title is anchored.

- `"group"` uses the plot area.
- `"bounds"` includes the axes, legends and other reserved space.
- [`"margin"`](#margin-titles) aligns titles at the outer edge of a row or column.

For an overlay, set `reserve: false` and leave `frame` at its default,
`"group"`. The title can overlap the plot without changing its size.

## Margin titles

Set `frame: "margin"` to line up track titles even when the axes have
different widths. In this example, **Regulatory elements** uses the space
above the numeric axis labels. Each row needs room for its own title, gap
and axis. The widest combination sets the margin for the whole stack.

EXAMPLE examples/docs/grammar/title/margin-titles.json spechidden

The heading and subtitle form a single block, horizontal by default.
`anchor` positions the block along the plot edge. For stacked titles,
`align` positions the two lines within it.
For example, changing `align` to `"right"` lines up the right ends of
**ATAC-seq** and **Read count**.

The same layout works above or below plots in a horizontal stack. A bottom
title with a subtitle moves up so the last lines stay aligned.
[Aligned separators](./composition/concat.md#separators) can extend to
the same edge across nested stacks.

A margin title reserves space. Its `offset`
sets the minimum gap to the guides. Set `limit` to shorten long labels
with an ellipsis. To read a left margin title from bottom
to top, use `"orient": "left", "frame": "margin", "angle": -90`. The text
then fits the plot height. Use 90 on the right to read from top to bottom.

When a row is too short for a horizontal side title, the subtitle disappears
first, then the heading.
The side margin still accounts for both lines so resizing a row keeps
the plots aligned. A whole facet can have a margin title. Facet headers
and dimension titles support only `"group"` and `"bounds"`.

Use [explicit line breaks](mark/text.md#multiple-lines) in either the heading
or the subtitle. Use `lineHeight` and `subtitleLineHeight` to set the spacing
within each block as a multiple of its own font size. Both default to `1.2`.
Use `subtitlePadding` for the gap between blocks.

Stacked margin titles shorten each line independently. If a subtitle
is too tall, the whole subtitle disappears. Avoid size expressions that make
the plot alternate between two sizes as the title gains or loses a line.

## Subtitles

Use `subtitle` to add secondary title text. Subtitles share the same orientation
and anchor as the main title. `subtitlePadding` controls the spacing between the
main title and subtitle.

Subtitle styling can be configured separately with properties such as
`subtitleColor`, `subtitleFontSize`, and `subtitleFontWeight`.

The default subtitle text style comes from the built-in `"group-subtitle"`
style. Override `config.style["group-subtitle"]` to change subtitle defaults
without changing main title text.

### Inline subtitles

Set `subtitleLayout` to `"inline"` to put both parts on one alphabetic
baseline. For example, a theme can place **Signal** and _Read depth_ on
the same line while keeping their own sizes and colors.

```json
{
  "config": {
    "title": {
      "subtitleLayout": "inline",
      "subtitlePadding": 6,
      "subtitleFontSize": 11,
      "subtitleColor": "#555"
    }
  },
  "title": {
    "text": "Signal",
    "subtitle": "Read depth",
    "orient": "left",
    "background": { "fill": "white", "stroke": "#444", "padding": 4 }
  }
}
```

The pair reads bottom to top on the left. `anchor` positions both parts
together. Inline titles ignore `align` and `baseline` and replace each line
break with a space. They support constant angles of 0°, −90° and 90°.
Use `"stacked"` (the default) to restore separate lines.

The available length and `limit` apply to the pair, including the gap.
The subtitle shortens first, then disappears with its gap before the
heading shortens. This also works without a background. For inline titles,
`dx` and `dy` move the whole block in screen pixels.

## Title backgrounds

A background can keep an overlay title legible as data moves behind it.
The first plot below adds a fitted box to the built-in `"overlay-title"`
style. The plot keeps its full height. The second plot reserves space for
a heading band with `"extent": "full"`.

EXAMPLE examples/docs/grammar/title/backgrounds.json height=300

The heading and subtitle share one box. Padding goes inside the border,
and `subtitlePadding` separates the two lines. A full band spans the title
frame along the chosen edge. For example, a top margin title spans the
plot width, while a top title with `"frame": "bounds"` also spans the guides.

For a decorated title, `offset` measures from the outside of the box.
A positive offset leaves a gap outside the plot or guides. A negative offset
moves the box inside the plot, as in `"overlay-title"`. Margin titles still
require a nonnegative offset. The `dx` and `dy` translations move the whole
block. A full band stays aligned with its frame when the text moves along
the edge.

A background in `config.style["overlay-title"]` applies to titles that use
that named style. An individual title can clear it with
`"background": null`. Backgrounds and margin titles support constant angles of
0°, −90° and 90°. A background preserves the default rotation of a side
title. Set `"angle": 0` to keep it horizontal.

## Styling

Title defaults come from `config.title` and from named styles in `config.style`.
If both `config.title.style` and `title.style` are omitted, GenomeSpy applies
the built-in `"group-title"` style. See [Config and Themes](./config.md) for
more about configuration scopes and named styles.

### Reuse title text

A view can request a title with `"title": {}` to use `config.title.text`,
or select a named style that supplies the text. In this example, both plots
use the same style. Each heading reads the local `sample` parameter of the
plot it labels.

```json
{
  "config": {
    "style": {
      "sample-heading": { "text": { "expr": "sample + ' coverage'" } }
    }
  },
  "data": { "values": [{}] },
  "vconcat": [
    {
      "params": [{ "name": "sample", "value": "A" }],
      "title": { "style": "sample-heading" },
      "mark": "point"
    },
    {
      "params": [{ "name": "sample", "value": "B" }],
      "title": { "style": "sample-heading" },
      "mark": "point"
    }
  ]
}
```

An explicit string or `title.text` overrides the heading from the style.
A view without a `title` declaration stays untitled.

To clear an inherited subtitle, set `"subtitle": ""`. To keep just the
subtitle, set `"text": ""`. An empty string takes no space, even when it
comes from an expression. The gap appears only when both parts have text.
Set `"orient": "none"` to hide the whole title block.

### Style names and defaults

GenomeSpy includes built-in title styles for common layout patterns:

- `"group-title"` for ordinary view and group titles
- `"side-title"` for labels to the left of the plot
- `"track-title"` for track labels, using `"side-title"` by default
- `"overlay-title"` for titles drawn over the plot area

EXAMPLE examples/docs/grammar/title/title-styles.json height=280

Named styles can be referenced with `title.style`:

```json
{
  "title": {
    "text": "Custom title",
    "style": "custom-title"
  },
  "config": {
    "style": {
      "custom-title": {
        "fontSize": 18,
        "fontWeight": "bold",
        "color": "#4a90e2"
      }
    }
  }
}
```

Use `config.title` for defaults that apply to all titles in a configuration
scope:

```json
{
  "config": {
    "title": {
      "fontSize": 13,
      "subtitleFontSize": 11,
      "subtitlePadding": 4
    }
  }
}
```

## Properties

SCHEMA Title

### Background properties

SCHEMA TitleBackground

### Config Properties

SCHEMA TitleConfig
