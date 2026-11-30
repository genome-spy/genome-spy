# Columnar dataflow

Core's [view binding](../columnarViewBinding.js) translates a view's sources,
scoped parameters, transforms, and side inputs into graph handles.
[Source publications](../sources/sourcePublication.js) supply accepted data and
viewport coverage. [Graph settlement](graph.js) returns changes to collector
snapshots, values, and replay requests. Core installs those changes in
[readouts](../columnarReadout.js) before notifying observers. The
[Core architecture guide](../../../docs/architecture/views-and-dataflow.md#dataflow-graph)
covers source ownership, readiness, and view lifetime.

The graph also runs directly over in-memory inputs. Tests and
[the isolated benchmark workspace](../../../../dataflow-bench) import
[this internal engine entry](index.js) directly and use the same operators and
settlement path as Core. From the repository root, `npm run check:dataflow`
checks the
[runtime import rules](../../../../../.dependency-cruiser.dataflow.js) that CI
enforces for Core and App.

## Prior art

- Reactive Vega is the precedent for compiling an interactive spec into a graph
  that responds to data and parameter changes. VegaFusion's explicit exchange of
  datasets and signals is also a reference for future subgraphs running in
  another runtime.
  [Reactive Vega paper](https://vis.csail.mit.edu/pubs/reactive-vega/) ·
  [VegaFusion architecture](https://vegafusion.io/about/how_it_works.html)
- MonetDB/X100 describes vector-at-a-time execution. DuckDB's execution format
  illustrates how selection vectors refer to existing storage. GenomeSpy uses
  block-level selection indices so filtering and sorting can share column
  buffers. [MonetDB/X100 paper](https://ir.cwi.nl/pub/16497/) ·
  [DuckDB execution format](https://duckdb.org/docs/2.0/internals/vector)
- Apache Arrow specifies column buffer layouts. GenomeSpy's Arrow IPC loader can
  publish compatible buffers as columns in its own blocks.
  [Arrow columnar format](https://arrow.apache.org/docs/format/Columnar.html)
- Apache DataFusion exposes physical ordering properties on operators.
  GenomeSpy's ordering guarantees likewise let Collect skip a redundant sort and
  Stack scan contiguous groups.
  [DataFusion operator contract](https://docs.rs/datafusion/latest/datafusion/physical_plan/trait.ExecutionPlan.html)

## Working with tables

- A [table](block.js) holds ordered facets. Each facet contains ordered blocks
  with physical file provenance. A block's `length` describes its physical
  columns. Its optional `selection` describes logical row order and may repeat
  an index. Use `rowCount` and `physicalIndex` when traversing logical rows.
- Published buffers are read-only. Reuse untouched columns and selections.
  Allocate a new column for changed values. Use `mapBlocks` when the operation
  preserves facet and block structure. Keep file provenance when splitting or
  reordering blocks.
- Use the existing [field readers](fields.js) for nested fields, missing values,
  and diagnostics. Bind a field once per block when possible. Use a dense fast
  path when storage guarantees its assumptions, and preserve the ordinary field
  behavior for other blocks.
- [Ordering guarantees](ordering.js) describe logical row order. Preserve them
  only when the output still satisfies them. Write a new guarantee when the
  operator establishes one that a downstream operator can use.

## Adding a transform

1. Add the authored options to
   [the transform specification](../../spec/transform.d.ts). For a simple
   operator, start with [Project](transforms/project.js). Its factory validates
   options, locates fields for diagnostics, and returns an operator with
   `run(input, values, sides)`.
2. Put the computation in `transforms/` and export its factory from
   [the internal entry point](index.js). Use the `locate` callback for authored
   fields so errors can point to the relevant spec property. Resolve storage
   once per block where possible and keep record materialization at readout
   boundaries or in existing expression fallbacks that need a whole datum.
3. Add the spec binding in [columnarOperators.js](../columnarOperators.js).
   Declare reactive values in the operator's `parameters` and use the bound
   `values` inside `run`. Core resolves view scope, scales, and services such as
   text measurement. Keep loaders and schedulers in Core. If the transform reads
   a second dataset, follow [Lookup](transforms/lookup.js) and its
   [auxiliary data binding](../transforms/auxiliaryData.js) to declare a side
   relation. The [one-shot analysis API](../runDataTransforms.js) has its own
   supported transform set.
4. Test the operator beside its implementation. Use
   [Project's test](transforms/project.test.js) for block and field semantics
   and [Formula's test](transforms/formula.test.js) for parameter-only replay.
   Check selections, facet order, and file provenance where they matter to the
   result. Use a headless Core spec when the behavior depends on the Core
   binding or on how data is published to a view.

Run a focused test from the repository root.

```sh
npx vitest run packages/core/src/data/columnar/transforms/project.test.js --reporter=agent
```

## Running a graph in isolation

This example uses the engine's internal entry point. Run it in a test or Node
module beside this README.

```js
import { createProject, Graph, packRows } from "./index.js";

const graph = new Graph();
const source = graph.source("records");
const projection = graph.transform(
  source,
  createProject({ fields: ["position"] })
);
const collector = graph.collect(projection, "positions");

graph.settle({
  sources: new Map([
    [
      source,
      {
        status: "ready",
        table: [
          {
            key: null,
            blocks: [packRows([{ position: 42, label: "example" }])],
          },
        ],
      },
    ],
  ]),
});

const result = graph.read(collector);
if (result.status !== "ready") throw new Error("Expected a ready snapshot.");
console.log(result.snapshot.readRow(0)); // { position: 42 }
```
