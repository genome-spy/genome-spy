# Does Core need dictionary hints?

> Historical comparison from the producer-local experiment at `92df9e80e`.
> Private fixture details are omitted. The decision below applies to that
> experiment. The [shared planning comparison](../shared-dictionary-planning/shared-dictionary-planning-plan.md)
> records the follow-up and the final policy for #937.

[Dictionary policy #894](https://github.com/genome-spy/genome-spy/issues/894)
and [shared planning #937](https://github.com/genome-spy/genome-spy/issues/937)
ask whether downstream use justifies tracing fields upstream. Try removing that
dependency first. Only build a shared planner if the comparison identifies a
workload where consumer information matters. Ship one policy.

## What changed since the report

At `193a4cf74`, [#938](https://github.com/genome-spy/genome-spy/pull/938)
already nominates generated sample groups and the first aggregate key when it is
a direct field. The
[binding suite](../../packages/core/src/data/columnarViewBinding.test.js) covers
768 samples with grouping as the sole hint, filtering, sorting and code reuse.
Keep that coverage. The reported aggregate speedups compare encoding against
plain strings. They cannot distinguish two policies that both encode the same
key.

The window case remains visible in the code. Paths below are relative to
[Core data](../../packages/core/src/data/).

- `columnarViewBinding.js` walks primary paths per use. An inferred categorical
  domain contributes two uses, an explicit or inert one contributes one, and
  `dictionaryKey` contributes one. A zero from an indexed expression wins over
  all siblings. This protects a fast path. Expressions can still read codes.
- `columnar/transforms/project.js` maps a direct alias to its source, although
  its projection rule requests every listed input. `window.js` copies inherited
  columns and overwrites its outputs. Its collector projection describes reads
  but supplies neither origin hook used by the hint walk. A row number between
  the alias and color therefore loses the hint.
- `sources/sourcePublication.js` ranks positive candidates inside each eligible
  publication. In `columnar/dictionaryColumn.js`, failed attempts also spend the
  shared scan budget. A cheap unused column can crowd out a valuable late one.
  `regexFold` and `bin` already compact locally unless vetoed.
- `columnar/graph.js` plans width in reverse attachment order. It can skip
  graphs without expansions and widen cached projections on attachment. Disposal
  currently refreshes preferences alone. Width and preference have different
  lifetimes even when they follow the same edge.

[Arrow CSV](https://arrow.apache.org/docs/python/generated/pyarrow.csv.ConvertOptions.html)
illustrates local selection.
[StarRocks](https://github.com/StarRocks/starrocks/blob/main/fe/fe-core/src/main/java/com/starrocks/sql/optimizer/rule/tree/lowcardinality/DecodeCollector.java#L603-L613)
counts uses through renames. The
[DataFusion prototype](https://github.com/apache/datafusion/issues/24117#issuecomment-5672865424)
requests existing Parquet dictionaries. Core often pays to construct them, so
measure the complete publication and its subsequent use.

## 1. Compare policies on the current execution paths

Use temporary variants of the same revision. Keep production free of switches.
Preserve reader dictionaries, worker packing, operator fast paths, source
opt-in, root exclusions, text limits, minimum 128 rows, eight rows per label,
65,536 labels and the 2,000,000 or 262,144 row budgets in every variant.

| Variant       | Eligible source strings                                                                                              | Fold and bin                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Current       | Weighted nominations and vetoes                                                                                      | Existing vetoes                     |
| Local         | Try plain full-length string candidates in block key order using the existing encoder and one budget per publication | Existing local rules without vetoes |
| Plain control | Skip automatic source encoding                                                                                       | Same as local                       |

Include null-leading columns accepted by the encoder. Skip supplied dictionaries
and structured storage. Remove hint discovery from both experimental variants.
If a compound expression regresses, repeat with only its producer's veto
restored to distinguish source ranking from transform costs.

- Use the TSV mode of `packages/core/scripts/runTsneDictionaryBenchmark.mjs` for
  load and repeated brushing. Its `tsvDictionaryBenchmarkProbe.mjs` replaces a
  literal refresh call and the runner asserts exact nominations. Adapt both
  together. Verify actual encoded and rejected columns independently of
  nominations. Use the same current aggregate kernel throughout. The default
  `preserved` arm attempts to rewrite `const dictionaryCount =`, removed by
  #938. Retire that stale override and arm in both formats, preserving the Arrow
  decoding controls. For the TSV experiment select the three policies
  explicitly, keeping the query identical. With the local server running, supply
  `--tsv`, `--arms`, `--output` and `--arrow`. The available fixtures under
  `private/website-examples/tSNE/` are `tsne-dictionary.arrow` and the default
  `tsne.json` spec. Elsewhere supply x, y and sample columns with a compatible
  layered point `--spec`. Keep private inputs out of Git.
- Use `runChromHmmDictionaryBenchmark.mjs` as a downstream control. It
  constructs dictionary blocks and calls operators directly, bypassing binding
  policy.
- Use `private/MCCA-visualization/web/specs/spec.json` as the real App
  SampleView workload. Group by
  lineage, sort within groups, filter and restore the cohort, then brush a fixed
  genomic interval. Check sample order, alignment of tracks including samples
  without mutations, and copy-ratio summaries after each step. Run unchanged
  first. Both tracks use Parquet, which bypasses automatic string encoding in
  `sources/urlSource.js`. This measures planning and interaction costs but
  cannot establish the value of encoding sample IDs.
- For a paired MCCA experiment, temporarily serve only the copy-ratio track as
  TSV. Preserve row and field order, keep sample and chrom as strings, and parse
  start, end and log2fc as numbers. Check decoded data against Parquet and
  confirm the sample column reaches the encoder in the local variant. Compare
  policies within TSV to hold parsing costs constant. Keep the original spec
  unchanged and all derived data private.
- Keep a synthetic SampleView with 768 interleaved IDs and 512 rows each.
  Compare sample-only grouping, an alias followed by row numbering and nominal
  color, and a shared source with a sibling compound filter. Keep sample IDs
  repeated. Add a unique row ID to measure failed attempts. Separately put five
  unused repetitive strings before the sample key, then put sample first. At
  393,216 rows those five scans leave 33,920 units, too few for sample. Assert
  that all five reach publication without pruning by a leading project. Include
  a small plain dataset and a parameter replay so startup gains cannot hide
  interaction costs.

Check for a false tie. With the sample field late in a wide block, current hints
can stop at window while local selection spends its budget before reaching
sample. Repeat that case with only a temporary `traceDictionaryInput` on window
returning the input name for inherited fields and nothing for prepared outputs.
Ensure no sibling independently nominates the key. Compare against the same data
without the window and verify which column was encoded. Keep this diagnostic
within the original budget.

Record revision, browser, renderer, fixtures and machine. Alternate variants
after warmup over repeated paired runs. Report medians and spread for startup,
interaction and retained memory, plus planning, encoding and grouping times and
attempted fields. Compare whole planning time including projection with the same
projection-only baseline. Validate decoded values, domains, facet membership and
row order before comparing timings.

Prefer local on a tie. Require a reproducible end-to-end benefit beyond paired
run variation on a representative workload to retain consumer knowledge. A
synthetic budget failure alone warrants checking real field order and frequency.
If measurements conflict, document the affected workload and repeat it before
selecting a policy. If plain wins consistently, consider dropping automatic
source encoding while retaining supplied dictionaries. Record the evidence here
before committing to the second milestone.

Tentative commit for reusable benchmark changes only
`chore(core): compare dictionary policies on shared source workloads`. Keep
experiment-only overrides out of the shipped code. No public docs or migration
are needed.

## 2. Adopt the smallest policy supported by the evidence

### Preferred outcome if local selection suffices

Keep selection in `toSourceUpdate` and each producing operator. Delete hint
collection, producer callbacks through `columnarOperators.js`, and hint-only
operator metadata including the compiler's `indexedFields` if unused. Keep
kernel-local keys, field diagnostics, source projection and worker placement.
Remove generated origin bookkeeping only where no other caller needs it. Update
benchmark probes and replace tests of nominations and vetoes with logical
equivalence and producer eligibility checks. Preserve the assertion that
inserting a view leaves an existing publication untouched.

Tentative commit
`refactor(core): choose dictionary encoding at column producers`.

### Conditional outcome if consumer information earns its cost

If the window mapping alone closes the measured gap, keep that small operator
change with the existing traversal unless sharing demonstrably simplifies
planning. Tentative commit
`perf(core): preserve dictionary preferences through window transforms`.

For a broader gap, compare the shared pass below against all three variants and
the targeted mapping. Require equivalent or better performance than the best
hint variant and a clear reduction in duplicated planning logic. Otherwise keep
the simpler existing walk and document the tradeoff.

1. Keep scale resolution and direct field eligibility in the binding. Pass
   relation-keyed contributions to the graph after encoder initialization.
   Collect operator input uses directly from graph nodes, including generated
   collect, aggregate, filters and formulas. Do not count them again per view.
2. In the existing reverse pass keep a sparse field-to-weight map separate from
   required and retained sets. Sum positive uses and let zero dominate. Merge
   aliases and siblings before visiting the producer. Keep equal-weight ordering
   deterministic and check budget ties against current behavior. Process hints
   even for full rows, absent width demand and no expansions. Preserve the
   projection-only shortcut for worker callers without hints.
3. Resolve output preferences before adding the operator's own input uses. Stop
   at sources and declared dictionary outputs. Reuse project's direct alias
   mapping and proven input identity. Give window an explicit mapping that
   excludes every written name using its prepared outputs. Stop on unknowns,
   nested mappings and replacements. Never infer lineage from a read set or
   forward primary preferences into side tables. Preserve current primary
   tracing where proven across worker placement without sending hints over the
   worker protocol.
4. Return fresh producer maps to the binding for publication and existing
   transform callbacks. On disposal run only preference propagation over
   remaining readers. Never narrow projections, invalidate caches or schedule a
   replay for a hint change. Recompute on next attachment. Remove the old origin
   walk, merge helper and hint-only dependence on transform origins. Deleting
   preference propagation must leave width planning intact.

Tentative commit
`refactor(core): propagate dictionary preferences during field planning`.

## Acceptance for the selected policy

- Extend the binding suite with the 256-row alternating alias case with and
  without a row-number window. Include an unrelated projected field and a window
  overwriting the alias. Include inherited and overwritten fields in
  `joinaggregate`, which delegates to `createWindow`. Check storage where the
  selected policy promises a decision. For either hint policy verify only the
  correct source gets the preference, including with a whole-row reader and no
  expansion.
- Exercise sibling color and compound filter in both attachment orders. Remove
  and reattach a reader, check buffer identity before republication, then verify
  the selected policy on fresh data. Cover a generated fold key and bin bounds
  with expressions. Preserve logical nulls, file provenance, selections,
  diagnostics and column availability across mixed blocks.
- Run the binding, `expansionProjection`, `dictionaryColumn` and affected
  transform suites. For graph changes include `columnar/graph` and
  `worker/tableRunner` tests and a projected expansion with a retained tooltip
  field. In the
  [ONT pileup](../../examples/core/lazy-data/na12878-ont-pileup.json) exercise
  soft clips and verify that unused sequence columns stay pruned as required by
  [#815](https://github.com/genome-spy/genome-spy/issues/815). Run Core type
  checks and lint. Repeat the winning benchmark against the original baseline
  without timing instrumentation. Repeat the MCCA interactions on the original
  spec. Use the public [samples example](../../examples/app/samples.json) for a
  portable smoke test of grouping and sorting.
- Report net production lines across binding, graph, compiler and operators.
  Update the columnar operator guide for the surviving contract. No grammar,
  public API, renderer or migration changes. Assess any measurable user-facing
  speedup for a Core changeset. Retire this plan before merge.

## Milestone 1 decision

Choose local selection. Discard shared planning and the window-specific patch.
Keep the existing eligibility and work limits. Timing differences between
policies on real data were small relative to variation. The wide synthetic case
below is a known cost of choosing by field order.

Measured on Apple M5, Chrome 159.0.8154.113, headless WebGL, at `565234029` with
benchmark repairs and temporary browser overrides. Four measured rounds after
warmup, reversing order between rounds. Startup in ms, median (range).

| Workload                         | Current       | Local         | Plain         |
| -------------------------------- | ------------- | ------------- | ------------- |
| t-SNE TSV, 1,500,131 rows        | 638 (628–657) | 653 (611–686) | 660 (651–666) |
| MCCA original                    | 484 (479–495) | 491 (484–498) | 473 (469–478) |
| MCCA copy ratios as TSV          | 495 (482–593) | 509 (499–523) | 496 (479–505) |
| Synthetic sample groups          | 146 (142–151) | 144 (140–147) | 145 (145–147) |
| Synthetic shared compound filter | 157 (156–159) | 159 (156–159) | 154 (154–165) |

- t-SNE grouping during brushing took a median 0.4 ms with either dictionary
  policy and 5.75 ms plain. Whole brush times were 15.9, 15.9 and 16.3 ms. Both
  policies spent about 18 ms encoding. Local also tried the unique ID, rejected
  immediately by the remaining budget. Two separate post-GC runs measured about
  197 MB with dictionaries versus 203 MB plain.
- MCCA membership, order checksums and track counts agreed through grouping,
  sorting, filtering, undo and interval selection. Interaction
  medians were 33 ms across variants (two animation frames). On the TSV variant,
  planning fell from 1.45 to 0.05 ms, encoding rose from 2.45 to 7.25 ms
  including gene annotations, grouping went from 16.3 to 15.3 ms, and retained
  heap plus backing storage fell from 112 to 110 MB. The ChromHMM control passed
  on 51,359 rows in Node 26.8.1.
- The window lost the hint as expected. Median grouping took 12.55 ms current,
  5.1 ms local and 5.6 ms with just the window mapping. With five distractors
  first, local missed sample and spent 10.3 ms encoding other columns. Startup
  was 198 ms versus 188 ms for both current and mapped. Moving sample first
  restored dictionary grouping. Neither real workload exhausted the budget
  before its sample key. A unique ID added about 3 ms of scanning in the
  synthetic run. Shared filter replay took 33 ms under all policies. The 64-row
  control stayed plain.

## Milestone 2 outcome

Implemented producer-local selection. Core production code changed by +31 and
−172 lines across 13 files. The binding retains generated grouping details for
inspection. The graph lost hint metadata only. Projection behavior, worker
placement and worker packing are unchanged, so the conditional worker planner
and live ONT checks were dropped. The operator guide and Core patch note
describe the surviving behavior.

- Core and SampleView passed 5,464 tests including worker and projection
  coverage. The updated binding suite also passed after adding both overwrite
  cases and late reader reattachment. Core type checking, lint and the release
  check passed.
- The repaired benchmarks passed the Arrow controls, ChromHMM control and the
  final TSV plain, automatic and unique-ID-first scenarios. The late reader
  reused the same columns without another fetch.
- With timing hooks removed, three measured runs after warmup on the original
  MCCA spec gave median startup 506 ms before and 508 ms after. Median retained
  heap plus backing storage fell from 112.3 to 110.8 MB. With the copy-ratio TSV
  substitution the corresponding figures were 578 and 542 ms, 112.7 and 110.0
  MB. The startup ranges overlapped. Separate runs with the G score summary
  visible matched track counts, order checksums, summary counts and
  representative values through grouping by lineage, sorting by cancer type,
  filtering, undo and brushing. The public samples example sorted from ABC to
  CBA and formed three groups.
