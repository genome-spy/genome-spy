# Embed Options

The `embed` function accepts an optional options object.

## Wheel behavior

For visualizations embedded in a scrollable page, cooperative wheel behavior
lets visitors scroll through the visualization and hold Ctrl to zoom:

```js
const api = await embed(container, spec, {
  wheelBehavior: "cooperative",
});
```

Ordinary vertical wheel input scrolls the innermost overflowing vertical
viewport that can move in that direction. At its boundary, subsequent wheel
events scroll an enclosing viewport or the page. Each event has one scroll
destination; unused distance is not transferred at a boundary. Internal
scrolling applies wheel deltas directly, without added inertia. Line deltas
use 16 CSS pixels per line; page deltas use the owning viewport's height.

Ctrl+wheel retains chart zooming and horizontal panning, including trackpad
pinch events reported by the browser with Ctrl pressed. Ordinary horizontal
wheel input remains available to the browser. Cooperative mode also reserves
ordinary wheel input for scrolling when a specification defines wheel-based
selections. Ctrl+wheel preserves those selections and their authored event
filters, including interval resizing before chart zooming.

The embedding application provides any Ctrl-zoom hint. GenomeSpy adds no hint
UI. Native [event subscribers](./instance.md) still run before view handling
and can override it with `preventViewDefault()`.

Omitting the option, or using `wheelBehavior: "default"`, retains ordinary
wheel chart navigation. The option is fixed when the instance is embedded.

## Layout transitions

Core and App animate layout reflow after changes such as moving or hiding a
view, subject to the user's reduced-motion preference. New canvas gestures
pause while views are moving. Set `layoutTransitions` to `false` to apply the
new layout immediately.

```js
const api = await embed(container, spec, {
  layoutTransitions: false,
});
```

## Rendering backend

GenomeSpy uses WebGL2 when available. The default `renderer: "auto"` setting
falls back to the Canvas2D compatibility renderer when WebGL2 initialization
fails and reports the fallback once in the browser console.

Select Canvas2D explicitly on restricted desktops where browser policy blocks
WebGL:

```js
const api = await embed(container, spec, {
  renderer: "canvas",
});
```

`renderer: "canvas"` does not request a WebGL or WebGPU context.
`renderer: "webgl"` requires WebGL2 and reports an error instead of falling
back. Canvas2D may still be accelerated internally by the browser, so the
setting does not guarantee that the browser uses no GPU hardware.

Canvas2D supports live layout, axes, legends, zooming, panning, dynamic data,
visibility changes, datum interactions, and PNG export. It projects visible and
picking geometry on the CPU and repaints the full Canvas surface immediately.
It is intended as a compatibility mode; dense views can be slower than WebGL.

### Canvas2D limitations

- Software picking uses conservative hit regions instead of antialiased Canvas
  pixels. Points use bounding squares, rounded rectangles use their full
  extent, link dashes do not create gaps, text uses rotated displayed bounds,
  and arrows use their stem and actual head positions.
- Text uses browser-native Canvas fonts. Metrics, rasterization, and
  antialiasing can differ from WebGL and SVG output, especially when a requested
  font is unavailable.
- Some specialized effects, including rectangle hatches and shadows, are
  approximated or ignored. GenomeSpy reports a deduplicated console warning
  when this occurs.

Raster export uses the active rendering backend. A Canvas2D embed therefore
exports PNG images without WebGL. See [Instance, Events, and
Export](./instance.md) for export options.

## Theme config

The `theme` embed option provides global defaults without modifying the
specification itself:

```js
embed(container, spec, {
  theme: {
    mark: { color: "#1f77b4" },
    point: { size: 80 },
    scale: { nominalColorScheme: "set2" },
  },
});
```

Theme config is merged before `spec.config`, so spec-local config and explicit
properties still take precedence.

See also [Config, Themes, and Styles](../grammar/config.md).

## Named configurations

The `configs` option makes configuration objects available by name to a
single instance of `embed()` or `createHeadless()`. They take effect only
where a view selects them in [`config`](../grammar/config.md#named-configurations).

```js
await embed(container, spec, {
  configs: {
    ocean: {
      point: { color: "#126963", size: 75 },
      rule: { color: "#37a89a", size: 4 },
    },
  },
});
```

Each name maps to one configuration object. Views can combine several
names and inline objects in their own `config` array. The same names are
available to imported views and views inserted later.

## Custom tooltip handlers

GenomeSpy provides two built-in tooltip handlers.

The
[`default`](https://github.com/genome-spy/genome-spy/blob/master/packages/core/src/tooltip/dataTooltipHandler.js)
handler displays the underlying datum's properties in a table. Property names
starting with an underscore are omitted. The values are formatted for
readability.

Specs can choose which rows the `default` handler shows with
`encoding.tooltip`. If the channel is omitted, the handler shows the hovered
datum's properties. If the channel is `null`, raw datum rows are hidden for that
mark. Each row can be a field, expression, datum, or value definition.

```json
{
  "mark": "point",
  "encoding": {
    "x": { "field": "position", "type": "quantitative" },
    "y": { "field": "score", "type": "quantitative" },
    "tooltip": [
      { "field": "sample", "title": "Sample" },
      { "field": "score", "title": "Score", "format": ".2f" },
      { "expr": "datum.score > 10 ? 'high' : 'low'", "title": "Class" }
    ]
  }
}
```

`mark.tooltip` selects or disables the tooltip handler. `encoding.tooltip`
selects the rows passed to the default handler.

When positional channels use a `"locus"` scale, the default handler also shows
derived genomic rows before raw rows:

- `Coordinate` for single positions
- `Interval` for genomic ranges
- `Endpoint 1` / `Endpoint 2` for two independent endpoints
- `X ...` / `Y ...` prefixes when both axes contribute genomic rows

The default handler hides source fields that match the derived coordinates
unless you explicitly include them in `encoding.tooltip`.

The
[`refseqgene`](https://github.com/genome-spy/genome-spy/blob/master/packages/core/src/tooltip/refseqGeneTooltipHandler.js)
handler fetches a summary description for a gene symbol using the
[Entrez](https://www.ncbi.nlm.nih.gov/home/develop/api/) API. For an example,
see the RefSeq gene track in
[this notebook](https://observablehq.com/@tuner/annotation-tracks).
Custom search terms can be provided through the `params` property.

Handlers receive the hovered mark's
[public fields](../grammar/dataflow.md#fields-used-by-application-code) and
return a promise that resolves to a string, HTMLElement, or lit-html
[TemplateResult](https://lit.dev/docs/libraries/standalone-templates/).

The function signature:

```ts
export type TooltipHandler = (
  datum: Record<string, any>,
  mark: Mark,
  /** Optional parameters from the view specification */
  params?: TooltipHandlerParams,
  /** Optional precomputed context */
  context?: TooltipContext
) => Promise<string | TemplateResult | HTMLElement>;
```

`TooltipContext` may include:

- `tooltipRows`: rows selected by `encoding.tooltip`
- `genomicRows`: derived genomic rows
- `hiddenRowKeys`: raw row keys hidden by the default handler
- `flattenDatumRows()`: utility for flattening datum fields
- formatting utilities such as `formatGenomicLocus()` and
  `formatGenomicInterval()`

The `default` handler accepts optional genomic display mode configuration in
`params`:

```json
{
  "genomicCoordinates": {
    "x": { "mode": "auto" },
    "y": { "mode": "disabled" }
  }
}
```

Supported `mode` values:

- `"auto"` (default)
- `"locus"`
- `"interval"`
- `"endpoints"`
- `"disabled"`

The `tooltipHandlers` option registers custom handlers or overrides the default.
See the example below.

### Examples

Overriding the `default` handler:

```js
import { html } from "lit-html";

const options = {
  tooltipHandlers: {
    default: async (datum, mark, params) => html`
      The datum has
      <strong>${Object.keys(datum).length}</strong> attributes!
    `,
  },
};

embed(container, spec, options);
```

To use a specific (custom) handler in a view specification:

```json
{
  "mark": {
    "type": "point",
    "tooltip": {
      "handler": "myhandler",
      "params": {
        "custom": "param"
      }
    }
  },
  ...
}
```

## Styling tooltips

The built-in tooltip element has the `gs-tooltip` class. Use this class
to customize its appearance in the embedding page. The `sticky` class is added
while a tooltip is pinned open.

```css
.gs-tooltip {
  --background-color: white;
  --font-size: 14px;
}
```

The class is namespaced to avoid conflicts with tooltip styles from CSS
frameworks such as Bootstrap.
