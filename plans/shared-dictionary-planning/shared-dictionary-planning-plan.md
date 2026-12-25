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
Only producers keep entries. A mapper returning `undefined` is final. Schema
origin is a fallback only for operators without a mapper. This distinction
protects overwritten fields even on a full-width path. Width-only workers keep
their early exit. Detaching a reader skips collector field callbacks and leaves
current publications alone.

The binding test observes source storage through a whole-row sibling before and
after inserting a projected, windowed color reader and a compound filter. It
checks both window and joinaggregate replacements, the separate unused alias,
ordering, domains and republication. A projected flattenSequence test checks
that the graph both encodes the inherited aggregate key and drops an unused
field. The t-SNE baseline retains width planning when preferences are disabled.
The benchmark now times the whole planning call.
