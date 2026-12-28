# Columnar dataflow developer guide

Start with the [helper reference](#choosing-a-helper), then follow the steps for
[a transform](#adding-a-transform) or [a data source](#adding-a-data-source).
Use the [test fixtures](#testing-the-result) to check the result. Add
[field projection](#optional-field-projection) or
[dictionary optimizations](#working-with-dictionary-columns) when needed.

## Where the code runs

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

## Choosing a helper

A [table](table.d.ts) contains ordered facets of blocks. Each block holds rows
from one file or batch. Use [rowCount and physicalIndex](block.js) to visit
selected rows in order, including repeats. Treat published buffers as immutable.

| What do you need to do?                                  | Start here                                                                                                                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Read an authored field, including a nested path          | Resolve `locate(field, property, index)` once in the factory. Bind [`bindField(block, path)`](fields.js) once per block. Pass it physical indices.                                   |
| Read an optional, literal column name                    | Use [`getColumn`](fields.js) with [`bindCellReader`](nestedColumns.js). Use `hasCell` when an absent cell differs from a present `undefined`.                                        |
| Read a literal option or a row-independent expression    | Use [`bindScalar`](expressions/scalar.js) in the factory. Declare the returned `parameters` and call `read(values)` inside `run`.                                                    |
| Keep the same blocks and change their columns            | Use [`mapBlocks`](block.js). [Project](transforms/project.js) borrows complete columns through `borrowColumn`.                                                                       |
| Compute a numeric result for each row across a facet     | Use [`mapFacetColumns`](facetColumns.js). It handles file boundaries, sparse selections and repeated rows. See the [worked example](#a-running-total-across-blocks).                 |
| Emit zero or more rows per input row                     | Use [`expandBlock`](transforms/expandBlock.js). Emit values in output-name order and let the helper gather inherited fields. See [FlattenDelimited](transforms/flattenDelimited.js). |
| Keep a subsequence within each block                     | Write physical indices in visit order and call [`finishFilter`](block.js). See [Filter](transforms/filter.js).                                                                       |
| Reorder rows across blocks                               | Use [`orderedOutput`](blockRows.js) with an upper bound on the row count. Call `add(block, physicalRow)`, then `finish()`. See [AxisLabelLayout](transforms/axisLabelLayout.js).     |
| Store and select row references                          | Use [`blockRows`, `bindBlockRowField` and `selectBlockRuns`](blockRows.js). [Sample](transforms/sample.js) keeps only the selected references.                                       |
| Give distinct values consecutive IDs in first-seen order | Use [`createIndexer`](../../utils/indexer.js). Call the indexer with a value to get its ID and `domain()` to list the values in ID order.                                            |
| Group by one or more keys in first-seen order            | Use [`partitionRows`](kernels/partitionRows.js). Wrap key readers with `internDates` to group equal dates while keeping numeric timestamps distinct.                                 |

Group calculations by facet and explicit keys, as in
[Window](transforms/window.js). A sort can split one file into many runs. Keep
file metadata on the blocks without using it to reset the calculation.

### Writing a column safely

Use [`mapBlockField`](mapBlockField.js) for one output per physical row. It
binds the located field and preserves ordering on untouched fields. Return a
fresh column of `block.length`, writing each selected physical index as in
[MeasureText](transforms/measureText.js).

`mapBlocks` preserves the table structure. The callback decides how to handle
the selection. For a transform that allocates its own output columns, prepare
the block **before** binding readers or allocating buffers.

- A sort can interleave files and leave one selected row in each of many runs.
  Allocating `block.length` values per run can make memory grow quadratically.
  [`compactSparseBlock(input, outputCount)`](block.js) gathers the selection
  when this costs fewer slots than leaving the gaps in the new columns.
- If two occurrences of the same row can get different answers, use
  [`prepareRowOutputs(input, outputCount)`](block.js) instead. It compacts
  sparse runs and separates repeated rows, as in
  [Identifier](transforms/identifier.js). A value computed solely from the
  physical row can share its result across occurrences.
- Iterate to `rowCount(block)` and use `physicalIndex(block, i)` for reads and
  writes. If you wrote every selected cell in a new plain array, use
  [`markDenseColumn(output, block.selection)`](nestedColumns.js). Omitting the
  selection certifies every physical slot.

Every `Column` has a length, but only a `FlatColumn` supports `column[row]`. Use
[`bindField(block, path)`](fields.js) for a reader that handles every
representation. If profiling justifies a fast path, index the result of
[`getDenseFlatColumn(block, name)`](fields.js) directly when available. Fall
back to the bound reader when it returns `undefined`.

Reuse untouched columns and retain the file identity. For corresponding facets
whose row order stays the same, [`preserveOrdering`](ordering.js) can transfer
ordering guarantees. Pass all overwritten roots in `writtenFields` so downstream
sorts cannot rely on stale keys.

A filter can drop rows without changing the order of the survivors. For example,
keeping the first and last visits in `[2, 0, 2]` yields `[2, 2]`. Write physical
indices in visit order and use [`finishFilter`](block.js) to keep the original
columns. Pass `filtered: true` to `preserveOrdering`. Sorting or reversing the
rows can invalidate the input order even if every field is unchanged.

### Missing numeric values

Preserve source values when copying, grouping and looking up fields. Arrow can
store both `null` and `NaN` in one column. Check for missing inputs before
arithmetic or typed array writes. Numeric coercion turns `null` and `""` into
zero. Integer arrays also turn `NaN` into zero.

- Use `Number.isFinite(value)` for finite measurements. If numeric strings are
  allowed, handle missing tokens before conversion.
- In specs, [`isValid(datum.score)`](../../../../../docs/grammar/expressions.md)
  rejects `null`, `undefined` and `NaN`. The field must exist. Zero, strings and
  infinities pass.
- Test a missing input between valid rows. For example,
  [Window](kernels/windowAggregateOps.js) skips it for `sum` and counts the row
  for `count`.

## Adding a transform

A full-width [operator](operator.d.ts) needs a name and a `run` function. Keep
view state, scheduling and I/O in Core. Pass data, parameter values and any host
services the computation needs explicitly.

### A running total across blocks

This teaching example uses finite numbers. For a running sum in a spec, use
[Window](transforms/window.js). The imports below are relative to this guide.

```js
import derivedFields from "./derivedFields.js";
import { mapFacetColumns } from "./facetColumns.js";
import { fieldPath } from "./fields.js";

/**
 * @param {{field: string, as: string}} spec
 * @param {import("./fields.js").LocateField} [locate]
 * @returns {import("./operator.js").Operator}
 */
function createRunningTotal({ field, as }, locate = fieldPath) {
  const path = locate(field, "field");
  return {
    name: "runningTotal",
    ...derivedFields([as], [path[0]]),
    run(table) {
      return mapFacetColumns(table, (count, numeric) => {
        const sums = numeric(path);
        for (let i = 1; i < count; i++) sums[i] += sums[i - 1];
        return { [as]: sums };
      });
    },
  };
}
```

[`derivedFields`](derivedFields.js) keeps the running total's input available
when active collectors [request fewer fields](#optional-field-projection).

`numeric(path)` returns a writable `Float64Array` in logical order. Pass
`toCoordinate` as the third argument to `mapFacetColumns` to preserve missing
values as `NaN`. The default converter is `Number`. Return one value per logical
row for each named output. The helper maps those values back to blocks.

| Facet | File | Physical values | Selection   | Values visited | Running totals |
| ----- | ---- | --------------- | ----------- | -------------- | -------------- |
| 1     | A    | `[2, 99, 5]`    | `[2, 0, 2]` | `[5, 2, 5]`    | `[5, 7, 12]`   |
| 1     | B    | `[3]`           | All         | `[3]`          | `[15]`         |
| 2     | B    | `[3]`           | All         | `[3]`          | `[3]`          |

Physical row 2 in file A contributes twice and gets two different answers. The
total continues into file B and resets when the next facet starts.
[Displace1D](transforms/displace1d.js) uses this helper for layout.
[Displace2D](transforms/displace2d.js) uses the callback's third argument, the
facet index, to publish previously computed positions.

### Wiring the operator into Core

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
3. Bind host-only operators in [columnarOperators.js](../columnarOperators.js).
   Declare reactive values in the operator's `parameters` and use the bound
   `values` inside `run`. Core resolves view scope, scales, and services such as
   text measurement. Keep loaders and schedulers in Core. If the transform reads
   a second dataset, follow [Lookup](transforms/lookup.js) and its
   [auxiliary data binding](../transforms/auxiliaryData.js) to declare a side
   relation. The [one-shot analysis API](../runDataTransforms.js) has its own
   supported transform set.
4. If the spec can travel unchanged to a worker, opt in through
   [`portableTransform`](../worker/region.js). For identical factory calls, bind
   the operator once in [`createPortableOperator`](../portableOperator.js) like
   Project. If the bindings differ, handle the spec in both
   [columnarOperators.js](../columnarOperators.js) and
   [tableRunner.js](../worker/tableRunner.js) like Filter. After opt-in, type
   checking flags missing construction cases.
   [Placement](../worker/placement.js) checks branches and selection filters
   before loading. Keep steps that need host services on the host unless the
   recipe supplies those inputs.

   [Selection-only replies](../worker/selection.js) require the same facets and
   blocks in the same order. Indices must still address the host's original
   physical rows. [`passThrough`](derivedFields.js) describes field demand and
   makes no promises about row storage.

## Adding a data source

Choose the path by what triggers a read.

- **A whole file** goes through [UrlSource](../sources/urlSource.js). Add a
  format reader like [FASTA](../formats/fasta.js) for rows or
  [Arrow](../formats/arrow.js) for column batches. Import the registration in
  [registerBuiltInFormats.js](../formats/registerBuiltInFormats.js).
- **A viewport change** can trigger a read from an indexed file. Follow the
  [lazy source guide](../sources/lazy/README.md) for registration, handle reuse
  and worker support. Return the actual covered interval from `loadWindow`. Let
  `requestWindow` check cancellation and coverage before publishing. A
  successful read with zero rows still covers its interval.
- **Generated data** can extend [DataSource](../sources/dataSource.js).
  [SequenceSource](../sources/sequenceSource.js) shows a local block and a
  worker result.

Call `this.reset()` to mark a replacement pending. Check that the request is
still current before staging data or reporting failure.

- For reader results, use `this.complete(this.stageResult(result))`.
  [`stageResult`](../sources/dataSource.js) stages local files in order or
  accepts the worker ticket. Its optional second argument carries
  `{ loadedDomain, metadata }`.
- For a ready array, call `this.publishFileRows(file, [rows])` followed by
  `this.complete()`, even for an empty array.
- On failure, call `this.complete({ status: "failed", error })`.

## Testing the result

- For one ordinary block, [`runRows(operator, rows, values)`](tests/fixtures.js)
  packs the input and reads the result. For selected, repeated or packed rows,
  construct a table and use `readRows` on the output. Check file references and
  facet boundaries on the table itself.
  [Flatten's tests](transforms/flatten.test.js) compare equivalent inputs in
  different storage formats.
- For a source, choose one receiver from
  [sourceFixtures.js](tests/sourceFixtures.js). `captureSource` records
  publication states and file boundaries. `readoutForSource` runs the
  publication through a graph and collector. Check that an empty replacement
  clears previous rows and a superseded request cannot publish.
- Use a headless Core spec for authored error locations, scoped parameters, side
  inputs and source lifetimes. See [Formula](transforms/formula.test.js) for
  parameter replay. For worker execution, pass `workerFixture().factory` as in
  the
  [Tabix integration tests](../sources/lazy/tabixSource.integration.test.js).
  This exercises structured cloning and data retained by the worker.

Run a focused test from the repository root.

```sh
npx vitest run packages/core/src/data/columnar/transforms/project.test.js --reporter=agent
```

## Optional field projection

By default, an operator receives its entire input. A reader can ignore field
requests and decode everything. Narrow the fields only when you can identify all
the dependencies.

Compose field requests through the operators. Avoid detectors for specific
pipelines such as Filter → RegexFold → Project. Adding a second filter with
known reads should add its input fields to the request and still let the reader
skip unrelated columns. A filter that can read any field needs the whole row.

The [binding](../columnarViewBinding.js) checks for a leading Project before it
binds the transforms. It needs the requested columns to decide which Parquet
loads can be shared. Keep that early check narrow. Put new field mappings on the
operators.

### Transforms

Keep field information on the operator. Three independent questions matter.

- **Which fields can the Inspector show?** Use `closedFields` for a complete
  output schema, including on empty tables. For a partial schema, list only
  guaranteed additions in `addedFields`. The binding checks `encoding.retain`
  against output columns when rows are available.
- **Which fields must be read?** For a transform that writes `score` from
  `calls[0].depth`, use `...derivedFields(["score"], ["calls"])`. Pass top-level
  names from located paths (`path[0]`). Include every read, even an input
  overwritten under the same name. Unknown dependencies need the full row. See
  [Formula](transforms/formula.js). By default only active collectors use the
  mapping. Set `{ fixed: true }` if it is also safe for future readers, as in
  [RegexExtract](transforms/regexExtract.js).
- **Which input supplies an output unchanged?** For aliases, use `inputField` to
  map one output back to its input. Returning `undefined` stops dictionary
  preferences at a replacement or unknown mapping. `derivedFields` already does
  this for the names it writes. Use `inputField: (field) => field` when all
  fields pass through unchanged. Omitting the mapper stops propagation.

[Graph](graph.js) uses the same field mapping for two purposes.

- A fixed source read must serve future children. Declare `inputFields` on the
  operator. Planning starts with all outputs of the source-owning view. Even
  after a dynamic read requests all fields, an earlier
  [Project](transforms/project.js) can still bound the input.
- For row filters, use [`passThrough(reads)`](derivedFields.js) when retained
  rows keep the same names, column order and cell presence. This forwards
  patterns from [RegexFold](transforms/regexFold.js) and adds the filter's
  reads. Other operators receive a request for all outputs when patterns are
  pending. Readers that cannot resolve patterns must read the full input.
- Use `collectorProjection` for rules that depend on the current viewers. Fixed
  reads ignore these overrides.

Use `preserveFields` to keep optional inputs. For example,
[Lookup](transforms/lookup.js) keeps primary columns that share a name with an
output so it can detect collisions even when no reader requests that field.

For expansions that inherit the other columns, use
[`expansionFields`](transforms/expandBlock.js) with the generated names and
located input paths. This lets the expansion omit unused inherited columns. The
default mapping also applies to fixed reads. Use `{ fixed: false }` for
collector-only projection as in
[FlattenSequence](transforms/flattenSequence.js). Pass `copyFields` when the
spec limits copied columns. List only guaranteed outputs. A mismatch quality
score, for example, can also come from the parent row.

### Sources

- For an interval reader with a known schema, return the full list from
  `declaredFieldNames`. Gate expensive decoding with `shouldLoadField` as in
  [VCF](../sources/lazy/tabixSource.js). The binding checks requested names
  against that schema before narrowing the read.
- Resolve `HeaderProjection` once per file. Keep retained names and every
  matching column in header order. A match can introduce a sample even when its
  value is unused. Leave pattern validation to the transform because a filter
  may discard every row. See [CSV and TSV](../formats/delimitedRead.js).
- For a binary URL format, see [Parquet](../formats/parquet.js) for
  `readProjectedUrl` and the [full-download path](../formats/parquetColumns.js).
  Keep the complete schema in `batch.fieldNames`. Read all columns if a
  requested name is unknown so the error can suggest alternatives.
  [Parquet](../formats/parquetColumns.js) resolves inferred requests against
  each footer after download. This saves decoding. An explicit leading Project
  can also save transfer through range requests.

An undefined request means all fields. An empty list still needs row counts,
file provenance and metadata. Test a valid narrow request and a typo in both
execution modes. Check that the expensive decoder was skipped as well as
checking the result, as in the
[VCF tests](../sources/lazy/tabixSource.integration.test.js).

## Working with dictionary columns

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
Transforms such as bin and regexFold decide locally whether to encode their own
outputs.

To look up a field in a `Map`, use `bindDictionaryMatch(block, path, index)`. It
returns a physical-row reader for repeated keys. If no reader is returned, use
`bindField` and `index.get` as usual. The reader treats invalid codes as null
keys and returns `undefined` for misses. Apply defaults or report errors only
for selected rows.

For a code-based fast path, use `getDictionaryColumn` from the
[field helpers](fields.js) and handle validity, repeated selections, and
multiple codes for the same label where they affect the operation.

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
