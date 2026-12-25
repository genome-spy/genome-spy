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

The [view binding](../columnarViewBinding.js) nominates categorical scale
fields. Operators nominate keys they can read as codes through `dictionaryKey`.
During field planning the [graph](graph.js) traces nominations through aliases
and combines sibling requests. A parameterized filter or formula prefers plain
inputs for fields it needs to decode per row on replay. This overrides a
nomination. Hints never require a field or invalidate a cached result. They also
apply when readers need entire rows.

For example, in `datum.sample === keep && datum.x >= 0`, the filter leaves the
choice for `sample` to other readers. It can compare `keep` with each dictionary
entry once and use the row's code to look up the boolean result. The
[compiler](expressions/compile.js) recognizes direct `isValid` checks, strict
equality and inequality against literals or parameters, and loose equality and
inequality against string literals or parameters. Loose comparisons keep
JavaScript's coercion rules. If a parameter in a loose comparison holds an
object or function, the filter evaluates rows in order so coercion happens only
when the comparison is reached. Any other read of the same field still requests
plain values on replay.

The compiler checks each predicate independently for each block. For example, if
`x` contains dictionary-encoded bin edges, the filter can still compare `sample`
once per label while reading the numeric edges per row. A validity bitmap or too
few selected rows to justify scanning a dictionary also affects only the
predicates on that column. One fallback loop handles all combinations of
available masks without compiling a new loop for each layout.

[Source publication](../sources/sourcePublication.js) tries nominated flat
string columns in first nomination order until the scan budget runs out.
Transforms such as bin and regexFold decide locally whether to encode their
own outputs.

Ordinary field reads through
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

## Optional field projection

Start with a full-width transform or source. An operator with just `name` and
`run` gets its entire input. A reader can ignore field requests and decode
everything. Neither needs a change to the planner or worker transport.

### Transforms

Keep field information on the operator. Three independent questions matter.

- **Which fields exist?** For a row filter or sort, use
  `fieldOrigin: () => "input"`. For a fixed output schema, use
  [`closedSchema(names)`](fields.js). This lets Core check `encoding.retain`
  even on empty tables. Omit `fieldOrigin` for unknown schemas.
- **Which fields must be read?** For a transform that writes `score` from
  `calls[0].depth`, use `collectorProjection: derivedFields(["score"], ["calls"])`.
  Pass top-level names from located paths (`path[0]`). Include every read,
  even an input overwritten under the same name. Unknown dependencies need
  the full row. See [Formula](transforms/formula.js).
- **Which input supplies an output unchanged?** For aliases, use `inputField`
  to map one output back to its input. Returning `undefined` stops dictionary
  preferences at a replacement or unknown mapping. `derivedFields` already
  does this for the names it writes. Without a mapper, preferences follow
  only fields that `fieldOrigin` identifies as inherited.

Use `collectorProjection` for rules that depend on the current viewers.
A top-level `inputFields` rule can also limit source decoding for the lifetime
of a view. It must remain valid for future children. For example,
[Project](transforms/project.js) knows all its inputs even when a child
requests every output.

For expansions with typed output, follow [FlattenSequence](transforms/flattenSequence.js).
For the generic expansion helper, see [FlattenDelimited](transforms/flattenDelimited.js).
[`expandBlock`](transforms/expandBlock.js) gathers inherited columns and keeps
alternatives for diagnostics when a required field is missing. Declare only
unconditional outputs as generated. [Lookup](transforms/lookup.js) shows how
to preserve optional fields for collision checks.

### Sources

- For an interval reader with a known schema, return the full list from
  `declaredFieldNames`. Gate expensive decoding with `shouldLoadField` as in
  [VCF](../sources/lazy/tabixSource.js). The binding checks requested names
  against that schema before narrowing the read.
- For a binary URL format, see [Parquet](../formats/parquet.js) for
  `readProjectedUrl` and the [full-download path](../formats/parquetColumns.js).
  Keep the complete schema in `batch.fieldNames`. Read all columns if a
  requested name is unknown so the error can suggest alternatives.

An undefined request means all fields. An empty list still needs row counts,
file provenance and metadata. Test a valid narrow request and a typo in both
execution modes. Check that the expensive decoder was skipped as well as
checking the result, as in the [VCF tests](../sources/lazy/tabixSource.integration.test.js).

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
