# Experimental worker execution

If a pileup or aggregation makes zooming or brushing sluggish, set
`"execution": "worker"` on the view that does the expensive work. A dedicated
worker runs supported reads and transforms. The main thread handles input, axes,
picking, and rendering.

## Count selected points in a worker

Drag across the points in the upper view to select a range. The lower view runs
two transforms in a worker to count the selected points.

<div><genome-spy-doc-embed height="auto">

```json
{
  "data": { "sequence": { "start": 0, "stop": 100, "as": "x" } },
  "params": [{ "name": "brush" }],
  "vconcat": [
    {
      "height": 80,
      "params": [
        {
          "name": "brush",
          "push": "outer",
          "select": { "type": "interval", "encodings": ["x"] }
        }
      ],
      "mark": "point",
      "encoding": { "x": { "field": "x", "type": "quantitative" } }
    },
    {
      "name": "summary",
      "height": 40,
      "execution": "worker",
      "transform": [
        { "type": "filter", "param": "brush", "fields": { "x": "x" } },
        { "type": "aggregate" }
      ],
      "mark": "text",
      "encoding": { "text": { "field": "count" } }
    }
  ]
}
```

</genome-spy-doc-embed></div>

The worker receives the data once. As you drag, it receives new brush bounds and
returns a single row. With just 100 points, the overhead can outweigh the
savings.

## Enable workers in an embed

**Documentation examples, Playground, and the Core and App development servers**
already support worker execution. No setup is needed.

**Core ES browser bundle.** Serve the entire `dist/bundle` directory so the
browser can load the worker and its modules. Cross-origin hosting requires CORS
and a content security policy that allows the script origin and `blob:` workers.
The UMD bundle has no built-in worker.

**Bundling Core or App from source.** Create a worker entry file named
`tableWorker.js` next to your embedding code.

```js
import "@genome-spy/core/worker";
```

Pass a factory to [`embed`](./embedding.md). Each call must return a fresh
worker. GenomeSpy creates it on first use and terminates it when the owning view
is disposed.

```js
import { embed } from "@genome-spy/core";

const api = await embed(container, spec, {
  dataflowWorkerFactory: () =>
    new Worker(new URL("./tableWorker.js", import.meta.url), {
      type: "module",
    }),
});
```

## Choose where work runs

Execution follows the data. In the example, the point view stays on the main
thread because only the summary requests a worker.

| View setting | Where its transforms run                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| Omitted      | With the primary input. A new, independent source starts on the main thread. A named table follows its producer. |
| `"worker"`   | In a new worker, even if the input comes from another worker.                                                    |
| `"main"`     | On the main thread, even if the input comes from a worker.                                                       |

To share one worker across layers, set `"execution": "worker"` on the view that
reads their data or performs their first shared transform. Omit `execution` on
layers that use that input. A second worker would receive the intermediate table
through the main thread.

### Data sources

Set `"execution": "worker"` on the view that defines the data source. These
sources can use a worker even without transforms.

- **Sequences** generate values in the worker. Use finite bounds and a positive
  step. The sequence must fit in memory. For a large sequence, put filters or
  summaries in the same worker to reduce the data sent back.
- **URL data** uses a worker for built-in formats, including CSV, TSV, JSON,
  BED, Arrow and Parquet. The main thread resolves URLs and reads URL lists.
  Register custom formats after importing Core and before creating views. Custom
  readers, including replacements for built-in formats, load data on the main
  thread. Supported transforms still run in the worker.
- **BAM, BigBed, BigWig, FigWig, Tabix TSV, GFF3 and VCF** read genomic windows
  in the worker. The main thread chooses the window. A source with multiple
  files uses one worker. For GFF3, start with `flatten` to access individual
  features.
- **Hi-C and HiGlass** fetch and decode missing tiles in the worker. The main
  thread caches the tiles and assembles the visible matrix. Worker transforms on
  a matrix require sending those tiles back to the worker.

Separate worker views load identical URLs independently. To share the data,
define it once on a common parent and let child layers inherit it.

Other sources load on the main thread. To offload their processing, request a
worker on a view with at least one explicit supported transform.

### Transforms

| Task                        | Supported transforms                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| Filter rows                 | `filter` with an expression or interval selection                                                        |
| Calculate and summarize     | `formula`, `bin`, `aggregate`, `joinaggregate`, `stack`, `window`, `setIntersection`                     |
| Reshape tables              | `flatten`, `flattenDelimited`, `fold`, `regexFold`, `regexExtract`                                       |
| Organize and combine tables | `collect`, `project`, `branch`, `publish`, `lookup` against a direct source or the same table            |
| Process genomic intervals   | `pileup`, `coverage`, `categoricalCoverage`, `flattenCompressedExons`                                    |
| Process alignments          | `flattenCigar`, `flattenSequence`, `alignmentMismatches`                                                 |

GenomeSpy reports an error if a worker factory is missing or a transform cannot
run where requested.

- Data must support structured cloning. Expressions cannot depend on live
  scales.
- Debounced transforms must run on the main thread. A worker can consume their
  output.
- Neither a worker nor a transform that depends on its output can publish a
  parameter through `values`.
- Run an explicit [`identifier`](../grammar/transform/identifier.md) transform
  on the main thread. To select all parts of a composite mark together, assign
  IDs before entering the worker and preserve `__uniqueId` when expanding rows.
  To distinguish reads just for computation, use `window` with `row_number`
  before `flattenCigar`.

### Limit the data sent back

Workers can prepare genomic coordinates, assign picking IDs and sort or group
rows for a mark, even when the mark has no transforms of its own. The main
thread still receives the resulting tables for rendering and export. When a
worker only filters a table already on the main thread, it can send just the
selected row indices and leave the remaining work to the main thread.

Read BAM alignments and compute coverage in the same worker so that only
coverage intervals cross to the main thread. Adding a local layer that shows
individual reads also transfers the alignments. When one layer changes,
GenomeSpy can reuse unchanged results from other layers.

Use [`project`](../grammar/transform/project.md) to drop unused columns. Even
after filtering rows, sending read names or sequences can require decoding the
entire column.

## What happens during updates

Initialization waits for the first worker result for eager data. Lazy sources
load as the viewport changes.

During a drag, the worker finishes the current calculation, then takes the
latest pending brush position. The previous count stays visible between results.
When you stop dragging, the count settles on the final selection. Independent
views can catch up at different times.

While a view still shows an older result,
[`view.data.read()`](./views.md#reading-transformed-records) throws
`View data is not ready.`

## Changing the view hierarchy

A worker's set of transforms is fixed at initialization. When
[inserting a view](./views.md#mutating-views) or first showing a hidden view,
run any new transforms on the main thread or start a separate worker on an
existing output. Remove the original worker's transforms together.

A new view can read a table named by
[`publish`](../grammar/transform/publish.md) inside a running worker. The worker
starts sending the table when the first external reader needs it. That reader
waits for the first result. The worker continues to send changes until disposal,
even after the last reader is removed.

## Sample summaries and bookmarks in GenomeSpy App

Keep sample merging on the main thread. Within an `aggregateSamples` summary, a
child layer can run in a worker. Its formulas and expression filters see the
`sampleCount` of the current group, including samples with no rows in the
window. A local parameter named `sampleCount` takes precedence.

Bookmarks store selection keys and view settings. The host reopening the
specification must supply its own worker factory. A restored selection may
appear after the bookmark is applied, once the worker returns its data.
