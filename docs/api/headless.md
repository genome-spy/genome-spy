# Headless testing in Node

Use `@genome-spy/core/headless` to run a Core specification in a Node test or
script. It initializes views and dataflow so you can check field mappings,
transforms, genomic coordinates, and scale domains before rendering.

## Run a spec

Install `@genome-spy/core` in your project and save this example as
`check-plot.mjs`. Run it with `node check-plot.mjs`.

```js
import assert from "node:assert/strict";
import { createHeadless } from "@genome-spy/core/headless";

const plot = await createHeadless({
  name: "observations",
  data: { values: [{ p: 1e-8 }] },
  transform: [{ type: "formula", expr: "-log(datum.p) / LN10", as: "score" }],
  mark: "point",
  encoding: { y: { field: "score", type: "quantitative" } },
});

try {
  assert.deepEqual(
    plot.dataLoading.getSnapshot().filter((entry) => entry.status === "error"),
    []
  );
  const view = plot.views.get({ scope: [], view: "observations" });
  const { rows } = view.data.read({ scope: "all", limit: 1 });
  assert.equal(rows[0].score, 8);
} finally {
  plot.finalize();
}
```

For an existing JSON file, read and parse it in Node and pass the resulting
object to `createHeadless()`. Supply an absolute HTTP directory URL ending in
`/` as `{ baseUrl }` to resolve relative imports and data URLs. For local data
files, read the rows in Node and pass them through `data.values` or the
`namedDataProvider` option.

## Inspect data and state

`createHeadless()` rejects on initialization errors. Check
`plot.dataLoading.getSnapshot()` for individual sources that failed even when
the instance initialized. See [data loading](instance.md#data-loading). Import
`getSpecErrorLocation` from `@genome-spy/core/headless` and supply a
`getSpecOrigin` callback to identify declarations in rejected initialization
errors. See [editor integration](editor-integration.md) for the location format.

Use the same [view handles](views.md) and [runtime state APIs](runtime-state.md)
as in a browser embed. Await `plot.whenPropagated()` after changing a parameter
to let queued computations settle. If the change triggers a fetch,
[subscribe to loading updates](instance.md#data-loading) before changing the
parameter. Read rows after the affected source reports `"complete"` and handle
`"error"` as a failed load. Use [datum search](search.md) to verify the exact
interval encoded for a named record.

Use a [browser embed](embedding.md) for visual output, pointer input, and remote
lazy tracks that load according to the visible viewport. Headless testing
complements
[JSON Schema validation](../grammar/index.md#schema-assisted-editing), which
checks the structure of the specification.
