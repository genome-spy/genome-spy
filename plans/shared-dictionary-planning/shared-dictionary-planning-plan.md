# Consumer preferences in the field planner

Implement [#937](https://github.com/genome-spy/genome-spy/issues/937) from
`193a4cf74` and compare against producer-local selection at `92df9e80e`
([#894](https://github.com/genome-spy/genome-spy/issues/894)). Keep both
branches. The local branch showed that five unused columns can exhaust the
budget ahead of a sample key. Its temporary window patch did not measure shared
planning.
[StarRocks](https://github.com/StarRocks/starrocks/blob/main/fe/fe-core/src/main/java/com/starrocks/sql/optimizer/rule/tree/lowcardinality/DecodeCollector.java#L603-L613)
likewise attributes alias uses to the source.

## 1. Share the reverse traversal (initial weighted policy)

In [Core data](../../packages/core/src/data/), keep scale knowledge in
`columnarViewBinding.js` and replace its per-use primary walks with a sparse
preference map. Let `columnar/graph.js` propagate it alongside width. Route each
alias through its own input. Reuse the written fields in `derivedFields` to stop
replaced names, including window and joinaggregate. Stop at unknown mappings and
side edges. Merge siblings before processing a producer, adding positive uses
and preserving a zero plain preference. Count generated operators once. Keep
dictionary decisions in sources, bin and regexFold.

Do not tie preferences to projection, including wildcard demand or graphs
without expansions. Rebuild only preferences on removal. No cache invalidation
from preferences alone. Preserve worker projection, supplied dictionaries,
budgets, grouping limits and public APIs. Keep propagation removable without
changing width rules. Check aliases, overwrites, compound filters, sample
groups, whole-row reads, reader changes and worker projections. Update the
operator guide and assess the Core release note. No migration.

Tentative commit
`refactor(core): plan dictionary preferences alongside field projection`.

## 2. Compare the implementations

Use the same browser and datasets for both revisions. Include t-SNE TSV, the
original MCCA App and its TSV copy-ratio variant, synthetic 768-sample groups, a
row-number window, an expensive sibling expression and the wide budget case in
both column orders. Check decoded results, facet order and domains first.
Separate planning, encoding, grouping, startup, interaction and retained memory.
Report spread, production line counts and any tradeoffs including equal-weight
ranking. Reuse the benchmark repairs from the local branch. Keep private data
and temporary overrides out of Git. No public docs.

Tentative commit
`chore(core): record the shared and local dictionary comparison`.

## Implementation

`Graph.planFields` walks relations once in reverse attachment order. A
`DictionaryHints` map starts with scale uses. Each operator consumes its output
preferences before contributing its own input reads to the primary relation.
Only sources keep map entries. The final implementation uses boolean hints.
A parameterized expression that scans rows can request plain source values.
Bin and regexFold decide locally how to store generated fields. Section 3
describes the measurements behind those choices.

A mapper returning `undefined` is final. Schema origin is a fallback only for
operators without a mapper. This distinction protects overwritten fields even on
a full-width path. Width-only workers keep their early exit. Detaching a reader
skips collector field callbacks and leaves current publications alone.

The binding test observes source storage through a whole-row sibling before and
after inserting a projected, windowed color reader and a compound filter. It
checks both window and joinaggregate replacements, the separate unused alias,
ordering, domains and republication. A projected flattenSequence test checks
that the graph both encodes the inherited aggregate key and drops an unused
field. The t-SNE baseline retains width planning when preferences are disabled.
The benchmark now times the whole planning call.

## Paired results for the initial weighted policy

The field planner keeps a useful key eligible even if unused columns would
exhaust the scan budget. The cost is additional code and more retained memory on
wide data. Neither approach had a consistent startup or interaction advantage in
the real examples.

On an Apple M5, serve each implementation through Vite with the same
dependencies. Use Chrome 159.0.8154.113 headless WebGL. Each pair opens a fresh
page for each policy. Reverse order each round and discard a warmup pair. The
local server loaded the differing Core modules directly from `92df9e80e`. No
policy switches were added to production.

Eight pairs without phase instrumentation. Startup is median ms (range). The
delta is the median of paired shared minus local times. Memory is the median JS
heap plus backing storage after GC in MB, shared / local.

| Workload                      | Shared        | Local         | Delta | Memory        |
| ----------------------------- | ------------- | ------------- | ----- | ------------- |
| MCCA original                 | 495 (487–522) | 499 (491–505) | −4.2  | 112.0 / 110.8 |
| MCCA copy ratios as TSV       | 513 (493–522) | 507 (496–523) | +0.7  | 112.4 / 110.0 |
| Same TSV with G score visible | 542 (526–546) | 539 (524–549) | +3.5  | 123.9 / 121.5 |
| Wide, sample last             | 189 (187–202) | 202 (197–217) | −10.5 | 86.0 / 80.8   |
| Wide, sample first            | 187 (184–189) | 197 (190–208) | −10.5 | 87.6 / 82.8   |

The original `private/MCCA-visualization/web/specs/spec.json` uses Parquet for
both sample tracks. Both policies received plain sample IDs. For the TSV variant
export the 62,693 copy-ratio rows in file order and parse start, end and log2fc
as numbers. Both encoded the sample key. Group by lineage, sort by cancer type,
filter groups below 20 samples, undo and brush the interval from 10 to 50
million. Display order checksums, track and facet counts, summary counts and
representative values matched. Median interaction times were 32.6–33.3 ms
including two animation frames.

For the synthetic App use 768 interleaved sample IDs repeated 512 times, a
projected alias, a row number and nominal color. Five unused alternating string
fields consume 1,966,080 of the 2,000,000 scan units before the final sample
key. Local selection then leaves it plain. Placing sample first lets both
policies encode it. Shared planning skips the five unused columns in both
orders. It won all eight pairs in each order but left those columns as arrays.
Equal-weight candidates retain insertion order, now determined by reverse
relation traversal for sibling contributions. A tight budget can therefore
select different tied fields than the old per-reader walk.

Five additional instrumented pairs gave these median phase times in ms. Grouping
includes all collect calls. Phase totals need not add up to startup.

| Workload                    | Planning shared / local | Encoding shared / local | Grouping shared / local |
| --------------------------- | ----------------------- | ----------------------- | ----------------------- |
| MCCA original               | 1.3 / 0.1               | 0.1 / 3.9               | 16.2 / 16.5             |
| MCCA copy ratios as TSV     | 1.2 / <0.1              | 2.5 / 7.5               | 16.0 / 15.3             |
| Sample grouping only        | 0.2 / <0.1              | 4.4 / 3.8               | 3.0 / 2.9               |
| Alias and window            | 0.2 / <0.1              | 3.8 / 3.7               | 5.6 / 5.0               |
| Sibling compound filter     | 0.2 / <0.1              | 0 / 3.8                 | 9.5 / 3.3               |
| Wide, sample last           | 0.2 / <0.1              | 3.9 / 10.8              | 2.8 / 9.4               |
| Wide, sample first          | 0.2 / <0.1              | 3.8 / 11.7              | 2.8 / 2.9               |
| Unique row ID before sample | 0.2 / <0.1              | 4.0 / 7.7               | 3.1 / 3.0               |

The compound filter prefers plain input. This slowed grouping, with similar
median parameter replay times (33.1 vs 33.3 ms). Keep the existing veto for this
comparison. It deserves separate evaluation if replay becomes a bottleneck.
Facet keys, counts, nominal domains and selected labels agreed.

For t-SNE use the TSV benchmark with the same Arrow fixture and 1,500,131
points. Five alternating instrumented pairs gave startup 651 (628–667) vs 654
(635–689) ms, planning 0.3 vs 0.1 ms, and encoding 17.2 vs 17.7 ms. Both took 16
ms per brush. The benchmark checked domains and counts for all three brush sizes
and the cleared selection.

The benchmarked implementation added 21 raw lines of production JavaScript in
Core. Removing the binding callbacks afterwards brought the net change to −3
lines from the common base, 138 more than producer-local selection. The binding
no longer walks each scale and operator input back to its producer. Use shared
planning when protecting a hot column from unrelated fields matters. The real
workloads alone provide little performance justification for the additional
code.

The shared implementation measured above was `00ef60126`. All 5,468 Core and
SampleView tests, Core type checking, lint and the release check passed. The
updated t-SNE runner also passed the projection-only baseline, normal and
unique-ID-first controls, including the late reader check. Retire this plan
before merge.

## 3. Test unweighted nominations

Compare against `2b9a40877`. Keep scale and grouping nominations, field
lineage and the existing reverse walk. Try set union in dictionaryHints.js,
publication in nomination order and local decisions for bin and regexFold.
Remove expression metadata and the extra run argument if replay measurements
support that choice. Verify compound filter replay separately from startup,
MCCA, t-SNE and a wide source with a late sample column. Check what happens
when nominated columns themselves exhaust the budget. Retain the source
budget and existing logical values. No public API or migration changes.

### Decision

Use one boolean per nominated source field. Remove scale weights, sorting,
the generated-output metadata and the fifth operator argument. Preserve a
plain preference only for parameterized expressions with an indexed loop
that cannot evaluate once per dictionary entry. Reuse the compiler's existing
set of input roots. A fixed filter no longer prevents a sibling from using
codes. A plain request still wins regardless of sibling order.

The set-only experiment used the same Chrome setup as above. Eight pairs
with 768 samples repeated 512 times showed that codes helped when a compound
filter restored all rows (median synchronous update 17.4 → 10.7 ms) but hurt
when narrowing to one sample (3.1 → 5.5 ms). Switching between two individual
samples repeatedly also cost more. The two-frame wait obscured that difference.

At 1,499,904 rows, five pairs alternating between two sample IDs with
`isValid(datum.sample) && datum.sample === keep` gave 11.2–11.3 ms plain
and 20.2–20.8 ms coded across the two directions. Startup improved from
299 to 263 ms with codes. The final policy favors repeated interaction here.
Five fresh pairs against the weighted planner gave 11.1–11.3 ms for the
final policy and 10.8–11.2 ms for the weighted planner. These are medians
of synchronous parameter updates, excluding presentation.

Unused columns cannot exhaust the scan budget. Nominated columns can.
In a stress case five filtered sibling views nominated five different
two-level color fields ahead of the sample view. The weighted planner
encoded the sample key and four color fields. With unweighted nominations
the five color fields used 1,966,080 units and the key stayed plain.
Median startup over eight pairs was 232 vs 237 ms. The paired median
difference was +6.5 ms (approximate 95% bootstrap interval −0.4 to +10.9).
This is a tradeoff of using nomination order. Revisit ranking if real
workloads routinely exceed the budget with useful columns.

Five final paired runs against `2b9a40877` matched App mark counts before
and after interactions. Median startup in ms (weighted → final) was
470 → 456 for MCCA, 481 → 500 for TSV and 500 → 506 for the G score variant.
Median interactions including two frames were 32.9–33.3 ms. Both wide
column orders encoded all 768 sample labels. These small runs establish
no consistent startup advantage. The t-SNE TSV baseline, count and
unique-ID-first controls passed, including domain, count and late-reader
checks. Core production JavaScript now totals 34 fewer raw lines than
`193a4cf74` and 107 more than producer-local selection.

## 4. Evaluate filter predicates once per dictionary label

Keep this optimization in Core's columnar expression compiler. Reuse its indexed
slots and the existing block evaluator. At each eligible comparison or validity
check, read a boolean mask in the original expression so logical operators still
short-circuit. Other terms, including numeric conditions, continue to run per
row. Only lift predicates that are safe even for unused labels. Preserve the
plain preference for unhandled reads of a field and retain the current
publication budgets. No grammar, worker protocol, or renderer changes.

The prototype on 1,499,904 rows reduced median synchronous SampleView updates
from 11.3 ms plain and 21.3 ms decoding per row to 9.4 ms using masks. Comparing
a single matching code gave 9.2 ms and required a fallback for multiple matches.
Prefer masks. Verify the implementation with selected rows, nulls, duplicate
labels, different physical layouts, parameter replay and short circuits. Repeat
the SampleView and local ONT comparisons and update the operator guide and
release note.

Tentative commit
`perf(core): evaluate filter predicates once per dictionary label`.

### Results

The compiler specializes one loop for the first eligible combination of
dictionary fields. It rebuilds masks per block and parameter update. Different
layouts, validity bitmaps and insufficient repetition use the generic loop. The
implementation matched plain evaluation in 1,296 comparisons, including 13
expected errors, and preserved short-circuit behavior.

Six paired Chrome runs against `64ff57502` used 768 samples and 16 parameter
changes per run with
`isValid(datum.sample) && datum.sample === keep && datum.x >= 0`. Median
synchronous updates fell from 11.3 to 9.5 ms. The prototype took 9.1 ms but
could miss a dictionary field after a numeric condition. Startup fell from 298
to 255 ms. Timings including two animation frames showed no clear change. Each
update returned the expected 1,953 rows.

Eight paired runs of `na12878-ont-pileup.json` used cached BAM ranges and a 200
ms debounce. The worker used masks for six CIGAR expressions. Requests, transfer
sizes, domains and mark counts matched. Median times to draw in ms were 703 →
702 on load, 457 → 449 after panning 25 kb and 205 → 202 after setting minimum
MAPQ to 30. All three paired 95% bootstrap intervals included zero.

### Loose comparisons against parameters

For `datum.sample == keep` and `!=`, check the operand at each binding.
Primitive values use the same mask with the original operator. Objects and
functions require row evaluation to preserve coercion order and side effects.
They may incur decoding when another reader requested dictionary storage.

The compiler matched plain evaluation in 2,640 comparisons, including 110
expected errors. On 1,499,904 rows, median filter time across twelve paired
runs was 1.85 ms plain, 6.40 ms decoding per row and 0.90 ms with masks.
In four paired SampleView runs against `6c5614747`, median synchronous updates
fell from 12.0 to 10.1 ms. Including two animation frames, medians were 63.2
and 66.2 ms respectively. The runs show no improvement in frame latency.

## 5. Group single-block rows directly

Extend Collect's physical row loop to plain single-field keys. Bind a field
reader with date interning when repeated dictionary codes are unavailable.
Keep the first logical key before sorting, including signed zero. Leave tuple
and multi-block grouping, source budgets and dictionary hints unchanged.
Check repeated selections, sort order, missing values, dates and key identity.
Compare plain and encoded grouping, wide SampleView startup and ChromHMM
against `ed48771b9`. Update the Core release note. No API or migration changes.

Tentative commit
`perf(core): group single-block rows directly in Collect`.

### Results

The new path matched `ed48771b9` in 504 comparisons, including 168 matching
errors. Twelve paired Chrome runs on 2,304,000 plain rows reduced median
publication and grouping time from 60.0 to 37.9 ms. With 70,000 unique values
at the end, it fell from 55.8 to 33.0 ms. Selecting only 1,536 rows took
0.1 ms in both versions. The existing dictionary path on 1,499,904 rows took
16.5 and 15.9 ms including publication.

Median wide SampleView startup fell from 670 to 614 ms in six paired runs.
On local ChromHMM data, twelve paired runs matched facet keys and complete
selections. Publication through sorted grouping took 2.1 ms in both versions
at the authored 4 Mb window. At 32 and 64 Mb it fell from 16.9 to 13.7 ms
and from 26.1 to 21.4 ms respectively. The stress windows exceed the lazy
publication budget and use plain sample labels.

## 6. Evaluate dictionary predicates independently

Keep the plain-field preference and existing mask eligibility rules. A numeric
bin, a validity bitmap or an object operand should only affect the reads that
need it. Reuse the indexed expression for both direct mask lookups and a
fallback that chooses per predicate. Bound compilation independently of the
number of input layouts. Check row order, coercion and label reads, then compare
simple and mixed filters against `8c7587961` in Chrome and SampleView.

Tentative commit
`perf(core): evaluate dictionary predicates independently in mixed filters`.

### Results

Checking for a mask inside the row loop slowed simple equality from about 1 to
2.8 ms in the first prototype. Keep direct lookups when all candidates qualify
and lazily compile one fallback for partial masks. Both variants use the same
traversal of the indexed expression. No change to encoding budgets or consumer
preferences.

The compiler matched plain evaluation in 2,640 comparisons, including 110
expected errors. With identical warmups on 1,499,904 rows, 24 paired Chrome
rounds reduced median filter time from 5.15 to 1.25 ms for a sample comparison
followed by a numeric bin condition. Reversing the terms took 4.2 and 2.0 ms.
Loose equality alone took 1.6 and 1.45 ms. Counts and selection hashes matched
for all 18 cases.

Each SampleView run used 768 samples and 16 parameter changes, selecting 1,953
rows per change. In four paired runs, the median synchronous update for
`datum.sample === keep && datum.bin0 >= 0` fell from 14.78 to 9.55 ms. Including
two animation frames it went from 59.0 to 61.3 ms. For the control with
`isValid`, sample equality and a plain numeric condition, ten paired runs gave
9.6 and 9.9 ms synchronously and 58.2 and 62.6 ms with frames. The control's
median per-run mean including frames was 54.7 ms in both versions. The
measurements show a gain in synchronous work for the bin filter, with no
demonstrated improvement in time to display.

## Final comparison with master

Keep consumer preferences in the field planner. The
[producer-local experiment](../dictionary-encoding/dictionary-encoding-plan.md)
removed more code and performed similarly on the original MCCA example. Its
drawback was that unrelated fields could consume the entire scan budget before
the sample key. The shared planner avoids those scans and follows each alias
through transforms that preserve its input. We dropped the separate tracing
pass, weighted ranking and producer callbacks. We kept the scan limits and the
plain preference for parameterized expressions that still need row reads.

The table compares `193a4cf74` (master) with `a85edc0c5` (final implementation)
in Chrome 159, headless WebGL. Use the same App and dependencies, substituting
the changed Core modules from master for the baseline. Discard one warmup pair
and alternate order across four measured pairs with fresh pages. All times are
medians in ms, with master first. For interactions take the median within
each page before taking the median across runs. The last column includes the
synchronous work and a wait for two animation frames.

| SampleView workload | Startup | Synchronous update | Through two frames |
| --- | ---: | ---: | ---: |
| Original MCCA | 458.3 → 455.0 | 1.45 → 1.55 | 33.25 → 33.10 |
| Sample equality with validity and numeric checks | 295.85 → 257.40 | 11.33 → 10.00 | 58.35 → 57.30 |
| Sample equality with numeric bin | 314.45 → 263.75 | 10.63 → 9.28 | 57.08 → 60.48 |

MCCA used the original Parquet tracks and the five actions in section 2.
Both versions kept the sample IDs plain. The two synthetic views used
1,499,904 inline rows with 768 interleaved sample IDs, a point layer and a
filtered sibling. Alternate between two IDs 16 times. Use
`isValid(datum.sample) && datum.sample === keep && datum.x >= 0` or bin
`x` over [0, 2000] in steps of 100 and apply
`datum.sample === keep && datum.bin0 >= 0`. Master kept sample IDs plain.
The branch encoded all 768 labels. Mark counts matched in every workload.
Each synthetic update selected 1,953 rows and final row order matched.

The clearest gain was synthetic startup, faster in every pair. The two-frame
timings do not establish an improvement in display latency. The isolated
results above compare different intermediate versions and cannot be added
together. The planning changes through `64ff57502` removed 34 raw lines of
Core production JavaScript. The complete branch added 214 and removed 202
production lines, excluding blank lines, comments and tests.
