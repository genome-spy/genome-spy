# Configuration, Themes, and Styles

Set defaults for an entire visualization, customize one panel, or give
selected marks a shared appearance. You can combine all three approaches
in the same specification.

## Quick example

Here, `config.point` makes the points hollow and `config.axisQuantitative`
turns on grid lines. The example also defines a style called `framed` and
applies it to the plot with `view.style`.

EXAMPLE examples/docs/grammar/config/config-overview.json height=220

## Theme, config, and style

| Property | What it controls | What you can combine |
| --- | --- | --- |
| `theme` | The starting appearance of the whole visualization | Built-in theme names |
| `config` | Defaults for a view and its descendants | Configuration objects and registered names |
| `style` | Properties of a mark, axis, legend, title, view or color scale | Style names |

Each property accepts a single value or an ordered list. A package can
supply a reusable theme as a configuration object. Pass that object to
`config` on the view that should use it. The root `theme` property selects
built-in themes by name.

### Built-in themes

- `genomespy`
- `vegalite`
- `quartz`
- `dark`
- `fivethirtyeight`
- `urbaninstitute`

`genomespy` is the default. The `vegalite` theme follows Vega-Lite defaults
where GenomeSpy supports the same features. The remaining themes are
loosely adapted from
[vega-themes](https://github.com/vega/vega-themes).

Only `genomespy` follows [CSS appearance settings](#default-theme-palette).
The other themes use fixed colors. Some also set a canvas background.
The example below selects `"theme": "fivethirtyeight"`.

EXAMPLE examples/docs/grammar/config/theme.json height=420

## Config scopes

A view inherits the configuration of its ancestors. When you set `config`
on a child view, you create a new **scope**. The child can override
individual properties for its subtree without affecting neighboring views.
Only the root configuration can set the [canvas background](#canvas-and-view-backgrounds).

For example, two panels can share a point color and size defined at the
root. Setting `config.point.size` on just one panel changes the size there
while keeping the shared color.

### Combine configurations

A `config` array combines several configurations into **one scope**. GenomeSpy
merges the objects from left to right, property by property. Later values
replace earlier ones, including entire arrays such as lists of style names.

```json
{
  "data": { "values": [{}] },
  "theme": "dark",
  "config": [
    { "point": { "size": 80, "opacity": 0.5 } },
    { "point": { "opacity": 0.8 } }
  ],
  "mark": "point"
}
```

The second object changes the point opacity to 0.8 and keeps the size at 80.

The distinction between an array and a nested view matters when several
defaults apply to the same object. For example, `axisX.labelColor` wins
over `axis.labelColor` within one scope, regardless of array order.
A child view's `axis.labelColor` can override its parent's
`axisX.labelColor`. See [Axis defaults](#axis-defaults).

### Named configurations

An application can register reusable configuration objects with the
[`configs` option](../api/embed-options.md#named-configurations). For example,
a host can provide a color palette called `ocean` for JSON authors to use
throughout a visualization or in individual panels.

```json
{
  "config": ["ocean", { "point": { "size": 100 } }],
  "data": { "values": [{}] },
  "mark": "point"
}
```

Here the point inherits its color from `ocean` and uses the inline size.
For the palette alone, write `"config": "ocean"`. A name has the same
effect as placing its object at that position. Expressions in the object
follow the same scope rules as inline expressions.

The host must register every name used in `config`. Built-in themes such
as `"dark"` are selected separately with `theme`. To share the specification
with a host that lacks the palette, replace `"ocean"` with its object.

### Imported specifications

At an [import site](./import.md#import-site-config), `config` overrides
matching properties in the imported root's `config` for that instance.
Either side can supply a name, an object or a mixture of both in an array.
GenomeSpy resolves each array first, then merges the two configurations
into one scope. Views inside the import can still set their own defaults.

## Named styles and resets

Define a style under `config.style` and refer to it by name where you want
to apply it. In the [quick example](#quick-example), the plot selects its
border with `"view": { "style": "framed" }`.

### Combining styles

A mark can select several styles directly. In this example, `highlight`
overrides the color from `sample` and keeps its size.

```json
{
  "data": { "values": [{}] },
  "config": {
    "style": {
      "sample": { "color": "gray", "size": 80 },
      "highlight": { "color": "teal" }
    }
  },
  "mark": { "type": "point", "style": ["sample", "highlight"] }
}
```

GenomeSpy applies the names from left to right. Later names win even if an
earlier name has a more local definition. Properties set directly on the
mark take precedence over the list.

### Composing named styles

To reuse a combination, give it a name. A named style can reference one
style or a list of styles through its own `style` property. For example,
you can add this entry to the previous `config.style` object.

```json
{
  "selected": { "style": ["sample", "highlight"], "size": 120 }
}
```

A point with `"style": "selected"` is teal and has size 120. The style's
own properties apply after the referenced styles. References can span
several levels. Missing names contribute no defaults. Circular references
report the chain of names.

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

Style names resolve where the style is used. [Expression parameters](./parameters.md#expressions)
use **lexical scoping** and resolve names where the parameter is declared.
If the root defines `doubleSize` as `size * 2`, a child that defines its own
`size` still reads `doubleSize` based on the root's `size`.

### Replacing and clearing style references

A later configuration can replace a style reference while keeping direct
properties. For example, if the root sets `config.point` to
`{ "style": "sample", "opacity": 0.6 }`, a child can set `config.point.style`
to `"highlight"`. The points keep the opacity of 0.6 and lose the size
supplied by `sample`.

The same rule applies within a named style. Omitting `style` keeps its
inherited references. Setting `style` to `null` or `[]` clears them and
preserves the style's own properties.

For axes and legends, an empty list and `null` have different effects.

- `"axisY": { "style": [] }` clears the preset on `axisY` and keeps any
  styles inherited from `axis`.
- `"axisY": { "style": null }` clears all earlier style references for that
  axis, including those from `axis`. It preserves direct properties. A new
  preset in a child view leaves this reset in effect.

See [track legends](./legend.md#track-like-legends) for an example of
clearing the default legend style.

## Design a composable theme

Give a style a name that describes the mark's role, such as `observation`.
Put the properties you want to keep on that style. Group the properties you
want to switch together in a separate style and reference it as a preset.

All three panels show the same data with `"style": "observation"` on each
point mark. The root configuration sets the color and size on `observation`.
Its `ring` preset makes the points hollow.

EXAMPLE examples/docs/grammar/config/composable-themes.json height=180

The middle and right panels share a nested `config` that switches
`observation.style` to `"diamond"`. The points return to their default solid
fill because `filled: false` belonged to `ring`. Setting it directly on
`observation` would make the diamonds hollow too. The right panel overrides
only `observation.color`, so it keeps the diamond shape and the original size.

To switch every panel to diamonds, put the base and shared configurations
in a root [`config` array](#combine-configurations), in that order.

The same pattern works for axes. Give score axes the style `signal-axis`.
Then set `"signal-axis": { "style": "igv-axis" }` in `config.style` to show
[endpoint labels](./axis.md#styling) only on those axes.

## Resolution order

GenomeSpy starts with internal defaults and the default theme. It applies
the [host theme](../api/embed-options.md#theme-config), then the built-in
themes selected by the root `theme`, in list order. It then applies
`config` from the root down to the current view.

### Which property wins?

Read each row from left to right. For a given property, the last column
that supplies a value wins. For color scales, a direct `range` and a direct
`scheme` are different properties. See [palette precedence](#default-palettes-for-a-subtree)
when both are present.

| Object | Defaults | Selected styles | Explicit property |
| --- | --- | --- | --- |
| [Point mark](#mark-defaults) | `config.mark`, `config.point`, implicit `point` style | `mark.style` | `mark.color` |
| [Axis](#axis-defaults) | General, channel, orientation and data type defaults in each scope | `axis.style` | `axis.labelColor` |
| [Legend](./legend.md#track-like-legends) | In each user scope, `config.legendTrack` (tracks only), then `config.legend` | `legend.style` | `legend.orient` |
| [Title](#title-defaults) | `config.title` | `title.style` or the `group-title` fallback | `title.color` |
| [Canvas background](#canvas-and-view-backgrounds) | `config.background` at the root | None | Root `background` |
| [View background](#view-backgrounds) | `config.view`, then implicit `cell` in each scope | `view.style` | `view.fill` |
| [Color scale](#scale-defaults) | Automatic palette, then general and data-type defaults in each scope | `scale.style` | `scale.range` or `scale.scheme` |
| [Plot size](#view-size-defaults) | `config.view` size defaults | `view.style` | `width` or `height` |

### Mark defaults

Both `config.mark` and mark-specific defaults such as `config.point` can
reference named styles. A point also picks up the style named `point`
automatically. If `config.point` and `config.style.point` both set opacity,
the implicit `point` style wins even when the mark omits `mark.style`.

An explicit `mark.opacity` overrides both. An
[encoding](./mark/index.md#encoding) for the same channel takes precedence
over the mark property.

### Axis defaults

Within each config scope, GenomeSpy applies `axis` first, then the
channel, orientation and data type defaults in that order. For example, a top
quantitative x-axis uses `axis`, `axisX`, `axisTop` and `axisQuantitative`.

Each of these defaults can reference named styles. In a channel definition,
`axis.style` overrides these defaults. Properties set directly on the axis
win over its styles. See [Axis styling](./axis.md#styling) and
[clearing style references](#replacing-and-clearing-style-references).

<a id="title-and-view-defaults"></a>

### Title defaults

Title defaults come from `config.title`, including its `style` references.
A title can apply additional styles with `title.style`. When neither selects a
style, GenomeSpy applies `"group-title"`. Other built-in
[title styles](./title.md) include `"track-title"` and `"overlay-title"`.
Both the configuration and the style can [supply title text](./title.md#reuse-title-text)
for views that declare a title.

### View backgrounds

View backgrounds inherit defaults from `config.view` and the implicit
`cell` style. The implicit style affects only the background. Styles you
name in `view.style` can also set the plot size.

### View size defaults

`config.view` provides separate size defaults for continuous and discrete
scales, following Vega-Lite's convention.

SCHEMA ViewConfig continuousWidth discreteWidth continuousHeight discreteHeight step

`discreteWidth` and `discreteHeight` accept fixed pixel values or step objects.
This configuration uses 300 pixels for continuous scales and 20 pixels per
step for discrete scales.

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

#### Sizing plots with named styles

You can give several plots the same default height by defining a named style
in `config.style`. This example defines a style called `compact-plot` and
applies it with `view.style`.

```json
{
  "data": { "values": [{}] },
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

For each dimension, GenomeSpy uses the first available value in this order.

1. The `width` or `height` set directly on the view
2. The corresponding dimension from `view.style`
3. The applicable default from `config.view`
4. `"container"`

### Scale defaults

Scale defaults come from `config.scale` and `config.range`. A
[named color scale style](./scale.md#named-color-scale-styles) can override
the palette for selected scales. Each style definition can supply either
`range` or `scheme`. A later mapping replaces the entire earlier one,
including scheme options such as `extent` and `count`.

`config.scale` provides shared defaults and data-type-specific buckets such as
`nominal`, `ordinal`, `quantitative`, `index`, and `locus`. Color scheme
defaults can be configured with `nominalColorScheme`, `ordinalColorScheme`, and
`quantitativeColorScheme`.

Named ranges such as `"shape"`, `"size"`, `"angle"`, `"heatmap"`, `"ramp"`, and
`"diverging"` are resolved through `config.range`.

#### Default palettes for a subtree

A theme can select a palette for every color scale in a view, including
encodings that omit `scale`. This example gives nominal groups distinct
colors and uses a continuous scheme for quantitative measurements.

```json
{
  "config": {
    "scale": {
      "style": "ordered-scale",
      "nominal": { "style": "groups-scale" },
      "quantitative": { "style": "intensity-scale" }
    },
    "style": {
      "ordered-scale": { "scheme": "blues" },
      "groups-scale": { "scheme": "set2" },
      "intensity-scale": { "scheme": "viridis" }
    }
  }
}
```

Within one scope, including a [config array](#combine-configurations),
the encoding data type takes precedence over the general style. Nominal
and ordinal fields can therefore use different palettes even when both
use an ordinal scale. A child view can override an inherited typed style
with a local general style. Setting `config.scale.quantitative.style` to
`[]` clears the inherited quantitative selector and reveals the general
palette. Clearing both restores automatic selection in this example.

A direct range or scheme takes precedence over the style in the same
config bucket. On the scale itself, a direct mapping overrides all styles.
The existing precedence of direct properties still applies. For example,
a configured range can override an inline scheme.

A quantitative style replaces automatic heatmap, ramp and diverging
palettes. Prefer a continuous `scheme` when the style covers scales both
with and without `domainMid`. With a midpoint, a two-color `range` can
map every value above the midpoint to the same color.

To customize only heatmaps, set `config.range.heatmap` and leave
the quantitative palette automatic. To keep the heatmap palette on one
scale, select `"range": "heatmap"` there.

GenomeSpy keeps positional scale ranges as an internal invariant, so explicit
or configured positional `range` values are ignored.

See also [Scale](./scale.md).

## Reactive colors

Colors in scale mappings, mark properties, axes, chromosome guides, legends, titles, and view
backgrounds can use [expressions](./expressions.md). An object-valued
[parameter](./parameters.md) can group these colors into a palette. Updating
the palette changes an initialized visualization without reloading its data or
resetting zoom and selections.

### Default theme palette

The default `genomespy` theme stays light unless the host page opts into dark
mode through CSS `color-scheme`. The canvas is transparent by default in both
modes, so the host page should supply a matching surface.

The [light and dark mode embedding example](https://genomespy.app/docs/api/embed-examples/darkMode/)
demonstrates automatic switching and CSS customization.

### CSS customization

This CSS lets the browser switch between light and dark mode automatically.

```css
:root {
  color-scheme: light dark;
  background: light-dark(white, #19212a);
}
```

Set `color-scheme: light` or `color-scheme: dark` to force one mode. Tooltips
follow the same mode and respect `--genome-spy-foreground`.

The palette uses these inherited CSS custom properties.

| CSS property                   | Used for                                                      | Light       | Dark        |
| ------------------------------ | ------------------------------------------------------------- | ----------- | ----------- |
| `--genome-spy-foreground`      | Text, titles, rules, links, transcript arrows, brush outlines | `black`     | `#e5ebf1`   |
| `--genome-spy-stroke`          | Axis domains, ticks, chromosome grids                         | `gray`      | `#a0adba`   |
| `--genome-spy-grid`            | Ordinary grid lines                                           | `lightgray` | `#3a4653`   |
| `--genome-spy-chromosome-tick` | Chromosome boundary ticks                                     | `#989898`   | `#b0bdca`   |
| `--genome-spy-symbol-stroke`   | Legend symbol outlines                                        | `#888`      | `#c0cbd6`   |
| `--genome-spy-background`      | Fallback canvas and export background                         | transparent | transparent |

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

Set `config.background` in a reusable theme to color the entire canvas,
including the margins and gaps between plots. For example, this configuration
puts white plots on a pale blue canvas.

```json
{
  "config": {
    "background": "#e9eff5",
    "view": { "fill": "#ffffff" }
  },
  "padding": 24,
  "data": { "values": [{}] },
  "mark": "point"
}
```

The root `config` follows the usual [resolution order](#resolution-order),
including named configurations and arrays. An explicit root `background`
overrides the result. Both properties accept a color or an expression in
the root parameter scope. An expression returning `null` makes the canvas
transparent.

Setting a canvas color leaves the foreground colors unchanged. For example,
when using a white canvas on a dark page, set `color-scheme: light` on
the embed container to keep the default labels and axes dark.

Applying the same configuration to a child leaves the canvas unchanged.
Use `view.fill`, `config.view.fill` or a named view style to color a plot.

[Image exports](../api/instance.md#exporting-raster-images) use the canvas
background when set and otherwise default to white. Set `background: null`
in the export options for a transparent background.

## Properties

SCHEMA GenomeSpyConfig
