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
settlement path as Core.

CI runs `npm run check:dependencies` from the repository root to enforce the
[dataflow import rules](../../../../../.dependency-cruiser.ci.js) and detect
static import cycles in Core and App.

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
- Apache DataFusion exposes physical ordering properties on operators.
  GenomeSpy's ordering guarantees likewise let Collect skip a redundant sort and
  Stack scan contiguous groups.
  [DataFusion operator contract](https://docs.rs/datafusion/latest/datafusion/physical_plan/trait.ExecutionPlan.html)

### Dictionary encoding

- Apache Arrow specifies integer indices, a separate dictionary of values, and
  validity bits. GenomeSpy's Arrow IPC reader can borrow compatible code buffers
  and preserve the dictionary associated with each batch.
  [Arrow dictionary layout](https://arrow.apache.org/docs/format/Columnar.html#dictionary-encoded-layout)
- C-Store studied how to execute queries directly on compressed columns. For
  eligible single-key aggregates, DuckDB resolves each dictionary entry to a
  group once and can reuse the mapping across chunks with the same dictionary
  ID.
  [Abadi et al., SIGMOD 2006](https://15721.courses.cs.cmu.edu/spring2017/papers/11-compression/abadi-sigmod2006.pdf)
  ·
  [DuckDB dictionary aggregation](https://github.com/duckdb/duckdb/blob/v1.5.0/src/execution/aggregate_hashtable.cpp#L326)
- Polars distinguishes fixed `Enum` vocabularies from growable `Categorical`
  mappings. With a fixed vocabulary, producers can agree on codes up front.
  GenomeSpy's RegexFold similarly gets its labels from the input field names.
  [Polars categorical types](https://docs.pola.rs/user-guide/expressions/categorical-data-and-enums/)
- Arquero reuses dictionary codes for eligible single-column groups and rewrites
  some equality comparisons against literals as code comparisons. Velox can
  evaluate deterministic expressions on dictionary values and reuse the row
  indices to represent the result.
  [Arquero grouping](https://github.com/uwdata/arquero/blob/e8003b487ac362f5679ed130cb3a6597b684f903/src/verbs/groupby.js#L15-L24)
  ·
  [Arquero expression rewrite](https://github.com/uwdata/arquero/blob/e8003b487ac362f5679ed130cb3a6597b684f903/src/expression/rewrite.js#L31-L43)
  ·
  [Velox expression evaluation](https://facebookincubator.github.io/velox/develop/expression-evaluation.html#computing-on-distinct-values-only)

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

Use `orderedOutput` in [blockRows.js](blockRows.js) when publishing rows in a
new order. It retains a selection over shared storage and combines compatible
rows within one file. Mixed blocks can have indexed fields that refer to
different source columns by slot and row. Read them through the field or cell
helpers so lazy strings and packed lists stay in their original buffers.

### Working with dictionary columns

A [dictionary column](dictionaryColumn.js) stores one integer code per physical
row, a dictionary of string, numeric, or null values, and an optional validity
bitmap. Resolve the block's row selection before indexing the code buffer. Codes
are local to their dictionary. Compare logical labels across different
dictionaries, and derive inferred scale domains from the values used in logical
row order.

The [view binding](../columnarViewBinding.js) traces demand from categorical
scales and eligible grouping operators.
[Source publication](../sources/sourcePublication.js) can encode nominated flat
string columns when they fit the encoding budget. Ordinary field reads through
`bindField` still return logical values. For a code-based fast path, use
`getDictionaryColumn` from the [field helpers](fields.js) and handle validity,
repeated selections, and multiple codes for the same label where they affect the
operation.

## Adding a transform

Choose the simplest way to publish the result that fits the algorithm.

- Use `mapBlocks` for independent work within each block.
- For numeric results computed across a whole facet, use
  [`mapFacetColumns`](facetColumns.js). Its callback receives the row count, a
  `numeric(path, factor = 1)` reader and the facet index. Return named
  `Float64Array` vectors in logical row order.
  [displace1d](transforms/displace1d.js) reads numeric inputs, while
  [displace2d](transforms/displace2d.js) uses the facet index to publish
  previously computed placements. The helper keeps file boundaries and gives
  repeated rows separate results. It shares inherited columns unless a selection
  repeats rows or copying the selected cells takes fewer slots than leaving gaps
  in the output.
- When a layout can drop rows, use [`orderedOutput`](blockRows.js) to publish
  the surviving rows, as in [axisLabelLayout](transforms/axisLabelLayout.js).

An expansion can receive a column projection from the graph. Gather the
`retained` roots that exist. Only `required` roots need the full set of
alternatives for missing-field diagnostics. For example, an explicit lookup
must detect an existing output name on the primary row, but a missing name
is valid. Its side table stays complete.

Start with ordinary field readers. Specialize for a storage type when profiling
shows that field access matters, and keep the general path for other inputs.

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
