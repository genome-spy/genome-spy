# Global Config, Themes, and Styles

GenomeSpy supports visual defaults through `config`, theme selection
through `theme`, and reusable named styles through `config.style`. The key
idea is that configuration is hierarchical: it can be defined at the root, on
nested views, and at import sites, which makes it practical for large
visualizations composed of multiple panels, tracks, and reusable imported
subtrees that each need their own local defaults while still fitting into a
shared overall design.

## Quick example

The example below configures quantitative axes to show grid lines, changes
point defaults, and defines a reusable style bucket for the view background.

EXAMPLE examples/docs/grammar/config/config-overview.json height=220

## Properties

SCHEMA GenomeSpyConfig

## Theme, Config, and Style

Use `theme` when you want a broad preset for the whole visualization. Use
`config` when you want defaults for a scope. Use `style` when the same visual
treatment should be referenced by name from marks, axes, titles, or views.

## Named styles and resets

Named styles are defined under `config.style` and referenced with a `style`
property. Style references add reusable defaults before the object that
references them, so explicit properties still win.

Some guide config objects, such as axes and legends, can inherit styles from
more general config buckets. Set `style` to `null` in a deeper scope to clear
those inherited style defaults without clearing other inherited properties:

```json
{
  "config": {
    "legendTrack": {
      "style": null
    }
  }
}
```

This is useful when a broad default style applies to most of a visualization
but a subtree should keep the other defaults while using unstyled axes or
legends.

## Built-in themes

GenomeSpy currently supports these built-in themes:

- `genomespy`
- `vegalite`
- `quartz`
- `dark`
- `fivethirtyeight`
- `urbaninstitute`

The `genomespy` theme is the default GenomeSpy look. The `vegalite` theme
follows Vega-Lite defaults where GenomeSpy supports the same features. The
remaining themes are loosely adapted from
[vega-themes](https://github.com/vega/vega-themes).

Only `genomespy` follows CSS appearance settings. Other built-in themes supply
fixed colors and backgrounds.

EXAMPLE examples/docs/grammar/config/theme.json height=420

## Combine configurations

Choose a built-in `theme` at the root. To reuse defaults across visualizations
or apply them to just one panel, pass an array to `config` at the root, on a
nested view or at an import site.

```json
{
  "theme": "dark",
  "config": [
    { "point": { "size": 80, "opacity": 0.5 } },
    { "point": { "opacity": 0.8 } }
  ],
  "mark": "point"
}
```

The second object changes the point opacity to 0.8 and keeps the size at 80.
GenomeSpy merges the objects from left to right into a single configuration
for that view. Nested objects merge property by property. Later entries
replace entire arrays, including lists of style names.

## Reactive colors

Colors in mark properties, axes, chromosome guides, legends, titles, and view
backgrounds can use [expressions](./expressions.md). An object-valued
[parameter](./parameters.md) can group these colors into a palette. Updating
the palette changes an initialized visualization without reloading its data or
resetting zoom and selections.

### Default theme palette

The default `genomespy` theme stays light unless the host page opts into dark
mode through CSS `color-scheme`. Its canvas stays transparent in both modes, so
the host page must supply a matching surface.

The [light and dark mode embedding example](https://genomespy.app/docs/api/embed-examples/darkMode/)
demonstrates automatic switching and CSS customization.

A page that supports both modes can enable automatic browser preference changes:

```css
:root {
  color-scheme: light dark;
  background: light-dark(white, #19212a);
}
```

Set `color-scheme: light` or `color-scheme: dark` to force one mode. Tooltips
follow the same mode and respect `--genome-spy-foreground`.

Override these inherited CSS custom properties to customize the palette:

| CSS property                   | Used for                                                      | Light       | Dark        |
| ------------------------------ | ------------------------------------------------------------- | ----------- | ----------- |
| `--genome-spy-foreground`      | Text, titles, rules, links, transcript arrows, brush outlines | `black`     | `#e5ebf1`   |
| `--genome-spy-stroke`          | Axis domains, ticks, chromosome grids                         | `gray`      | `#a0adba`   |
| `--genome-spy-grid`            | Ordinary grid lines                                           | `lightgray` | `#3a4653`   |
| `--genome-spy-chromosome-tick` | Chromosome boundary ticks                                     | `#989898`   | `#b0bdca`   |
| `--genome-spy-symbol-stroke`   | Legend symbol outlines                                        | `#888`      | `#c0cbd6`   |
| `--genome-spy-background`      | Canvas and default export background                          | transparent | transparent |

```css
#plot {
  --genome-spy-foreground: light-dark(#352719, #f4e4cf);
  --genome-spy-grid: light-dark(#ded2c0, #5e4c37);
}
```

CSS colors must resolve to named colors, hex, RGB, or HSL. CSS Color 4 values
such as `oklch()` and `color(display-p3 ...)` are unsupported.

Browser preference changes and container or ancestor attribute changes refresh
the palette automatically. Changes to stylesheet rules alone are not observed.

For programmatic control through the `defaultThemeColors` parameter, see
[Updating appearance](../api/runtime-state.md#updating-appearance).

### Canvas and view backgrounds

The root `background` controls the entire canvas, while `view.fill` and
`config.view.fill` control individual view backgrounds. An explicit root
background overrides the theme background. A background expression can return
`null` for transparency.

See [Image export](../api/instance.md#exporting-raster-images) for export
background options.

## Config scopes

Config can appear in the root spec, in any view, and at an import site. Scopes
are merged from outermost to innermost, so the closest scope wins.

At an [import site](./import.md#import-site-config), `config` overrides
matching properties in the imported root's `config` for that instance.
Either side can supply an object or an array. GenomeSpy resolves each
array first, then merges the two configurations into one scope. Views
inside the import can still set their own defaults.

Explicit local properties still override resolved defaults. For example,
`mark.color` or `encoding.x.axis.tickColor` wins over inherited config.

## Resolution order

The effective order is:

1. internal defaults
2. built-in default theme
3. [embed-level theme override](../api/embed-options.md#theme-config)
4. root `theme`
5. root `config`
6. ancestor view `config`
7. imported root `config`
8. import-site `config`
9. `config` on views inside the import
10. explicit local properties

## Mark defaults

Mark defaults come first from `config.mark`, then from a mark-type bucket such
as `config.point`, `config.rect`, `config.rule`, or `config.tick`, and then
from style buckets.

For example,
`config.style.point` affects point marks even when `mark.style` is omitted.

## Axis defaults

Axis defaults come from `config.axis` and then from more specific buckets such
as `config.axisX`, `config.axisTop`, or `config.axisQuantitative`. Axis styles
can be provided by config buckets and by explicit `axis.style` references in
channel definitions. Set `axis.style` to `null` to clear inherited axis styles
in a channel definition.

See also [Axis](./axis.md).

## Scale defaults

Scale defaults come from `config.scale` and `config.range`.

`config.scale` provides shared defaults and data-type-specific buckets such as
`nominal`, `ordinal`, `quantitative`, `index`, and `locus`. Color scheme
defaults can be configured with `nominalColorScheme`, `ordinalColorScheme`, and
`quantitativeColorScheme`.

Named ranges such as `"shape"`, `"size"`, `"angle"`, `"heatmap"`, `"ramp"`, and
`"diverging"` are resolved through `config.range`.

GenomeSpy keeps positional scale ranges as an internal invariant, so explicit
or configured positional `range` values are ignored.

See also [Scale](./scale.md).

## Title and view defaults

Title defaults come from `config.title` and from style buckets. If `title.style`
is omitted, GenomeSpy applies the default `"group-title"` style name.
GenomeSpy also provides built-in title styles such as `"track-title"` and
`"overlay-title"` for common layout patterns.

See also [Titles](./title.md).

View backgrounds inherit defaults from `config.view` and the implicit
`cell` style. The implicit style affects only the background. Styles you
name in `view.style` can also set the plot size.

## View size defaults

`config.view` can define default sizes for views that do not specify `width` or
`height` directly. These defaults follow Vega-Lite's continuous/discrete split:

SCHEMA ViewConfig continuousWidth discreteWidth continuousHeight discreteHeight step

`discreteWidth` and `discreteHeight` can be fixed pixel values or step objects:

```json
{
  "config": {
    "view": {
      "continuousWidth": 300,
      "continuousHeight": 300,
      "discreteWidth": { "step": 20 },
      "discreteHeight": { "step": 20 }
    }
  }
}
```

When no size is specified, GenomeSpy uses `"container"`. See
[child sizing](./composition/concat.md#child-sizing) for details about
`"container"` and other size shorthands.

### Sizing plots with named styles

You can give several plots the same default height by defining a named style
in `config.style`. This example defines a style called `compact-plot` and
applies it with `view.style`.

```json
{
  "config": {
    "style": {
      "compact-plot": { "height": 80 }
    }
  },
  "view": { "style": "compact-plot" },
  "mark": "point"
}
```

The plot is 80 pixels high. Its width follows the usual view size defaults.

GenomeSpy resolves width and height independently, using the first available
value in this order.

1. The `width` or `height` set directly on the view
2. The corresponding dimension from `view.style`
3. The applicable default from `config.view`
4. `"container"`
