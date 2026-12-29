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

A named style can itself reference a name or an ordered list. Later names in
a list win even when an earlier name has a more local definition. The named
style's own properties apply last. Missing names contribute no defaults.
Circular references report the chain of names.

### Where style names are resolved

Style references use **late binding**. GenomeSpy looks up each name in the
view that uses the style, including names referenced by an inherited style.
This lets you customize a shared style for one panel without changing its
siblings.

In this example, both panels inherit `caption` from the root. Only the right
panel overrides `accent`.

```json
{
  "data": { "values": [{}] },
  "config": {
    "style": {
      "label": { "font": "Lato", "size": 14 },
      "accent": { "color": "blue" },
      "caption": { "style": ["label", "accent"], "size": 11 }
    }
  },
  "hconcat": [
    { "mark": { "type": "text", "style": "caption", "text": "Left" } },
    {
      "config": { "style": { "accent": { "color": "red" } } },
      "mark": { "type": "text", "style": "caption", "text": "Right" }
    }
  ]
}
```

The left caption is blue and the right caption is red. Both use 11 px text
because `caption` sets its own size.

[Expression parameters](./parameters.md#expressions) use **lexical scoping**.
For example, if the root defines `doubleSize` as `size * 2`, the expression
uses the root's `size` even when a child view defines its own `size` and
reads `doubleSize`.

### Replacing and clearing style references

A later config can replace a named style's reference list.
Omitting `style` keeps the references. Setting it to `null` or `[]` clears them.
Properties defined directly on the named style survive either change.

The same replacement rule applies to config properties such as `axisY.style`.
For example, set `axisY.style` to `[]` to drop that preset while keeping styles
from `axis`. For axes and legends, `null` clears **all** earlier guide style
references, including those from more general defaults. It preserves direct
properties. Adding a preset in a child view leaves this reset in effect.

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
replace entire arrays, including lists of style names. At an import, the
imported root's configuration takes precedence over the import site.

### Design a composable theme

Give a style a name that describes the mark's role, such as `observation`.
Put the properties you want to keep on that style. Group the properties you
want to switch together in a separate style and reference it as a preset.

All three panels show the same data with `"style": "observation"` on each
point mark. The base theme sets color and size on `observation`. Its `ring`
preset makes the points hollow.

EXAMPLE examples/docs/grammar/config/composable-themes.json height=180

The middle and right panels share a nested `config` that switches
`observation.style` to `"diamond"`. The points return to their default solid
fill because `filled: false` belonged to `ring`. Setting it directly on
`observation` would make the diamonds hollow too. The right panel overrides
only `observation.color`, so it keeps the diamond shape and the original size.

To switch every panel to diamonds, put the base and shared configurations
in a root `config` array, in that order. You can apply the
same pattern to axes. For example, give score axes the style `signal-axis`
and set `"signal-axis": { "style": "igv-axis" }` in the second object's
`style` object to show [endpoint labels](./axis.md#styling) only on those axes.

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

For imports, import-site config is merged before the imported spec's own root
config. This allows imported tracks to stay self-contained while still fitting
their host visualization.

## Resolution order

When two scopes set the same property on the same style or config object,
the later scope wins. GenomeSpy starts with internal defaults, then applies
the default theme, the [host theme](../api/embed-options.md#theme-config)
and the root `theme` entries in order. It then applies `config` from the root
down to the current view.

### Which property wins?

Read each row from left to right. Later entries override earlier ones for
the same property. Within a list of style names, the last name that sets
the property wins.

| Object | Defaults | Selected styles | Explicit property |
| --- | --- | --- | --- |
| Point mark | `config.mark`, `config.point`, implicit `point` style | `mark.style` | `mark.color` |
| Axis | [Axis defaults](#axis-defaults) | `axis.style` | `axis.labelColor` |
| Legend | [Legend defaults](./legend.md#styling) | `legend.style` | `legend.orient` |
| Title | `config.title` | `title.style` or the [`group-title` fallback](#title-and-view-defaults) | `title.color` |
| View background | `config.view`, then implicit `cell` in each scope | `view.style` | `view.fill` |
| Plot size | `config.view` size defaults | `view.style` | `width` or `height` |

## Mark defaults

Both `config.mark` and mark-specific defaults such as `config.point` can
reference named styles. For example, setting `config.point` to
`{ "style": "small", "opacity": 0.6 }` applies the `small` defaults before
setting opacity.

If `config.style.point` also sets opacity, that implicit style wins even when
the mark omits `mark.style`. An explicit `mark.opacity` overrides both.
An [encoding](./mark/index.md#encoding) for the same channel takes precedence over
the mark property.

## Axis defaults

Within each config scope, GenomeSpy applies `axis` first, then the
channel, orientation and data type defaults in that order. For example, a top
quantitative x-axis uses `axis`, `axisX`, `axisTop` and `axisQuantitative`.
An inner view's `axis.labelColor` overrides its parent's `axisX.labelColor`.
Within a single `config` array, `axisX.labelColor` wins regardless of entry
order because the array forms one scope.

Each bucket can reference named styles. An explicit `axis.style` in a channel
definition applies after the buckets. Set it to `null` to clear inherited axis
styles.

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

Title defaults come from `config.title`, including its `style` references.
A title can apply additional styles with `title.style`. When neither selects a
style, GenomeSpy applies `"group-title"`.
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
