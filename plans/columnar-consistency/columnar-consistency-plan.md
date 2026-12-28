# Columnar consistency

**Implementation complete. Reviewed on 2026-12-28 at
[`23440be6d`](https://github.com/genome-spy/genome-spy/commit/23440be6d6fcdf2d8cf1170d3ef736ba91518e23).**
Keep the synchronous graph, immutable blocks, host-owned I/O and explicit worker
boundary. The [final review](journal.md#final-review) found that ordinary
transforms can use shared helpers without changing the engine. Source authors
still have to distinguish several reader and publication shapes.

Across 53 commits from the
[design baseline](https://github.com/genome-spy/genome-spy/commit/9f245040001716d9dd76abd9693f3c4ad27d71eb),
Core data gained 90 net production JS lines. Grouped categorical coverage ran
18–23% faster in the isolated benchmark. The review also found a
[worker transfer regression](journal.md#storage-and-transfer) for sparse labeled
Arrow results. See [measurements and scope](journal.md#cumulative-results).

## Review follow-ups

All six PRs below and
[#1074](https://github.com/genome-spy/genome-spy/pull/1074) have merged. See the
[review results and measurements](journal.md#six-review-follow-ups). The
original implementation phases remain complete.

1. [#1091](https://github.com/genome-spy/genome-spy/pull/1091) Positional brush
   field paths
2. [#1092](https://github.com/genome-spy/genome-spy/pull/1092) Moving Window
   recovery
3. [#1093](https://github.com/genome-spy/genome-spy/pull/1093) Coverage input
   validation
4. [#1094](https://github.com/genome-spy/genome-spy/pull/1094) Displace1D
   missing values
5. [#1095](https://github.com/genome-spy/genome-spy/pull/1095) Nested Project
   storage
6. [#1096](https://github.com/genome-spy/genome-spy/pull/1096) Sparse worker
   labels

## Source and restoration follow-ups

Five PRs are open for review. Merge lazy publication before BigBed. See
[results and scope](journal.md#source-and-restoration-follow-ups).

1. [#1099](https://github.com/genome-spy/genome-spy/pull/1099) BigBed file
   schemas (based on lazy publication)
2. [#1100](https://github.com/genome-spy/genome-spy/pull/1100) JSON parsing
   after download
3. [#1098](https://github.com/genome-spy/genome-spy/pull/1098) Lazy result
   publication
4. [#1101](https://github.com/genome-spy/genome-spy/pull/1101) Filter author
   guide
5. [#1102](https://github.com/genome-spy/genome-spy/pull/1102) App selection
   restoration after synchronous filtering

## Follow-up priorities

1. [Correctness](journal.md#correctness-findings). Investigate
   [record selection identity](https://github.com/genome-spy/genome-spy/issues/924)
   and projection-only replay of random operations separately.
2. [Storage and transfer](journal.md#storage-and-transfer). The worker fix
   targets sparse label columns. Sparsity visible only through a parent list or
   indexed column remains a separate question.
3. [App restoration](journal.md#source-and-restoration-follow-ups). Investigate
   debounced publication readiness and dependent record selections separately.
4. [Author experience](journal.md#authoring-exercises). Revisit binary decoder
   registration when another format needs it.

Keep these records on the planning branch until the separate
[retirement step](#cross-pr-workflow). The
[developer guide at the reviewed revision](https://github.com/genome-spy/genome-spy/blob/23440be6d6fcdf2d8cf1170d3ef736ba91518e23/packages/core/src/data/columnar/README.md)
is the implementation reference. Older relative source links on this branch
describe the design baseline.

## Final authoring audit

The
[audit and reproductions](journal.md#final-simplification-and-developer-experience-audit)
led to the
[shared reader fix](https://github.com/genome-spy/genome-spy/pull/1059) and the
[independent audit fixes](#independent-audit-fixes). The
[retention and projection merges](journal.md#retention-and-projection-merges)
completed the retained-field work. Check retained fields against populated
output.

The four independent [authoring cleanups](journal.md#authoring-cleanups)
[merged](journal.md#authoring-and-binary-merges) into `master`.

- [#1068](https://github.com/genome-spy/genome-spy/pull/1068) · Developer guide
  and URL list default
- [#1069](https://github.com/genome-spy/genome-spy/pull/1069) · Remove
  `mapBlockField.perOccurrence`
- [#1070](https://github.com/genome-spy/genome-spy/pull/1070) · Use the Window
  factory for JoinAggregate
- [#1071](https://github.com/genome-spy/genome-spy/pull/1071) · Publish the
  existing legend entries

The [Parquet row reader decision](journal.md#parquet-row-reader-decision)
supersedes the earlier recommendation to keep the custom decoder.

## Tabix TSV publication

**[PR #1072](https://github.com/genome-spy/genome-spy/pull/1072) merged as
[`8afd80fbd`](https://github.com/genome-spy/genome-spy/commit/8afd80fbd52419e10e6a0fe8108e870d7469e81e).**
Each nonempty region keeps its typed columns in a separate block with a shared
file identity. Descriptor checks and empty file headers are preserved.
[Per-region inference](journal.md#tabix-type-inference) can still change filter
results when panning.
[PR #1074](https://github.com/genome-spy/genome-spy/pull/1074) proposes guidance
for the current behavior.
[Issue #1073](https://github.com/genome-spy/genome-spy/issues/1073) tracks the
proposed v2.0 defaults. The
[missing number audit](journal.md#missing-numeric-values) recommends preserving
source values and checking validity in numeric operations.
[Each parser attaches its own labels](journal.md#tabix-descriptor-fields). See
the [measurements](journal.md#tabix-tsv-publication).

## Missing numeric values

Preserve source values. Check validity where an operation uses a measurement.
All six [missing-value changes](journal.md#handling-missing-measurements)
merged. The
[final linearization decision](journal.md#final-linearization-decision)
supersedes the rendering experiment.

- [#1075](https://github.com/genome-spy/genome-spy/pull/1075) and
  [#1077](https://github.com/genome-spy/genome-spy/pull/1077) handle missing
  measurements in App sample filtering and Stack.
  [#1076](https://github.com/genome-spy/genome-spy/pull/1076) and
  [#1078](https://github.com/genome-spy/genome-spy/pull/1078) update the
  developer guide and genomic examples.
- [#1079](https://github.com/genome-spy/genome-spy/pull/1079) excludes missing
  endpoints from interval selection filters.
- [#1080](https://github.com/genome-spy/genome-spy/pull/1080) filters a row when
  any position requested by implicit or explicit linearization is missing, empty
  or non-finite. Search and later aggregates on that branch see only retained
  rows. A sibling using only the start can still show an incomplete interval.
  Coordinate lookup skips missing positions. Direct `index` and
  already-linearized `locus` fields bypass this transform and require valid
  input. Keep stricter validation separate under
  [#767](https://github.com/genome-spy/genome-spy/issues/767).

## Domain reads and source publication

All three changes merged. See
[integration results](journal.md#domain-and-source-integration) and
[merge commits](journal.md#final-merges).

- [#1081](https://github.com/genome-spy/genome-spy/pull/1081) scans nested
  fields without decoding unrelated columns.
- [#1082](https://github.com/genome-spy/genome-spy/pull/1082) skips invalid
  index and locus positions when deriving domains and matching viewport
  constraints. Zero and numeric strings remain valid.
- [#1083](https://github.com/genome-spy/genome-spy/pull/1083) lets all connected
  sources supply native blocks. The eager sample identity consumer materializes
  records when necessary.

## Dictionary matching

[#1084](https://github.com/genome-spy/genome-spy/pull/1084),
[#1085](https://github.com/genome-spy/genome-spy/pull/1085) and
[#1086](https://github.com/genome-spy/genome-spy/pull/1086) merged. Lookup,
genomic linearization and FilterViewport use `bindDictionaryMatch` for repeated
dictionary labels. Each operator handles misses locally. Keep plain-column
fallbacks and current source encoding preferences. The
[measurements](journal.md#dictionary-results) distinguish cheaper lookups from
the cost of encoding a column up front.

## Binary URL ingestion

**[PR #1066](https://github.com/genome-spy/genome-spy/pull/1066) merged as
[`570e81eb8`](https://github.com/genome-spy/genome-spy/commit/570e81eb89fc843f83cbf1716357702c8cc71f01).**
[Tests and benchmarks](journal.md#binary-url-ingestion).

In 1.x accept and ignore `format.parse` for Arrow and Parquet. Use the types
stored in the file. Preserve column pruning and document formula conversions.
See the [1.4 replay](journal.md#binary-parse-compatibility) and
[final compatibility checks](journal.md#binary-parse-decision).
[Issue #1067](https://github.com/genome-spy/genome-spy/issues/1067) tracks
removing the option in v2.0.

[URL loading](../../packages/core/src/data/sources/urlFiles.js) owns attaching
labels to all blocks through
[the existing column helper](https://github.com/genome-spy/genome-spy/blob/23440be6d6fcdf2d8cf1170d3ef736ba91518e23/packages/core/src/data/sources/descriptorField.js).
Preserve file identity, empty headers, and collision checks even when the
colliding field would otherwise be pruned. Verify main and worker reads with
labeled Parquet, Arrow batches, and a projected conflict. Use
[hyparquet's public row reader](journal.md#parquet-row-reader-decision) for the
App's metadata loads. Eager sample identity reads now materialize the accepted
native blocks through `readDataSourceRows`. Labeled files download in full.
Prune unrelated columns during decoding and retain any matching label column for
conflict checks.

## Decision after the file experiment

**[PR #1033](https://github.com/genome-spy/genome-spy/pull/1033) closed as
superseded.** The [measurements](journal.md#delimited-source-projection) support
pruning unrelated columns at the reader. The PR's pipeline detector violates the
[optimization rule](#optimization-rule) below. The replacement under
[#815](https://github.com/genome-spy/genome-spy/issues/815) is now on `master`.
See [merge results](journal.md#field-planning-merges) and the
[follow-up for transform authors](#field-declarations-and-two-lifetimes).
[#1034](https://github.com/genome-spy/genome-spy/pull/1034) shares the mapping,
[#1035](https://github.com/genome-spy/genome-spy/pull/1035) resolves delimited
headers and [#1036](https://github.com/genome-spy/genome-spy/pull/1036) resolves
Parquet footers. Retain the leading Project, `skipRegex` and `copyFields` for
the [reasons in the journal](journal.md#control-reassessment). See
[delivery order](#delivery-order) for the next independent change.

Treat a physical file, a set of measurement columns and a computation group as
separate concepts. Keep source metadata for validation and inspection. Test
facet-wide calculations across interleaved rows. Each input file is a table,
including JSON. See [layout and value selection](#layout-and-value-selection)
and the
[verification results](journal.md#tabular-inputs-and-sequence-positions).

The experiment ran in a detached worktree. The grouping fixes have landed. The
proposed block coalescing remains experimental. The existing public grammar and
visibility policy still apply.

## Recommendation

Keep the immutable table, operator factories and synchronous graph. Account for
[volatile calculations](journal.md#correctness-findings) when replaying work.
Make four decisions easier for authors.

1. **Declare fields once.** Derive schema, lineage and input requirements from
   the same names. The planner decides when it is safe to use the requirements.
2. **Choose how rows change.** A writer that preserves rows, an expansion and a
   sort need different guarantees. Extend the existing helpers for each.
3. **Choose storage only for new values.** Shared helpers preserve inherited
   types. Sources and transforms choose a safe representation for generated
   values using the [same allocation rules](#column-types-and-promotion).
4. **Publish an accepted result once.** A source provides the ordered files or
   reader result, coverage and statistics. Core handles staging and acceptance.

Round 1 preserved missing cells in gathers, reduced sparse Bin allocation, kept
typed Cross inputs and added Inspector storage details. The facet and tabular
decisions resolved the proposed sort and layout migrations. Revisit block
coalescing only with representative evidence. Keep reader pruning separate from
validation. A field request controls what readers load. Only populated output
can establish whether a retained field is available.

### Optimization rule

**Do not add ad hoc detectors for specific transform sequences.** This applies
to the planner, bindings, readers and workers. For example, #1033 looks for an
optional Filter, then RegexFold, then Project at the start of a view. Adding
another static Filter disables the optimization even when every dependency is
known. Supporting each variation with another special case makes the planner
unmaintainable. A benchmark win does not justify this design.

Broad patterns can be appropriate when a shared property explains why the
optimization is safe. For example, propagate field requirements through any
number of operators that preserve field names and declare all their reads. An
operator owns its field mapping. The planner composes those mappings and the
reader resolves names and patterns against its schema. When a guarantee is
missing, fall back to a safe wider read.

**Review test.** Insert a second compatible operator or substitute one with the
same guarantees. The optimization should still apply without another planner
branch. If it stops, identify the semantic constraint that changed. A different
transform name, position or count alone is insufficient.

### Scope and ownership

| Owner                                                                                                                                      | Responsibility                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Core binding](../../packages/core/src/data/columnarViewBinding.js)                                                                        | Bind specs, locations, parameters, sides and view lifetime. Decide source sharing and which outputs are observable.                           |
| [Operator factories](../../packages/core/src/data/columnar/operator.d.ts)                                                                  | Describe field effects and compute immutable results. Receive host capabilities as inputs.                                                    |
| [Graph](../../packages/core/src/data/columnar/graph.js)                                                                                    | Combine reader demand, widen cached projections and settle revisions. Run the same logic inside the worker.                                   |
| [Sources](../../packages/core/src/data/sources/dataSource.js) and [worker adapter](../../packages/core/src/data/worker/workerProcessor.js) | Decode, validate freshness, accept results and own transport. Readers retain file handles.                                                    |
| [Readout](../../packages/core/src/data/columnarReadout.js) and [public field policy](../../packages/core/src/data/copyDatum.js)            | Expose logical records, domains and picking information at the accepted revision. Keep each view's visibility independent of a wider sibling. |

Preserve the
[existing lifecycle](../../packages/core/docs/architecture/views-and-dataflow.md#dataflow-graph),
named public fields by default, experimental encoded fields, reserved picking
IDs, explicit `project` and `copyFields` limits, worker opt-in and custom source
APIs. No changes to grammar, renderer inputs, App state, bookmarks or
persistence formats. Check retained field names when the view has rows. Reject
malformed paths and reserved picking IDs even on empty views.

Out of scope are a transform class hierarchy, a second schema registry, a
replacement buffer layout, a new scheduler, v2 field visibility
[#940](https://github.com/genome-spy/genome-spy/issues/940), new coverage
grouping [#768](https://github.com/genome-spy/genome-spy/issues/768) and moving
render preparation into workers
[#900](https://github.com/genome-spy/genome-spy/issues/900).

## Invariants

### Physical storage and logical rows

- In a [block](../../packages/core/src/data/columnar/table.d.ts), `length`
  counts physical slots. Visit `rowCount(block)` logical occurrences in order.
  Map each through `physicalIndex` exactly once before reading a physical lane.
  Reordered and repeated visits are valid. A block selection, a list's parent
  selection, child offsets, child indices and indexed-column slots are separate
  mappings. Keep those compositions inside the column helpers.
- Publish immutable buffers and selections. Preserve zero-copy aliases where
  safe. Never transfer an ArrayBuffer that backs a retained publication. Bind
  readers **after** preparing a writable block. A result that depends on the
  occurrence needs a distinct slot for each visit, even for equal input values.
- Keep public
  [column ingestion](../../packages/core/src/data/columnar/fromColumns.js)
  length checks. Native producers should emit aligned columns. Internal callers
  already exercise short columns. Treat an unrepresented physical slot as absent
  on those paths. No new scan of every lane on every publication.

| Cell                                             | Observe after ordinary gather | Exception                                                                 |
| ------------------------------------------------ | ----------------------------- | ------------------------------------------------------------------------- |
| Hole or short lane                               | No own property               | Fixed output layouts such as Fold's value may require an own `undefined`. |
| Own `undefined`                                  | Own `undefined`               | Never infer absence from the decoded value.                               |
| Explicit null or cleared dictionary validity bit | Own `null`                    | A code of zero can be a valid label.                                      |
| Padding requested by expansion                   | Own `null`                    | The internal negative padding index is never a block selection.           |

Use
[`hasCell`, `readCell`, gather and combine](../../packages/core/src/data/columnar/nestedColumns.js)
as the representation boundary. Name the missing-cell policy where the current
boolean is ambiguous. Keep the aligned typed and dictionary loops. Prove
coverage at block or column granularity where possible. Otherwise decline the
fast path and preserve presence through an ordinary sparse gather or indexed
result. Test direct gather as well as multi-block combine. Avoid materializing
entire packed lists to inspect their elements.

Keep required authored reads on
[`bindField`](../../packages/core/src/data/columnar/fields.js) with their
diagnostic context. A shared reader keyed only by column storage may assume only
facts true for that entire storage. A proof about a selection belongs to that
selection. In particular, check nested prototype-named leaves against two
different selections over one column set.

### Column types and promotion

**Preserve the physical type when moving values.** A field can have different
storage in different blocks. Use the actual column as the source of truth. Keep
storage decisions local to producers and column helpers. The graph needs no type
registry, field-name heuristics or extra scans at publication.

- Share the original column through selection, sorting and top-level aliases.
  When copying is necessary, gather, repeat and combine complete homogeneous
  typed inputs using the source constructor. Reuse
  [`allocateTypedColumn`](../../packages/core/src/data/columnar/nestedColumns.js)
  and the existing
  [repetition helpers](../../packages/core/src/data/columnar/transforms/repeatFields.js).
  Apply this to both sides of Cross. A cached output must still satisfy the
  current input's storage contract even when all values compare equal.
- For mixed constructors, prefer the existing indexed representation or an exact
  common representation. Keep the presence rules above for missing cells and
  padding. Preserve dictionary labels and validity when remapping codes.
  [Worker packing](../../packages/core/src/data/worker/packTable.js) may encode
  plain arrays, but must preserve a complete typed column through compaction and
  transfer.

**Choose storage for new values from their semantics and bounds.** These are
defaults for published columns. Existing scratch vectors such as
[`numeric(path)`](../../packages/core/src/data/columnar/facetColumns.js) can
still use Float64 for computation.

| Generated values            | Allocation rule                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Genomic coordinates         | Prefer `Uint32Array` for exact integers from 0 through 4,294,967,295. Use `Float64Array` for negative, fractional or larger positions. |
| Row indices and picking IDs | Keep `Uint32Array` and enforce the existing capacity limits. Never wrap an ID.                                                         |
| Counts                      | Use `Uint32Array` when a bound proves it fits. Otherwise use a wider exact representation within the supported range.                  |
| Continuous measurements     | Default to `Float64Array` for computed values. Preserve the precision of inherited columns.                                            |
| New dictionary codes        | Use [`allocateDictionaryCodes`](../../packages/core/src/data/columnar/dictionaryColumn.js) for the smallest sufficient unsigned width. |

Use source bounds or an existing sizing pass where possible. Otherwise widen the
affected output **before** writing the first unrepresentable value and retain
the earlier values. Keep validation, signed zero where observable, and existing
non-finite value policies. A conservative assembly-wide bound can justify
starting wide. Do not downcast a supplied Float64 column just because its
current selection happens to fit.

For
[FlattenSequence](../../packages/core/src/data/columnar/transforms/flattenSequence.js),
check each selected nonempty sequence through `start + length - 1` during
sizing.
[FlattenCigar](../../packages/core/src/data/columnar/transforms/flattenCigar.js)
also emits exclusive ends, so its bound includes `start + length`. Share the
integer range check where it removes duplication. Keep endpoint semantics with
the writer. Preserve
[Linearize's independent output promotion](../../packages/core/src/data/columnar/transforms/linearizeGenomicCoordinate.js)
and
[BigWig's distinction between high unsigned and negative coordinates](../../packages/core/src/data/sources/lazy/bigWigWindow.js).

### Files, facets and metadata

One [file batch](../../packages/core/src/types/flowBatch.d.ts) can supply
several blocks. A facet is a logical group and can span files. Explicit sample
fields, including URL template labels, must travel with the rows. The
[App example](../../examples/app/multi-url-bigwig.json) uses the attached
`sampleId` for exactly this reason.

**Calculation scope.** Use the whole facet, including a null key. A sort can
split a file into many runs. Use explicit keys such as `groupby` to partition
rows within a facet. Keep file metadata for schema discovery, validation and
diagnostics. The
[Dataflow guide](https://github.com/genome-spy/genome-spy/blob/master/docs/grammar/dataflow.md#multiple-files)
explains the rule once. Keep migration guidance in the release notes.

**Self-Lookup decision.** Index all loaded rows in a facet together, including
the null-key facet. A key must be unique within that facet. Use a composite key
with a sample or call-set identifier when unrelated files reuse IDs. The
[scope experiment](journal.md#self-lookup-scope) shows why missing mates also
need that identifier. Accept the measured cost for multi-file VCFs. Do not add
an intermediate file-identity grouping rule.

**Target.** Splitting a table into files or chunks should preserve outputs given
the same logical order, active schema, field presence and explicit grouping.
Different patient headers legitimately produce different sample sets. A block
boundary by itself cannot establish a group.

| Operation                           | Target behavior                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source read                         | Keep per-input URL, declared names, selected names and empty-schema facts at the source. Preserve validation through worker replies.                            |
| Row-preserving write or subsequence | Retain facet key, applicable metadata and logical order. Reuse unchanged lanes. Empty runs have no computational significance after migration.                  |
| Sort or merge                       | Preserve stable order and repeated occurrences. Borrow contiguous runs. Only combine compatible layouts when measured gains justify copying.                    |
| Expansion                           | Choose inherited columns from the active input schema and projection. Allocate output positions per occurrence. Consume the parent selection and any root list. |
| Stateful calculation                | One scope per facet, including the null-key facet. Apply the transform's explicit groups within it. Document migration and reject invalid inputs.               |
| Reduction or regrouping             | Aggregate can combine files. Collect with grouping creates facets. MergeFacets owns the new key and sample count. Do not assign one file to a mixed result.     |

Keep `Block.file` for field discovery and
[Inspector source snapshots](../../packages/core/src/debug/dataflowDebugSnapshot.js).
Preserve descriptor sharing within each worker message. Do not introduce a
row-level file identifier to implement the target.

#### Layout and value selection

- Each file has one set of top-level fields. This also applies to JSON records.
  Use an explicit null for a missing value. Different files can have different
  columns. A facet or selection can change which rows are visible without
  changing the table's fields. This is an input contract, not a requirement to
  scan every row. Internal sparse selections and optional nested data still
  require presence-aware operations.
- For each TSV header or Parquet footer, resolve all RegexFold patterns in
  header order. A DP-only sample still contributes a row if AF is the only
  requested output. Validate every pattern. Missing data, null and a missing
  sample are distinct. Preserve declared measurement membership through empty
  chunks, filtering and sorting. Explicit Project exclusions and aliases change
  the active fields. Raw source declarations alone would resurrect
  projected-away fields.
- Start by keeping **all** matched measurement inputs and the fields needed
  before and after the fold. Skip unrelated annotations when a fixed,
  source-owning Project bounds the result. A future step may skip values of
  unused measures while retaining their header names. Reuse the
  [current layout logic](../../packages/core/src/data/columnar/transforms/regexFold.js)
  for validation and ordering.
- Use the active columns at RegexFold to determine membership once per layout.
  Keep the existing rectangular expansion. Discard the proposed per-row
  membership algorithm and the facet-specific cache in #1030. Revisit layout
  discovery only with a valid tabular counterexample.
- Keep fixed-shape expansion behavior in
  [CIGAR and mismatch gathering](../../packages/core/src/data/columnar/transforms/expandBlock.js)
  until explicit `copyFields`, sparse tags and absent inherited fields agree
  across chunk boundaries. Preserve diagnostics for missing names.

Treat density, primitive repetition widths, numeric order, group ends and
dictionary preferences as **discardable optimization facts**. Removing a fact
must preserve results. Use
[`preserveOrdering`](../../packages/core/src/data/columnar/ordering.js) only for
corresponding facets with known row mapping. Invalidate overwritten keys,
including conditional writes. A filter may keep order but must drop obsolete
ends. Drop proofs on unknown reorder, expansion or transport. Do not serialize
WeakMap entries. `unprojectedFields` is a terminal diagnostic aid, not the
source schema or a promise that values exist.

## What authors should write

### A row-preserving transform

This illustrative factory doubles a finite numeric input. It uses Float64
because doubling can exceed the input range. The helpers preserve inherited
storage and handle compaction, metadata and diagnostic binding. The examples
describe the proposed interfaces.

```js
/**
 * @param {{ field: string, as: string }} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
function createDouble({ field, as }, locate = fieldPath) {
  const path = locate(field, "field");
  return {
    name: "double",
    ...derivedFields([as], [path[0]]),
    run(table) {
      return mapBlockField(table, path, as, (block, read) => {
        const out = new Float64Array(block.length);
        for (let i = 0, n = rowCount(block); i < n; i++) {
          const row = physicalIndex(block, i);
          const value = read(row);
          out[row] = Number.isFinite(value) ? 2 * value : NaN;
        }
        return out;
      });
    },
  };
}
```

Keep [`mapBlockField`](../../packages/core/src/data/columnar/mapBlockField.js)
for one output per physical row. For occurrence-dependent results, use
`prepareRowOutputs` before binding readers. Use `mapFacetColumns` for logical
numeric vectors. A drop-only filter can use `finishFilter` and preserve ordering
with `filtered: true`. Reserve `orderedOutput` for operations that reorder rows.
Keep Bin's extent pass, Stack's reorder and packed expansion loops specialized.

### Field declarations and two lifetimes

Use [`derivedFields`](../../packages/core/src/data/columnar/derivedFields.js)
and `expansionFields` to describe reads and writes. Keep `closedFields` for
inspection. Transform authors need no field-origin callback for
[retained-field validation](../../packages/core/src/data/columnar/retainedFields.js).

| Declaration                                                    | What follows from it                                                                                                                                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unchanged fields with known reads                              | Forward unchanged names. Add all read roots to finite demand. A shape-only declaration gives no permission to prune.                                                                             |
| Unconditional additions or replacements on an inherited schema | Declare outputs for inspection. Stop unchanged-value hints at replacements. Subtract written roots, then add all reads, including overwritten inputs.                                            |
| Closed outputs                                                 | Report the full list to the Inspector. When reads are known, they can bound a wildcard. Project maps unchanged top-level aliases for hints.                                                      |
| Dynamic or partial schema                                      | Expose only established facts. Explicit copy lists, sparse scores, root Flatten, inferred Lookup and RegexFold need their own rules. A guaranteed addition alone says nothing about other roots. |

Read sets contain literal roots from located paths or compiler analysis. An
empty set means no reads. Unknown reads require the entire input. Use
`inputField` to trace unchanged values for encoding hints, including Project
aliases. Preserve last-alias behavior and escaped names. Replacement, absence
and unknown lineage stop hints. Plain replay preferences win. Hints never
require a field, change visibility or invalidate cached results.

**Follow-up for transform authors.** The
[declaration review](journal.md#make-the-supported-path-easier-to-follow) and
[authoring exercises](journal.md#authoring-exercises) support keeping the
current helpers. A filter, an alias, a replacement and a schema-dependent
expansion need different information. Add a helper only when real operators
repeat the same decisions. Keep optional fields distinct from required ones and
field existence distinct from value lineage.

**Two decisions govern pruning.**

1. **Fixed source request.** Start with all fields at the output of the
   source-owning view. Use only a mapping proven safe for future readers. Keep
   the
   [leading Project optimization](../../packages/core/src/data/columnarViewBinding.js#L98-L116).
   It was a cautious first step that uses an explicit field boundary before URL
   sharing. Leave it alone until a general walk can preserve sharing, root
   parsing, exclusions and authored diagnostics. For the later unshared
   interval-source walk, retain the branch and publish guards. An unknown step
   resets upstream demand to all. Continue walking because an earlier closed
   Project can still bound it. Named and shared inputs must never narrow in
   response to a temporary reader.
2. **Replayable intermediate result.** Seed the graph with actual collectors and
   reserved exports. Preserve the current distinction between reserved outputs
   and opt-in active-reader replay. Separate whether an expansion can omit
   inherited columns **here** from how it maps requests to its **parent**.

Choose replay once for the lifetime of the graph. The
[late facet experiment](journal.md#replay-after-the-last-unit-detaches) showed
that removing the last encoded unit can disable the rule needed to widen a
cached expansion. On the host, take the policy from the root context when the
binding creates the graph. Keep it even when only a facet collector remains.
Refresh only preferences on removal. In a
[worker region](https://github.com/genome-spy/genome-spy/blob/ba5f7e1b98be3c6884f0459588658f4101232857/packages/core/src/data/worker/region.js#L132-L154),
opt in if any terminal request has an encoded projection. Otherwise reserve all
possible exports, including dormant intermediates. Direct graph users default to
conservative planning. Collector callbacks specify field demand only.

The [derived field change](journal.md#derived-field-origins) uses
[`derivedFields(writes, reads)`](https://github.com/genome-spy/genome-spy/blob/1d30e94e4e335d214a1ed41800c29a0bfd53a53c/packages/core/src/data/columnar/derivedFields.js)
for unconditional outputs on an inherited schema. It defaults to active
collector demand. RegexExtract opts into fixed and reserved reads with
`{ fixed: true }`. Keep `derivedProjection` for specialized operators that map
dependencies without promising full inheritance. Keep the existing debug and
dictionary hint fallbacks while both fixed and collector-only declarations need
them.

| Existing case                                                                    | Fixed source walk | Reserved graph                                                                                           | Active graph                     |
| -------------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Project inclusion, Aggregate, Coverage                                           | Known roots       | Same mapping                                                                                             | Same mapping                     |
| Static Filter, FilterViewport, Collect, RegexExtract                             | Map reads         | Same mapping                                                                                             | Same mapping                     |
| Field Flatten, delimited/exon expansion, CIGAR and mismatches without copy lists | Map reads         | Map and narrow inherited output                                                                          | Same                             |
| Formula, Window, JoinAggregate, Linearize, Identifier, explicit foreign Lookup   | Full              | Full input                                                                                               | Map when dependencies are known  |
| Bin, even with known added and inherited fields                                  | Full              | Full input                                                                                               | Full input                       |
| FlattenSequence                                                                  | Full              | Full                                                                                                     | Map and narrow inherited output  |
| Fold                                                                             | Full              | Narrow its own output only                                                                               | Also retain optional input roots |
| RegexFold                                                                        | Full              | Discover the complete layout before selecting measures. Disable pruning when `asKey` overlaps `asValue`. | Same                             |
| Unknown operator, dynamic reads, self-Lookup                                     | Full              | Full input                                                                                               | Full input                       |

The table records the baseline. Keep Project exclusion, explicit copy lists and
dynamic filters conservative. Preserve the full-width path for unmapped sides,
value outputs and worker boundaries.

For example, after Flatten, foreign Lookup reads `id`, writes `price` and a
reader asks for `price`. Upstream demand requires `id` and retains `id` and
`price` so a collision still fails. A sibling that reads `price` directly from
Flatten upgrades it to required. Widen and invalidate the cached expansion even
if the retained set is identical. Union siblings, let wildcard dominate, reuse
covered requests and never shrink on detach. Retain alternatives for missing or
sparse required fields. Restore the original declaration and location on worker
errors.

### Composing field requirements

Reuse the operation that maps demand through one operator. Keep the two callers
above. Only the graph combines siblings and widens cached expansions. The
binding decides when a narrower request is safe. A reader can always decline it.
See the [independent reviews and probes](journal.md#field-planning-review).

#### Fixed interval reads

The graph walks the source owner's bound primary path with
[`fixedSourceFields(relation)`](https://github.com/genome-spy/genome-spy/blob/1631e4f09e03f4659b0dfa71becf3e7364e64779/packages/core/src/data/columnar/graph.js#L301-L316).
This replaces the binding's loop and reuses
[`propagate` and `widen`](../../packages/core/src/data/columnar/graph.js#L32-L74)
with no previous cache entry at each hop. Use the fixed rules above. Never touch
collector subscriptions, projection caches or revisions in this walk.

Keep both sets. Required names must be available for validation. Retained names
include the required ones plus optional inputs such as collision checks. If an
existing reader accepts only one list, request the retained set and keep its
full-read fallback for unknown names. Widening must still detect a newly
required name even when the retained set stays unchanged.

Keep the call at the existing boundary, after binding authored transforms and
before generated view steps. The binding still guards shared sources, branches
and publications. A primary path alone cannot see their other consumers. The
same walk now serves unshared URL readers. It leaves collector rules and worker
replay unchanged.

#### Schema-dependent reads

The fixed walk can carry a finite request with `required`, `retained` and
optional `matches` alongside the existing wildcard. Matches select every present
column matching any pattern. They never require a particular literal name. Keep
the graph's cached `ColumnProjection` and `run` arguments concrete. Carry no
patterns into an expansion cache, decoder preferences or the public field
policy.

| Operator guarantee                                                           | Upstream action                                                                                                                                                           |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordinary operator, no pending matches                                        | Apply the existing field mapping to both sets, including optional reads.                                                                                                  |
| Unchanged names, order and cell presence for retained rows, with known reads | Forward matches and add the operator's reads. Any number of compatible operators can compose.                                                                             |
| Complete input requirement independent of output demand                      | With pending matches, map `"*"` to all declared inputs. This handles a Project that renames input columns.                                                                |
| Unknown effect on pending matches                                            | Ask for the operator's complete input via `inputFields("*")`, defaulting to `"*"`. Discard pending matches only after widening.                                           |
| Expansion that discovers inputs by pattern                                   | For a finite literal request, use its own mapping to add patterns and account for generated and consumed names. Fall back to the full input for unsupported compositions. |

The ordinary rule remains the default. The optional `sourceProjection` mapping
covers schema-dependent cases. Static Filter and FilterViewport use
`passThrough(reads)` to derive ordinary field demand, lineage and safe pattern
forwarding from the same read set. Verify Collect across reordering and files
before opting it in. A dynamic filter, `inputField` alone or a diagnostic
operator name cannot certify those guarantees. Avoid adding a flag or callback
to every operator. A transform author with unknown reads can omit the mapping.

RegexFold owns the exceptional mapping. Remove its generated key and value names
from both sets. Retain all matching inputs, including DP when only AF is
displayed. An inherited **required** name consumed by a pattern or removed by
`skipRegex` needs full diagnostic alternatives. Keep optional roots optional.
Widen for ambiguous generated names, unsupported incoming patterns or a change
to column names or order whose effects are unknown. Never apply an active-only
rule such as Formula's to justify a fixed read.

For example, consider Filter on `Q` → RegexFold AF/DP → Filter on `dp` → Project
`pos, sample, af`. Read the requirements backwards.

| At the input of | Required literal roots | Also keep            |
| --------------- | ---------------------- | -------------------- |
| Project         | pos, sample, af        | —                    |
| Filter on dp    | pos, sample, af, dp    | —                    |
| RegexFold       | pos                    | Every AF or DP match |
| Filter on Q     | pos, Q                 | Every AF or DP match |

Another static filter adds its own roots using the same rule wherever it occurs.
A reader that cannot resolve pending matches must read the full input. Sending
only the literal roots would lose all measures.

#### Resolve at the reader

Send only cloneable data to the reader. Resolve against each complete, ordered
header or footer once. A missing required root keeps that read wide. Otherwise
keep each present retained root and every match in the original order. Keep the
complete source declaration separate from decoded values. Do not prevalidate
RegexFold patterns here. A filter may remove every row before the transform
runs. Sample order, membership, validation and errors still belong to the
transform.

In the first version **read the values of all matches**. A column's name can
affect membership or order even if its value is overwritten. Skipping those
values needs an ordered active schema that survives aliasing, replacement,
selection and projection. Revisit only if unused matched measures dominate a
measured workload. Do not synthesize missing cells or use raw file names to
reintroduce excluded fields. Keep sparse-layout work separate.

During initial binding any reuse of an inferred URL connection forces a full
read, including a second use by the same view as a Lookup input. Counting
distinct owners is insufficient. Leave the existing keyed Parquet requests
alone. A later independent reader must not inherit a narrowed publication. Let
subsequent full readers share a single load. Do not use JSON serialization of
sets or regular expressions for cache identity. Keep custom reader interfaces
unchanged. Preserve caller-side locations, descriptor collisions, worker parity
and public visibility.

#### Composition checks

- Use two static filters reading `Q` and `pos`, RegexFold over AF and DP, then
  Project sample and AF. Both filter roots and all matches must load while
  `unused` stays out. Move a compatible filter after the fold and apply the same
  test. Inspect decoded columns as well as result rows.
- Rename `first, second` to `B_DP, A_AF` before folding. Read both source roots.
  Expect A then B, with an own undefined AF on B. A missing DP pattern should
  fail only when a row reaches the fold.
- Change a static filter to a dynamic one. Verify a later parameter change can
  still select a previously unused column. Add an earlier inclusive Project and
  verify that it still bounds the read.
- Check simultaneous and late URL readers, same-view side inputs, branch and
  publish, sparse missing cells, optional-to-required upgrades and named-policy
  replay. Use the existing [pipeline cases](#pipeline-checks) and
  [cohort](#patient-cohort-checks) on both execution paths.

### A window source

Keep [`SourceFile`](../../packages/core/src/data/sources/sourcePublication.js)
and the existing worker protocol. Use the shared staging operation for an
accepted reader result. Keep completion separate so URL readers can distinguish
a staging failure from a downstream error. Example for a multi-file reader whose
result includes a row count.

```js
/**
 * @param {WindowResult} result
 * @param {number[]} loadedDomain
 * @param {Handle[]} handles
 */
publishWindow(result, loadedDomain, handles) {
  const metadata =
    this.params.metadataParam === undefined
      ? undefined
      : { rowCount: result.rowCount, fileCount: handles.length };
  this.reset();
  this.complete(this.stageResult(result, { loadedDomain, metadata }));
}
```

The source chooses format-specific counts only for a bound metadata parameter.
Keep the caller's existing reset timing, validation, prefetch and disposal. The
helper stages ordered `{files}` entries or a local `{file, block}`, or accepts a
resident ticket in `block` exactly once. Pass the same accepted domain to
`accept` and `complete` synchronously. An explicit file override is valid for
one block only. A single ticket can represent many files. Never fabricate an
override for those results. Keep
[metadata and submission](../../packages/core/src/data/sources/dataSource.js#L232-L303)
in one transaction. Preserve positional completion APIs. Connected sources can
always supply blocks. Keep materialization at row consumers.

Distinguish pending, canceled, failed, ready with no files and a known zero-row
file. Preserve declared names including attached fields when known. Keep unknown
schema distinct from a known empty set. Unknown requested roots fall back to
full decoding for diagnostics. A zero-column request still needs row counts and
provenance. Descriptor collisions must remain observable.

The source checks freshness **before** accepting a resident result. An adaptive
window can finish after the viewport changes but before the debounce fires.
Compare current coverage and resolution, handle obsolete errors and keep valid
in-flight work reusable. Coverage alone cannot establish the resolution of a
BigWig or FigWig result. Keep the previous accepted table readable according to
the existing readiness rules.

## Deferred decisions

1. **Multi-file sources.** Keep BigWig's combined block, descriptor labels and
   region-major order. The [BigBed reproduction](journal.md#source-contracts)
   shows why distinct measurement layouts need separate file identities.
   Preserve the current order when addressing this case. Keep broader coalescing
   under [#777](https://github.com/genome-spy/genome-spy/issues/777) until
   representative workloads justify a change.
2. **Object identity.** Require scalar values, cell presence and repeated reads
   of one field in one expression to agree. Project aliases and repeated
   grouping of packed objects currently expose differences. Decide whether
   reference equality across aliases or group keys is supported before adding
   evaluation-local memoization. Avoid a global materialization cache or an
   implicit switch to structural equality.
3. **Projection replay.** Both named and encoded readers can already trigger
   [resampling](journal.md#correctness-findings) when a sibling needs an extra
   field. Preserve results on unchanged logical input, including through a
   Project, before expanding active-only pruning. Keep fixed source demand
   distinct from current collectors.

## Cross-PR workflow

Keep this plan and the [journal](journal.md) together on a long-lived
`plans/columnar-consistency` branch in a dedicated worktree. Push the initial
records before the first implementation PR. Keep that branch out of `master` and
preserve its history. Reuse a second worktree for implementation PRs.

This plan owns the current contracts, open decisions and progress. Track each PR
under its [delivery milestone](#delivery-order) with its status, PR link and
remaining work. Append dated entries to the journal for decisions, rejected
alternatives, unexpected findings and benchmark results. Include the baseline,
workload and any uncertainty needed to interpret measurements.

1. **Resume.** Fetch the latest planning branch and `master`. Read both records
   and check the linked PRs for merges or changes since the last update.
   Reconcile any missing outcomes before choosing the next slice.
2. **Implement.** Start a fresh branch from current `master`. If a fix depends
   on another open fix, branch from it and name the dependency in both the plan
   and the PR. Commit the implementation, have a subagent review it and commit
   any fixes. For optimizations, apply the [review test](#optimization-rule)
   before accepting the design. Then simplify, check production SLOC and commit
   the cleanup. Verify the final change and benchmark plausible performance
   risks against the PR base.
3. **Record.** In the planning worktree, reconcile the plan and journal with the
   verified change. Mark the slice ready for review and identify what remains
   open. Commit the records together and push the planning branch.
4. **Link.** In the implementation PR, link both files at the full SHA of that
   planning commit. Verify the links and check that the merge diff excludes the
   temporary records. Add the open PR link to the plan and push that update. If
   review changes the design or results, push a new planning commit and refresh
   the links before merge.
5. **Close the loop.** Once merged, mark the slice complete in the plan, record
   the PR and resulting commit on `master`, and push the update. If a parent was
   squash-merged, replay only the child commits on `master`, retarget the
   dependent PR and rerun checks. Keep the PR's review links pinned to the
   reviewed snapshot. Carry unfinished work forward explicitly.

At project completion, reconcile deferred work, record cumulative SLOC and
performance comparisons, and move durable guidance into the developer guide and
architecture docs through the implementation PRs. Link the final planning
snapshot from the last PR. Retire the temporary files in a subsequent commit on
the planning branch and retain the branch history so review links survive.

## Round 1 progress

| Phase | Change                                | Status                                                                                                                                                                        |
| ----- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Collect file partitions               | [PR #1025](https://github.com/genome-spy/genome-spy/pull/1025) closed without merge                                                                                           |
| 2     | Sparse Bin allocation                 | [PR #1027](https://github.com/genome-spy/genome-spy/pull/1027) merged [`e3f469077`](https://github.com/genome-spy/genome-spy/commit/e3f46907707184374cc5300577faac74a21e65c5) |
| 2     | Cross column types                    | [PR #1028](https://github.com/genome-spy/genome-spy/pull/1028) merged [`d0be7e108`](https://github.com/genome-spy/genome-spy/commit/d0be7e1082f25b70b2aa4f12ffcfe9fc1d3653d6) |
| 2     | FlattenSequence positions             | [PR #1029](https://github.com/genome-spy/genome-spy/pull/1029) merged [`85440343d`](https://github.com/genome-spy/genome-spy/commit/85440343d7f3658ea8569523466d8a97bcb5a89c) |
| 2     | Missing cells in gathers and combines | [PR #1026](https://github.com/genome-spy/genome-spy/pull/1026) merged [`aad8768f4`](https://github.com/genome-spy/genome-spy/commit/aad8768f47ee2221054f406809be982e8c9a1396) |
| 2     | RegexFold facet layouts               | [PR #1030](https://github.com/genome-spy/genome-spy/pull/1030) closed without merge                                                                                           |
| 2     | Inspector storage details             | [PR #1031](https://github.com/genome-spy/genome-spy/pull/1031) merged [`d5a546080`](https://github.com/genome-spy/genome-spy/commit/d5a5460801c9ed77c973cc09ee3c5a1b8fc79417) |

#1027 was rebased onto `master` after #1026 and passed fresh CI. #1025 would
preserve accidental separators and was closed. The
[merged facet fixes](journal.md#facet-merges) resolved the previously known
storage differences. #1029 passed CI and the
[tabular checks](journal.md#tabular-inputs-and-sequence-positions). The sparse
input that prompted the hold on #1029 and the regression fixture in #1030 both
vary the fields within one file. Closed #1030 without merging. The
[Data Input guide](https://github.com/genome-spy/genome-spy/blob/e306f9ae6cfad153fe71a50ed8918263a9e6665a/docs/grammar/data/index.md)
states the per-file requirement.

## Delivery order

Each numbered milestone can ship as small independent PRs. Each new helper ships
with an actual migration and removal of the displaced logic. Use the
[developer guide](../../packages/core/src/data/columnar/README.md) to document
the contract alongside its first supported example.

1. **Field planning and file experiment follow-ups.** Require an explicit
   decision before any user-visible change to file partitioning.

   - **PR 1 · Share the field mapping.**
     [PR #1034](https://github.com/genome-spy/genome-spy/pull/1034) merged in
     [`e10358e57`](https://github.com/genome-spy/genome-spy/commit/e10358e57d0c08c822cb039bd9839732bb3ec02b).
     [Verification](journal.md#shared-field-mapping). The interval-source walk
     shares the graph's field mapping while keeping fixed reads separate from
     collector demand.
   - **PR 2 and PR 3 · Compose requests and prune TSV and CSV.**
     [PR #1035](https://github.com/genome-spy/genome-spy/pull/1035) merged in
     [`f75e602ef`](https://github.com/genome-spy/genome-spy/commit/f75e602efa35e2f9905112c1953b6b6d6f21af65).
     [Verification](journal.md#composable-delimited-reads). The mapping and its
     first reader shipped together. Operator declarations handle filters,
     aliases and pattern discovery. The reader and worker reuse parts of #1033
     without its sequence detector.
   - **PR 4 · Parquet.**
     [PR #1036](https://github.com/genome-spy/genome-spy/pull/1036) merged in
     [`39fc392c0`](https://github.com/genome-spy/genome-spy/commit/39fc392c0906cf4639f80acc383f06f8223c3dd1).
     [Verification](journal.md#per-file-parquet-decode). The
     [Parquet reader](../../packages/core/src/data/formats/parquetColumns.js)
     resolves each footer separately. Inferred requests save decoding. Explicit
     projections can also save transfer. Footer size and nested VCF FORMAT
     parsing remain separate work.
   - **Step 5 · Existing controls reviewed.**
     [Results](journal.md#control-reassessment). Keep the leading Project for
     pre-binding identity and range requests. Retain both public controls.
     Prefer an explicit Project for a closed list of guaranteed outputs. Revisit
     the BAM examples under
     [#940](https://github.com/genome-spy/genome-spy/issues/940). A replacement
     must handle optional fields and preserve public visibility.
   - **Facet-wide calculations.**
     [Merged and verified](journal.md#facet-merges).
     [Window and JoinAggregate](journal.md#window-and-joinaggregate) (#1038)
     share an evaluator. [Self-Lookup](journal.md#facet-wide-self-lookup)
     (#1039) indexes each facet, including unfaceted input.
     [SetIntersection](journal.md#setintersection-across-files) (#1040) combines
     memberships. [Dendrogram](journal.md#dendrogram-across-files) (#1041) lays
     out one tree and preserves child schemas.
     [Coverage](journal.md#coverage-across-files) (#1042) sweeps sorted
     intervals and removes the last file partition helper. Investigate peak
     memory on large Window partitions separately. Keep the broader Coverage API
     under [#768](https://github.com/genome-spy/genome-spy/issues/768).
   - **Block coalescing.** Revisit
     [#777](https://github.com/genome-spy/genome-spy/issues/777) only if
     representative workloads show a cost. Compare interleaved and consecutive
     inputs. Preserve active layouts, compact categories, packed children,
     worker transfer bounds, readout order and source diagnostics. Keep the
     current writer unless a simpler or measurably better alternative works.

2. **Physical operations and storage.** The [merged changes](#round-1-progress)
   cover gathers, sparse Bin, Cross and Inspector. The
   [developer guide](https://github.com/genome-spy/genome-spy/blob/23440be6d6fcdf2d8cf1170d3ef736ba91518e23/packages/core/src/data/columnar/README.md)
   and
   [table types](https://github.com/genome-spy/genome-spy/blob/23440be6d6fcdf2d8cf1170d3ef736ba91518e23/packages/core/src/data/columnar/table.d.ts)
   document the storage contracts.

   - **Shared field readers ·
     [PR #1059](https://github.com/genome-spy/genome-spy/pull/1059) merged.**
     [Regression and timings](journal.md#shared-field-readers). Shared readers
     check inheritance on the requested physical row. Borrowing a column for a
     specific selection still uses that selection’s proof.
   - **Sparse storage and presence.** The
     [closeout review](journal.md#phase-2-recheck) reproduced a
     selection-dependent grouping error on sparse nested keys and excessive axis
     label allocation on synthetic interleaved runs. The generated axis path
     measures text first and already compacts sparse blocks. Existing
     repeated-selection and list padding tests passed. Revisit these cases only
     with a concrete failure or a practical workload.
   - **Generated coordinates.** #1029 keeps the compact base dictionary and uses
     Uint32 positions when the full emitted span fits.
     [Worker, sorting and RegexFold checks](journal.md#tabular-inputs-and-sequence-positions)
     passed for both widths.

3. **Field effects.**
   [PR #1043](https://github.com/genome-spy/genome-spy/pull/1043) added
   [derived field origins](journal.md#derived-field-origins) for Formula,
   RegexExtract, Window (including JoinAggregate) and Linearize.
   [PR #1045](https://github.com/genome-spy/genome-spy/pull/1045) declares
   [closed output schemas](journal.md#closed-reducer-outputs) for
   CategoricalCoverage and SetIntersection. Project already tracks aliases
   correctly. Keep other operators conservative until their inheritance is
   established.

   [PR #1044](https://github.com/genome-spy/genome-spy/pull/1044) adds
   [worker support for six transforms](journal.md#portable-table-transforms)
   through the shared operator factory. All three PRs
   [landed on master](journal.md#replay-after-the-last-unit-detaches).

4. **Replay policy.**
   [PR #1046](https://github.com/genome-spy/genome-spy/pull/1046) merged after
   [passing CI](journal.md#field-planning-verification). It
   [preserves the graph policy](journal.md#stable-field-planning) when readers
   detach. The
   [dataflow architecture](https://github.com/genome-spy/genome-spy/blob/5897b0fdb2e9f56f3cfbe9399343d3c79c38cd46/packages/core/docs/architecture/views-and-dataflow.md#dataflow-graph)
   describes the host and worker choices. Fixed source planning stays unchanged.

   [PR #1047](https://github.com/genome-spy/genome-spy/pull/1047) merged after
   [passing CI](journal.md#expansion-verification). Its
   [expansion declarations](journal.md#expansion-field-origins) support
   projection of inherited columns. Keep explicit copy lists, sparse scores,
   root Flatten and RegexFold conservative.

   [PR #1048](https://github.com/genome-spy/genome-spy/pull/1048) merged with
   [passing CI](journal.md#lookup-and-identifier-verification).
   [Lookup and Identifier](journal.md#lookup-and-identifier-field-declarations)
   now use shared field declarations. Only explicit foreign lookups project
   inherited primary fields. Keep inferred and self-lookups conservative.

5. **Sources.** [All four PRs merged](journal.md#phase-5-merges) after passing
   CI.

   [PR #1049](https://github.com/genome-spy/genome-spy/pull/1049) implements the
   [adaptive window fix](journal.md#adaptive-window-freshness). Obsolete BigWig
   and FigWig reads are canceled before debounce, preserving the previous
   publication and ongoing worker processing.

   [PR #1050](https://github.com/genome-spy/genome-spy/pull/1050) shares
   [local and worker publication](journal.md#shared-reader-publication) and
   updates the lazy reader guide.

   [PR #1051](https://github.com/genome-spy/genome-spy/pull/1051) preserves
   [empty delimited and Arrow schemas](journal.md#empty-file-schemas).

   [PR #1052](https://github.com/genome-spy/genome-spy/pull/1052) covers
   [named and Tabix schemas](journal.md#named-and-tabix-schemas) on top of
   #1051. An empty named row array has unknown fields. Initialization, set,
   clear, refill and reset through the embed API are regression tested. Keep
   custom TSV schemas open.

   [PR #1053](https://github.com/genome-spy/genome-spy/pull/1053) closed
   [#783](https://github.com/genome-spy/genome-spy/issues/783). The shared
   delimited reader preserves headers without a second parse, keeps the columnar
   path and removes Vega Loader.

6. **Measured follow-ups.**

   - **Viewport selections ·
     [PR #1054](https://github.com/genome-spy/genome-spy/pull/1054) merged.**
     [Measurements and review](journal.md#viewport-selections). Placement keeps
     generated work on the host only for filter-only regions over host data with
     no intervening generated step. Each changed export sends physical row
     indices. See [worker execution](../../docs/api/worker-execution.md).
   - **Typed views ·
     [PR #1055](https://github.com/genome-spy/genome-spy/pull/1055) merged.**
     [Measurements and review](journal.md#compact-worker-views) and
     [simplification](journal.md#worker-packing-simplification). The table
     packer records typed views as it prepares outgoing blocks and replaces
     references after all exports are known. Shared and fragmented groups retain
     one backing when copying would cost more. The change adds 72 production JS
     lines. Cached inputs remain reusable.

### Independent audit fixes

- **Inline reader completion ·
  [PR #1061](https://github.com/genome-spy/genome-spy/pull/1061) merged as
  [`6cb006f44`](https://github.com/genome-spy/genome-spy/commit/6cb006f44a154efff6407de3c8bb0626cfe674fb).**
  [The inline loader](journal.md#inline-reader-completion) awaits asynchronous
  rows and publishes immediate results synchronously.
- **Empty Parquet rows ·
  [PR #1062](https://github.com/genome-spy/genome-spy/pull/1062) merged as
  [`220cb9067`](https://github.com/genome-spy/genome-spy/commit/220cb9067e09260ffc94f8231a4148586fd49f27).**
  [The row reader](journal.md#empty-parquet-rows) preserves the footer schema
  through parsing and URL labels.
- **Text and layout outputs ·
  [PR #1063](https://github.com/genome-spy/genome-spy/pull/1063) closed without
  merging.** [The earlier approach](journal.md#text-and-layout-outputs) would
  carry otherwise unnecessary empty blocks through Stack. The collector
  declarations landed in #1065.
- **Retained output columns ·
  [PR #1064](https://github.com/genome-spy/genome-spy/pull/1064) merged as
  [`725813398`](https://github.com/genome-spy/genome-spy/commit/725813398f86cb1dbcb79c3ce8c9c6ace9f9aecd).**
  [Decision and verification](journal.md#retained-output-columns). Check
  populated output blocks and remove backward origin tracking.
- **Text and layout projection ·
  [PR #1065](https://github.com/genome-spy/genome-spy/pull/1065) merged as
  [`831e1966d`](https://github.com/genome-spy/genome-spy/commit/831e1966d7ac7b0d4e9758075c9d4eaeaa2e7669).**
  [Verification](journal.md#text-and-layout-projection). Pass collector demand
  through the four transforms with the shared helper.
- **Scored label overlaps ·
  [PR #1057](https://github.com/genome-spy/genome-spy/pull/1057) closed without
  merging.** [Tests and measurements](journal.md#scored-label-overlaps). Only
  interval labels with `pos2` need an overlap index. Both example specs use
  point positions. We have no report from a deployed track.
- **Tabix TSV names ·
  [PR #1058](https://github.com/genome-spy/genome-spy/pull/1058) merged as
  [`8a2c3f690`](https://github.com/genome-spy/genome-spy/commit/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552).**
  [Parsing and lookup checks](journal.md#tabix-tsv-reference-names). Preserve
  the indexed name independently of lookup prefixes and parse mappings.

Reader pruning depends on the composable field rules in step 1. Steps 3–4 must
preserve their fallbacks. Source freshness and empty schemas can proceed
independently. Keep independent reader and label bugs in the
[journal](journal.md) separate. Benchmark only plausible performance risks.

## Acceptance and integration

The following checks describe the original validation strategy. The
[final review](journal.md#final-review) records which comparisons were repeated
and the limits of the evidence.

Compare against explicit expected logical output as well as the alternate
representation. A pair of equally wrong implementations must fail. Extend nearby
Vitest tests,
[transform parity](../../packages/dataflow-bench/src/transformParity.test.js)
and
[workerFixture](../../packages/core/src/data/columnar/tests/sourceFixtures.js).
Use a few high-value combinations. For storage-sensitive fixtures inspect the
published columns before materializing rows. Assert constructors and byte
lengths alongside the expected values.

### Phase 2 storage checks

- **Movement.** Project a Uint32 coordinate under an alias, filter and sort it.
  Retain the original buffer until a copy is needed. A gather with repeated
  indices and a homogeneous multi-block combine must still yield Uint32.
  Exercise a mixed input and a padded gather separately for exact values and
  presence.
- **[BigWig](../../packages/core/src/data/sources/lazy/bigWigSource.test.js).**
  Check local and worker publications. A high-bit position such as 2³¹ fits
  Uint32. A negative raw start in the same block widens only the start column.
  Keep Uint32 ends and Float32 scores.
- **[Cross](../../packages/core/src/data/columnar/transforms/cross.test.js).**
  Cross two Uint32 rows with 300 Uint32 rows. Each output column holds 600
  values in 2,400 bytes in primary-major order. Replace a Float64 side with an
  equal-valued Uint32 side and verify the narrower result. Repeating the same
  representation should still allow reuse.
- **[Sequence positions](../../packages/core/src/data/columnar/transforms/flattenSequence.test.js).**
  Two bases starting at 4,294,967,294 fit Uint32. Starting one position later
  requires Float64 and must yield 4,294,967,296 for the second base. Cover
  negative and fractional starts. Ignore an overflow on an unselected row.
  Retain the existing tests for independent promotion in
  [Linearize](../../packages/core/src/data/columnar/transforms/linearizeGenomicCoordinate.test.js).
  Check compact and wide outputs after a
  [packed worker reply](../../packages/core/src/data/worker/packTable.test.js).
- **[Inspector](../../packages/inspector/src/components/dataflowPanel.test.js).**
  Show both types when one field spans Uint32 and Float64 blocks. Count each
  distinct typed view once per field across repeated runs. Aliases can share
  storage, so never sum field sizes into a heap estimate. Verify the
  [snapshot](../../packages/core/src/debug/dataflowDebugSnapshot.test.js) works
  with previews disabled and leaves lazy data untouched.

For changes to Cross, compare initial expansion and repeated side updates. For
FlattenSequence, compare compact and wide inputs through Collect, including the
cost of reading starts during sizing. Record timing and output bytes separately.
Check the
[indexed FASTA track](../../examples/docs/grammar/data/lazy/indexed-fasta-sequence-track.json)
for base labels and positions while panning.

### Patient cohort checks

Use 300 patient headers, 300 variants each and the repeating sample counts 1, 2,
2, 3, 7. Filter 10% of rows and fold AF and DP, then project position, sample
and AF. Check 243,000 rows and all 900 sample facets. Include DP-only samples,
explicit nulls, unselected rows, different headers and both zero and 80
unrelated numeric annotations. Compare values, labels and order before timing.
Validate explicit `skipRegex` behavior separately. A fixed Project can replace
it in a closed example but cannot in general express an open-ended regular
expression exclusion. Check existing specs and document a migration before
deprecating it. [#940](https://github.com/genome-spy/genome-spy/issues/940)
already covers reviewing redundant `copyFields` lists. Neither property needs to
be removed to deliver projection.

### Pipeline checks

| Fixture                                                                          | Required observation                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files A = [1, 3], B = [2], sort, remove 2, sort again, row number                | Window result [1, 2] for ordinary, Float64 and Uint32 keys with or without a facet key. Preserve stable ties, explicit grouping and repeated visits.                                                                                                 |
| Two 256-row interleaved files → Bin                                              | 512 logical rows. The sum of the physical lengths of `bin0` and `bin1` across all runs is at most 1,024 on this narrow fixture. Same edge values, explicit sample labels and order. Check block identities separately while callers still need them. |
| Gather → Fold or Flatten                                                         | Compare property presence, nulls, padding, duplicates and nested order across sparse, typed, indexed, dictionary with validity and packed inputs. Preserve deferred decoding.                                                                        |
| Empty Project → Window, RegexExtract or Bin                                      | Defer existence checks until rows appear. Check the actual output and report typos at the authored retain field.                                                                                                                                     |
| Shared expansion → Lookup and late reader                                        | Collision still fails. Optional-to-required upgrade replays. A covered request and unrelated attach leave valid snapshots alone.                                                                                                                     |
| Named fields, FlattenSequence → Formula(`random()` as r) → Project r             | Attach a sibling Project spare at the expansion without updating inputs. The first branch keeps its original snapshot and revision.                                                                                                                  |
| BAM / VCF / Parquet                                                              | Keep the [BAM decoder cases](../../packages/core/src/data/sources/lazy/bamSource.test.js), genotype skipping and [URL sharing tests](../../packages/core/src/data/sources/parquetProjection.test.js). No child-only narrowing.                       |
| Worker and local publication                                                     | Compare values, domains, file relationships and visible fields. Check revision transitions separately at each endpoint. Delay a reply, widen, change a parameter and dispose a sibling without detaching cached buffers.                             |
| [Deferred work](../../packages/core/src/data/columnar/deferredWork.js#L163-L224) | Discard replies for superseded inputs or sides. Allow a successful reply to advance after a parameter-only change. Suppress obsolete errors.                                                                                                         |

For integration, pan and zoom the
[ONT pileup](../../examples/core/lazy-data/na12878-ont-pileup.json), inspect
tooltip tags and shared picking IDs, and repeat a filter update. Check the
[multi-file signal facets](../../examples/docs/grammar/facet/multi-url-bigwig.json)
across chromosome boundaries and a rapid pan. Compare grouped totals and order
in [Epilogos](../../examples/docs/examples/genomic-data/chromhmm-epilogos.json)
and bin edges in the
[histogram](../../examples/docs/grammar/transform/bin/penguin-histogram.json).
Use the affected Canvas, WebGPU and SVG paths where supported. Compare rendered
marks, domains, picking, public reads and selection behavior. Exercise late
attachment through the existing dynamic view tests.

For a hot path, verify equal results before timing. Compare the PR base and
candidate on the same machine and inputs, alternating warmed trials. Track
median and spread, allocation or transferred bytes, and replay separately from
first settlement. Include an ordinary dense control. Use the
[isolated benchmark](../../packages/dataflow-bench/src/isolatedBenchmark.js) for
signals, grouped coverage and nested expansion. Its pinned row checkout is a
reference, not the pre-change columnar baseline. Run the column arm on both
revisions with the same pinned checkout. Add targeted cases only where that
harness misses the risk. Repeat relevant comparisons against the design baseline
at completion. Investigate repeatable regressions before merging.

Review the production SLOC delta per PR and cumulatively. Delete displaced
branches and temporary bridges. Retain extra code only for a demonstrated
correctness, readability or performance benefit. Final review should verify that
an ordinary derived field and a new window reader can follow the examples
without editing the graph, debugger, worker protocol or renderer.
