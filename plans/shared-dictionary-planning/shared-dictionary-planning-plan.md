# Consumer preferences in the field planner

Implement [#937](https://github.com/genome-spy/genome-spy/issues/937) from
`193a4cf74` and compare against producer-local selection at `92df9e80e`
([#894](https://github.com/genome-spy/genome-spy/issues/894)). Keep both
branches. The local branch showed that five unused columns can exhaust the
budget ahead of a sample key. Its temporary window patch did not measure shared
planning.
[StarRocks](https://github.com/StarRocks/starrocks/blob/main/fe/fe-core/src/main/java/com/starrocks/sql/optimizer/rule/tree/lowcardinality/DecodeCollector.java#L603-L613)
likewise attributes alias uses to the source.

## 1. Share the reverse traversal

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
Only sources keep map entries. For bin and regexFold the graph passes a single
plain-output preference to each run. Replanning clears it when the last reader
that needs plain values detaches.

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

## Paired results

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
