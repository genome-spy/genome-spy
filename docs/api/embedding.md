---
title: Embedding GenomeSpy in Web Applications
---

# Embedding GenomeSpy

## Embedding

See the [getting started](../getting-started/index.md) page.
For specifications stored as JSON files, turn on [editor suggestions and error
checking](../grammar/index.md#schema-assisted-editing) to catch many common
mistakes before the specification reaches the browser.

## Entry points

Core offers two `embed` entry points. For the App, see
[Visualizing Sample Collections](../sample-collections/visualizing.md).

### Default

`@genome-spy/core` is the default entry point. It includes the standard
GenomeSpy runtime and the built-in data source and format registrations.

```js
import { embed } from "@genome-spy/core";

const spec = {
  // view specification
};

const api = await embed(document.body, spec);
```

### Minimal

`@genome-spy/core/minimal` provides the same `embed` API without built-in
renderers or optional data loaders. Import at least one live renderer and any
data source or format modules you need explicitly:

```js
import { embed } from "@genome-spy/core/minimal";
import "@genome-spy/core/rendering/webgl.js";
import "@genome-spy/core/rendering/canvas.js";
import "@genome-spy/core/data/formats/parquet.js";
import "@genome-spy/core/data/sources/lazy/bigBedSource.js";

const spec = {
  // view specification that uses the lazy bigBed source
};

const api = await embed(document.body, spec);
```

See
the [full runtime entry point](https://github.com/genome-spy/genome-spy/blob/master/packages/core/src/genomeSpy.js)
for the complete list of optional modules.

The `webgl.js` import enables WebGL2. The `canvas.js` import enables Canvas2D.
Import `svg.js` when using SVG export. You can omit
any renderer capability the host application does not use; Core reports the
required import if an unavailable capability is requested.

## Experimental worker execution

A view can move a group of table transforms to a dedicated worker. For
example, a summary can filter and count rows while the main thread keeps
the brush responsive.

```json
{
  "execution": "worker",
  "transform": [
    { "type": "filter", "param": "brush", "fields": { "x": "x", "y": "sin" } },
    { "type": "aggregate" }
  ],
  "mark": "text",
  "encoding": { "text": { "field": "count" } }
}
```

This view inherits its input and an interval selection named `brush`.
Descendants that use its output inherit the worker. A view with its own
independent data starts on the main thread. A named table follows its
producer. Set `"execution": "main"` to process a child locally. Another
explicit `"worker"` starts a separate worker. The second worker receives
the intermediate table through the main thread and keeps its last result
visible while the first worker catches up. Sharing one worker usually
avoids a large transfer.

The ES browser bundle includes a worker. Serve the whole `dist/bundle`
directory. Cross-origin hosting requires CORS and a content security policy
that permits the script origin and `blob:` workers. UMD has no built-in worker.

When bundling Core from source, create a local `tableWorker.js` containing
`import "@genome-spy/core/worker";`. Pass a factory to `embed` so your
bundler can resolve the worker relative to your application.

```js
import { embed } from "@genome-spy/core";

const api = await embed(container, spec, {
  dataflowWorkerFactory: () =>
    new Worker(new URL("./tableWorker.js", import.meta.url), { type: "module" }),
});
```

A view that declares a BAM, BigBed, BigWig or FigWig source can use
`"execution": "worker"` without a transform. The worker opens the files and
reads the requested window. A BAM worker also decompresses the alignments.
BigBed and BigWig URL arrays and templates use one worker per source.
Each BigWig file can use a different zoom level. A FigWig reader caches
bins across windows.

The main thread chooses the window and receives its metadata. Transforms
in the same worker can use the packed columns directly. For example, an
`aggregate` can return one row per sample while the input intervals stay
in the worker. A local layer or a second worker that needs the raw
intervals activates a separate export of those columns.

Other sources load locally. To run transforms in a worker, give them a
common first transform on the requesting view. Supported operations include
`aggregate`, `bin`, `collect`, `formula`, `project`, `stack`, `window`, expression
and interval filters, direct-source or self lookups, and table publication.
Alignment tracks can use `pileup`, `coverage`, `flattenCigar`, `flattenSequence`
and `alignmentMismatches`.

Keep explicit [`identifier`](../grammar/transform/identifier.md) transforms
on the main thread. To select all parts of a composite mark together,
assign IDs before entering the worker and keep `__uniqueId` when expanding
rows. If you only need to distinguish alignments during computation, use
`window` with `row_number` before `flattenCigar`.

Use cloneable data and expressions that do not depend on live scales.
Axes, picking and rendering stay local. Core reports unsupported
placement or a missing worker factory.

Prefer workers that return small summaries. GenomeSpy starts copying
a branch result out of the worker, including a table named by `publish`, only
when a local view or another worker needs it. The subscription lasts
until the worker is disposed, even after the last reader is removed.
When one branch changes, the worker can reuse an unchanged sibling's
previous result on the main thread. A recomputed table still crosses
the boundary and can contain entire columns even after filtering. Use
`project` to drop unneeded BAM read names or sequences before export.
Sending either column requires decoding its entire backing array.

In GenomeSpy App, keep sample merging on the main thread. You can place
a worker on a child layer inside an `aggregateSamples` summary. Its formulas
and expression filters read `sampleCount` for each group, including members
with no rows in the current window. A local parameter named `sampleCount`
takes precedence.

For eager data, initialization waits for the first worker result. During
later updates, a view can keep displaying its previous rows while it computes
a replacement. During that interval, `view.data.read({ scope: "all", limit: 10 })`
reports that the data is not ready. Independent views can finish at different times.

Keep debounced transforms on the main thread. A worker can consume the
result of a debounced filter. A worker cannot publish a parameter through
`values`, and neither can a downstream transform that depends on its output.

GenomeSpy App also accepts `dataflowWorkerFactory`. Supply it again when
opening a saved worker spec in another host. Bookmarks store selection keys
and view settings. A restored selection may appear after the bookmark has
been applied if its data is still being computed.

Worker membership is fixed after initialization. For a transform added later
by insertion or first shown after being hidden, specify `"main"` or start a
new worker on an existing output. A reader can also use a table named by
`publish` inside the worker, even if it had no external readers at startup.
The first such reader waits for the worker to return that table. Remove
the worker's transforms together.

## API object

The `embed` function returns a promise that resolves into an object that
provides the current public API. The API is documented in the [interface
definition](https://github.com/genome-spy/genome-spy/blob/master/packages/core/src/types/embedApi.d.ts).

If loading or initializing the visualization fails, the promise rejects with the
original error and any initialized resources are released. The error is also
shown in the container. An `onError` callback can provide its own error display;
return `true` to suppress the default display. This applies to both Core and App
embeds.

Errors during reactive updates, including debounced updates, also reach
`onError` or the default error display. Reporting preserves the original
exception and rejects pending propagation barriers. Continued use of a failed
instance is not guaranteed; finalize it and embed again to start fresh.

For applications that edit or generate specifications, see
[linking errors to source declarations](./editor-integration.md).

For practical examples of using the API, explore the
[live embed examples](https://genomespy.app/docs/api/embed-examples/) or browse
their source in the
[embed-examples package](https://github.com/genome-spy/genome-spy/tree/master/packages/embed-examples).

The embed API includes `api.events`, `api.params`, and `api.views`. Use
`api.events` for synchronous canvas input, `api.params` for top-level state, and
the `params` and `marks` namespaces on view handles for view-scoped state and
interaction. These namespaces return unsubscribe functions and are disconnected
by `finalize()`.

## Optional controls

`attachControls` mounts an explicit, ordered list of controls. It provides
styles and hover/focus visibility but does not register renderers.

```js
import { embed } from "@genome-spy/core/minimal";
import "@genome-spy/core/rendering/webgl.js";
import "@genome-spy/core/rendering/svg.js";
import {
  attachControls,
  pngButton,
  svgButton,
  fullWindowButton,
} from "@genome-spy/core/controls";

const container = document.getElementById("plot");
const api = await embed(container, spec);
const controls = attachControls(container, api, {
  controls: [pngButton({ filename: "plot" }), svgButton(), fullWindowButton()],
});

// Before replacing or removing the embed:
controls.dispose();
api.finalize();
```

| Option       | Purpose                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `controls`   | Required list of control definitions, in display order.                                                                |
| `placement`  | `"inside"` (default), `"top"`, or `"bottom"`.                                                                          |
| `visibility` | `"hover"` or `"always"`. Defaults to hover inside, always for top/bottom. Devices without hover keep controls visible. |
| `onError`    | Error callback; errors and SVG warnings also appear beside the buttons.                                                |

`pngButton` and `svgButton` accept two options:

- `filename`: the download name without an extension; defaults to `"genomespy"`.
- `exportOptions`: settings passed to the [image export API](./instance.md#exporting-raster-images).

`button({ label, onClick })` adds a custom text button. The label also serves as
its accessible name and hover title. Set `icon` to an SVG or HTML element for an
icon button. An optional `title` overrides the hover tooltip.

See the [commented example](https://github.com/genome-spy/genome-spy/blob/master/packages/embed-examples/src/controls/index.js)
for custom actions, or the [Control contract](https://github.com/genome-spy/genome-spy/blob/master/packages/core/src/controls.js)
for controls with their own lifecycle.

`genomeSpyButton()` adds a favicon link to the GenomeSpy website, opening in a new tab.
The Inspector package also provides an [inspectorButton()](./inspector.md#core-embeds).

All placements attach to the same container without changing its size.
Top/bottom controls sit outside it: provide space (e.g. `margin-block: 48px`)
and allow overflow. Inside controls overlay the plot.

## Debugging embeds

Use the [Inspector](./inspector.md) to inspect the live view hierarchy,
resolutions, params, and dataflow of embedded visualizations. Core embeds can
attach the inspector through the `@genome-spy/inspector` package.
