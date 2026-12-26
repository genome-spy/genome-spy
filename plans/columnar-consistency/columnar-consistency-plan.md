# Columnar consistency

**Round 1 · in review.** Design baseline
[`9f2450400`](https://github.com/genome-spy/genome-spy/commit/9f245040001716d9dd76abd9693f3c4ad27d71eb).
The [journal](journal.md) records the audit evidence, competing designs and
counterexamples. Implementation PRs target `master` unless one needs another for
correctness. To resume work, start with the
[cross-PR workflow](#cross-pr-workflow).

## Recommendation

Keep the immutable table, pure operator factories and synchronous graph. Make
four decisions easier for authors.

1. **Declare fields once.** Derive schema, lineage and input requirements from
   the same names. The planner decides when it is safe to use the requirements.
2. **Choose how rows change.** A writer that preserves rows, an expansion and a
   sort need different guarantees. Extend the existing helpers for each.
3. **Choose storage only for new values.** Shared helpers preserve inherited
   types. Sources and transforms choose a safe representation for generated
   values using the [same allocation rules](#column-types-and-promotion).
4. **Publish an accepted result once.** A source provides the ordered files or
   reader result, coverage and statistics. Core handles staging and acceptance.

Round 1 covers the Collect → Window discrepancy, sparse allocation in Bin,
missing cells, typed storage, facet layouts and Inspector visibility. Make the
first field migration restore empty-table validation without changing decoding
or replay. Ship each change independently and stop at any compatibility gate
without holding up the others.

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
persistence formats. A diagnosed typo on empty data is a user-visible fix.
Record such fixes separately from mechanical refactors.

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

The [file batch](../../packages/core/src/types/flowBatch.d.ts) identifies one
physical input. A facet is a logical group and can span files. Preserve file
identity by reference within a publication, including repeated runs and Arrow
batches. Structured cloning must preserve the same grouping of references within
the message. URLs and row equality are insufficient identifiers.

| Operation                  | Required behavior                                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Row-preserving write       | Retain facet key, metadata, file and logical order. Share unchanged lanes unless compaction is needed.                                                                                                                         |
| Subsequence                | Keep block association, including a zero-row run separating two files. Keep only applicable ordering facts.                                                                                                                    |
| Sort without grouping      | An identity permutation of logical ordinals preserves existing separators. A genuine reorder forms runs in emitted order, carrying each row's file.                                                                            |
| Expansion                  | Carry the parent's file, facet and inherited values. Create fresh output positions. Consume the old selection and, for root Flatten, the root list.                                                                            |
| File-sensitive computation | Use [`iterateFilePartitions`](../../packages/core/src/data/columnar/blockRows.js) for Window, self-Lookup, Coverage and similar operations. Consecutive runs delimit unfaceted calculations. A keyed facet is one calculation. |
| Reduction or regrouping    | Aggregate can combine files. Collect with grouping creates new facets. MergeFacets owns the new key and sample count. Do not copy a misleading single file or stale facet metadata into a combined result.                     |

For the first sort fix, limit the extra identity check to the path that could
lose empty separators. Compare logical ordinals, since physical indices can
repeat. Do not impose identity semantics on Sample or grouping. Scope RegexFold
layout discovery to the facet and file for each run of the operator. Preserve
the current block fallback when no file exists, first visible row rule, and
missing measures within a file. Compare with
[`createFieldGatherer`](../../packages/core/src/data/columnar/transforms/expandBlock.js)
before sharing code. Its missing-file rule differs.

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

This illustrative factory doubles an arbitrary numeric input. It uses Float64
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
          out[row] = 2 * read(row);
        }
        return out;
      });
    },
  };
}
```

Keep [`mapBlockField`](../../packages/core/src/data/columnar/mapBlockField.js)
for one physical-row output. Use `perOccurrence: true` for occurrence-dependent
results. Keep
[`mapFacetColumns`](../../packages/core/src/data/columnar/facetColumns.js) for
logical vectors. For multiple outputs, first fix existing uses of
[`compactSparseBlock` and `prepareRowOutputs`](../../packages/core/src/data/columnar/block.js).
Introduce a common multi-output writer only if migrating actual callers such as
RegexExtract and Formula removes more bookkeeping than the helper adds. It must
choose physical or per-occurrence preparation explicitly, supply the prepared
block to the computation, and certify only fully written slots. Keep Bin's
extent pass, Stack's reorder, and packed expansion loops specialized.

### Field declarations and two lifetimes

Evolve
[`derivedFields`](../../packages/core/src/data/columnar/derivedFields.js),
`closedSchema` and `expansionFields` in place. Start with the existing flat
operator shape. Authors should declare an effect once, without writing separate
origin, debug and hint callbacks. A nested `operator.fields` object would touch
every consumer without itself removing an independent decision.

| Declaration                                                    | What follows from it                                                                                                                                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unchanged fields with known reads                              | Inherit origins and aliases. Add all read roots to finite demand. A shape-only declaration gives no permission to prune.                                                                         |
| Unconditional additions or replacements on an inherited schema | Declare outputs for validation and inspection. Stop unchanged-value hints at replacements. Subtract written roots, then add all reads, including overwritten inputs.                             |
| Closed outputs                                                 | Classify all other roots as absent, even with no rows. When reads are known, they can bound a wildcard. Project maps unchanged top-level aliases for hints.                                      |
| Dynamic or partial schema                                      | Expose only established facts. Explicit copy lists, sparse scores, root Flatten, inferred Lookup and RegexFold need their own rules. A guaranteed addition alone says nothing about other roots. |

Read sets contain literal roots from located paths or compiler analysis. An
empty set means no reads. Unknown reads require the entire input. Keep
`fieldOrigin` separate from `inputField` internally. Project's alias is an
output for validation and can still point to a source for encoding. Preserve
last-alias behavior and escaped names. Replacement, absence and unknown lineage
stop hints. Plain replay preferences win. Hints never require a field, change
visibility or invalidate cached results.

**Two decisions govern pruning.**

1. **Fixed source request.** Start with all fields at the output of the
   source-owning view. Use only a mapping proven safe for future readers. Keep
   the
   [early Project analysis](../../packages/core/src/data/columnarViewBinding.js#L98-L116)
   before URL sharing. Reuse root parsing without moving validation away from
   the authored spec. For the later unshared interval-source walk, retain the
   branch and publish guards. An unknown step resets upstream demand to all.
   Continue walking because an earlier closed Project can still bound it. Named
   and shared inputs must never narrow in response to a temporary reader.
2. **Replayable intermediate result.** Seed the graph with actual collectors and
   reserved exports. Preserve the current distinction between reserved outputs
   and opt-in active-reader replay. Separate whether an expansion can omit
   inherited columns **here** from how it maps requests to its **parent**.

Make the caller choose replay explicitly. On the host, opt in when a unit view
collector has `publicFieldPolicy === "encoded"`. Refresh only preferences on
removal. In a
[worker region](../../packages/core/src/data/worker/region.js#L125-L132), opt in
only when at least one terminal request has an encoded projection. Otherwise
reserve all possible exports, even dormant ones. Direct graph users default to
conservative planning. An unrelated collector callback should have no say in
this choice.

Keep one implementation of each mapping. For new code,
`derivedFields(writes, reads)` should expose known names, origins and
unchanged-root lineage on the operator. Default its input mapping to active
collectors using the existing `collectorProjection`. An explicit option such as
`{ fixed: true }` can expose the same mapping to reserved and fixed walks for
proven cases below. Migrate existing callers atomically if changing the helper's
default. Remove duplicate fallbacks in
[debugging](../../packages/core/src/debug/dataflowDebugSnapshot.js) and
[hints](../../packages/core/src/data/columnar/dictionaryHints.js). Retire the
nested override only if a simpler representation preserves this table.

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

These are migration constraints, not a runtime registry. Keep Project exclusion,
explicit copy lists and dynamic filters conservative. Require evidence before
enabling pruning through more operators. Preserve the full-width path for
unmapped sides, value outputs and worker boundaries. Never pass a source walk
only the required half of an active rule.

For example, after Flatten, foreign Lookup reads `id`, writes `price` and a
reader asks for `price`. Upstream demand requires `id` and retains `id` and
`price` so a collision still fails. A sibling that reads `price` directly from
Flatten upgrades it to required. Widen and invalidate the cached expansion even
if the retained set is identical. Union siblings, let wildcard dominate, reuse
covered requests and never shrink on detach. Retain alternatives for missing or
sparse required fields. Restore the original declaration and location on worker
errors.

### A window source

Keep [`SourceFile`](../../packages/core/src/data/sources/sourcePublication.js)
and the existing worker protocol. Add one protected operation for an accepted
reader result, first used by Tabix and the single-axis adapter. Example for a
multi-file reader whose result includes a row count.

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
  this.publishResult(result, { loadedDomain, metadata });
}
```

The source chooses format-specific counts only for a bound metadata parameter.
Keep the caller's existing reset timing, validation, prefetch and disposal. The
helper stages ordered `{files}` entries or a local `{block}`, or accepts a
resident ticket in `block` exactly once. Pass the same accepted domain to
`accept` and `complete` synchronously. An explicit file override is valid for
one block only. A single ticket can represent many files. Never fabricate an
override for those results. Keep
[metadata and submission](../../packages/core/src/data/sources/dataSource.js#L232-L303)
in one transaction, preserve positional completion APIs and use the existing row
fallback. No new tile abstraction.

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

## Decisions requiring review

1. **Multi-file BigBed and BigWig.** Recommend one file token per descriptor
   occurrence, reused across regions in the same result. Preserve region-major,
   descriptor-minor order and the single-file path. Do not introduce boundaries
   for empty region chunks merely because a read was split. A known zero-row
   file still needs schema representation. Decide the empty-file placement and
   compatibility of partition-sensitive Window, Coverage and self-Lookup before
   shipping. Measure
   [fragmentation](https://github.com/genome-spy/genome-spy/issues/777) first.
   Keep this PR independent of the publication helper.
2. **Object identity.** Require scalar values, cell presence and repeated reads
   of one field in one expression to agree. Project aliases and repeated
   grouping of packed objects currently expose differences. Decide whether
   reference equality across aliases or group keys is supported before adding
   evaluation-local memoization. Avoid a global materialization cache or an
   implicit switch to structural equality.
3. **Additional replay.** Keep current named-policy replay boundaries. Expanding
   active-only pruning to named readers requires a separate decision about
   volatile expressions, sampling, ID allocation and late attachment. An
   unchanged input can otherwise yield new observable values.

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
   any fixes. Then simplify, check production SLOC and commit the cleanup.
   Verify the final change and benchmark plausible performance risks against the
   PR base.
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

| Phase | Change                                | Status                                                              |
| ----- | ------------------------------------- | ------------------------------------------------------------------- |
| 1     | Collect file partitions               | [PR #1025](https://github.com/genome-spy/genome-spy/pull/1025) open |
| 2     | Sparse Bin allocation                 | [PR #1027](https://github.com/genome-spy/genome-spy/pull/1027) open |
| 2     | Cross column types                    | [PR #1028](https://github.com/genome-spy/genome-spy/pull/1028) open |
| 2     | FlattenSequence positions             | [PR #1029](https://github.com/genome-spy/genome-spy/pull/1029) open |
| 2     | Missing cells in gathers and combines | [PR #1026](https://github.com/genome-spy/genome-spy/pull/1026) open |
| 2     | RegexFold facet layouts               | [PR #1030](https://github.com/genome-spy/genome-spy/pull/1030) open |
| 2     | Inspector storage details             | [PR #1031](https://github.com/genome-spy/genome-spy/pull/1031) open |

Bin #1027 depends on the missing-cell fix in #1026. After #1026 lands, rebase
Bin onto `master` and retarget it for CI. Land Collect #1025 before
FlattenSequence #1029 so changing the sort path preserves file partitions. The
remaining changes can land independently.

## Delivery order

Each numbered milestone can ship as small independent PRs. Each new helper ships
with an actual migration and removal of the displaced logic. Use the
[developer guide](../../packages/core/src/data/columnar/README.md) to document
the contract alongside its first supported example.

1. **Safety net and partition parity.** Extend the
   [existing fixtures](../../packages/core/src/data/columnar/tests/fixtures.js)
   with the smallest paired representation case for Collect → Filter → Collect →
   Window. Fix sort-only identity handling. Verify the partition oracle below
   plus actual reordering, grouped facets and duplicates. Document empty runs.
   `fix(core): preserve file boundaries across unchanged sorts`
2. **Physical operations and storage.** Document the contracts in the helper
   guide and [table types](../../packages/core/src/data/columnar/table.d.ts).
   Deliver the following as separate changes.

   - **Sparse storage and presence.** Preserve missing cells when gathering
     typed or dictionary columns before compacting sparse Bin inputs. Check
     per-facet RegexFold layouts separately. Follow up on repeated selections,
     sparse label writers, packed list padding and selection-sensitive binding
     in separate slices. Check dense controls.
     `perf(core): bound bin storage on sparse file runs`
   - **Inherited types.** Preserve homogeneous typed foreign fields in
     [Cross](../../packages/core/src/data/columnar/transforms/cross.js). Check
     both expansion and reuse after side replacements. Keep the existing mixed
     and ordinary array paths where they preserve values.
     `perf(core): preserve typed columns on both sides of cross`
   - **Generated coordinates.** Apply the range policy to FlattenSequence.
     Verify base positions through worker packing and downstream sorting. Keep
     the existing compact base dictionary.
     `perf(core): store sequence positions in uint32 when they fit`
   - **Inspector.** Extend the
     [Core debug snapshot](../../packages/core/src/debug/dataflowDebugSnapshot.js)
     and
     [Dataflow panel](../../packages/inspector/src/components/dataflowPanel.js)
     to show each loaded field's observed storage types and typed view bytes.
     Describe mixed blocks explicitly. Label unmeasured storage as unknown.
     Inspect host-visible publications only, with no row scans, forced decoding,
     new worker messages or tracking in the execution path.
     `feat(inspector): show column storage in the dataflow panel`

3. **Field effects.** Migrate Formula, RegexExtract and Window, then Project,
   CategoricalCoverage and SetIntersection. Exercise empty retain, Inspector
   fields, overwritten roots and alias hints. Keep other operators conservative
   until their inheritance is established. Update operator types and guide.
   `fix(core): retain known field origins through derived columns`
4. **Planning.** Separate fixed and active callers with the scope table above.
   Migrate expansions, explicit Lookup and the worker Identifier wrapper. Verify
   late widening, decoder calls, publication barriers, dormant exports and
   parameter replay. Update the
   [dataflow architecture](../../packages/core/docs/architecture/views-and-dataflow.md).
   `refactor(core): make field planning lifetimes explicit`
5. **Sources.** Guard stale adaptive results independently. Share local and
   resident completion, then carry known schemas through empty delimited, Arrow,
   named binary and Tabix reads. Verify file identity, cancellation, and
   retained diagnostics in both execution modes. Test with and without a
   metadata parameter. Observers should see counts for the accepted window only,
   including after a resolution change during debounce. Preserve each reader's
   typed columns through publication and check the BigWig case below. Update
   [lazy source guidance](../../packages/core/src/data/sources/lazy/README.md).
   `refactor(core): publish accepted reader results through one adapter`
6. **Measured follow-ups.** After the compatibility decisions, evaluate BBI file
   separation, selection-only FilterViewport replies and proportional copying of
   small typed views in distinct PRs. Measure the complete reply across shared
   exports and verify reuse after a parameter update. Keep eligibility in one
   place, exclude resident inputs from index-only replies and preserve generated
   steps. Update [worker documentation](../../docs/api/worker-execution.md).
   `perf(core): return viewport selections over host tables`

Steps 1–2 and 3–4 are independent until integration. Source freshness and empty
schemas can proceed alongside them. Land sparse allocation fixes before
increasing file fragmentation. Keep independent reader and label bugs in the
[journal](journal.md) separate. Benchmark only plausible performance risks.

## Acceptance and integration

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

Benchmark Cross on initial expansion and repeated side updates. For
FlattenSequence, compare compact and wide inputs through Collect, including the
cost of reading starts during sizing. Record timing and output bytes separately.
Check the
[indexed FASTA track](../../examples/docs/grammar/data/lazy/indexed-fasta-sequence-track.json)
for base labels and positions while panning.

### Pipeline checks

| Fixture                                                                          | Required observation                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Files A = [1, 3], B = [2], sort, remove 2, sort again, row number                | [1, 1] for ordinary, Float64 and Uint32 keys. [1, 2] inside one keyed facet. Preserve stable ties and repeated physical visits.                                                                                                |
| Two 256-row interleaved files → Bin                                              | 512 logical rows. The sum of the physical lengths of `bin0` and `bin1` across all runs is at most 1,024 on this narrow fixture. Same edge values, file associations and order.                                                 |
| Gather → Fold or Flatten                                                         | Compare property presence, nulls, padding, duplicates and nested order across sparse, typed, indexed, dictionary with validity and packed inputs. Preserve deferred decoding.                                                  |
| Empty Project → Window, RegexExtract or Bin                                      | Reject the same typo at the authored retain field. Accept generated and inherited roots. Defer unknown schemas.                                                                                                                |
| Shared expansion → Lookup and late reader                                        | Collision still fails. Optional-to-required upgrade replays. A covered request and unrelated attach leave valid snapshots alone.                                                                                               |
| Named fields, FlattenSequence → Formula(`random()` as r) → Project r             | Attach a sibling Project spare at the expansion without updating inputs. The first branch keeps its original snapshot and revision.                                                                                            |
| BAM / VCF / Parquet                                                              | Keep the [BAM decoder cases](../../packages/core/src/data/sources/lazy/bamSource.test.js), genotype skipping and [URL sharing tests](../../packages/core/src/data/sources/parquetProjection.test.js). No child-only narrowing. |
| Worker and local publication                                                     | Compare values, domains, file relationships and visible fields. Check revision transitions separately at each endpoint. Delay a reply, widen, change a parameter and dispose a sibling without detaching cached buffers.       |
| [Deferred work](../../packages/core/src/data/columnar/deferredWork.js#L163-L224) | Discard replies for superseded inputs or sides. Allow a successful reply to advance after a parameter-only change. Suppress obsolete errors.                                                                                   |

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
