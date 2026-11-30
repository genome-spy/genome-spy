# Columnar restart journal

## 2026-11-26

### Milestone 1 baseline

The isolated graph landed in `dd9c18559`. The Node fixture produced facet totals
of `18, 10`, then `12, 10` after a cutoff change, then `18, 15` after a gain
change. The graph tests distinguished a failed child from a failed shared
prefix. They also covered source withdrawal, derived-side replacement, and
branch disposal. Twelve focused tests and both workspace type checks passed.

The worktree initially lacked the local workspace links and Core's pinned nested
`vega-util` package. Node found the ancestor installation, which used another
`vega-util` version at its root. Restoring the pinned dependency for this
checkout made the compiler fixture and its type check use the intended version.
The engine's production type check stays independent of Core's source tree.

### Produced outputs

The first milestone 2 fixture builds a fork over annotations. One path publishes
a named table for Lookup. The other sorts annotations and publishes ordered
labels as a value consumed by a Formula. Both consumers see newly accepted
outputs in the same settlement. An annotation score change refreshes Lookup
while the equal label array keeps its publication revision. An invalid label
fails the value producer. Formula can still use the last accepted label array,
even when its own input is replaced in that pass.

The fork is visible in the graph as two transforms attached to the same
relation. Value outputs needed their own publication state because the producer
can fail while the prior value remains usable. This distinction also gives the
host a place to observe a failed producer with no row collector. The settlement
fixture now reads the changed collector and value maps separately.

Collect sorts logical row positions and carries file identity into the new
order. It shares the underlying column buffers. Interleaved files can produce
many short runs, which is a useful case for the later paired measurements.

App's `sampleCount` follows from group membership, including members with no
rows in the input. The merge can carry it with the facet and let App bind the
existing expression name from the facet. This avoids restoring a passive
parameter by mutating the host for each batch. The test belongs with the App
regrouping port.

### Nested columns

The nested fixture passed with both ordinary arrays and packed lists of structs.
It checks selected parent order, a shorter parallel list, child index output,
and readback of the original snapshot. A packed GFF3-shaped fixture reaches a
shared child through two different parents after root and named Flatten. Nested
field readers can borrow aligned struct children. Materializing a record stays
an explicit read or a whole-record expression operation.

### Isolated transform inventory

The Node suites exercise the remaining transform families through the same
engine and check representative results against the pinned row executor. The
regroup case uses two groups of different sizes and includes a member with no
intervals. The denominator follows the merged facet when the group memberships
change. Layout operators consume scoped geometry and text metrics through
explicit bindings. They produce target placement for the host to display.

A differential run caught a missing quality field on a later alignment record.
Core's cached cloner took its output shape from the first record in the file, so
the later output had an own `qual: undefined` field. The columnar alignment
stages now retain that file shape. A separate axis-label fixture initially
expected one of two overlapping endpoint labels to disappear. The row policy
retains endpoints. The fixture now exercises the actual priority rule by
checking that a generated label yields to an overlapping explicit label.

The first layout type check pulled Core renderer classes into the engine via
scale type imports. Structural layout geometry types narrowed the binding
without importing the renderer at runtime or type-checking it from the engine.

### Paired benchmark baseline

The row source matches `d9c18e8fa`. The candidate is the isolated inventory in
this branch. The run used an Apple M5 on arm64 macOS, Node `v26.8.1`, seed
`20261126`, three warmups, and eleven alternating trials. Output equality was
checked outside the timers. Regrouping on the row arm uses the pinned App merge
algorithm before Core's row transform chain. The inputs are synthetic.

| Workload                  | Phase                     | Row median (min–max) ms | Column median (min–max) ms |
| ------------------------- | ------------------------- | ----------------------: | -------------------------: |
| 18,000 signals, 32 groups | Prepared execution        |     1.183 (1.084–1.724) |        1.649 (1.558–2.193) |
| Signals                   | Threshold and gain replay |     0.908 (0.693–1.072) |        1.565 (1.204–1.692) |
| 18 samples × 180 segments | Prepared grouped coverage |     2.309 (2.109–5.220) |        4.179 (3.207–8.014) |
| Grouped coverage          | Regroup                   |     2.626 (1.854–5.982) |       3.622 (3.172–11.527) |
| Grouped coverage          | Window-sized replacement  |    2.568 (1.305–49.433) |       3.733 (2.028–12.506) |
| 1,400 nested parents      | Prepared expansion        |     0.260 (0.240–5.602) |        0.307 (0.254–0.785) |
| Nested expansion          | Replacement               |     0.227 (0.213–1.096) |        0.259 (0.249–0.601) |

Median row packing into columns took 0.635 ms for signals, 0.150 ms for the
sample segments, and 0.063 ms for nested parents. Packing is excluded from the
prepared execution timings. The grouped coverage workload had the largest
execution gap. A whole-run CPU profile sampled the block-row iteration and field
readers most heavily in engine code, with categorical sweep work also visible.
Interleaved sample runs and per-row reader cost are candidates for a focused
follow-up profile. These measurements establish an isolated baseline. The
performance gate is the later end-to-end cutover test.

The work stops before the Core probe. Core and App callers still use the row
executor, and asynchronous subgraphs remain a design follow-up.

### Isolated performance pass

Scaled the seeded workloads eightfold before tuning to expose allocation and
replay costs. The wide coverage case uses 144 samples × 180 segments, and the
wide signal case uses 144,000 rows. Both retain the previous seed and row
revision. The table compares 21 alternating measurements after three warmups on
the same Apple M5 with Node `v26.8.1`. All ordered parity checks passed. Columns
start from prepared input, and the wider run times row packing separately. The
before column engine is from `37ef78af8`.

| Wide workload and phase                  | Columns before, ms | Columns after, ms | Paired rows after, ms |
| ---------------------------------------- | -----------------: | ----------------: | --------------------: |
| Grouped coverage, prepared execution     |              26.47 |              7.96 |                  7.08 |
| Grouped coverage, regroup                |              26.43 |              7.09 |                  6.18 |
| Grouped coverage, window replacement     |              22.95 |              6.34 |                  6.05 |
| Grouped coverage, prepared Float64 input |              27.41 |              8.19 |                  7.81 |
| Signals, prepared execution              |              12.19 |              6.78 |                  8.46 |
| Signals, parameter replay                |              11.47 |              6.62 |                  6.47 |
| Nested expansion, prepared execution     |               1.72 |              1.82 |                  1.66 |

The wide grouped execution range for columns tightened from 21.72–127.44 ms to
6.55–10.76 ms. The first profile put most engine samples in the field-reader
cache called by categorical coverage. A merged group interleaved thousands of
short runs whose selections differed while their source columns were shared.
Caching readers by column set and binding before each run cut the median to
10.87 ms. Iterating merge cursors and sharing the output index storage brought
it to 9.37 ms. After both changes, the grouped column-only profile had about 7%
of samples in garbage collection, down from about 45% in the first profile.
These profiles include a parity check and reporting outside the timed loops.

The signal profile put Aggregate and field presence checks ahead of expression
evaluation. Primitive keys now use ordinary maps until a group needs object-key
interning. Scalar readers avoid structural dispatch, and a shared immutable
column can reuse its full presence check. The signal improvement applies to that
combination. The small nested case remained close to the row control. Preparing
numeric input lanes as Float64 alone did not close the original coverage gap.

The PoC's generic ChromHMM pipeline regrouped 66 profiles in 67.86 ms against
131.04 ms for rows. The specialized pipeline took 15.08 ms. Its roughly 10×
regroup result was the larger specialized case, with packed states and reused
work from prior stages. The restart's synthetic benchmark measures a different
physical pipeline, so the PoC numbers serve as leads for experiments. Compare
checked ordered runs against general Stack grouping, including late inversions.
Try the dense categorical sweep with codes supplied by the producer and verify
category deletion and reinsertion order. Consider compiled expression loops on a
workload where evaluation dominates. Compare prepared execution, replay,
packing, and retained memory at equivalent boundaries.
[PoC experiments](poc-reference.md)

### Scope of the next performance pass

Carry forward the PoC evidence on field binding, indexed reads, immutable
storage reuse, and phase attribution. The Stack and category-code proposals
above are deferred with other specialized paths. Before further tuning, add
focused parity cases for the contracts that the current composed tests exercise
only narrowly. Review the results in isolation before the Core probe.
[Revised performance scope](columnar-restart-plan.md#optimize-the-standard-columnar-path-before-core-integration)

### Shared columnar performance pass

Added paired Window cases for peer expansion and `ignorePeers`, and a
categorical coverage case that carries the sweep across files and resets at
chromosome and facet boundaries. The Formula replacement case now checks a
selected present `undefined`, a missing field after lifting the selection, and
readback of a snapshot from the previous input. All 42 isolated tests passed.

The wide signals and nested-expansion CPU profiles both put required-field
validation among the busiest operations. Formula, Filter and Project now resolve
presence storage before scanning the rows, and Project uses the same check for
direct nested fields. Named Flatten reuses its input arrays and lengths across
parents and builds child indices only when requested. Scalar gathering uses its
already-resolved storage type. These changes use the existing block layouts,
graph, and revision rules.

The timings use the same Apple M5, Node `v26.8.1`, seed `20261126`, and pinned
row revision `d9c18e8fa`. The baseline loaded the previous versions of the four
changed runtime modules from `fc8e73d31` at their ordinary paths. Each wide
number is the median of three process medians with 21 paired trials each and
three warmups per process. Default numbers use five processes with 41 paired
trials each. Baseline and candidate process order alternated, and each benchmark
checked ordered output parity with the row engine. The typed input case supplies
existing Float64 lanes for eligible fields, including parent IDs in the nested
fixture.

| Workload and phase               | Columns before, ms | Columns after, ms | Paired rows after, ms |
| -------------------------------- | -----------------: | ----------------: | --------------------: |
| Default nested expansion         |              0.235 |             0.177 |                 0.219 |
| Wide nested expansion            |              1.723 |             1.376 |                 1.598 |
| Wide nested expansion, typed     |              2.434 |             1.680 |                 1.589 |
| Wide signal execution            |              6.822 |             6.575 |                 8.798 |
| Wide signal parameter replay     |              6.548 |             6.313 |                 6.677 |
| Default grouped coverage         |              2.163 |             2.116 |                 2.162 |
| Wide grouped coverage            |              8.095 |             7.742 |                 7.286 |
| Wide grouped coverage, regroup   |              7.472 |             7.386 |                 6.579 |
| Wide coverage window replacement |              6.380 |             6.486 |                 5.062 |

An initial end-of-run heap profile mainly showed retained objects and startup
allocations. A separate inspector sampling run included objects collected during
the benchmark. It attributed about 828 MB of cumulative sampled allocation to
Flatten and its direct allocation calls before the change and 274 MB after,
across 81 measured loads, 81 measured replacements, warmups, and output
verification. These are cumulative allocation estimates. The paired timing runs
used neither profiler.

The first default grouped-coverage run suggested a regression. Alternating five
processes per arm gave overlapping process medians and did not reproduce it.
Wide grouped coverage remains slower than the row control, particularly on
window replacement. The profile still points to the heap merge, field binding
across fragmented input runs, and interval sweeping. The standalone case
measures prepared in-memory submission through settled snapshots. The Core probe
will need to measure real input block shapes, ingress, and the consumers of
those snapshots.

### Shared reader binding and packed-column presence

The 103,680-interval profile spent time in repeated binding across short merge
runs and own-property checks on complete scalar columns. Both interval sweeps
now bind their readers together once per immutable column set. Weighted Coverage
also iterates the selected positions directly. Row packing counts own cells as
it writes them and records complete columns in the existing presence cache.
Later readers reuse that evidence across replays. The paired tests cover
weighted Coverage after a Collect reorders multiple files. The Formula
replacement test checks both interior and trailing holes alongside an explicitly
present `undefined`.

The baseline is `f71140c01` with the same pinned row engine, fixtures, and seed
as the previous pass. On Apple M5 and Node `v26.8.1`, the table uses the median
of three process medians with 31 paired measurements each after warmups. The
largest grouped workload has 576 samples with 180 intervals each.

| Workload and phase                   | Columns before, ms | Columns after, ms | Paired rows after, ms |
| ------------------------------------ | -----------------: | ----------------: | --------------------: |
| 25,920 intervals, prepared coverage  |              7.868 |             6.892 |                 7.366 |
| 103,680 intervals, prepared coverage |             25.995 |            22.051 |                22.659 |
| 103,680 intervals, regroup           |             25.120 |            21.649 |                21.805 |
| 144,000 rows, prepared signals       |              6.592 |             5.999 |                 8.488 |
| 25,920 intervals, Float64 input      |              7.880 |             7.396 |                 7.241 |

Packing 103,680 intervals cost 4.950 → 5.476 ms. Letting ordinary arrays grow
with the input cost more ingress time in the exploratory run, so the packer kept
its preallocated arrays. In a separate control that packed immediately before
submission, the combined columnar operation took 31.503 → 28.196 ms against
22.901 ms on the prepared-row control. That control also split an unstable
combined replacement median by target window. Widening took 25.971 → 22.604 ms
against 22.571 ms for rows. Narrowing took 13.659 → 11.895 ms against 11.585 ms
for rows. Both targets ran 31 times per arm in each process, alternating between
them after warmup.

All paired runs checked ordered output equality. A retained-memory sample after
GC held the same 16,286 output rows and 1.52 MB of array buffers in each
process. Whole-process heap usage was 51.07 MB before and 51.28 MB after. The
latest CPU profile shifted time away from binding and presence checks. Heap
operations in the merge, the interval sweep, and allocation still account for
most of the grouped workload. The prepared gains carry through to fresh
submissions, with row packing still a material cost for object-array input.

### Bounded merge output batches

The 66-profile, 16 Mb PoC input was available locally. The restart benchmark
used its decoded intervals and tissue and stage groups through the ordinary
merge, categorical coverage, frequency formula, and Stack. It used the pinned
row engine with the same graph semantics. This measures the restart's frequency
chain on real input. The PoC's published scoring results used a larger chain.

The old merge published 171,276 blocks for 192,818 input intervals. Same-file
rows with compatible complete field layouts now share batches of up to 4,096
rows. Single-source runs still share their columns. Sparse and packed layouts
retain their source representation. A parity case checks equal-start order, file
metadata, sparse fields, and packed children across the new boundary.

On Apple M5 and Node `v26.8.1`, the final 21-trial paired control measured
prepared execution at 80.81 → 70.11 ms and regrouping at 85.08 → 74.89 ms. The
merge phase fell from 12.62 to 8.50 ms, and coverage from 32.54 to 27.89 ms.
Output parity held, and only 52 merge blocks were published. The row prepared
control in the candidate run took 91.69 ms. The earlier preallocated batch trial
also improved both synthetic variants, including the output-heavy case. The
final builder grows each gathered lane with the actual batch so a short run at a
file boundary uses proportionate capacity.

In separate runs, prepared-phase CPU samples in GC fell from 12.1% to 6.9%.
Cumulative sampled allocation attributed to merge over the benchmark phases fell
from about 2,026 MB to 792 MB. The array-growth version spends more on gathered
lanes than the optimistic preallocated trial. Its design still removes most of
the short-lived block and typed-array view allocations while preserving the
existing block contract.

### Coverage sweep experiments

Measured two independent candidates on top of the batched merge. A distinct
endpoint heap stored pending categories in parallel arrays and reused their
slots. A second candidate used callbacks bound once per facet for the active
counts and pending changes, removing the Map entry tuples from the traversal.
Both preserved ordered parity on the two synthetic fixtures and the real
66-profile ChromHMM case.

On ChromHMM, the categorical sweep medians were 30.43 ms for the ordinary sweep,
40.53 ms for the grouped endpoint heap, and 35.51 ms for the callback traversal.
The grouped heap also regressed on the output-heavy synthetic fixture. The
callbacks reduced cumulative sampled sweep allocation from 4,350 MB to 2,745 MB
in separate, equally sized runs. CPU time sampled in GC was about 146 ms with
the ordinary sweep and 145 ms with callbacks over the prepared trials. The
grouped heap sampled about 4,652 MB of sweep allocation and 158 ms in GC. Fewer
heap entries alone did not offset the bucket maintenance. The callback trial
reduced allocation without reducing GC or wall time on this workload. The
production sweep retains its existing heap and Map iteration.

## 2026-11-27

### Stack grouping and row references

A logical-ordinal rewrite retained the ordered output but did not improve
ChromHMM Stack time. The retained changes are smaller. Tuple refinement reuses a
group when the next key is equal throughout. Stack keeps the original row
references while ordering the output and resolves the output columns per run.
Neither change requires ordered input. A control with 100,000 distinct
single-field keys exposed a regression in the first grouping prototype. The
final code uses the original Map grouping for the first key and applies deferred
allocation during later refinement.

On the same prepared inputs, four implementations ran in rotating order across
35 measured repetitions per arm after warmup. Two process medians are shown for
each workload. All arms matched the ordered row output.

| Stack only             | Baseline, ms | Reuse row references, ms | Refine on split, ms | Combined, ms |
| ---------------------- | -----------: | -----------------------: | ------------------: | -----------: |
| 274,365 ChromHMM rows  | 27.63, 27.66 |             27.54, 27.68 |        23.13, 23.96 | 23.08, 23.34 |
| 197,706 synthetic rows | 19.91, 19.69 |             19.19, 18.74 |        16.42, 16.53 | 15.91, 15.77 |

The final full ChromHMM pair measured prepared execution at 68.12 → 66.63 ms
against 94.72 ms for rows. Regrouping took 73.19 → 66.90 ms. Stack itself took
28.51 → 25.31 ms on prepared execution. The same-size allocation samples
attributed about 5,409 → 3,281 MB of cumulative allocation to Stack across the
benchmark phases. Prepared-phase CPU sampling attributed 146 → 138 ms to GC
across the separately profiled runs.

The paired Collect fixture now checks first encounter order across complete
tuples. A Stack case checks distinct endpoints for repeated selected positions,
sorting ties, negative values, and file provenance. Core and App integration
remain a separate milestone.

### Per-row validation and coordinate storage

Timed CategoricalCoverage on the same merged blocks in each arm. Separate
operator instances retained the ordinary sweep, conditionally elided only the
category check, elided the category and coordinate value checks, or also elided
the interval and start-order checks. All arms preserved the skip for null
categories, chromosome transitions, and ordered output. Each arm ran 37 times
after nine warmups in rotating order in each of three processes on Apple M5 and
Node `v26.8.1`. The table uses process medians.

| Input                                                                   | Checked, ms | Category check elided, ms | Scalar and finite checks elided, ms | Per-row guards elided, ms |
| ----------------------------------------------------------------------- | ----------: | ------------------------: | ----------------------------------: | ------------------------: |
| Synthetic numeric categories, 103,680 intervals                         |       6.716 |                     6.689 |                               6.692 |                     6.609 |
| 66-profile ChromHMM string categories and chromosome, 192,818 intervals |      25.550 |                    25.623 |                              25.611 |                    25.340 |

The category and coordinate value checks had no repeatable timing effect on
these fixtures. The widest elision saved about 0.11 and 0.21 ms at the median,
with mixed results across processes. A separate preflight loop that read and
checked the scalar fields took 0.44 ms on the synthetic fixture and 1.09 ms on
ChromHMM. Revalidating before every sweep would introduce a second traversal.

In another paired control, the same already merged coordinates were stored in
prevalidated Uint32 arrays. Ordinary arrays with checks took 6.65 and 25.72 ms.
Uint32 arrays with the value checks elided took 6.61 and 25.65 ms. These timings
exclude conversion and include the existing sweep, queue, and output writing.
Ordered equality held in both controls.

The current immutable-column cache records field presence. A source or operator
contract could also publish field kind and nullability, with value evidence such
as finite coordinates where the producer can establish it. This evidence can
travel with unchanged column buffers and should be joined conservatively when a
merge gathers multiple buffers. Interval order and start-before-end need
separate guarantees. Unschematized records and expressions with mixed outputs
still need a place in the model. The value of typing the boundary extends beyond
eliding these particular guards.

### Dictionary codes and categorical grouping

Traced `addCount` on Node `v26.8.1` with V8 `14.6.202.34-node.28`. TurboFan
inlined the helper and specialized the addition to a checked integer operation.
Both string and integer Map keys still used `FindOrderedHashMapEntry` and the
Map mutation builtins. An untimed instrumented ChromHMM sweep counted 653,988
lookups, 583,786 sets, and 70,202 deletions across the active counts and pending
changes.

Paired scratch controls used the same already merged inputs and the same
endpoint queue. The dense counters use integer codes as slots and retain
insertion, deletion, and reinsertion order for both active and pending
categories. Every arm matched the ordinary sweep after resolving labels. Each
arm ran 37 measured repetitions after nine warmups in rotating order. The table
shows medians across three process medians on Apple M5.

| Sweep output and counting representation  | ChromHMM, 192,818 intervals, 15 categories | Synthetic, 103,680 intervals, 3 categories |
| ----------------------------------------- | -----------------------------------------: | -----------------------------------------: |
| String keys in Map, string output         |                                   25.97 ms |                                    6.59 ms |
| Pre-encoded keys in Map, coded output     |                                   23.84 ms |                                    6.65 ms |
| Pre-encoded keys and dense counts, codes  |                                   15.97 ms |                                    3.71 ms |
| Pre-encoded keys and dense counts, labels |                                   17.59 ms |                                    4.49 ms |
| Fresh encoding and dense counts, labels   |                                   20.37 ms |                                    5.65 ms |

A separate encoding-only run took 2.35 ms on ChromHMM. In 25 isolated ChromHMM
sweeps with label output, cumulative sampled JavaScript allocation fell from
2,441 MB for string keys in Maps to 1,005 MB for dense counts. These controls
time the sweep, with encoding included in the last arm. Merge, later operators,
and rendering are outside the timer.

The larger gain comes from direct indexing and ordered traversal without Map
entries. Codes supplied by a producer can also remove the encoding pass. The
experiment uses small dictionaries. Independently encoded blocks need compatible
vocabularies or a remap before grouping across them, and larger vocabularies
need a measurement that accounts for count storage.

### Ordering guarantees before Core

The coverage sweep certifies ascending numeric starts in linear coordinates and
contiguity of complete span keys. Filter preserves facts for a subsequence and
Formula drops facts about keys it writes. Each guarantee belongs to the
immutable facet and each consumer checks the publication it receives.

The stage controls captured the facets after Formula in the grouped coverage
fixture. Both arms read the same blocks and columns. For the control, shallow
copies of the facets omit the guarantees. Collect sorted ascending by `start`.
Stack grouped by `["start", "end"]` and used the existing score. Results matched
in logical row order and per-row file provenance before timing. Stack output
also matched the pinned row reference.

Each of two processes ran 37 measured calls per arm after nine warmups,
alternating order, on Apple M5 with Node `v26.8.1` and V8 `14.6.202.34-node.28`.
The synthetic fixture uses seed `20261126`, `--scale 32`, and starts at
`150 * i + floor(random() * 132)` for 103,680 intervals. The ChromHMM `66x16`
fixture uses 192,818 intervals. The timings are ranges of process medians.
Allocation sampling ran separately on 15 warm calls per arm, including objects
collected during sampling. The reported sampled bytes are averaged per call.

#### Collect sort elision

| Fixture and prepared row count | Uncertified (ms) | Certified (ms) | Sampled JS allocation per run (MB) |
| ------------------------------ | ---------------: | -------------: | ---------------------------------: |
| Synthetic wide, 197,706        |      7.546–7.760 |          0.001 |                 23.72 → no samples |
| ChromHMM, 274,365              |    11.295–11.424 |    0.002–0.003 |                 32.54 → no samples |

The certified arm reused the existing facets and avoided constructing row
references and a selection. Tests cover descending order, regrouping, chromosome
resets, filtering, key rewrites, and an uncertified replacement.

A separate graph ended with Collect after Formula. With 21 repetitions per
revision, prepared execution moved from 32.45 to 24.01 ms on wide synthetic and
from 50.19 to 40.32 ms on ChromHMM. Both graphs matched ordered output from the
pinned row coverage and Formula stages. The parent columnar revision was
`7a625356f`.

#### Stack contiguous groups

| Fixture and prepared row count | Uncertified (ms) | Certified (ms) | Sampled JS allocation per run (MB) |
| ------------------------------ | ---------------: | -------------: | ---------------------------------: |
| Synthetic wide, 197,706        |    15.456–17.165 |  14.335–15.104 |                      50.05 → 43.72 |
| ChromHMM, 274,365              |    23.305–23.763 |  21.139–21.545 |                      77.88 → 69.67 |

The contiguous path skips hash partitioning and the initial array of all row
references. It still allocates the row references and an array per group.
Sampled allocation fell by 11–13%. The offset and within-group sort use the same
code for both inputs. Tests cover a group crossing files, repeated selected
rows, sorted members, and regrouping after a key write.

The default synthetic spacing at `--scale 32` produces 16,286 rows. One process
measured 0.639 ms for the redundant Collect sort and less than 0.001 ms with the
guarantee. Stack moved from 1.208 to 1.137 ms on that input.

The ordinary merged coverage, Formula, and Stack graph passed ordered
comparisons on initial execution, regrouping, and source replacement. The table
uses the median of three process medians per revision, 21 repetitions per
process, alternating revision order. The columnar parent was `7a625356f` and the
paired row engine used Core at `d9c18e8fa`.

| Fixture        | Phase              | Previous columnar (ms) | Prototype (ms) | Paired row (ms) |
| -------------- | ------------------ | ---------------------: | -------------: | --------------: |
| Synthetic wide | Prepared execution |                  41.01 |          42.17 |           52.08 |
| Synthetic wide | Regroup replay     |                  39.30 |          39.94 |           47.51 |
| Synthetic wide | Window replacement |                  38.66 |          38.26 |           40.43 |
| ChromHMM       | Prepared execution |                  64.46 |          62.63 |           92.80 |
| ChromHMM       | Regroup replay     |                  70.68 |          66.38 |           93.13 |
| ChromHMM       | Window replacement |                   7.84 |           6.33 |            5.09 |

The Stack gain carried through to ChromHMM. Prepared execution in the wide
synthetic graph took about 3% longer, with faster Stack timings in isolation.
Window replacement still favors the row engine on ChromHMM. A neighboring
`--scale 8 --input typed` pass with 21 repetitions showed similar prepared times
for grouped coverage (6.06 → 6.05 ms) and nested expansion (1.61 → 1.63 ms).
Signals moved from 7.95 to 7.11 ms in prepared execution and 6.88 to 7.02 ms in
replay.

#### V8 investigation

Separate wide-synthetic runs used `--trace-opt --trace-deopt --trace-file-names`
and timed each operator inside the graph. In those runs, Stack's prepared median
moved from 16.72 to 15.32 ms. `contiguousGroups` reached TurboFan. V8 logged two
wrong-map exits at generator resume and reoptimized after each.
`--print-bytecode-filter=contiguousGroups` mapped both exit offsets to
`_GeneratorGetResumeMode`. The trace confirms optimized execution of the group
loop and leaves the uninstrumented synthetic regression unexplained.

### Stack CPU and allocation breakdown

The follow-up profiles isolate Stack on the same facets after Formula. The wide
synthetic input contains 197,706 rows in 67,375 groups, with three rows in 95%
of groups. ChromHMM contains 274,365 rows in 115,254 groups, with at most three
rows in 91% of groups. Each of the 3 synthetic and 12 ChromHMM facets starts
with one block and no selection. The comparison uses `3dd46aa20` on Apple M5
with Node `v26.8.1` and V8 `14.6.202.34-node.28`.

The unmodified operator was CPU-sampled at 250 µs over 90 warm runs per arm.
Allocation sampling ran separately for 30 calls with an 8 KiB interval and
included collected objects. The table combines samples under the group
partitioner, contiguous iterator, or block row iterator, including their key
readers. Allocation estimates count sampled JavaScript allocations over a call.
Typed-array backing storage is outside that accounting.

| Default Stack, without an internal sort                  |   Wide synthetic |         ChromHMM |
| -------------------------------------------------------- | ---------------: | ---------------: |
| CPU sample time in grouping and row iteration, certified |              53% |              48% |
| CPU sample time in output selection, certified           |               2% |               5% |
| Sampled allocation per call, hash grouping → contiguous  | 49.01 → 42.98 MB | 77.94 → 69.03 MB |
| Sampled allocation under the contiguous group iterator   |         21.26 MB |         34.52 MB |
| Sampled allocation under the block row iterator          |         15.85 MB |         21.99 MB |

The two iterators account for 82–86% of sampled allocation in the certified arm.
That is about 300 bytes per emitted group and 80 bytes per logical row,
including iterator results and backing arrays in the attribution. About 12–13%
of CPU sample time fell in the field readers that check cell presence. The
per-column-set reader cache lookup accounted for another 10–12%, across grouping
and offset calculation.

As a separate timing check, materializing the groups up front lets the profiler
time whole facets with no per-row timer. On ChromHMM the certified arm spent
15.20 ms assembling groups, 5.89 ms computing and writing offsets, and 0.85 ms
constructing the output selection. Corresponding synthetic times were 11.13,
3.83, and 0.71 ms. This probe changes group lifetimes and its phase medians
describe approximate cost, separately from ordinary Stack timing.

#### Passing span boundaries through the graph

A scratch control wrote the exclusive logical end of each emitted span group
while categorical coverage was already emitting its rows. Formula forwarded the
resulting Uint32 offsets. Stack still built each small row group and used the
existing offset calculation. It could locate group ends without reading,
normalizing, and comparing every key tuple. The index uses about 0.27 MB on wide
synthetic and 0.46 MB on ChromHMM. A different tuple, key write, or change in
logical row positions would require dropping or updating those offsets.

A separate arm marked columns dense where the producer knew all cells were
present. CategoricalCoverage did this for its output arrays and Formula did it
for a fully written unselected block. Stack kept discovering group boundaries.
This uses the existing immutable-column presence guarantee.

The arms ran in rotating order in one process per fixture, with 47 measured
calls after 12 warmups per arm and phase. The normal graph boundary includes
merge, coverage, creation and propagation of any metadata, Formula, Stack, and
the settled collector. All arms matched the pinned row outputs on the initial
submission and regroup. The two controls used the existing contiguous path as
their baseline.

| Fixture        | Phase              | Current contiguity (ms) | Producer emits boundaries (ms) | Producers mark columns dense (ms) |
| -------------- | ------------------ | ----------------------: | -----------------------------: | --------------------------------: |
| Synthetic wide | Prepared execution |                   40.54 |                          33.33 |                             35.96 |
| Synthetic wide | Regroup            |                   39.56 |                          33.38 |                             35.47 |
| ChromHMM       | Prepared execution |                   64.07 |                          53.81 |                             59.96 |
| ChromHMM       | Regroup            |                   67.64 |                          57.11 |                             63.61 |

The two-arm timing that toggled the current guarantee alone matched the prepared
synthetic graph at 40.26 and 40.21 ms across hash grouping and contiguity. The
ChromHMM graph went from 62.29 to 58.96 ms. The wide synthetic regression in the
earlier cross-revision comparison did not reproduce when toggling the Stack
decision in the same process. That control keeps the current metadata producer
in both arms.

The graph controls still showed substantial variation in time spent in GC. In
the three-arm runs, the faster boundary arm had more recorded GC duration than
the ordinary contiguous arm in both fixtures. The same process allocates for all
arms, so collections can reclaim objects from several arms. The paired wall
times quantify the end-to-end gain with boundary construction included.

#### Small groups, selections, and within-group sorts

Additional isolated trials used 31 measured calls per arm after ten warmups. All
arms matched the ordinary columnar result in logical order, values, and file
provenance. The default Stack also matched the pinned row reference.

- **Group arrays.** Tracking the active length separately and overwriting a
  single group array cut sampled allocation from 42.98 to 24.28 MB on wide
  synthetic and from 69.03 to 39.13 MB on ChromHMM. Median latency went from
  16.80 to 17.05 ms and from 24.00 to 25.51 ms respectively. The simpler
  `array.length = 0` variant was slower on both fixtures. V8 `%DebugPrint`
  showed why clearing length fails to preserve capacity. The array's elements
  changed to an empty `FixedArray` and the next push allocated a new backing
  array. The remaining allocation under the capacity-reuse group iterator was
  2.65 and 4.56 MB per call respectively.
- **Repeated-position check.** An identity selection over the same rows
  increased default contiguous Stack from 16.16 to 22.94 ms on wide synthetic
  and from 22.05 to 29.88 ms on ChromHMM. The control that trusted the test's
  unique selections ran in 16.21 and 22.07 ms. The cost was almost entirely
  building the Set to detect repeated positions. Contiguity alone permits
  repeated positions, so dropping the check would require separate evidence.
- **Within-group sort.** Sorting by category raised the timed offset and write
  phase from about 3.83 to 12.36 ms on wide synthetic and from 5.89 to 18.33 ms
  on ChromHMM. The two-arm sorted Stack medians were 23.96 ms for hash and 24.50
  ms for contiguous on wide synthetic, and 36.20 against 35.19 ms on ChromHMM.
  Separate V8 runs reached TurboFan in both fixtures. Wide synthetic logged no
  bailout in the group generator. ChromHMM logged three wrong-map bailouts and
  V8 reoptimized the loop. Persistent deoptimization does not account for the
  sorting cost.

The controls remained in scratch modules. The largest latency reduction came
from carrying the group ends out of the producer. Dense-column certification
helped independently and reuses an existing storage contract. Holding on to the
group array reduced allocation without a corresponding latency win. Profiling
fragmented facets and selections from Core remains separate from these
single-block-per-facet tests.

### Retained producer guarantees

The independent review favored dense output certification and producer-supplied
group ends. It deferred selection uniqueness until it has a representative
composed workload. Reusing group arrays reduced allocations without improving
the measured latency.

#### Dense output columns

CategoricalCoverage now certifies its complete output arrays. Formula certifies
the array when it fills the entire physical block. Columns written through a
selection can retain holes. All readers can use the existing presence
certificate by column identity, including after an order-preserving selection,
projection, or fan-out.

A paired graph control toggled certification with all other code held constant.
On Apple M5 and Node `v26.8.1`, each arm submitted prepared inputs and replayed
regrouping 37 times per process after ten warmups. Both matched the pinned row
output. The table reports ranges of medians from two processes per fixture.

| Workload       | Phase              | Existing presence handling (ms) | Producer certification (ms) |
| -------------- | ------------------ | ------------------------------: | --------------------------: |
| Wide synthetic | Prepared execution |                     39.49–41.09 |                 34.99–36.51 |
| Wide synthetic | Regroup            |                     35.93–39.03 |                 33.70–34.17 |
| ChromHMM       | Prepared execution |                     61.47–62.37 |                 58.09–59.15 |
| ChromHMM       | Regroup            |                     64.93–65.92 |                 61.34–62.69 |

#### Logical group ends

CategoricalCoverage records exclusive logical run ends while it emits spans. The
facet carries the vector together with the exact primitive grouping tuple.
Stack, Window, and JoinAggregate reuse an iterator over those ends. Formula and
Window forward the vector through writes to other fields. A Filter that removes
rows drops the vector and preserves contiguity. The independent review confirmed
the primitive-key restriction because Stack and Window group Date values
differently on their ordinary paths.

These graph controls keep dense output certification enabled. Both arms matched
the pinned row output on initial submission and regroup. The paired Stack
measurements use two processes of 37 repetitions per arm, after ten warmups. The
Window, Window → Stack, and neighboring controls use 31 repetitions in one
process per fixture. Except for the Window-only consumer control, the timings
include building the group ends and passing them through the graph.

| Workload                                                                 | Prepared wide synthetic (ms) |    Prepared ChromHMM (ms) |
| ------------------------------------------------------------------------ | ---------------------------: | ------------------------: |
| Coverage → Formula → Stack, group scan → group ends                      |    34.46–35.14 → 30.53–31.40 | 56.38–56.71 → 51.39–51.84 |
| Coverage → Formula → Window, hash grouping → group ends                  |                35.64 → 30.58 |             57.52 → 47.80 |
| Coverage → Formula → Window → Stack, group scan → group ends             |                44.92 → 37.63 |             72.57 → 62.55 |
| Coverage → Formula → Filter → Stack, group scan → emitted ends discarded |                41.26 → 41.49 |             58.51 → 58.66 |
| Coverage → Formula → Stack with within-group sort                        |                            — |             67.72 → 63.40 |

Group ends also reduced Stack regroup medians from 33.45–34.87 to 29.66–31.16 ms
on wide synthetic and from 58.73–60.26 to 53.99–54.17 ms on ChromHMM. The Window
→ Stack case shows reuse across two consumers, including Window's scatter back
into the original logical order. The selective Filter case removed 9,435
synthetic and 108,282 ChromHMM rows and showed less than 1% prepared-execution
overhead from creating an index that Filter discarded.

The tests cover exact results when a bounded group spans blocks with repeated
selected positions, when Window sorts a group temporarily, when a later Window
output writes a key, and when a Filter removes a complete group and part of
another. The runtime checks that a bounded traversal consumes all certified ends
and logical rows.

An uninstrumented branch comparison against `05e8a0b3a` measured ChromHMM
prepared execution at 62.33 → 56.52 ms and regroup at 67.05 → 56.42 ms with both
changes. The neighboring typed `--scale 8` suite kept prepared signals and
grouped coverage within 0.05 ms of the base and nested expansion within 0.14 ms.
These were single-process comparisons with 21 repetitions.

#### Reusing selection uniqueness checks

The filtered coverage → Window → Stack graph gave the selection idea a composed
use. Filter publishes a selection, Window carries it through its column writes,
and Stack uses the same selection buffer. Cache only successful
duplicate-position checks by immutable selection identity. The same helper is
shared by Identifier, Pileup, Stack, and Window. Repeated rows still get
separate slots.

The verification run toggled the cache in the current code, with 36 measured
calls per arm after ten warmups. Both arms matched the pinned row engine. The
paired medians compare the two arms within each round. Replay comparisons also
balance and summarize the two group configurations independently.

| Workload                                | Prepared execution without → with cache (ms) | Median paired execution change (ms) | Median paired regroup change (ms) |
| --------------------------------------- | -------------------------------------------: | ----------------------------------: | --------------------------------: |
| Filter → Window → Stack, wide synthetic |                                56.10 → 50.77 |                               -5.21 |                             -5.78 |
| Filter → Window → Stack, ChromHMM       |                                75.44 → 70.35 |                               -4.94 |                             -5.61 |
| Filter → Stack, wide synthetic          |                                40.87 → 41.39 |                               +0.49 |                             +0.21 |
| Filter → Stack, ChromHMM                |                                58.83 → 58.61 |                               -0.01 |                             -0.46 |

In the two-consumer graph, both group configurations improved under replay. The
single-consumer graph measures the first-check cost, with a median paired change
below 0.5 ms for each fixture and phase. The test checks reuse across a column
rewrite and independent treatment of a repeated selection over the same source
columns.

### ASCAT gamma adjustment on the standalone engine

The 9,696-candidate sunrise grid from the checked-in ASCAT example ran on the
standalone graph at `f21cb0804` and the pinned Core row executor at `d9c18e8fa`.
The two arms loaded the same local simulated S96 and S100 `fit-segments.tsv.gz`
files. They used the specification's Cross, segment preparation, formulas,
grouped sums, and output bounds. Both computed the LogR ratio once per segment
before the score Cross.

The timed replay changed only gamma, between 0.55 and 0.65. Both arms reused the
settled candidate grid and cached segment input. The row arm used Core's
parameter runtime and Cross side-input replay. The columnar arm submitted a
parameter update to Graph. Before timing, ordered rows matched exactly at both
settings and after switching back. The first minimizing pair `(purity, ploidy)`
moved from (0.55, 2.75) to (0.54, 2.80) on S96, and from (0.65, 3.40) to (0.62,
3.70) on S100.

Apple M5, Node `v26.8.1`, two processes with 13 measured alternating pairs after
four warmups. Each prepared-execution call submits inputs to a new prebuilt
graph. Replay uses an already settled graph. GC before each arm, decoding, input
packing, and readback were outside the timers. The table reports the two process
medians per arm as ranges.

| Sample | Product rows | Phase              | Pinned rows (ms) | Standalone columns (ms) |
| ------ | -----------: | ------------------ | ---------------: | ----------------------: |
| S96    |      775,680 | Prepared execution |    165.54–169.01 |           209.22–217.70 |
| S96    |      775,680 | Gamma replay       |    165.24–166.57 |           216.70–218.77 |
| S100   |      882,336 | Prepared execution |    193.42–195.92 |           259.85–266.08 |
| S100   |      882,336 | Gamma replay       |    192.64–201.79 |           249.11–260.60 |

Decoding the local files took 0.33–2.36 ms. Input packing took about 0.04 ms.
The chromosome filter kept 80 of 84 segments on S96 and 91 of 93 on S100.
Columnar gamma replay took 29–32% longer than the row reference.

Separate stage timing over 11 replays placed the score Cross at 79 ms for S96
and 96 ms for S100. Grouped Aggregate took 63 and 71 ms. The five pre-aggregate
Formula passes totaled about 70 and 79 ms when summing their medians. The
segment ratio formula took about 0.01 ms. Replay reused the grid Cross but
materialized the full scoring product each time. Aggregate then read and grouped
every product row. These measurements locate the major costs in Cartesian
product construction and reduction. The PoC's historical product views were a
different physical execution path from this standalone benchmark.

A separate S96 CPU profile of 16 gamma replays attributed about 31% of columnar
sample time to Cross, 22% to formulas, 19% to Aggregate, and 19% to GC. In the
row arm, Cross accounted for about 7% under the same attribution rule. The row
Cross sends each produced record directly through the formula chain. The
standalone columnar graph expands columns for all 775,680 products, then writes
one full result column per Formula. That makes this use case sensitive to the
representation of the product and the work of consuming it.

### Shared ASCAT optimizations

Each control uses the same graph and the checked-in ASCAT score expressions. The
scratch comparator loads the previous committed standalone engine as a control
and checks both arms against the pinned row outputs at the two gamma settings.
The second workload filters two operands, crosses them, evaluates a different
Formula, and groups duplicate keys with a sum and a mean. Its side alternates
between two nonempty inputs, with an empty replacement in the correctness check.
Timings exclude readback, input packing, and GC forced before each arm.

#### Direct Cross writes

Copy the foreign values into ordinary arrays in product order, using indexed
writes and certifying each fully written column. The existing gather still
handles the primary columns. The composed check exercises repeated selected
positions, a foreign replacement, and a retained older snapshot.

Apple M5 and Node `v26.8.1`, 11 alternating measured pairs after four warmups in
each of two processes. Table values are ranges across the process medians.

| Sample | Phase              | Existing writer (ms) | Direct fills (ms) |
| ------ | ------------------ | -------------------: | ----------------: |
| S96    | Prepared execution |        212.33–215.62 |     168.21–172.06 |
| S96    | Gamma replay       |        213.05–220.33 |     174.40–180.39 |
| S100   | Prepared execution |        251.66–252.85 |     192.15–198.80 |
| S100   | Gamma replay       |        256.87–268.81 |     205.18–211.47 |

The selected-input workload took 31.15 → 25.67 ms on side replacement with 19
measured pairs. In separate ASCAT stage timing, the scoring Cross medians were
23.50 ms on S96 and 32.73 ms on S100, compared with 79.02 and 95.95 ms in the
baseline profile. Aggregate still took 63.59 and 64.40 ms.

#### Incremental sums trial

A sum-only lane accumulated numbers in group visit order. At the first
non-number it kept the remaining values for the usual emission pass, preserving
coercion order across groups and Infinity cancellation. A field shared with
another reducer stayed buffered. The trial matched the pinned row outputs and
passed a focused coercion-order check.

| Sample | Existing gamma replay (ms) | Incremental numeric prefix (ms) |
| ------ | -------------------------: | ------------------------------: |
| S96    |              153.64–165.72 |                   162.04–178.94 |
| S100   |              181.50–184.96 |                   193.77–205.95 |

The comparison used two processes with 11 measured pairs after four warmups and
the same ASCAT fixture. The mixed-reducer side replacement was 24.56 → 24.17 ms.
Avoiding the sum buffers did not provide a repeatable composed speedup. The
candidate added per-value dispatch and a deferred lane, so the ordinary
reduction remains in production.

A follow-up Aggregate control reused the last group when consecutive primitive
tuples matched. It still read every key and kept ordinary group lookup for
objects and tuple changes. Two paired runs measured S96 replay at 156.53–160.02
ms before and 160.14–176.36 ms with the cache. S100 took 183.41–188.27 →
185.96–200.23 ms. The mixed-reducer side replacement went from 25.07 to 26.94
ms. Skip this extra key loop. A compact layout could eventually certify repeated
positions without a comparison on every row.

Identical-code controls exposed an approximately 10–17% arm bias when two copies
of the engine were loaded in one process. Treat the earlier Aggregate deltas as
provisional. Separate processes using the ordinary module paths measured S96's
control twice at 165.53 and 171.10 ms. Incremental sums took 164.27 ms and the
adjacent-key cache 168.32 ms. Neither gave a repeatable improvement worth the
additional state and dispatch.

#### Direct primary runs

For an ordinary array or typed column, Cross now checks each selected primary
cell once and fills the corresponding consecutive output positions. Sparse cells
stay absent. Structured columns still use the existing gather with a shared
index vector allocated only when needed. The composed test covers a structured
column, selection order, a missing key, explicit undefined, and null.

Two fresh processes per arm used the ordinary module paths. Each measured 11
calls after five warmups with the same output audits.

| Sample | Phase              | Foreign fills only (ms) | Primary runs and foreign fills (ms) |
| ------ | ------------------ | ----------------------: | ----------------------------------: |
| S96    | Prepared execution |           167.45–169.63 |                       138.65–140.88 |
| S96    | Gamma replay       |           163.70–180.96 |                       143.21–148.47 |
| S100   | Prepared execution |           189.72–199.93 |                       154.20–161.38 |
| S100   | Gamma replay       |           190.35–202.98 |                       170.02–175.39 |

The selected-input workload also moved from 24.97 to 21.64 ms in a paired
process. Both ASCAT fixtures show the improvement with separate processes.

#### Formula traversal

Formula now chooses the row traversal once per block. An ordinary block uses
consecutive positions. A selected block visits its selection in order and keeps
the holes in unwritten positions. The existing tests exercise both paths, as
well as missing input fields and expressions that observe the whole record.

Fresh-process replay medians were 141.30–142.91 → 126.44–135.15 ms on S96 and
155.26–160.84 → 144.14–146.66 ms on S100. The independent selected-input graph
took 20.51–20.95 ms at baseline and 17.11 ms with the new loop. Its
interquartile ranges overlapped. The ASCAT replays showed gains in both runs,
with each candidate compared against eager Cross with both direct fills.

#### Compact products and reader trials

An operand-backed column described which input cells to repeat. In the scratch
graph it supported ordinary reads, selected gathers, projection, and snapshot
readback. The ASCAT audit and the selected-input graph checked values and order
through side replacement.

- The indexed Proxy let the existing expression compiler read the compact
  columns. Replay rose from about 156 and 181 ms to 906 and 1,025 ms in the
  first paired S96 and S100 run. A scalar getter brought it down to 356 and 408
  ms. The same getter on plain arrays took 266 and 311 ms in a separate paired
  run. The indirection itself accounted for a substantial penalty.
- Expanding the repeated values on the first indexed read returned Formula to
  ordinary arrays. A fresh S96 process took 180.17 ms at that point, compared
  with 165.53–171.10 ms for the eager writer with direct foreign fills.
  Expansion delayed some allocation and still paid for the hot columns.
- Using the compact columns' primitive repeat lengths in Aggregate amortized
  group lookups as well. Against the eager writer with both direct fills, fresh
  replay on S96 took 126.97–131.60 ms, compared with 141.30–142.91 ms. S100 took
  149.47–158.62 ms, compared with 155.26–160.84 ms. The selected replacement
  case took 18.12 ms in one process, against 20.51–20.95 ms in two control
  processes. These gains were too small and variable for an additional column
  layout, materialization cache, and expanded reader contracts. The run-length
  guarantee is separately testable with eager storage.

Splitting the eager product into blocks of up to 4,096 rows at primary-row
boundaries gave 133.18–139.56 ms on S96 and 152.56–164.12 ms on S100. The 16,384
target gave 138.47 and 161.19 ms in one run. The selected replacement graph gave
19.36 ms at 4,096 rows. Changing block size gave inconsistent effects across the
two ASCAT inputs and adds more arrays, block objects, and expression bindings.
Leave block sizing for workloads with evidence about the tradeoff.

A separate expression-binding trial skipped resetting lazy whole-record state
for expressions that only access columns. It measured 143.42 and 147.16 ms
against the 141.30–142.91 and 155.26–160.84 ms controls. With a mixed result and
an additional callback path for record-aware expressions, the trial was dropped.

An odd-length replay run first failed its final comparison because it compared
the columnar output at gamma 0.65 with the pinned row output at gamma 0.55.
Replaying the row reference to the final gamma fixed the audit. That run was
discarded and repeated.

#### Repeated primitive keys in eager products

Cross certifies the physical run width on a fully written primitive primary
column, using the column's immutable identity. Aggregate performs one group
lookup per run when all grouping columns have the same certified width and the
block has no selection. A key can recur in nonadjacent runs. Each value still
visits its existing reducer buffer in order. The regression test covers a
repeated key and a later selection that reorders and duplicates positions.

The ordinary-layout implementation took 121.71–127.49 ms on S96 and
131.90–136.96 ms on S100 in two fresh processes, compared with the matching
controls at 136.68–143.49 and 145.34–152.66 ms. Each matched the pinned row
results at both gamma settings.

The selected replacement control falls back to per-row lookup because one key
comes from the foreign operand. Pooled medians moved in both directions in short
runs. Measuring each replacement direction over 48 calls exposed two bands near
15–16 and 21–22 ms, with the assignment of bands to directions reversing in
identical control processes. Candidate quartiles covered the same bands. A
separate V8 deoptimization trace showed similar shape mismatches and tier
transitions in both engines. It did not isolate a persistent fallback
regression. A row loop that cached the next run boundary and a split-loop
variant with a shared group lookup also passed parity. They offered little extra
benefit across the two cases.

#### Generated expression blocks

The PoC's compiled Formula and Filter loops bound columns and parameters once
per block. DynSeq window projection matched the specialized column code at
roughly 0.036 ms. The generic Epilogos scorer retained a 7.3× paired speedup
over Core objects on 264 profiles despite packing expanded span values. The
PoC's standalone ASCAT harness combined generated loops with typed numeric
buffers, bounded blocks, and a numeric reducer that assumed each run had a
unique key. Its flat replays were 14.94 and 19.06 ms. Compact operands brought
those to 12.22 and 16.21 ms. This comparison isolated about 3 ms for operand
representation within that harness. The specialized reduction and executor also
differ from the ordinary restart graph.

A scratch host compiler wrapped the same generated expression and helper context
in contiguous and selected block loops. Formula wrote its ordinary array and
Filter wrote the usual index selection. Static reads over ordinary indexed
columns used the generated body. Whole-record and indirect reads retained the
scalar fallback. This prototype exercised ASCAT plus the selected replacement
graph without adding an indirect reader to the product.

Standalone ASCAT replay went from 121.71–127.49 to 107.88–111.03 ms on S96 and
from 131.90–136.96 to 111.45–115.06 ms on S100. All 9,696 ordered results
matched in both directions. The neighboring graph returned identical rows
through the nonempty and empty side replacements. Its pooled median of 15.85 ms
was within the control variation. The prototype is evidence for a host-owned
block evaluator contract. It used a scratch host compiler overlay. Production
still uses the existing host interface and scalar evaluator, with traversal
chosen once per block. Keep helper context, diagnostics, and scope in the
compiler when that contract is added.

Historical sources are `plans/columnar-dataflow-poc/expressions-plan.md` and
`plans/columnar-dataflow-poc/ascat-plan.md` at `e79ea68e3`.
[PoC evidence and code pointers](poc-reference.md)

#### Final standalone comparison

At `359244e52`, two fresh Node processes ran 13 alternating measured pairs after
four warmups, using the same pinned row engine and audit as the original
standalone comparison. The table reports the two process medians per arm as
ranges. Ordered scores matched exactly at both gamma values and after reset.

| Sample | Phase              | Pinned rows (ms) | Standalone columns (ms) |
| ------ | ------------------ | ---------------: | ----------------------: |
| S96    | Prepared execution |    165.21–169.55 |           115.36–121.94 |
| S96    | Gamma replay       |    163.13–171.84 |           119.74–126.62 |
| S100   | Prepared execution |    193.00–199.65 |           130.97–134.78 |
| S100   | Gamma replay       |    194.33–198.65 |           139.22–148.62 |

The production replay now takes 25–28% less time than the row engine on these
samples. In a separate stage run, the scoring Cross took 7.20 and 8.31 ms. The
five product-sized Formula medians sum to 45.78 and 49.04 ms. Aggregate took
42.92 and 45.33 ms. On S96, a separate CPU profile put about 36% of sampled time
in garbage collection, 33% in Formula, 22% in Aggregate, and 7% in Cross after
excluding a profiler startup sample. Cross construction is now a smaller cost
than evaluating and allocating intermediate columns, and grouping and reducing
them.

### Streaming and direct reduction feasibility

A scratch module overlay kept the ordinary standalone graph and ASCAT spec.
Cross emitted the same approximately 4,096-row blocks in both arms of the first
comparison. The eager arm built every stage's block array. The stream arm passed
each block through the existing mappers into Aggregate before asking for the
next one. The generated-loop and numeric-reduction controls used the same
topology. All modes matched the pinned row outputs at both gamma settings and
after reset. Fresh Node processes measured 11 replays after five warmups.

| Variant                                        | S96 replay (ms) | S100 replay (ms) |
| ---------------------------------------------- | --------------: | ---------------: |
| Current graph                                  |          124.35 |           131.34 |
| Bounded, materialized stages                   |   112.74–113.50 |    131.90–132.42 |
| Bounded, streamed blocks                       |     64.95–65.23 |      74.02–75.41 |
| Stream with generated Formula and Filter loops |     39.55–40.03 |      46.07–47.66 |
| Also use typed numeric buffers                 |     40.58–40.85 |      47.32–47.79 |
| Also sum typed measures directly               |     25.97–28.60 |      27.95–28.18 |

The sum kernel retained ordinary grouping and input order. The second graph with
selected operands, duplicate groups, and side replacement matched on mixed
reducers, on two sums, and after an empty side update. In the two-sum graph
median side replacement moved from 16.73 to 9.57 ms in one process per arm. The
typed buffers paid off when the reducer could avoid buffering their values.

A separate parameter test toggled only `fitBothAlleles`, which first affects a
late scoring Formula. The materialized graph reused its earlier Formula results.
Replay took 53.58–55.20 ms on S96 and 62.33–63.51 ms on S100. The streamed
numeric prototype rebuilt the private prefix and still took 24.00–26.58 and
26.34–27.52 ms, with exact output parity. This supports testing the simple
streamed policy before adding intermediate cache heuristics. An expensive
upstream computation with an independent downstream update still needs its own
control.

After eight gamma replays, the current graph added about 129 and 146 MiB of
retained V8 heap plus ArrayBuffer bytes above its pre-settlement baseline. The
scratch stream added under 1 MiB on both samples, with the graph and terminal
snapshot still live. One forced GC gave unstable ArrayBuffer counts. Allowing
the event loop to run between four forced collections produced stable counts in
two processes per arm. These are retained-memory deltas after collection. Peak
memory during settlement still needs measurement.

Two negative controls expose why the iterable overlay is insufficient for
production. A missing Formula field in an early chunk hid a later Cross
collision and the failure was attributed to Aggregate. A separate test used one
input block with an early missing `b` and a late missing `a`. Current Formula
reported `a`. Even the materialized chunk arm reported `b` because it bound the
first chunk alone, and the scratch stream also changed the failure origin.
Preserve the original validation boundaries when comparing failures.
[Block streaming plan](block-streaming-plan.md)

#### Bound Formula and Filter block loops

Formula and Filter bind their existing required fields before allocating output.
The binder borrows directly indexed columns and captures scoped values once per
block. Core's expression compiler supplies both the existing scalar evaluator
and a loop over the same generated expression. The generated loop writes an
ordinary array for Formula or a position buffer for Filter. Scalar-only hosts,
whole-record reads, and indirect columns use scalar evaluation. The graph uses
the same table boundaries in each arm.

Apple M5, Node 26.8.1. Each ASCAT control ran in a fresh process with five
warmups and 11 measured calls. The row audit loaded the pinned Core revision
from separate sources and matched the 9,696 ordered scores at every tested
setting and after reset. The scalar control used the new binder with the
generated-loop factory withheld. Table values are ranges of process medians.

| Sample | Phase              | Previous scalar (ms) | New binder, scalar (ms) | Generated loops (ms) |
| ------ | ------------------ | -------------------: | ----------------------: | -------------------: |
| S96    | Prepared execution |        119.25–120.05 |           119.23–120.41 |        101.90–101.91 |
| S96    | Gamma replay       |        126.60–128.46 |           124.30–126.29 |        111.22–112.39 |
| S100   | Prepared execution |        132.25–134.32 |           130.15–133.21 |        107.53–110.67 |
| S100   | Gamma replay       |        143.12–146.56 |           149.43–151.24 |        118.65–123.60 |

Graph construction, including compilation, measured 0.49–0.55 ms in the previous
scalar control and 0.57–0.62 ms with generated loops. A separate allele-only
replay took 55.79 and 65.95 ms on the previous engine, 56.44 and 67.18 ms with
the new scalar binding, and 51.27 and 61.16 ms with generated loops on S96 and
S100 respectively. The S100 scalar-only replay was slightly slower in these
gamma runs. The comparison isolates the benefit of the generated loops from the
change in binder.

The existing signals workload filters and scores 450,000 rows at scale 25 and
uses grouped sums to check its ordinary output. Two 15-call runs per arm
measured prepared execution at 19.85–21.33 ms with the scalar binder and
16.07–17.17 ms with generated loops. Replay took 18.64–18.76 and 14.65–14.81 ms.
Rows from the separate pinned checkout and both columnar arms matched after
changing the cutoff and gain. Run the comparable scalar arm with
`node packages/dataflow-bench/src/isolatedBenchmark.js --workload signals --scale 25 --arm column --repeats 15 --expressions scalar --row-worktree <pinned-checkout>`.
The generated arm uses `--expressions generated`. The initial parallel imports
from the separate checkout exposed a Core transform registration cycle. The
benchmark loader preserves the original import order.

The differential tests protect required-field order on replacement, present
undefined, sparse selected writes, repeated selection positions, and scoped
scale-helper replay through both evaluators. Numeric storage and block streaming
remain separate milestones.

#### Direct sums over dense numeric columns

An all-sum Aggregate can consume dense Float64 measure ranges directly. It keeps
one total per group and distinct input field. Group lookup, first-seen emission
order, and selected row order stay the same. A block with ordinary values starts
a buffered suffix for the affected group. Each authored sum coerces that suffix
in its original order, continuing from the numeric prefix. Mixed reducers use
the existing reducer functions.

A scratch graph generated 240,000 rows in 193 groups and published the same two
measure columns as Float64 or ordinary arrays. A selection variant visited
180,000 positions in a different order. The mixed-reducer control requested a
sum and a mean. Two independent Node 26.8.1 processes per arm measured 22
replays after eight warmups with GC before each call. Every ordered output
matched the previous engine.

| Workload                   | Previous replay (ms) | Direct-sum replay (ms) |
| -------------------------- | -------------------: | ---------------------: |
| Dense Float64, two sums    |          12.64–13.03 |              6.11–6.94 |
| Selected Float64, two sums |          13.67–13.73 |              9.23–9.38 |
| Ordinary arrays, two sums  |          11.56–12.08 |              8.46–8.67 |
| Float64, sum and mean      |          14.60–14.83 |            12.27–12.48 |

Collected groups allocate measure buffers only when they need them. The dense
typed case increased the sampled V8 heap by 1.86–2.88 MiB during a replay,
compared with 14.38–14.50 MiB for the buffered control. The heap samples are
start-to-return deltas, which include any collection during the run. The
regression test visits typed, coercible, and typed blocks in one facet and
checks repeated positions, cancellation, duplicate authored sums, and a later
missing field that must take precedence over coercion.

#### Typed foreign columns in Cross

Cross now recognizes numeric lanes after gathering the selected foreign rows. It
repeats each dense Float64 lane with typed-array copies. Mixed lanes retain
ordinary values, including numeric strings. The test changes the type at side
replacement and reads the old publication again.

In two fresh processes per arm, ASCAT gamma replay moved from 105.31–109.79 to
83.45–96.07 ms on S96 and from 115.31–129.57 to 98.11–99.44 ms on S100. Each
process measured 11 calls after five warmups and audited the ordered output
against the pinned row engine. Formula still wrote ordinary arrays during these
runs, so the all-sum reducer was not yet taking typed ranges on ASCAT.

#### Typed dense Formula results

A generated Formula writes a dense numeric result directly to Float64. If it
encounters another type, it copies the numeric prefix once into an ordinary
array and continues from the value it already evaluated. Selected blocks keep
ordinary arrays, preserving holes outside the selection. The compiled host loops
return their output buffers after binding. Scalar expression evaluation and its
diagnostics stay on the existing path.

ASCAT prepared and replayed through the ordinary materialized graph. The control
kept the typed Cross writer and ordinary Formula output. A second control kept
both typed writers and disabled direct sums in scratch. All variants matched the
pinned row scores. Fresh-process replay used 11 measured calls after five
warmups.

| Materialized execution            | S96 gamma replay (ms) | S100 gamma replay (ms) |
| --------------------------------- | --------------------: | ---------------------: |
| Typed Cross, ordinary Formula     |           78.08–90.75 |           98.36–104.64 |
| Both typed writers, buffered sums |                 39.33 |                  50.51 |
| Both typed writers, direct sums   |           20.21–21.32 |            19.33–21.38 |

The final prepared executions took 27.05–29.07 and 31.35–31.91 ms, compared with
85.12–87.30 and 99.92–103.45 ms from the typed Cross control. Its allele-only
replays took 48.90 and 61.42 ms. The final engine took 19.07 and 18.91 ms.

A 300,000-row identity Formula isolated the writer. Dense numeric replay went
from 0.45–0.56 to 0.27–0.29 ms and all-string replay from 0.74–0.80 to 0.51–0.53
ms. With a string only in the last row, replay rose from about 0.83 to 2.82–2.92
ms. The mixed path pays for a numeric prefix and a full ordinary result. The
test checks both exact values and one evaluation per input position.

#### Streaming control with the typed kernels

Repeat the block scheduling comparison with both typed writers and the direct
reducer. The two bounded scratch arms used the same approximately 4,096-row
chunks and differed in when the next operator received each chunk. All three
arms matched every ordered ASCAT score. Two fresh processes per arm measured 13
replays after seven warmups.

| Execution                    | S96 gamma replay (ms) | S100 gamma replay (ms) |
| ---------------------------- | --------------------: | ---------------------: |
| Ordinary materialized graph  |           17.60–20.09 |            18.96–21.42 |
| Bounded, materialized stages |           21.96–22.14 |            21.05–22.66 |
| Bounded, streamed blocks     |           22.11–23.45 |            23.63–23.72 |

Streaming the same typed kernels did not recover additional replay time on these
samples. The earlier large streaming gain was measured with ordinary arrays and
buffered reduction.

After eight gamma updates and four forced collections separated by event-loop
turns, the materialized graph retained approximately 65 MiB on S96 and 75 MiB on
S100 above the pre-settlement baseline. The scratch stream's net increase was
below 1.5 MiB on both. These are retained heap and ArrayBuffer deltas. Peak
memory during execution remains unmeasured. The remaining justification for
streaming on this graph is memory lifetime.

Alternating the row and column engines in one process produced much wider column
timing distributions, with third quartiles at 87.50 and 100.22 ms in one run.
Use independent processes for the comparison of the two executors.

The independent executor comparison put the pinned row reference at
148.10–150.29 ms on S96 and 186.76–194.82 ms on S100. In these extra columnar
runs the medians were 26.31–29.61 and 16.01–21.34 ms. The S96 third quartile
reached 91.08 ms in one process. In a separate stage and V8 trace of S96, slow
replays around 90 ms spent approximately 33–39 ms each in the first two scoring
Formulas. The same stages each took under 1 ms in a fast replay. The slow calls
showed on-stack replacement and deoptimizations. Reported GC pauses during those
calls summed to about 1–1.5 ms, so those pauses alone do not explain the spread.

In a follow-up trace, the row audit graph was disposed before timing. With
ordinary GC, S96 replay had a 14.62 ms median and a 20.09 ms maximum over 15
calls. Forcing a collection before each call raised the median to 17.52 ms and
the maximum to 121.7 ms in its matched run. Include an ordinary-GC arm in future
tail-latency comparisons.

### Reusing category counts across interval endpoints

CategoricalCoverage now stores one count record per active or pending label. The
endpoint queue holds references to those records. Closing an interval updates
its record directly, and a reusable pending array commits all the net changes at
a coordinate. The sweep keeps its existing label values, ordering guarantees,
interval validation, and output columns. Categories enter the map in start
order, become visible after commit, and leave when their count reaches zero.

In the prototype, the isolated 66-profile ChromHMM sweep took 20.87 ms against
27.13 ms for the existing implementation. In separate V8 heap sampling runs,
estimated cumulative JavaScript allocation per sweep fell from 101 to 51 MB. The
two arms ran 20 sweeps each over the same merged blocks. A synthetic case with
103,680 distinct labels took 50.14 ms against 61.47 ms, which checks the cost of
allocating a record for each label activation.

Binding output columns to local variables took 25.06 ms on the same ChromHMM
input and changed the smaller numeric fixture from 2.13 to 2.12 ms. Deferring
the search for a nonzero delta until commit helped the larger numeric fixture
but gave up most of the gain on distinct labels. The implemented variant keeps
the nonzero-delta count and the existing output writer.

The implemented sweep repeated the gain on Apple M5 and Node `v26.8.1`. The
isolated comparison used 23 measured calls per arm in each of three processes on
the same merged blocks. The full pipeline used 13 measured calls per operation
in each of two processes per arm. Medians across processes are shown below.
Input preparation and output materialization are outside the timed phases.

| ChromHMM operation             | Previous sweep (ms) | Current sweep (ms) |
| ------------------------------ | ------------------: | -----------------: |
| CategoricalCoverage only       |               29.65 |              22.84 |
| Full prepared pipeline         |               51.77 |              40.71 |
| Regroup by tissue              |               48.74 |              41.75 |
| Regroup by developmental stage |               51.16 |              44.50 |
| Replace with the narrow window |                1.67 |               1.49 |
| Restore the full window        |               47.93 |              41.11 |

Exact ordered parity held against the pinned row engine, including the tissue
and developmental-stage regroupings and both directions of window replacement.
Regression cases cover category order at tied endpoints, span coalescing across
blocks, primitive label identity, and chromosome resets.

### Expression error order and repeated selections

Formula separates repeated selections before writing their output column. Each
logical occurrence retains its own result, including calls to observable helpers
such as `random()`. Filter and Formula use presence checks to choose their
kernel. When a required root is missing, the host evaluates the authored
expression in logical row order. This preserves the first missing field or
runtime error without retrying the expression.

Directly indexed inputs still use the generated block loops. For present static
paths that need indirection, the host reads lazily from a reusable record and
keeps each packed value's identity within the current row. Computed and
whole-record reads still get the full logical row. The indexed Proxy is gone.

Two fresh processes per arm compared against `0451dffe6` with ordinary GC.
ChromHMM prepared medians were 41.48–42.44 ms before and 42.47–43.19 ms after.
ASCAT gamma replay medians were 15.68–19.08 and 15.56–16.01 ms on S96, and
17.22–18.03 and 16.07–16.33 ms on S100. Both drivers audited ordered output
against the pinned row reference.

A 120,000-row Filter and Formula control exercised indirect nested reads. Two
processes per arm measured 25 calls after ten warmups. Prepared medians fell
from 12.71–12.74 to 6.61–6.69 ms with ordinary object cells and from 48.37–49.38
to 26.04–26.54 ms with nullable packed structs. The output count and first and
last scores matched the control in both layouts.

### GFF3 and six-frame translation baselines

The standalone graph at `8e9886b91` ran the authored GFF3 and indexed FASTA
six-frame translation transforms against the pinned row executor at `d9c18e8fa`.
The comparison included every ordered output row, including window replacement.
GFF3 used the GENCODE v43 chr5 opening interval and two adjacent 2 Mb windows
starting at 176,339,935. Both ordinary nested values and a scratch packed layout
matched the six row outputs. In the loaded window the outputs included 549
transcripts, 4,139 exons, and 28,712 coding rows.

Six-frame translation used the authored 47-base hg38 chr7 opening interval and
two 65,536-base windows starting at 20,380,000 and 20,412,768. Both strands
emitted 65,534 codons per wide window and matched the reference in codon, amino
acid, position, and lane. A lowercase and ambiguous-base control checked the
unknown translation and the two positions omitted at the window end.

| Prepared workload | Row (ms) | Columnar (ms) | Packed GFF3 (ms) |
| ----------------- | -------: | ------------: | ---------------: |
| GFF3 loaded       |     9.08 |          9.74 |            16.99 |
| GFF3 neighbor     |     5.75 |          6.46 |             9.92 |
| Six-frame wide    |    42.61 |         36.96 |                  |
| Six-frame replace |    43.57 |         36.47 |                  |

Timings cover submission of prepared inputs through settled publications. Each
arm ran in two separate processes on Apple M5 and Node `v26.8.1`, with 17
measured calls per window after eight warmups. The packed GFF3 arm spent 11.44
ms in the second exon Flatten against 3.11 ms for ordinary cells in a separate
stage trace. Six-frame translation spent 8.79 ms in Window and 12.79 ms in its
three Lookup stages.

#### Lookup indices and readers

CPU and allocation sampling covered 50 prepared six-frame updates. Lookup's hot
path included tuple-key construction, trie traversal, and projected field reads.
The sampler attributed about 1,629 MB of cumulative allocations to Lookup's
block extension across those calls. Window row references and selection
uniqueness checks also appeared in the profile.

Lookup uses a flat Map for a single key and keeps its trie for composite keys.
Each primary block reuses readers while its matches come from the same foreign
block. Values are still read only when they match, and both index forms reject
duplicates. All translation cases matched the pinned row executor.

Two fresh-process medians for the 65,536-base wide window were 35.95–36.76 ms at
baseline and 34.11–36.22 ms with the flat index alone. A second comparison
measured 36.23–37.03 ms at baseline, 33.75–35.33 ms with reader reuse alone, and
31.21–31.97 ms with both changes. The combined replacement timings were
31.44–31.76 ms against 36.04–36.84 ms. A separate trace put the three retained
Lookup stages at 9.05 ms combined.

V8 optimized the original trie probe and both block writers. The flat-index
trial still recorded wrong-map bailouts in the writer and triggered more OSR
exits in unnamed loops. The stage trace showed a Lookup improvement even when
whole-graph timings overlapped.

#### Direct Window output

Window can pass its final columns to the partition evaluator when the sorted
partition covers one dense block in physical row order. Reordered partitions
still scatter results back to their original rows. The test writes over a field
that the other window operation reads and checks both layouts.

An early run after Lookup had broad process variation. With 13 warmups and 23
measured calls per window, the wide pipeline fell from 31.27–31.90 ms to
29.64–29.88 ms and replacement from 31.05–31.63 to 29.75–29.86 ms. A separate
stage trace put Window at 6.80 ms against 9.53 ms for the wide case. A direct
numeric-order scan saved Window time in a scratch arm but produced overlapping
whole-graph medians and needed additional order checks. The direct writer had
the clearer composed result.

#### Dense Lookup and Window output

Both operators certify output columns they fill at every physical row. Selected
outputs keep their holes, as checked by direct field reads. This lets downstream
expression preparation reuse the existing presence evidence. In isolated trials,
Lookup and Window certification each saved time in the wide fixture. Together
with direct Window output, the wide pipeline measured 25.76–26.71 ms against
31.27–31.90 ms after the Lookup index and reader changes.

A trial that certified Filter selection uniqueness sometimes helped the stage
trace but had two slow whole-graph processes. The V8 trace did not reproduce the
largest slowdown, so its cause remains unresolved. Replacing selected expression
loops with indexed loops also produced overlapping composed timings. Neither
trial was retained.

Final checks audited all six GFF3 outputs and both FASTA strands against the
pinned row executor. In two fresh processes per arm after 13 warmups and with 23
measured calls per window, medians were:

| Six-frame operation | Pinned row (ms) | Before this pass (ms) | Current columnar (ms) |
| ------------------- | --------------: | --------------------: | --------------------: |
| 65,536-base wide    |     43.65–47.26 |           37.03–41.06 |           28.22–28.32 |
| Window replacement  |     45.08–47.55 |           37.06–38.68 |           27.99–28.90 |

The separate wide-stage trace measured 5.46 ms for Window and 8.98 ms for the
three Lookup calls. Across 50 updates per arm, separately sampled cumulative
JavaScript allocation fell from about 4,077 MB to 2,008 MB. These are allocation
estimates rather than retained or peak memory measurements.

#### Checking increasing selections

An increasing selection has distinct physical positions. The repeated-row
preparation now proves this with one adjacent scan, before falling back to its
existing Set check for arbitrary order. The same selection identity still caches
successful checks. Tests cover increasing selections, reversed unique
selections, and nonadjacent repeated positions.

On the same six-frame windows in two fresh processes per arm, wide execution
went from 25.51–26.56 to 24.54–24.62 ms and replacement from 25.45–26.87 to
23.55–24.15 ms. Each process timed 23 calls per window after 13 warmups.
Separate sampling across 50 updates put estimated cumulative JavaScript
allocation at 2,008 MB before and 1,758 MB after, about 5 MB less per update.
The six-frame and GFF3 outputs matched the pinned row executor.

#### Window and Lookup position trials

Scratch variants ran against `86a7cd935`. Both six-frame strands matched the
pinned row executor. Separate compatibility controls exercised Window peers,
frames, grouped sorts, contiguous groups across blocks, shared JoinAggregate
results, repeated selections, and sparse field errors. Lookup controls covered
duplicate and SameValueZero keys, composite keys, side replacement, file-scoped
self-lookup, and the read order for sparse and accessor-backed side columns.

The Window trial used logical row ordinals with block and physical-position
arrays. It kept the current partition evaluators and sort semantics. On the
65,536-base fixture the Window stage took 3.29 ms against 5.45 ms, and sampled
allocation per full update fell from 35.16 to 28.25 MB. A grouped, sorted
multi-block Window with selected rows took 16.28–17.21 ms against 22.74–23.07
ms. On 7,000 bases the composed median was 2.06–2.11 ms against 2.22–2.31 ms.
The shortcut for one block gave mixed results. In a separate V8 check, sorting
65,536 already ordered positions called the comparator 65,535 times for an Array
and 524,288 times for a Uint32Array. Keep the sortable ordinals in ordinary
arrays if this prototype becomes production code.

The two-pass Lookup trial resolved positions and gathered one projected column
at a time. With a stable 16,384-row side it took 1.89–1.93 ms against 2.19–2.22
ms. Replacing the side took 6.88–6.99 ms against 3.24–3.26 ms. The CPU profile
showed time in descriptor checks that prove reordered reads are safe, and in
index preparation. A fused trial indexed positions directly for a single foreign
block, used bound readers, and wrote results in primary row order. It took
1.80–1.82 ms against 2.25–2.29 ms with a stable side and 2.36–2.48 ms against
3.23–3.27 ms on replacement. This avoids a second index and descriptor scan
while keeping the match-order diagnostics.

The combined scratch arm used generic Window ordinals and the fused Lookup. Two
processes per arm measured 23 updates per wide window after 13 warmups. Full
six-frame medians were 19.91–22.37 ms against 24.33–24.66 ms. Replacement
medians were 18.71–20.75 ms against 24.06–24.48 ms. The comparison is for
prepared standalone execution.

#### Window ordinals in the ordinary operator

Window and JoinAggregate use logical integer positions and two arrays that
resolve each position to its block and physical row. Spec validation and field
path preparation run at construction. Each facet binds the existing partition
evaluators to its column readers. The sort and direct-output checks use the same
logical positions. Repeated occurrences of one block have separate destinations,
as verified with `row_number`.

In two fresh processes per arm on the 65,536-base fixture, the wide six-frame
medians fell from 24.98–25.21 to 20.43–21.59 ms and replacement from 24.88–25.42
to 21.03–22.87 ms. The 7,000-base wide control took 2.04–2.08 ms against
2.26–2.45 ms. The grouped, selected multi-block control took 15.70–16.79 ms
against 22.71–23.33 ms. The wide Window stage fell from 5.67 to 3.20 ms in a
separate trace. Sampled allocation per update fell from 34.74 to 28.26 MB across
50 updates per arm. The six-frame and GFF3 audits and the Window compatibility
controls all passed.

#### Positional Lookup for one foreign block

With Window ordinals as the baseline, Lookup now stores physical positions when
the key has one field and all foreign rows come from one block. Both writers
share index preparation, duplicate checks, default handling, and output
publication. The positional writer binds projected readers on the first match
and reads values in primary row order. The existing row-reference and tuple
indexes still handle multi-block and composite-key lookups.

A shared write loop that resolved both positions and row references improved the
single-block replacement control from 3.19–3.40 to 2.69–2.72 ms. Full wide
six-frame medians rose from 20.08–22.07 to 22.65–23.04 ms, so that loop was
discarded. Binding foreign key readers ahead of index construction also failed
to improve the composed Lookup stages. Multi-block replacement p95 rose from
3.85–3.92 to 7.40–8.99 ms in that trial. Separate V8 traces showed similar
wrong-map deoptimizations and on-stack replacement counts in the writer, so they
did not explain the difference.

The retained writer was checked in three fresh processes per arm with 17 warmups
and 29 timed calls per 65,536-base window. Controls used two processes per arm.
Ranges are per-process medians in milliseconds.

| Measurement                      | Window baseline | Positional Lookup |
| -------------------------------- | --------------: | ----------------: |
| Six-frame wide                   |     20.15–23.07 |       19.13–22.50 |
| Six-frame replacement            |     19.83–23.35 |       19.00–22.36 |
| Wide Lookup stage medians summed |       8.61–9.13 |         7.93–7.97 |
| Single block, reuse side         |       2.28–2.29 |         1.77–1.86 |
| Single block, replace side       |       3.22–3.25 |         2.70–2.75 |
| Multiple blocks, reuse side      |       2.23–2.24 |         2.25–2.31 |
| Multiple blocks, replace side    |       3.26–3.26 |         3.23–3.31 |

The stage and single-block controls reproduce the gain. Full-window timings
overlap, and a noisy confirmation run reached 82 ms before the final interleaved
measurements. Sampled JavaScript allocation across 50 updates per arm was 27.98
and 28.19 MB per update. The measurements did not show an allocation reduction
for Lookup. Both FASTA strands and all six GFF3 outputs matched the pinned row
executor. The Lookup controls also matched the prior columnar implementation for
selections, defaults, duplicate keys, side replacement, composite keys,
self-lookup, and error and getter order.

### GFF3 nested projection

The ordinary nested-object path spent most of the loaded 2 Mb window in the
final exon Flatten and Project. The profile put ordinary gather and nested field
reads among the hottest functions. Named Flatten now certifies the columns it
fills with ordinary child values, including explicit padding. The shared field
binder can then read a nested path directly from its dense parent column. It
still evaluates the property path in order. A selected-child test preserves null
and absent leaf values and checks the error from a selected null parent.

In two stage traces the final exon Project fell from 4.62–4.84 to 2.66–2.89 ms
on the loaded window and from 2.83–2.97 to 1.77–2.03 ms on the neighbor. Three
fresh processes per arm used 17 warmups and 29 measured calls per window on
Apple M5 with Node 26.8.1. The pooled prepared-execution results were:

| GFF3 window | Pinned row median / p95 (ms) | Columnar before (ms) | Columnar after (ms) |
| ----------- | ---------------------------: | -------------------: | ------------------: |
| Loaded      |                 9.99 / 12.17 |         9.21 / 11.50 |         8.16 / 9.46 |
| Neighbor    |                  5.71 / 8.44 |          6.09 / 7.40 |         5.48 / 6.37 |

The first production FASTA comparison moved in opposite directions across the
two windows. In a separate recheck with two fresh processes per arm and 39
measured updates per window after 20 warmups, wide medians were 21.19 and 21.23
ms. Replacement medians were 21.30 and 19.79 ms. V8 traces showed similar
deoptimization counts and varying GC pauses. All six GFF3 outputs and both FASTA
strands matched the pinned row engine on opening, wide, and replacement fixtures
where applicable.

The fully packed GFF3 input took 15.66–15.70 ms on the loaded window before
packing costs. Packed gathering allocated most of the sampled 27.7 MB per
update, versus 7.7 MB for ordinary nested inputs. A scratch list gather computed
offsets first and wrote indices directly to a sized typed buffer. It reduced
packed execution to 12.59–12.77 ms, still above the ordinary path. A separate
trial skipped inherited columns overwritten by named Flatten. It saved about 0.5
ms on packed input and ordinary-input timings overlapped. Both trials matched
the row engine. Sharing inherited list selections is a larger opportunity than
further tuning how those copied indices are written.

### Sharing packed list selections

A scratch variant of the shared list gather kept the source offsets, child
indices, and values. Each gathered list owned one selection from its output rows
to the stored list rows. Repeated gathers resolved their selections against the
same stored rows. The public constructor and its validation stayed the same. The
list storage helpers owned the extra indirection, so Flatten, Project, and
snapshot reads used their ordinary entry points.

The two 2 Mb GFF3 windows and the opening fixture matched all six ordered
outputs from `d9c18e8fa`. A composed gather also matched the copied layout for
repeated children, reordered rows, empty lists, absent rows, explicit undefined,
and null padding. The original publication remained readable after a later
gather. The six-frame parity audit passed with the overlay loaded.

Three fresh processes per arm ran 29 updates after 17 warmups on Apple M5 and
Node 26.8.1. Prepared publication reused the inputs. In a separate run, each
update packed the parsed input, published it, and read every row from all six
collectors. Values are pooled median milliseconds.

| Window and boundary                | Pinned row | Ordinary columnar | Copied packed | Shared packed |
| ---------------------------------- | ---------: | ----------------: | ------------: | ------------: |
| Loaded, prepared publication       |       8.68 |              7.84 |         15.94 |         11.18 |
| Neighbor, prepared publication     |       5.35 |              5.27 |          9.31 |          6.85 |
| Loaded, packing                    |       0.00 |              0.01 |          6.28 |          6.29 |
| Neighbor, packing                  |       0.00 |              0.01 |          4.48 |          4.36 |
| Loaded, full readback              |       0.02 |             22.45 |        335.02 |        368.97 |
| Neighbor, full readback            |       0.02 |             13.19 |        203.42 |        223.75 |
| Loaded, parsed input to readback   |       9.81 |             31.28 |        357.03 |        386.69 |
| Neighbor, parsed input to readback |       5.80 |             19.00 |        217.33 |        235.58 |

On the loaded window the prepared p95 was 9.13 ms for ordinary input, 24.66 ms
for copied packed lists, and 12.58 ms for shared lists. In a separate stage
trace the final packed exon Flatten fell from 11.37 to 7.77 ms. Sampled
JavaScript allocation per prepared update across both windows was 7.70 MB for
ordinary input, 27.66 MB for copying, and 12.05 MB for sharing. The six loaded
publications referenced 555,884 bytes of distinct ArrayBuffer backing with
copying and 526,120 bytes with sharing.

Readback profiles put most of the packed cost in recursive record
materialization. Each of the three transcript collectors includes the nested
child lists. Reading each of those collectors took about 105 ms with copying and
117 ms with sharing in the profile. Ordinary columns retain the parsed nested
values, and the row executor has already built its output records. Full readback
forces every published field. Data consumers that read selected columns will
have a different cost.

Keep ordinary GFF3 inputs. Sharing removed much of the copying and allocation
from packed publication, but packed execution and packing still cost more. The
extra list read indirection also increased the full-readback cost. The variant
stayed in the scratch overlay.

### Standalone pre-Core recheck

On `51e0dcac7`, 108 tests across the dataflow, benchmark, and shared-expression
suites passed. TypeScript checks passed for all three affected workspaces. The
paired synthetic fixtures matched the pinned row engine across default ordinary,
wide ordinary, and wide typed inputs, including replay and coverage window
replacement. The historical comparison loaded the columnar engine and host
compiler from `fc8e73d31` through the same harness.

The wide ordinary workloads had 144,000 signal rows, 144 coverage samples with
180 segments each, and 11,200 nested parent rows. Each configuration ran in two
processes per revision with three warmups and 21 measured updates. Values are
the midpoints of process medians in milliseconds.

| Wide ordinary operation       | Pinned row | Columnar baseline | Current columnar |
| ----------------------------- | ---------: | ----------------: | ---------------: |
| Signals, prepared             |       9.10 |              7.74 |             6.14 |
| Signals, parameter replay     |       6.75 |              6.63 |             4.78 |
| Grouped coverage, prepared    |       7.81 |              8.02 |             4.79 |
| Grouped coverage, regroup     |       6.72 |              7.26 |             3.93 |
| Grouped coverage, replacement |       5.78 |              6.48 |             3.27 |
| Nested expansion, prepared    |       1.62 |              1.80 |             1.16 |

Default ordinary execution and wide typed execution also favored the current
columnar engine on all three fixtures. The typed harness prepares numeric
columns before submission. The measured scope is the standalone engine and its
collectors. Core callers, renderer preparation, and presentation still need
their own measurements at cutover.

### Test-scoped Core probe

The probe runs two real headless unit views that share a CSV source. Its lookup
reads a relation derived from a parent-owned named dataset. The ordinary Core
row engine runs the same authored fixture for comparison.

- The real URL and named sources feed a single batch adapter. The adapter reads
  source success after Core finishes its completion fan-out, and packs each
  physical file separately. A stable Core streaming job settles the graph,
  installs all changed endpoints, then notifies consumers. Named data requests a
  synchronous flush at the enclosing transaction boundary.
- The existing expression compiler supplies helper functions and mapping refs.
  Both generated and scalar evaluators receive the captured helpers. The binding
  subscribes to real scoped refs and submits their values within the same
  settlement as ingress updates. A width-dependent range reruns the scale
  expression while the size scale domain stays fixed.
- The real scale reads field values through the test collector in logical column
  order. The public bounded read copies only one result and reads one additional
  row to detect truncation. The picking controller consumes controlled
  framebuffer IDs. Replacement invalidates an in-flight pick before observation,
  and reusing the same pick ID resolves the new snapshot.
- Removing one view disposes its graph handles, including its subscription to a
  parameter owned by the surviving parent. Updating that parent ref after
  removal and updating the sibling's scope both succeed. The sibling continues
  to consume the shared source.

The two engines matched initial rows, the width-driven mapping update, and the
final results of a batched named-data and scoped-parameter change. The probe
published both changed branches together. The row control may reload CSV for
parameter replay, so the comparison waits for source readiness as well as the
reactive propagation barrier. The columnar probe separately checks child
failure, successful empty side input, and a ready empty collector.

In 15 diagnostic repetitions of each test on Node 26.8.1, median CPU-side
elapsed times were about 2 µs per packed fixture block, 21 µs per graph
settlement, 2 µs per column domain scan, and 13 µs for a public read limited to
one row. These timings describe the three-row fixture. They serve to separate
adapter costs from graph work. The picking check covers the Core controller and
snapshot handoff with a simulated framebuffer result.

The test used the existing graph API. The probe owns the fixture topology, the
batch adapter, and the collector adapter in one test file. A later Core
implementation still needs to elaborate general view graphs and connect snapshot
revisions and column readers to actual renderer resources.

## 2026-11-28

### Production boundary review

The subagent review supported one whole-engine cutover. It found that the
proposed collector contract exposed columnar storage in the row-only milestone.
The revised boundary starts with Core's read operations and pins the verified
row refactor as the end-to-end control. The review also traced early replay
through direct `values` edges. Keeping current values and replay timing distinct
per consumer lets one graph handle both scoped refs and produced values. The
same settlement boundary can take completions from future async subgraphs.

The probe's controlled pick succeeded. The production renderers can reuse an
actual picking buffer across reads, so the mapping needs the buffer's lifetime.
The cutover checks now cover cached picks, hidden value producers, and package
imports in a consumer outside the workspace.
[Boundary design](core-dataflow-boundary.md) ·
[Cutover checks](verification.md#core-cutover)

### Row-only readout

Core's view, scale, rendering, picking, and embedding reads now use
`DataReadout`. The row collector implements it directly. Render preparation
borrows existing facet arrays and keeps the current attribute and glyph writers.
The view binding supplies domain-sensitive dependencies to Core's scale code.
The implementation adds 62 net production source lines including the type
declaration. App's row execution callers still have the collector entry point.

The Core suite passed 4,458 tests with one skip and two todos. The composed
facet case keeps an empty child range while the surviving facet's expression
encoding contributes to the scale domain. The headless probe, selection restore,
and renderer tests passed. Core type checking, changed-file lint, and release
policy checks passed. The refactor has no changeset.

The before/after GFF3 comparison used `a47f80737` and the row readout revision
with the same cached GENCODE v43 chr5 BGZF/TBI data. The harness used the actual
Core GFF3 source and the six WebGL mark delegates. It captured typed vertex data
at the buffer upload boundary. Logical rows, record ID lookups, non-ID attribute
hashes, and vertex counts matched for both windows. The measured region was CPU
preparation, including glyph and vertex writing.

| Window      |  Before median | Readout median |
| ----------- | -------------: | -------------: |
| Opening     | 10.82–10.84 ms | 10.83–10.86 ms |
| Replacement |   5.80–5.83 ms |   5.81–5.91 ms |

These are ranges of medians from two paired runs on Apple M5 with Node 26.8.1.
Each run alternated arms for 25 measured iterations after eight warmups. The
matching attributes occupied 8.69 MB for the opening window and 5.22 MB for its
replacement. Separate V8 allocation samples attributed 0.72 and 1.17 MiB per
window to preparation before the refactor and 0.82 and 0.88 MiB after it. The
delta changed sign when the arm order was reversed. The samples could not
resolve a change in JavaScript allocations. The timing and sampling excluded GPU
upload and presentation.

The detached `tmp/columnar-row-baseline` worktree pins the verified readout
revision for the later Core cutover comparison.

### Binding prerequisites

Deferred replay now lives on a consumer binding in `Graph`. The graph compares
the values the operator used with the latest accepted values. It reports a
pending revision to the host and accepts an explicit request for that revision.
Tests cover a host parameter, multiple consumers of one `values` output, a
superseded timer, and same-pass consumption of a new value on fresh upstream
data. Equal and failed value production retain the accepted value without
changing timer requests. The production Core binding will own timer lifetime.
[Replay tests](../../packages/dataflow-bench/src/reactiveInputs.test.js)

The packaging probe installed a real Core tarball outside the worktree. The
first relocation exposed relative specification type paths and Vega accessor
typing differences. Core's pinned `vega-util` expects sort accessors with
metadata. Stack and Window now use its `accessor` helper, as Collect already
does. Relocating the type imports made the existing declaration build work.

A temporary import of the engine through Core's root, `minimal`, and `full`
entries exercised a source-to-collector settlement from the installed tarball.
The consumer type checked an actual `Graph` call and rejected a string replay
revision. Chromium exercised the same graph through the packaged browser bundle.
The browser bundle expects a browser DOM, so the initial Node import of that
entry failed at `HTMLElement`. The final layout has one source tree under Core
and the private workspace still supplies the Node bench entry.

The final tarball passed runtime and type checks from a second offline consumer
with no private workspace package installed. The Core and benchmark suites
passed 4,532 tests, and the Node fixture produced its three expected revisions.

### Authored eager Core binding

The headless integration path now uses Core's authored view hierarchy and a
single graph. The binder resolves inherited inputs, named declarations,
published relations, side lookups, scoped expressions, and `values` producers.
An ingress adapter receives file batches from existing eager loaders. Core's
scheduler settles accepted sources and values together. Each view keeps its
readout endpoint across publications. The graph validates surviving dependencies
before releasing handles on subtree removal. Shared named inputs stay alive
while another view owns them.

The hidden producer test exposed an initialization ordering bug. Loading the
first source and settling immediately could let a debounced filter consume the
producer's initial empty value even though the producer was about to load. The
binder now submits the initial eager publications together. Later updates flow
through Core's scheduler in their ordinary transactions. Tests cover separate
timer deadlines, new input consuming the pending value, cancellation on removal,
ready empty results, and loader error cleanup.

The authored CSV and named-data fixture matched the pinned row checkout at
`79098b094` in a separate Node run. Domains and rows agreed on initial load,
after a width change, after jointly replacing the named table and changing
parameters, and after removing one view and replaying the sibling. The row
reference reloads URL data during some replays, so the comparison awaited source
readiness in addition to the synchronous propagation barrier. The Core and
benchmark suites passed 4,534 tests. Core type checking, changed-file lint, and
release policy checks passed.

This stage exercises the eager host binding through a headless entry point.
Native renderer range reads, authored-key lookup, lazy coverage, locus rewrites,
App consumers, and live insertion and visibility refresh still need cutover
work.
[Integration fixture](../../packages/core/src/data/columnarCoreProbe.test.js)

### Native WebGL preparation

WebGL prepares attributes directly from settled column blocks. All mark
delegates use the shared geometry builders, which preserve logical selection
order and collect one vertex range per facet across its blocks. Single-field
encodings use the existing field binder and the same normalization, categorical
indexing, color packing, and position conversion as row inputs. Text reuses its
bound field reader for the character count and glyph writer. Accessors that need
records share a materialized record for the current physical row. The regression
tests cover repeated selections, an unused column that would fail on
materialization, record-dependent access, and the authored location of a missing
field.

The GFF3 check exercised the six authored annotation marks on the same opening
and replacement 2 Mb windows of cached GENCODE v43 chr5 BGZF/TBI. Each arm used
Core's ordinary row lazy source. For the native arm, the harness packed each
mark's settled rows into one block per facet outside the geometry interval. The
audit compared logical rows, requests, publications, vertex counts, and non-ID
attribute hashes against the pinned row revision `79098b094`. The current row
and column arms also produced identical picking ID buffers when fed the same
publication.

| Window      | Pinned row median | Current row median | Native column median |
| ----------- | ----------------: | -----------------: | -------------------: |
| Opening     |    10.99–11.12 ms |      9.63–10.04 ms |       10.73–11.45 ms |
| Replacement |      5.99–6.14 ms |       6.32–6.37 ms |         7.05–7.19 ms |

The ranges are medians from two rotating-order runs on Apple M5 with Node
26.8.1, each with 25 measured iterations and eight warmups per arm. Opening
preparation was comparable to the pinned revision. Native replacement
preparation was 15–20% slower than the pinned row control. The harness's
separate row-to-block packing took 14.27–14.31 ms on open and 8.31–9.13 ms on
replacement. These timings exclude GPU upload and frame presentation.

The V8 CPU profile attributed more native preparation time to typed-array vertex
writes than to block-bound attribute updates. In two allocation samples taken in
opposite arm orders, pinned row preparation sampled 0.56 and 1.25 MiB per
window, and native preparation sampled 0.80 and 0.49 MiB. The order-dependent
reversal leaves allocation impact unresolved. Use a native end-to-end source
publication to evaluate whether skipping row construction lowers overall time
and allocation.

The browser still uses row execution by default. Lazy/locus source binding,
browser upload and picking checks, WebGPU and immediate rendering, and App
consumers remain part of the cutover. The Core and benchmark suites passed 4,537
tests. Core type checking, changed-file lint, and release policy checks passed.
[WebGL builders](../../packages/core/src/rendering/webgl/gl/dataToVertices.js)

### Eager browser proof

A test subclass selects the eager columnar graph at the data initialization
step. The ordinary embed performs imports, view preparation, layout, WebGL
uploads, drawing, GPU picking, and disposal. The browser and headless tests
share the authored CSV and named-data fixture. The browser gives the marks fixed
dimensions and domains so it can sample known pixels in the live canvas.

Chromium with SwiftShader rendered the same red points and returned the same
records from the WebGL picking buffer on the columnar candidate and the pinned
row checkout at `79098b094`. Increasing the scoped filter cutoff removed the
first point and its pick while the second stayed visible and pickable. The
columnar run used a `ColumnarReadout` and had zero row collectors. The public
embed still starts the row graph by default.

Run the paired test with the restart Playwright suite and set
`GENOMESPY_PINNED_ROW_URL` to the pinned checkout's Core dev server. The eager
proof leaves the existing row-to-block ingress for CSV decoding in place. The
next browser check needs lazy coverage and locus binding for GFF3.
[Chromium test](../../packages/core/tests/columnarEager.playwright.js)

All 27 browser tests passed. The first full run had four WebGPU font-load
failures because the linked renderer's font was outside the worktree Vite
server's file allowlist. The rerun used a local server that allowed that
specific font file. The Core and benchmark suites passed 4,537 tests, and Core
type checking, changed-file lint, and release policy checks passed.

### Lazy GFF3 browser proof

The columnar binding now attaches existing lazy loaders through the same
file-batch ingress as eager sources. Startup and invalidation leave the output
pending until the loader publishes coverage. A successful publication settles in
the loader's existing completion transaction, so a transform failure reaches
Core's source status. Viewport waits and loading indicators use the graph's
source dependencies, including side relations and produced values.

The authored GFF3 spec required list-shaped source rows, Flatten, Pileup, and
locus rewrites. The browser also required text measurement and label layout for
the generated axis and legend. The binding supplies the existing kernels with
Core fonts, layout, scale mapping, and chromosome offsets. Both binders use the
same locus rewrite.

In Chromium with SwiftShader, the authored GENCODE v43 chr5 example matched the
pinned row checkout at `79098b094`. The source served the same cached BGZF/TBI
byte ranges used for earlier GFF3 work. The columnar embed had no row
collectors. Live canvas PNGs and logical transcript records matched in all three
phases.

| Phase         | Loaded window               | Transcript records | Window requests during phase |
| ------------- | --------------------------- | -----------------: | ---------------------------: |
| Open          | 1,056,000,000–1,058,000,000 |                549 |                            1 |
| Covered pan   | 1,056,000,000–1,058,000,000 |                549 |                            0 |
| Window change | 1,058,000,000–1,060,000,000 |                359 |                            1 |

Both builds picked transcript `ENST00000355841.7` before and after the covered
pan, and `ENST00000520758.1` in the replacement window. The small checked-in
Tabix fixture exercises an empty replacement, explicit invalidation of a visible
transcript, and a processing failure surfaced through the viewport readiness
wait. The proof uses the test bootstrap. Public embed still selects row
execution, and lazy decoders still emit rows that the ingress packs.
[Chromium regression tests](../../packages/core/tests/columnarGff3.playwright.js)

The first small-fixture pick landed on the exon drawn over the transcript in
both engines. The regression now picks the transcript beyond the exon and checks
that explicit invalidation clears that hit while the next window is pending.
WebGL uses the readout revision to drop invalidated geometry while retaining the
old row buffer during an in-flight eager reload.

The Core and benchmark suites passed 4,538 tests, and the Chromium suite passed
all 29 tests with the linked font available. Four focused browser tests passed
again after the final invalidation guard change. Core type checking,
changed-file lint, and release policy checks passed.

### Offline example inventory

The shared inventory contains 266 examples. The offline selector from the Core
example suite evaluated 238 and left 28 external or dynamic URL examples for
browser validation. The pinned row worktree at `79098b094` initialized all 238.
The restart initialized 217 before extending the operator registry. Of those,
196 deterministic cases matched ordered records, facet keys, and resolved scale
domains. Twenty randomized cases initialized on both paths and one case had
pending headless data. The comparison excludes runtime picking IDs. Six initial
facet differences were empty default buckets retained by the row collector.
Removing that empty placeholder from the comparison preserved all named facet
keys and counts.

The first paired run exposed 35 teardown failures. Legend entries and gradient
sources owned scale listeners that were registered on the view's lifetime.
Closing a bound graph removed source handles before the view released those
listeners. A transaction around graph disposal still allowed publication from
later scale teardown. Registering the listeners with their source fixed all 35
cases. Two authored examples now exercise disposal after reading the scale
mapping.

The first 21 binding failures were dendrogram (4), two-axis displacement (4),
selection filters (3), coverage (3), regex fold (2), and one each for sequence
flattening, one-axis displacement, categorical coverage, scored labels, and set
intersection. These counts are the first failure per example.

The binding pass reused the existing operators for coverage, categorical
coverage, regex fold, sequence flattening, set intersection, dendrogram, and
one-axis displacement. Dendrogram uses the same host output declaration path as
`values`. Interval and category filters reuse Core's selection test expression.
Record-based selection filters still need a shared identity binding across the
producer and consumer.

After these changes, 233 of 238 offline candidates initialized in the columnar
graph with clean teardown. All 208 ready deterministic cases matched their
pinned row records, facet membership, and resolved scale domains. Twenty-four
randomized cases passed startup. The multi-URL BigWig example remained pending
in the headless run because it depends on lazy loading. Four examples still need
two-axis displacement, including keyed placement and animation. One needs scored
labels with viewport geometry and domain contribution rules.

The authored six-frame translation example ran through the real indexed FASTA
source in Chromium with cached chr7 ranges and no row collectors. Both builds
requested the same bytes. On opening and on a pan to a new window, the visible
canvas frames matched byte for byte. The two strands each published 6,998
matching translation records in both windows.

The browser sweep exposed an axis layout race on the basic point example.
Tracing the x-axis operator showed the axis length move from 908 px to zero
during a relayout, although the completed layout had a 903 px axis. The binding
now captures the length at Core's `layoutComputed` event and keeps scale mapping
as a separate reactive input. The bottom axis retained all nine ticks in
Chromium, and the visible frame matched the pinned row build. A regression test
resizes the viewport and checks that the ticks survive the reflow.

The paired Chromium sweep used a fixed 960 × 680 viewport, WebGL raster export,
and the same local asset bytes. Of the 208 ready deterministic offline cases,
177 initially matched, seven differed, and 24 had no paired capture. The seven
differences all came from layout updates sent through the row flow handle. They
were six examples with missing facet headers and one with missing grid
separators. Core now accesses the loader declared by the view through either
runtime, including when controlling legend range updates. All seven differences
matched on rerun. Six initial timeouts also matched when retried, bringing the
total to 190 byte-identical raster exports.

Seventeen cases requested external fonts and remain outside the offline raster
comparison. `surround-acid-test.json` reached raster export but timed out in
both builds, including an isolated retry. The final headless sweep held at 233
initialized cases and 208 deterministic matches. All 4,542 Core and benchmark
tests and five focused Chromium tests passed. Core type checking, changed-file
lint, and release policy checks passed.

### Two-CSV Core failure and recovery

The authored headless Core regression reused the PoC's two URL inputs, Project,
Aggregate, and child Formula failure. Each CSV contributed different values to
the same groups. Both layouts used the URL decoders, the columnar view binding,
and the embedding read API.

With either one shared Aggregate or independent Aggregates, the healthy child
published fresh values during the other child's failure. The failed readout was
unavailable, and the propagation error pointed to the child Formula. A failure
in a Formula above the fork made both reads unavailable and pointed to that
shared declaration. A later parameter update restored both outputs without
rebuilding the graph or changing the binding.
[Core regression](../../packages/core/src/data/columnarCoreProbe.test.js)

The existing binding carried the isolated graph's failure semantics through the
Core readouts in both layouts. The test covers eager URL data and parameter
replay. Lazy window processing has its own coverage checks.

### Live columnar subtree insertion

Core's existing view initializer now adds live subtrees and first-show views to
the columnar graph. An inserted view inherited the parent Formula and the
accepted input from both CSV files. A parameter update recomputed both views,
including the inserted view's own `values` output. After removal the original
view still replayed, the removed readout stopped notifying, and the opening
requests were the only CSV fetches.

Attaching the endpoints immediately exposed a timing bug. Replay in a surviving
view ran the inserted view's `measureText` operator while its font was pending.
Keeping the new collectors and value outputs pending until their fonts and
initial source loads are ready fixed the regression while existing views
continued settling. Activation evaluates the new endpoints in one pass so a
processing failure rejects the insertion. A failed URL-backed transform rolled
back its subtree and source, and a subsequent insertion using that URL
succeeded.

Chromium picked the inserted WebGL point and matched the previous frame samples
after its removal. The probe used a second declaration of an existing CSV source
in the browser and inherited the parent's source in the headless run.

The Core and benchmark suites passed 4,548 tests, and all five focused Chromium
tests passed. Core type checking, changed-file lint, and release policy checks
passed.

### Faceted WebGPU, Canvas, and SVG parity

A facet read now identifies a sized row sequence in one publication. The row
collector lends its arrays and the columnar readout traverses immutable blocks
in logical order. WebGPU gathers each occurrence into its packed array and
builds x indexes over intervals in that array. This keeps zero-length placement
ranges aligned and avoids a second per-facet row array. Its mark adapter still
builds typed channels from those packed records. Canvas and SVG share their
existing draw loops and prepare an indexed array only for each requested facet,
reusing it for the life of the publication.

The paired browser fixture used a three-column facet with the middle child
filtered to empty. A replacement emptied the first child, populated the middle
one, and changed the final child's picked record. WebGPU and Canvas returned the
same picks as the pinned row build at `79098b094`. SVG put the two visible
points in the same cells on both builds before and after replacement. The
placement test also exercises an explicit topology with a missing facet, and the
x-index tests check conservative search ranges inside a packed interval with a
nonzero start.

The paired WebGPU and Canvas frame captures were byte-identical for each
renderer before and after replacement. The Core and benchmark suites passed
4,549 tests and all seven focused browser tests passed. Core type checking,
changed-file lint, and release policy checks passed.

### App keyed selection and provenance

The App bridge now uses `DataReadout` for saved record selections, expansion
origins, and intervals derived from an origin record. Core's shared key index
validates the same fields and tuples on both engines. The columnar index reads
the key columns and stores logical row positions. It materializes a matching
datum from the snapshot and releases the index when a new publication arrives.

The App regression saved a nested composite key from a faceted spec, replaced
the named data, and replayed the saved entry on both engines. The selection
resolved to the replacement record in a different facet. A filtered duplicate
was excluded from the index, and visible duplicates across facets produced the
existing diagnostic.

Running App tests against the linked Core workspace initially split Core's
registrations and scope identities between module instances. Inlining Core in
App's Vitest dependency graph made both registries consistent and resolved the
legend and scoped-title test failures. The next integration slice still needs
the App sample sources and grouped tracks.

The App, Core, and benchmark suites passed 5,268 tests. App and Core type
checking, changed-file lint, and release policy checks passed.

### Remaining Core compatibility bindings

Core now binds two-axis displacement, scored labels, and shared-record selection
filters. Comparing Core's transform registry with the columnar binder also
exposed Sample, FlattenDelimited, FlattenCompressedExons, FlattenCigar,
AlignmentMismatches, RegexExtract, CoordinateLookup, and explicit genomic
linearization. The operators already existed in the standalone engine. The
offline inventory had missed most of these because their authored examples
depend on external files.

Both displacement routes now use one solver and frame step. The controlled clock
test matched row offsets at each sampled frame and after replacing and
reordering keyed input. A previously published columnar snapshot kept its
initial neutral offsets. The authored displaced-label example reached a settled
Chromium layout on both engines. All ten label offsets agreed within 0.1 pixels.
Scored-label replay respected the shared zoom with an unfiltered layer present,
and shared IDs reached the selection filter as well as non-picking mark
predicates.

The coordinate lookup test initially requested coverage ending at 10 for an
index scale spanning the inclusive values 0 through 10. Both engines correctly
kept the read unavailable because the corresponding continuous domain ends
at 11. The corrected test verifies one published window, a pending viewport on
zoom, and recovery after a second publication. Carrying the covered domain with
the raw side publication keeps coverage and revision aligned even when a side
transform changes the lookup rows.

The authored DynSeq browser check then exposed a second issue. Zooming within
the loaded window reran the coordinate lookup and changed the publication
revision. The graph now distinguishes parameters that only control readiness. A
target-domain change inside coverage retains the publication, while a change
outside coverage marks it pending. With cached FASTA and BigWig responses, both
WebGL routes published identical DynSeq records on opening, covered zoom, allele
replacement, and loading a new 350-base window.

Both engines opened all 238 offline specs. All 213 deterministic initial outputs
matched the pinned row baseline after ignoring the row collector's empty default
bucket on the pending multi-BigWig facet. This compares readiness, published
records, facet membership, and domains before browser layout. All 25 randomized
examples opened. A shared random seed did not make their records identical when
the engines evaluated independent expressions in different orders. These cases
still need checks against their behavioral contracts for cutover. Twenty-eight
externally loaded cases were outside the offline sweep.

The App, Core, and benchmark suites passed 5,275 tests. Seven existing Chromium
tests passed in addition to the authored displacement check. Type checking for
Core and App, changed-file lint, and release policy checks passed.

### SampleView columnar integration audit

A temporary headless probe used the real SampleView and columnar binding. Detail
rows arrived in the expected sample facets. Implicit sample IDs came from the
existing sample domain. Explicit identity was absent until
`ensureSampleIdentity()` ran the App-owned row chain. The generated sample label
readout was empty, a point-at-locus lookup missed a published sample row, and a
visible aggregate track failed to bind `mergeFacets`.

The remaining callers are explicit identity loading, the generated sample,
group, and metadata datasets, aggregate-track binding, and the three attribute
reads. App's metadata readiness gates and keyed provenance can keep using the
shared Core readiness and readout interfaces. The summary case needs explicit
sample partitioning before the merge, ordered cohort membership from App, and a
facet-local binding for the documented `sampleCount` expression name. The
standalone Merge, Coverage, and Formula test already verifies the denominator
with a member that has no rows in the window.
[App integration inventory](core-dataflow-boundary.md#app-integration-required-for-cutover)

### Independent Core checkpoint review

The reviewer traced publication, picking, lazy coverage, and disposal through
the two checkpoint commits. The restart keeps one graph responsible for
dependencies and publication. Shared readouts keep provenance and rendering
outside execution, and the two displacement bindings share one solver.

A callback already copied into the animator's current frame could run after its
owning view was disposed. The controlled-clock test now removes the view from an
earlier callback in that frame and checks that placement cannot reschedule. Both
binders now use the same validation for nested side-input transforms and
transforms that cannot consume inherited facet data. Keyed displacement remains
the supported way to retain placement across membership changes in a new
publication.

### App integration through the columnar binding

The App milestone migrated attribute reads, then generated sidebar data, then
explicit sample identity and summary tracks. Point and interval readers use the
publication's facet iterators. Sidebar datasets are written at their owner, so
updates can arrive before a hidden view binds a source. New metadata children
await the same Core initialization as other view mutations. Explicit sample
identity loads before dependent track URLs and fails the insertion if its source
cannot publish. The App lifecycle tests exercise metadata replacement and
threshold grouping from a locus-backed attribute followed by undo, with both
engines.

The summary branch is Collect followed by the existing MergeFacets, with one
App-owned input for the ordered membership. Summary layout and execution use the
same nonempty group paths. Unlike the PoC's special executor for this region,
the ordinary graph settles source replacement, membership changes, and
expression replay. A rowless cohort member remains in the denominator. The
review caught inherited locus encodings that the columnar binder was validating
before rewrite. The merge now uses the bound detail view's linearized field. The
review also caught display-name fallback on an omitted field and late sample
identity after disposal. Both are handled before publishing cohort state. A
missing facet-scoped expression value produces a diagnostic.

In Chromium with recorded inputs and both routes from the current worktree,
ChromHMM's WebGL captures matched byte-for-byte on startup, covered zoom, window
replacement, regrouping, and undo. Undo restored all 1,764,028 summary rows from
the replacement window. The first restore check sampled the row route before its
animation-scheduled update. Waiting for the new summary revision in both routes
made this check compare the accepted publications. One through-fence trial
measured 2.11 s row and 4.98 s columnar on startup, 1.93 s and 4.97 s on window
replacement, 1.30 s and 0.99 s on regrouping, and 1.87 s and 1.02 s on undo.
This was a parity run with incidental timing. It makes the source-to-summary
path during window replacement worth profiling in repeated runs.

ASCAT S96 and S100 each published the same 9,696 sunrise cells with matching
coordinates and scores before and after gamma changed from 0.55 to 0.65. Waiting
for the new eager grid revision was necessary on the row route. The single
through-fence timings were 183 ms row and 41 ms columnar for S96, and 194 ms and
43 ms for S100. Run repeated measurements against the pinned row build before
drawing performance conclusions.

The full Core, App, and benchmark suites passed 5,285 tests. The focused summary
and graph expression suites also passed after adding the shadowing and
missing-facet-value checks. Type checking, changed-file lint, release policy
validation, and the seven Core Chromium tests passed.

### Reusing expanded Cross columns during ASCAT replay

A gamma update changes the segment ratio while leaving the candidate grid and
segment count fixed. Cross now retains one primary expansion per live input
block, keyed by the right-hand row count. It creates a fresh column map for each
publication, preserving the prior snapshots.

Across 24 Chromium updates after warm-up, the implemented primary cache took
15.5 ms through WebGL completion on S96 and 15.6 ms on S100. The preceding
browser runs of the unmodified binding measured approximately 30 and 30–32 ms.
Both heads published the same 9,696 positions and scores at gamma 0.55 and 0.65
using recorded inputs. The composed Cross regression verifies sharing through a
same-cardinality replacement and correct values after the side size changes.

The second change compares each compact side column with the previous one and
reuses its expanded column when the ordered values match exactly. This saves the
copies for allele fractions and weights in ASCAT. Comparisons retain the
difference between signed zero values. The regression checks signed zero, NaN,
column identity, and an earlier snapshot after replacement.

With both changes, the browser medians were 12.2–13.7 ms on S96 and 15.7–16.0 ms
on S100. In paired runs with foreign-column reuse disabled, the same build took
14.1 and 18.1 ms respectively. The incremental timing gain is smaller than the
primary cache's gain. Cell positions and scores agreed at both settings. The
earlier scratch test that delayed allocating Aggregate child maps showed no
consistent improvement, so Aggregate was left out of these changes.

### HCC1954 VCF records

HCC1954 reproduced `Columnar input requires plain records` in Chromium with the
authored spec and recorded VCF and copy-number responses. The shared VCF decoder
materialized `SAMPLES` on the library's `Variant` instance and passed that
instance to the dataflow. The decoder now uses the parser's serializable VCF
fields and adds `SAMPLES` to the plain record. The columnar converter keeps its
plain-record check. The decoder regression verifies that the parsed fields and
samples can be packed into columns.

The row and columnar App routes both loaded the two recorded sources and
produced identical WebGL captures. Their two structural variant layers contained
1,984 and 992 items, and the copy-number layer contained 1,189. Include this
example in the cutover inventory as a browser check for eager compressed VCF.

### ChromHMM viewport domains

Chromium ran three alternating App pairs against the pinned row checkout
(`79098b094`), with the same recorded BigBed inputs, viewport, and WebGL
completion fence. Each trial started a fresh page. Detail and summary counts
agreed at all five checkpoints, and the first pair's frames matched byte for
byte, including the covered zoom and provenance restore.

| Operation          | Pinned row before (ms) | Columnar before (ms) | Pinned row after (ms) | Columnar after (ms) |
| ------------------ | ---------------------: | -------------------: | --------------------: | ------------------: |
| Startup            |                  2,334 |                5,122 |                 2,169 |               2,353 |
| Covered zoom       |                    7.9 |                 10.4 |                   6.8 |                 9.9 |
| Window replacement |                  1,966 |                5,030 |                 1,973 |               2,127 |
| Regroup            |                  1,340 |                1,001 |                 1,299 |               1,003 |
| Undo               |                  1,938 |                1,041 |                 1,658 |               1,011 |

Separate CPU profiles attributed 2.70 s of startup and 2.96 s of replacement to
viewport-domain scans. Most of that time went into reconstructing rows that the
scale only needed a few fields from. BigBed block decoding accounted for roughly
0.10 s, source packing 0.05 s, graph settlement 0.86–0.90 s, and layout plus
render preparation 0.48 s. The explicit draw and fence interval was similar
between engines during startup and replacement. CPU profile totals are sampled
inclusive times and can overlap.

Viewport scans now use the same column accessor binding as WebGL geometry. They
bind target and constraint fields once per block; expression accessors still
receive a shared materialized record when needed. The row and columnar scans
share interval matching and normalize descending viewport domains. Regression
coverage includes a reversed viewport, both interval modes, a missing interval
endpoint, and an expression target. Repeating the paired run preserved the same
counts and all five byte-identical frames.

### Source failures at the cutover boundary

The ordinary Canvas embed tests caught a difference the headless proof had
accepted. An eager request error aborted the whole embed. Columnar now keeps
failed endpoints unavailable and lets the loader's existing status entry present
the error. If settling newly loaded URL data encounters a transform error, the
loader reports it as a processing outcome with the affected spec property.
Parameter-only failures still use the reactive error boundary.

An experiment that activated each source as soon as it loaded broke startup for
a hidden value producer with debounced consumers. Keeping the initial settlement
batch preserved that behavior. Existing live embed tests cover a shared request,
independent primary and side requests, retry, disposal, and processing errors in
Formula and Aggregate.

### Ordinary browser parity

Both checkouts initialized the 238 offline examples. The 212 ready deterministic
cases matched ordered records, facet keys, and scale domains, and 25 randomized
specs initialized. The multi-URL BigWig example remained pending headlessly,
with an extra empty default bucket in the row readout. The full external
inventory and behavioral checks for randomized specs remain release acceptance
work.

In Chromium, the ordinary entries matched frames and track counts for HCC1954,
ClinVar, DepMap, PISA, and HG002 using recorded inputs. HG002's repeated pick
returned the same read in both builds. GFF3 matched records, frames, and picks
on startup, covered zoom, and window replacement. Six-frame translation matched
records and frames on startup and window replacement. DynSeq matched published
records after covered zoom, allele replacement, and loading a new window. App
startup and gamma replay matched the 9,696-cell scores for both ASCAT samples.
The paired ChromHMM runs above cover regrouping and undo.

The Core Chromium suite passed all 33 tests, including the paired WebGL, WebGPU,
Canvas, and SVG cases. Four WebGPU text checks initially failed because Vite
denied a font path outside the worktree. Linking each checkout's own renderer
resolved those failures without source changes.

### Columnar by default

Core and App now use the columnar graph in ordinary embeds. Browser fixtures
exercise the same entry points, and parity fixtures use the pinned row worktree.
The App no longer registers the old summary transform at runtime. The remaining
row machinery still supports headless tests and shared source and view lifecycle
code. Its retirement is a separate cleanup milestone.

The Core, App, and dataflow benchmark suites passed 5,289 tests. The lean bundle
check passed. An isolated consumer installed the Core tarball and verified
named-data replacement and parameter replay through the root, `minimal`, `full`,
and prebuilt `browser` entries. TypeScript resolved the typed entries and the
documented format, source, and renderer imports.

The post-switch review caught a processing error assigned to a healthy lookup
side source. Both sources had loaded successfully, and dependency traversal
reached the side first. Primary lineage now takes precedence when both are
eligible, with regressions for a failing Formula and Aggregate after Lookup. The
follow-up plan covers how to retain branch-local failures when consumers share
one successfully decoded source.

A final ChromHMM pair used ordinary App startup in both worktrees. All five
WebGL captures and record counts matched again, including regrouping and undo.
The columnar run took 2.29 s on startup and 2.08 s on replacement. Earlier
alternating trials provide the timing distributions.

### Source lines at the default switch

The comparison uses local `master` at `ade9bb42c` and the switch commit
`7e2ed235a`. Count JavaScript lines with parser tokens. Exclude blank and
comment-only lines, declarations, tests, fixtures named as tests, test setup and
helpers, and generated output. These counts come from the two committed trees.

| Scope                                           | Row master | Columnar default | Difference |
| ----------------------------------------------- | ---------: | ---------------: | ---------: |
| Core data and view integration                  |     13,591 |           20,400 |     +6,809 |
| Columnar engine and three Core binding files    |          0 |            8,484 |     +8,484 |
| Legacy dataflow paths, including shared helpers |      8,293 |            7,709 |       −584 |
| All Core source                                 |     74,096 |           78,735 |     +4,639 |
| All App source                                  |     25,297 |           25,240 |        −57 |

The data and view integration scope is `packages/core/src/data` plus
`view/flowBuilder.js` and `genomeSpy/viewDataInit.js`. The columnar subtotal
includes `data/columnar/`, `columnarOperators.js`, `columnarReadout.js`, and
`columnarViewBinding.js`. The legacy subtotal covers `data/transforms/`, the
collector and derived collector, row graph, node, handle, initialization,
optimizer, output, side input, viewport helpers, and the two view integration
files. It includes helpers still used by the columnar path.

The direct patch under `packages/core/src/data` adds 8,791 and deletes 1,994
production lines, for a net 6,797. The two view integration files bring the net
to 6,809. The fork's data and view integration scope at `d9c18e8fa` was 12,553
lines, so growth from the common base was 7,847 lines. The direct comparison
includes unrelated changes made on master since the fork. Keep the same scope
and counting rules when measuring the retirement work.

### First row retirement checkpoint

`ViewHandle.data.transform()` now executes on a private columnar graph. The
existing public tests cover detached results, input-limit precedence, output
truncation, and indexed failures. Inspector reads the published graph and the
old row traversal and its per-record debug counters are gone. The headless
public API fixtures and the shared example suite use the columnar graph. The
isolated benchmark loaded `d9c18e8fa` directly and checked equivalent outputs
for all three workloads in a three-repeat smoke run.

The full headless switch experiment failed 175 tests. Many reached directly into
row collectors or expected record object identity across reads. The experiment
also exposed actual regressions. An inserted data-less container passed a null
relation to the graph, and columnar domain reads and expression binding lost the
authored property path in errors. Both have focused fixes. The scoped readiness
regression now waits successfully for a healthy lazy consumer even when its
shared eager source has reported another endpoint's processing failure. The
remaining fixture migration needs coverage for more transform field locations,
lazy scale publication, and App sample and metadata setup. The global fixture
switch was reverted so that coverage stays active during this work.

At `9d5708099`, under the same counting rules as the default switch:

| Scope                          | Row master | Default switch | Current |
| ------------------------------ | ---------: | -------------: | ------: |
| Core data and view integration |     13,591 |         20,400 |  20,384 |
| All Core source                |     74,096 |         78,735 |  78,641 |
| All App source                 |     25,297 |         25,240 |  25,240 |

The patch since the post-cutover plan adds 143 and removes 234 production
JavaScript lines from Core. The old executor is still present because the
remaining headless fixtures and checkout-local comparisons use it. Repeat the
count when the builder, optimizer, pruning, and replay paths are deleted.

Core, App, Inspector, and the dataflow benchmark passed 5,302 tests. The Core,
App, and benchmark TypeScript checks and the lean bundle check also passed. The
broader monorepo run reported failures in App Agent and release tooling. All of
its failing cases also failed on the pre-cleanup tree at `a92ee90e1`.

### Embedded row executor retired

Core and App now bind their headless fixtures, ordinary embeds, visibility
updates, and subtree mutations through the same columnar graph. Removed the row
builder, optimizer, view flow handles, source replay path, and collector
pruning. App's sample summary tests use the columnar facet merge. The paired CLI
benchmark uses the pinned row checkout, and the isolated tests check its
captured outputs. The source protocol still carries record batches, and some
isolated tests still exercise legacy row operators directly.

The field-location tests caught lost paths for lists of inputs and nested sort
fields. Operators now carry their authored field locations into their readers.
Migrating the remaining fixtures also caught deferred scale errors that escaped
the eager-source diagnostic, custom source identities that were ignored by the
binding, and empty dendrograms that retained their previous leaf order. Tests
now check named-data revisions, disposal, and publication state through
readouts. A hidden App sample label can still bind its data while a visible
title depends on it. The first-show fixture disables that title to exercise a
truly deferred branch.

| Scope                          | Row master | Before this pass | Current |
| ------------------------------ | ---------: | ---------------: | ------: |
| Core data and view integration |     13,591 |           20,384 |  19,691 |
| All Core source                |     74,096 |           78,641 |  77,870 |
| All App source                 |     25,297 |           25,240 |  25,111 |

The same production JavaScript counting rules as the default switch compare
`ade9bb42c`, `d0485c797`, and `0f0d5e00b`. This pass removed a net 900 lines
across Core and App. Core data and integration remains 6,100 lines above row
master. This scope still includes the row source transport and isolated row
operator implementations.

The Core, App, Inspector, and benchmark suites passed 5,259 tests. Core, App,
and benchmark TypeScript checks, the Core build, and the lean bundle check
passed. An offline tarball install resolved Core's public types, Canvas, VCF,
and BigBed imports. Chromium verified named dataset replacement and parameter
replay through all four entry points. The initial packaged run failed because
the smoke script still read the deleted collector registry. After updating the
script to check the live binding and published rows, every entry passed. The
paired synthetic benchmark checked equal outputs for all three workloads.

### Native Parquet ingress on PISA

The embedded eager URL source can publish a block from its registered Parquet
reader. Standalone row readers and authored parse or descriptor fields use the
ordinary record path. All native files in a load decode before the source
publishes them in descriptor order. Both transports enter the same graph
settlement. The composed lookup test checks file provenance and published rows.

On hyparquet 1.31.2, Node 26.8.1, and the cached PISA matrix (541,501 rows,
2,673,598 bytes, SHA-256
`bca657e584cbc8a8aecbcd0961c73dbe89910fd3341c77258b5f72d2116f9497`),
12 alternating warm samples took 80.18 ms median for row decode plus packing
(range 76.93–83.27) and 13.44 ms for public chunk decode plus stitching
(12.57–14.65). The separate row-decode and packing medians were 28.19 ms and
51.37 ms. Every record matched, including both smaller PISA fixtures. GC ran
before each timed Node sample.

Seven paired Chromium/WebGL first draws with the same PISA responses and two
warmup pairs took 249.4 ms versus 185.5 ms through `gl.finish()`. The middle
halves were 248.5–250.9 ms and 184.2–190.0 ms. From matrix response to completed
draw, the medians were 132.7 and 65.1 ms. The published 541,501 cells, 1,350 zoom
labels and cropped matrix pixel hash matched. The matrix was fetched once and
the rect publication revision survived zoom and reset. The first browser harness
used a bare Vite server, which served GLSL as JavaScript. Core's Vite
configuration fixed the harness.

A separate dependency trial found no PISA gain from upgrading hyparquet.
Across 12 paired samples, public chunk decode medians were 11.54, 11.51, 11.82,
and 11.66 ms for 1.31.2, 1.31.5, 1.32.0, and 1.33.2. A synthetic Parquet file with
128 rows and 1,024 nested leaf fields took 113.37 ms on 1.31.2 and 19.80 ms on
1.31.5, in line with the upstream schema-tree fix. Version 1.33.2 also changes
absent optional struct, list, and map values from undefined to null. A later
dependency change can target the wide-schema gain and verify nullable
composites against the existing contract.
[Upstream changelog](https://github.com/hyparam/hyparquet/blob/master/CHANGELOG.md#changelog)

### Direct WebGL point attributes

Tested a Point-only prototype that borrowed the exact typed array for an
ordinary, one-component field from a single unselected block. A second variant
used a bulk typed conversion for the picking ID. The existing encoder handled
fields with normalization, categorical mapping, or split-precision values.

On 350,000 synthetic points placed in a contiguous block with two GPU-ready
integer columns, nine alternating Chromium samples reduced median vertex
construction from 13.4 ms to 6.8 ms with borrowing and 3.9 ms with the ID
conversion. Through draw completion the medians were 13.9, 7.1, and 4.1 ms.
Matching raster hashes checked the rendered output. The synthetic
benchmark prepared matching typed buffers at the publication boundary. The
ordinary input produced a selection, where all variants instead took about
13.3 ms to build vertices. All live ASCAT S96 Point readouts carried selections
and the full point sequence took 1.1 ms through completion in every variant.
Upload submission itself was at most a few tenths of a millisecond. Removed
the prototype. A later trial should start from a real publication with eligible
physical columns and should check pick results before shipping.

### Standalone Parquet reader trimming

The chunk and standalone row paths have different performance constraints.
Transposing the whole native block back to rows with cached code generation
took 92.79 ms against 28.69 ms for the existing row-group decoder on the PISA
matrix. Upstream's public row API also took about 49 ms in the dependency
trial. Retained the existing transpose and narrowed its private decoder to the
one full-file row call. Removed the unused chunk callback, range slicing
options, and completion wrapper. After trimming, 12 paired samples took
29.58 vs 29.98 ms with matching records across PISA and the optional struct,
list, and map fixture. Both timings fell within the observed spread.

### Simplification after the boundary pilots

Removed the retired row transform factory and the duplicate Aggregate,
CategoricalCoverage, Project, and Stack implementations. Kept the arithmetic,
offset, grouping, and validation cases on the active operators. Source-level
BigWig, FigWig, and Tabix tests check loader rows and publication, while the
composed lazy flow tests check the distinct count and ready-empty behavior
through the graph. The benchmark receives row classes from the pinned
checkout and uses a structural type for its factory.

| Production JavaScript scope    | Row master | Before pilots | After cleanup | Difference from row |
| ------------------------------ | ---------: | ------------: | ------------: | ------------------: |
| Core                           |     74,096 |        77,870 |        77,269 |              +3,173 |
| App                            |     25,297 |        25,111 |        25,111 |                -186 |
| Core data and view integration |     13,591 |        19,691 |        19,090 |              +5,499 |

The table compares local row master `ade9bb42c`, the pre-pilot branch
`3dad1b0eb`, and `79a3fd5e3`. Counts exclude comments, blank lines, tests, and
declarations. The production-line diff for this pass counted 100 added and
701 deleted Core lines. Core and App together now contain 2,987 more lines
than the row master.

Core, App, Inspector, and benchmark passed 5,248 tests. The first broad run
found three test-only dependencies on the deleted row aggregate and timed out
on the million-point torus example while the build ran. The source tests now
verify the source boundary, and a fresh run with six workers passed the torus
case at its ordinary timeout. Core, App, and benchmark TypeScript checks, the
Core build, and lean bundle verification passed. The migrated validation cases exposed different wording in the legacy and
current categorical diagnostics.
They now assert the active diagnostics while preserving the invalid input
checks. The three paired synthetic workloads matched the pinned row
outputs, and the final PISA browser audit reproduced the same pixels and 1,350
zoomed labels with both source transports.

### Native Arrow IPC through publication

The existing registered eager URL reader can publish an Arrow IPC response as
a block, through the same path as Parquet. Flechette borrows compatible numeric
views from the source-owned response. Nullable and nested values come from its
ordinary column extraction. Tested two record batches, file and stream format,
a lookup with two declarations, and parity with standalone row decoding.

Node 26.8.1 ran 12 alternating decode samples and ten publication samples
after warmup. GC ran before each sample. The synthetic signal fixture has
240,000 records. For input index `i`, the int32 position is `i * 4`, the
float32 score is `(i * 17 % 1024) / 8`, and the sample cycles through S1–S4.
The boolean is null every seventh row and true on other multiples of three. Its Arrow stream has 2,940,816 bytes and SHA-256
`f0e64a24cb30f9f73772d83b0d3303db6190184fca32d17fb6f65f1618b9489b`.
Every input record matched. The publication timings use the ordinary headless
URL source, a Formula, inferred scale domains, and the accepted readout.

| Arrow stream   | Rows to publication | Columns to publication |
| -------------- | ------------------: | ---------------------: |
| 40 mixed rows  |             0.24 ms |                0.21 ms |
| 240,000 mixed  |            42.80 ms |                9.28 ms |
| 240,000 numeric |           41.50 ms |                5.92 ms |

The mixed fixture's native decode median was 4.37 ms. The numeric fixture
borrowed four typed arrays and took 0.08 ms to decode. Seven paired Chromium
WebGL runs on the mixed fixture took 84.5 ms through the first completed draw
with row ingest (82.7–87.3 ms) and 56.6 ms with native ingest (54.9–61.8 ms).
The rendered pixel hash, scale domain, record count, and sampled transformed
values matched. Both arms used the same columnar engine, response bytes, and
spec. The first headless harness used a composite-view lookup on its unit
result and expected an un-niced scale domain. Using the actual unit and
disabling nicening fixed the harness. Core passed 4,480 tests, TypeScript,
lint on the changed JavaScript, and minimal-bundle verification.

### Indexed ChromHMM window profile

Ran the existing scaled App fixture on the current columnar branch and pinned
row `79098b094`. The indexed BigBed has 2,333,152 records across 1,056 profiles
and SHA-256
`bfe557a8cc4001e9df107d6759207867c73cfcf6acd07f7264a19a9671876566`.
Three measured browser pairs used recorded local range responses and the
ordinary App entry point. The replacement published 853,573 detail rows and
1,764,028 summary rows in both arms. Counts and first-pair frame hashes agreed
at startup, covered zoom, replacement, regroup, and restore.

| Window replacement   | Pinned row | Columnar |
| -------------------- | ---------: | -------: |
| Ready publication    |   1,433 ms | 1,711 ms |
| First completed draw |   1,955 ms | 2,143 ms |

Ranges through the fence were 1,926–1,965 ms for row and 2,022–2,160 ms for
columnar. A separate Chromium stage trace showed about 204 ms before the
debounced BigBed request, 315 ms for reading and parsing, 68 ms from source
emission to graph entry, 995 ms of graph settlement, 98 ms for the remaining
publication, and 472 ms for layout, geometry, submission, and the fence. The
profiling arms ran separately from the uninstrumented pairs.

Sampled inclusive times put grouped Collect at 273 ms, Stack at 195 ms, and
WebGL geometry traversal at 353 ms. Samples attributed 53 ms of self time
to row packing and 147 ms to GC across the full replacement and draw.
Inclusive samples can overlap. The installed BBI library's public typed
query is for BigWig and summary data. A native BigBed parser would target a
smaller stage than the grouping and rendering work and needs additional
format-specific code, so this trial kept the ordinary indexed source path.

### Indexed row references in Collect

Collect binds the existing field readers to the input blocks once per
publication. It passes logical row ordinals to the tuple partitioner and sort,
with typed arrays mapping each ordinal back to its block and physical index.
The output keeps the original columns, file provenance, and selection
semantics. A regression covers repeated selections and the same block
appearing in more than one input facet. Authored sort and grouping diagnostics
still use the existing field-location tests.

Four paired Chromium trials after warmup compared the implementation with
`e7280cf01`, using the same App, WebGL renderer, and local BigBed responses.
The replacement published 853,573 detail rows and 1,764,028 summary rows in
both arms. The audit matched record counts and frame hashes across all five
phases.

| ChromHMM replacement                    | Previous | Row indices |
| --------------------------------------- | -------: | ----------: |
| Two grouped Collect passes              | 234.7 ms |    168.6 ms |
| Sort-only Collect                       |  65.1 ms |     37.0 ms |
| Ready publication                       | 1,652 ms |    1,551 ms |
| First completed draw                    | 2,051 ms |    1,947 ms |

Through-fence ranges were 2,036–2,078 ms and 1,936–1,956 ms. The separate
allocation pair sampled approximately 285 and 98 MiB of JavaScript allocation
under Collect during replacement, with collected objects included. The
sampler does not count typed-array backing storage. Each populated input
ordinal adds two 32-bit entries in those buffers. The tuple partitioner is
shared with Stack and Window. This pass changes only Collect's inputs to it.

Synthetic controls also compared the complete output for ten alternating Node
runs per arm after warmup. The median for 120,000 distinct groups was 46.0 to
34.8 ms. Compound grouping and sorting over four files with selections fell
from 21.0 to 13.9 ms. Sort-only took 39.6 to 21.8 ms.

### Repeated WebGL rectangle vertices

ChromHMM paints approximately 2.62 million detail and summary rectangles
after replacing the indexed window. Each rectangle uses six vertices with
identical attribute values. The existing array writer now repeats each
attribute write six times and advances the vertex count once per rectangle.
This removes the separate Rect-only code generator and preserves the per-vertex
buffer and range layout. The range and byte-value test exercises the small
writer and the generated writer.

Three alternating Chromium pairs held Collect at `5ab10d7dc` while comparing
the previous rectangle writer with the final implementation. Median times
cover all rectangle marks in the replacement.

| Window replacement     | Previous | Batched writes |
| ---------------------- | -------: | -------------: |
| Rectangle traversal    | 353.0 ms |       306.5 ms |
| Buffer upload calls    |  46.0 ms |        45.1 ms |
| First completed draw   | 1,911 ms |       1,851 ms |

Through-draw ranges were 1,881–1,912 ms and 1,843–1,868 ms. The gains came
from CPU-side attribute traversal. Frame hashes and record counts matched at
startup, covered zoom, replacement, regroup, and restore. A detail pick after
replacement resolved the same sample, state, and genomic interval. The first
audit tried points in one uncovered area and got empty picks. The successful
audit checked the visible marks and compared a nonempty hit in both arms.

Core, App, Inspector, and the dataflow benchmark passed 5,252 tests. TypeScript,
lint on the changed code, minimal-bundle verification, and release checks
passed.

### ChromHMM rebaseline and coverage group ends

Four paired Chromium/WebGL trials after warmup compared the optimized columnar
checkout `6035b9d79` with row `79098b094`. Both loaded the same scaled indexed
BigBed responses. Record counts and frame hashes agreed at all five checkpoints.

| Through WebGL completion | Pinned row | Columnar |
| ------------------------ | ---------: | -------: |
| Startup                  |   2,042 ms | 2,156 ms |
| Covered zoom             |     6.8 ms |   9.0 ms |
| Window replacement       |   1,879 ms | 1,845 ms |
| Regroup                  |   1,301 ms | 1,008 ms |
| Restore                  |   1,660 ms |   834 ms |

On the ordinary summary branch, CategoricalCoverage emits a group for each
span with fields `chrom`, `start`, and `end`. A chromosome and start identify
one emitted span, so the same boundaries also apply to that prefix. The source
trace found that Lookup dropped the certificate before Formula and Filter.
Stack requested the chromosome and start pair. It therefore entered hash
grouping even though Coverage already knew the boundaries.

The producer now certifies the unique prefix. Lookup with a side relation
preserves guarantees for columns it leaves intact. The filtering step keeps
every row on this measurement and forwards all 225,095 group ends across
12 facets. A regression exercises a partial filter, where contiguity survives
and the original position vector is invalidated. Stack output matches the
ordinary grouping path with the same sort on both branches.

Four rotating three-way trials isolated the cost of grouping. The parent arm
used `6035b9d79`. The contiguity control received the updated certificate and
used the existing group-key scan. The exact-ends arm used the certified
positions. All arms matched rendered frames and the picked record in the
stacked summary.

| Window replacement      | Parent | Contiguity | Exact ends |
| ----------------------- | -----: | ---------: | ---------: |
| Stack                   | 199 ms |     176 ms |     145 ms |
| First completed draw    | 1,850 ms | 1,851 ms | 1,809 ms |

The exact-ends draw range was 1,777–1,855 ms, against 1,816–1,868 ms for the
parent. One of those four pairs was 2.5 ms slower through the fence, motivating
a separate parent-versus-exact confirmation. Separately sampled CPU time under
Stack fell from 195 to 144 ms. With the bounds in place, the group-and-write
loop accounted for 82 ms of self time. Group iteration took 31 ms inclusive,
including the row iterator, and sort comparisons took 18 ms inclusive.

A six-pair confirmation on the final code limited each session to startup,
covered zoom, and replacement. Stack medians were 203 ms for the parent and
145 ms with exact ends, and ready publication went from 1,497 to 1,447 ms.
Completed replacement medians were 1,858 and 1,814 ms. Each pair improved
through the fence, by 22–94 ms. Frame hashes and the picked summary record
matched again. The existing columnar release note covers the window update
improvement.

Core, App, Inspector, and the dataflow benchmark passed 5,253 tests.
TypeScript, lint on changed JavaScript, minimal-bundle verification, and
release checks passed.

### Native BigWig window trial

Used the ordinary five-track
[H3K27ac facet example](../../examples/docs/grammar/facet/multi-url-bigwig.json)
on columnar `d57700900` in Chrome with Metal WebGL on an Apple M5. Local HTTP
range responses served the five unmodified files from the spec. The comparison
held the existing graph, file partition, window quantization, and 200 ms
debounce fixed. Both paths fed the same columnar graph.

- Current ingestion uses `getFeaturesMulti` to decode feature objects.
  `BigWigSource` maps each feature to another object with `chrom`, `start`,
  `end`, `score`, and the descriptor's `sample` field. `SourceBatches` collects
  those objects and runs the generic row packer before settlement.
- For raw windows, the trial used `@gmod/bbi` 9.3.3's typed multi-region query
  to read starts, ends, and scores without feature objects. It added chromosome
  and sample values and published one column block.
- For summaries, the trial kept `getFeaturesMulti` and wrote its feature
  values straight into a block with a Float64 score column. It skipped the
  second set of objects and the generic row packer while preserving the decoder's
  score precision.

Each browser session warmed both raw and both summary domains before timing. The
table uses nine alternating pairs after a separate audit pair. Raw domains were
chr10 84,000,000–84,005,000 and 84,030,000–84,035,000 and published 3,917 and
4,841 rows. Summary domains were chr10 82,400,000–92,400,000 and
70,100,000–80,100,000 and published 3,878 and 362 rows. The accepted windows
extend beyond those display domains. The timed barrier waited for a newer
collector revision, drew, and called `gl.finish()`. Scale animations were made
instantaneous in both arms.

| Median phase, in ms                 | Raw rows | Raw blocks | Summary rows | Summary blocks |
| ----------------------------------- | -------: | ---------: | -----------: | -------------: |
| Start of request to decoded data    |      6.2 |        6.7 |          5.8 |            5.8 |
| Map and pack rows or assemble block |      1.3 |        0.1 |          0.6 |            0.2 |
| Graph settlement                    |      1.4 |        1.5 |          0.7 |            0.8 |
| Rectangle geometry update           |      1.6 |        1.7 |          0.7 |            0.9 |
| Load start to completed draw        |     13.2 |       12.6 |         10.3 |           10.9 |
| Zoom to completed draw              |    217.6 |      216.7 |        214.8 |          214.5 |

Read and decode includes the local range responses. Geometry includes the GL
buffer update calls. Those calls and the explicit fence each typically took at
most 0.1 ms. Stage timings can overlap. The median paired draw gain was 0.1 ms
for raw windows, with differences from a 6.1 ms loss to a 4.0 ms gain. For
summaries it was 1.1 ms, from a 2.9 ms loss to a 3.9 ms gain. The raw conversion
saved a median 1.25 ms in all 18 paired replacements. Summaries saved 0.4 ms at
that stage. A precision-preserving block transport would add another form of
lazy publication for little change in user interaction, so the production path
stays with rows.

Raw typed coordinates and scores matched exactly. On the 3,878-row summary
window, the public typed query rounded 3,500 scores, with a maximum absolute
difference of 2.21e-7. The row decoder divides the stored sum by the valid count
as a JavaScript number. The typed decoder writes that quotient to a Float32
array. The Float64 block trial preserved the row scores.

Both measured paths matched ordered records, descriptor fields, accepted
coverage, settled scale domains and WebGL frames, and three nonempty picks. An
early audit compared y domains during their animated transition and got
different domains and frames. Making transitions instantaneous and capturing the
settled frame resolved the mismatch. The chr10 102,000,000–106,000,000 control
published a ready snapshot with zero rows. Holding a raw load after decode,
publishing a disjoint window, then releasing the stale result kept the newer
revision and coverage in both arms. The scratch trial used the spec's `sample`
descriptor field.

The fixture files are addressed by the spec's URL template. In its sample order
their SHA-256 hashes are:

- `10c27b768c534b022e7eb451913b7f2b0a75a43d9ed0f728ccea95e9e8c24745`
- `1bb9da41da0726da56af26530aef5308efa348d911a5a27e6d48adbcf283a77c`
- `f1aa09b26347f22a29cdf6cf56d34fa8904014da40f8e79fceb2dc9d2174b6f7`
- `4b00caa2762b1162699004909becdb8037def88aa0b92103105a06451fc0aaad`
- `f428166a8450c060f462594e0e01fd5d10fd66541ebbccf78ad72fac05be71bc`

### ChromHMM window stages and Stack sort readers

Reprofiled the same scaled App fixture on the columnar branch at `8ab9815f2`.
Four Chromium/WebGL runs after warmup accepted 853,573 detail and 1,764,028
summary records. The full replacement took a median 1,808 ms through WebGL
completion, with a range of 1,806–1,844 ms.

| Replacement stage                       | Median |
| --------------------------------------- | -----: |
| Zoom to start of the BigBed window read | 205 ms |
| BigBed read and parse                   | 290 ms |
| Source publication to graph start       |  71 ms |
| Graph settlement                        | 776 ms |
| Graph return to ready publication       | 101 ms |
| Ready publication through WebGL draw    | 371 ms |

Three separate runs split the read and draw. The BBI query, including local
range I/O, took 235 ms. GenomeSpy's AutoSQL feature-to-record parser took 52 ms,
and the generic packer took another 61 ms after the parser returned. The
rectangle geometry and upload callbacks took 359 ms in total from data readiness
to the completed draw. The CPU sample attributed 150 ms to BBI, including 102 ms
in BigBed block parsing and its descendants. The largest sampled operators were
Collect at 210 ms, Stack at 137 ms, and CategoricalCoverage at 132 ms. Sampled
operator costs are inclusive.

Stack processed 225,095 certified groups. Groups had a median of eight rows and
at most 15. The profile showed 16 ms in the comparison callbacks and
descendants. That count excludes native sort work charged to Stack's own frame.
Per-row timings added substantial overhead, so the trial compared complete Stack
executions with each candidate in isolation. The tests kept the same Vega
comparator and the same ordered results.

| Five rotating trials              | Stack median | Through-draw median |
| --------------------------------- | -----------: | ------------------: |
| Current                           |       145 ms |            1,822 ms |
| Reuse the sort-field reader       |       114 ms |            1,767 ms |
| Reuse the stack-value reader      |       146 ms |            1,808 ms |
| Reuse the output buffers by block |       138 ms |            1,790 ms |

The paired Stack gains from reusing the sort-field reader ranged from 27 to 32
ms. The stack-value reader did not improve Stack. Caching the output buffers
saved a median 7 ms in Stack and would add state to the write loop. Both
controls were dropped. Frames, counts, and a pick in the summary agreed in all
four arms.

Each comparison used to look up its field reader through a WeakMap for both
rows. The kept change remembers the last column set and its bound reader for
each sort field during one Stack run. It preserves comparison semantics and
group and output order. Keeping the comparator local to the run releases those
column references after settlement.

Six alternating pairs on the final run-scoped implementation reduced Stack from
a median 145.0 to 121.7 ms. Stack improved in each pair by 20.0–32.8 ms. Ready
publication medians were 1,452.5 and 1,430.6 ms. Through-draw medians were
1,813.9 and 1,793.5 ms. Five pairs improved through the fence and one was 11 ms
slower. The paired median draw gain was 11.5 ms. Record counts, settled frames,
and the picked summary record matched. Existing Stack and Core probe tests
passed, along with Core TypeScript, ESLint, and release checks. The columnar
release note already covers faster faceted window updates.

The BigBed feature parser and generic packer together take about 113 ms before
the graph runs. A follow-up can test writing supported AutoSQL scalar fields
directly into owned columns while retaining file and window semantics. The BBI
query is a separate cost and needs separate measurements.

### Native BigBed window publication

The earlier PoC (`ec3604f51`) showed that BigBed could publish columns from the
installed BBI reader's decoded features. The restart keeps its current AutoSQL
field conversions and feeds the same graph for every view. The row and block
writers share the field reads generated from the schema. The block writer stores
coordinates and scalar numeric values in Float64 columns and fills the
chromosome and descriptor columns once per run of constant values.

One resolved descriptor with a supported scalar schema and distinct field names
can publish a native block. Multiple descriptors, complex schemas, and
descriptor collisions use the existing row path. The window loader publishes one
file batch using the same callback used by Arrow and Parquet. Lazy coverage,
cancellation, and completion still belong to the accepted interval request. The
source creates its buffers before publication and never writes through a
published block.

The test compared columnar `5148c576e` using row ingestion with the same graph
receiving native BigBed blocks. Six alternating Chrome pairs after an audit pair
used the 1,056-profile fixture and local range responses, with the existing
debounce and WebGL completion barrier. The accepted replacement contained
853,573 detail records and 1,764,028 summary records.

| Replacement phase, median ms  | Row ingestion | Native blocks |
| ----------------------------- | ------------: | ------------: |
| BBI query and AutoSQL parsing |         294.5 |         293.8 |
| Parsed window to graph entry  |          71.6 |           0.0 |
| Graph settlement              |         755.7 |         751.9 |
| Ready publication             |       1,429.2 |       1,355.5 |
| Completed WebGL draw          |       1,790.5 |       1,715.1 |

All six replacements improved through WebGL completion. The median paired gain
was 66.9 ms, with a range of 60.3–80.1 ms. The BBI query and parsing stage
remained within timing variation. Avoiding row emission and the generic packer
accounts for the gain.

The audit compared ordered detail records and file metadata, record counts,
settled frames, and a nonempty summary pick. The ordinary cCRE BigBed example
also matched ordered records, domains, coverage, and settled frames at startup
and replacement using identical captured byte ranges. An initial cCRE startup
capture differed during settling even though the records matched. Repeated
replays with settled capture matched in both arms. A headless regression covers
ordered multi-chromosome records, descriptor fields, numeric precision, and a
ready-empty replacement that supersedes a delayed request.

The change adds a net 90 production JavaScript lines across the source parser
and the shared source adapter. Core, App, Inspector, and the dataflow benchmark
passed 5,241 tests. Core TypeScript, lint on changed JavaScript, and release
checks passed.

### Column-first WebGPU rectangle preparation

Compared two WebGPU adapters on restart `01b8059d0`. Both started from the same
columnar graph and used the WebGPU package in that checkout. The current adapter
materializes each facet's records before building ranges and extracting GPU
series. The scratch adapter walks the ordered blocks and their selections
directly. It binds field readers per block, builds the existing x index, and
writes the same typed series in logical row order. The experiment uses the
existing WebGPU instance ranges and draw path.

Five alternating Chromium pairs after an audit pair used the scaled
1,056-profile fixture with local ranges and identical fonts. Timings include
WebGPU queue completion.

| Interaction, median ms | Row preparation | Column preparation |
| ---------------------- | --------------: | -----------------: |
| Initial draw           |           3,878 |              2,090 |
| Covered zoom           |            29.9 |               30.2 |
| Replacement            |           3,727 |              1,847 |

The paired replacement gain was 1,868 ms, with a range of 1,855–1,903 ms. The
two rectangle marks published 853,573 detail and 1,764,028 summary records. All
of their 1,068 input blocks had selections.

| Replacement preparation, median ms | Row preparation | Column preparation |
| ---------------------------------- | --------------: | -----------------: |
| Pack mark data and build x index   |           2,112 |                 62 |
| Translate mark and extract series  |              75 |                211 |
| CPU draw after data readiness      |           2,208 |                293 |

The audit recorded 56,022,292 bytes of storage-buffer writes in each arm during
replacement. Both arms gather and convert to the same GPU series. A separate
Chromium CPU sample attributed 1.78 s to materializing rows inside the current
adapter's packing stage. The column arm still spends time on dense field reads
and per-value conversion. This warrants measuring batch writers separately from
changes to the GPU buffer representation.

Frame hashes and record counts matched at startup, covered zoom, replacement,
regroup, and provenance restore. The replacement also matched the ordered detail
digest and summary pick. The unfaceted cCRE example matched ordered records,
domains, and frames at startup and after a disjoint replacement. The local
experiment and reports are in the worktree's ignored `tmp/webgpu-column-pilot`
directory.

The next design task is to make ordered block spans the input to WebGPU series
preparation, with renderer-owned buffers and retained draw ranges. Keep
expression evaluation and field diagnostics in Core. Measure bulk writes for
selected spans before considering GPU-side indirection or a new storage
contract. Extend parity to other marks before making the column path the general
WebGPU path.

### WebGPU rectangles prepare directly from columns

The experimental Core WebGPU adapter now uses the existing publication and
placement caches to retain ordered column blocks for rectangle marks.
`webGpuMarkData.js` packs facet ranges in one traversal and indexes stable field
positions in logical instance order. A parameter can update an expression
position without replacing its data, so expression positions use the full facet
range. `webGpuMarkAdapter.js` still owns channel conversion. Field access binds
once per block, and expression access reads a record when the accessor needs
one. The renderer receives the same typed series and instance ranges. Picking
IDs and nonvisual category inputs share the same logical order as position and
color.

Five alternating Chromium pairs compared the pre-integration adapter at
`af8315d7f` with the integrated path over the same 1,056-profile fixture and
pinned WebGPU renderer. Medians include queue completion where indicated.

| ChromHMM stage, median ms           | Previous adapter | Integrated |
| ----------------------------------- | ---------------: | ---------: |
| Startup through GPU completion      |            3,888 |      2,067 |
| Covered zoom through GPU completion |             30.2 |       30.5 |
| Replacement through GPU completion  |            3,730 |      1,806 |
| Replacement mark data and x index   |            2,112 |         63 |
| Replacement series preparation      |               75 |        187 |

Every replacement improved, with a median paired gain of 1,923 ms and a range of
1,871–2,010 ms. Column-backed series conversion remains slower than the
optimized row conversion. The savings come from skipping bulk materialization
while constructing the packed data and ranges.

The full ChromHMM audit matched output at startup, covered zoom, replacement,
regrouping, and provenance restore. The replacement matched ordered detail
records, a nonempty summary pick, and 56,022,292 bytes of storage-buffer writes.
The ordinary unfaceted cCRE track matched ordered records, domains, and frames
at startup and replacement. Unit regressions cover nonzero selected facet
offsets, repeated physical rows, exact picking IDs, high-precision positions,
null quantitative values, and expression parameter updates without a new
publication.

The integrated path adds a net 174 lines of production JavaScript. The change
uses the current WebGPU API and ordinary build-time renderer selection.

Core, App, Inspector, and the dataflow benchmark passed 5,244 tests. Core
TypeScript, lint on the changed code, and release policy checks passed.

### Bulk WebGPU series conversion

The channel profile on `e4cb18ccd` divided the ChromHMM replacement series cost
among coordinates, quantitative values, categorical fill, and picking IDs. The
fixture uses regular integer coordinates for its genomic series. All replacement
blocks carry selections.

Fusing the existing accessor and destination loops saved about 5 ms of series
work in the three-way control. Specializing that fused accessor loop gave little
further improvement. A direct gather from certified storage saved about 22 ms,
and also benefited from independent call sites. Treating typed storage as dense
in the general field binder lowered series work but slowed the completed draw in
all three pairs. The retained change applies the storage check at the WebGPU
bulk writer.

For large series, the writer resolves a flat dense column per block and reads
its physical slots in logical selection order. Typed arrays prove physical
presence by length. Plain arrays require the existing density certificate. One
generated loop per qualifying series gives V8 independent call sites for its
storage and conversion types. The existing converter retains normalization,
category mapping, precision packing, and validation. Small series, sparse and
nested fields, and record-backed accessors still use Core's bound field reader.

Five alternating Chromium pairs after an audit pair compared the final writer
with `e4cb18ccd` on the same scaled ChromHMM fixture. Both arms used the same
renderer, uploads, and queue-completion barrier.

| Replacement stage, median ms | Previous writer | Bulk writer |
| ---------------------------- | --------------: | ----------: |
| Mark and series preparation  |           184.5 |        75.6 |
| CPU draw after readiness     |           267.2 |       159.1 |
| Completed WebGPU draw        |         1,815.6 |     1,714.6 |

All five replacements improved through GPU completion. The median paired gain
was 106.3 ms, with a range of 88.4–123.2 ms. In a separate channel audit,
regular genomic positions went from 58.9 to 21.2 ms, quantitative y/y2 from 51.5
to 19.4 ms, categorical fill from 44.1 to 26.4 ms, and picking IDs from 36.4 to
10.7 ms. These audit figures are single observations.

The audit matched replacement series bytes, ordered detail rows, and a summary
pick. ChromHMM matched frames through startup, covered zoom, replacement,
regroup, and restore. The unfaceted cCRE track matched frames and records at
startup and replacement. The rectangle series regression exercises repeated
selections followed by an unselected span above the bulk threshold. The focused
WebGPU and columnar suites passed 268 tests. Core TypeScript, lint, formatting,
and release policy checks passed.

### Columnar preparation for all WebGPU marks

Rect, Point, Rule, Tick, Link, Arrow, and Text now use the same packed column
input. Facet keys and placement topology preserve paint and picking order.
Field readers and the shared Formula and Filter expression compiler feed the
renderer series directly. Expression readers use the view's parameter and
scale bindings and rebuild through the existing mark revisions. Constants
need no representative record. Whole-datum expressions keep record semantics,
and a pick can still resolve the record it hits.

The implementation review reproduced two edge cases. Sparse nested properties
with inherited names needed ordinary property lookup. Runtime failures in
lowered expressions needed the authored source to avoid exposing generated
column slots. Both cases have regression coverage. The subsequent cleanup
removed row-array packing, immediate-mode translation, and duplicate channel
setup. The two production modules went from 2,902 physical lines before
cleanup to 2,810, down from 2,823 at `925313d46`.

Allocation checks cover initial field and expression preparation, selected
rectangle series above the bulk-write threshold, parameter replay, and error
paths. A paired Chromium fixture of all seven marks produced byte-identical
frames at startup and after a named-dataset replacement, including shaped
points and text with per-label size. The faceted WebGPU browser
test passed visible and picking checks across dataset replacement. BigBed
cCRE matched frames, ordered records, and domains at startup and on a
replacement window.

Three paired Chromium/Metal runs compared the final adapter with
`925313d46` on the scaled ChromHMM fixture. Frames, picking signatures, and
typed series matched. Times are replacement medians in milliseconds.

| Scope | Pinned | Final |
| --- | ---: | ---: |
| Packing and indexes | 71.6 | 70.0 |
| Detail and summary series | 80.5 | 80.4 |
| Through GPU completion | 1,897.3 | 1,893.5 |

The paired completion differences changed sign. This fixture already used
columnar rectangles at the baseline, so the result checks for a regression
without measuring the allocation savings on newly converted marks. If
profiles put selected-series copies back on the critical path, consider
whether the renderer could accept typed chunks with explicit logical order.
That would require measuring upload and draw costs together.

Core passed 4,485 tests, TypeScript checks, and lint on the changed JavaScript
files. Release policy validation passed and the experimental backend work
requires no changeset. The broader monorepo run found failures in App Agent
and release tooling, including a missing worktree-local Vite executable. A
separate eager WebGL browser test still inspects the retired
`dataFlow.collectors` property. These checks are outside the WebGPU adapter
changes above.

### ASCAT and six-frame WebGPU after the adapter conversion

Compared the final adapter at `6a1752feb` with the adapter at `925313d46`.
Both used the same current columnar dataflow and WebGPU renderer package.
The Vite overlay pinned Core's WebGPU packing, translation, and draw plan as
a unit. Chromium 156.0.8078.4 ran with Metal. Five alternating pairs used
fresh pages after priming both servers. Startup measures from embedding to
queue completion. The warm runs toggled the ASCAT gamma parameter between
0.55 and 0.65 after six warmups, and alternated 12 kb pans in either direction
after two warmups on six-frame. The timed runs used 16 gamma updates or eight
pans per page. GPU completion used the queue fence. The timed runs kept the
profiling hooks off.

ASCAT used the recorded S96 and S100 TSV fixtures with verified hashes.
Gamma updates made no additional data requests. The six-frame example used
the cached chr7 FASTA range and index. The arms matched request sequences,
ordered audited records, and visible frames across both gamma values and
both FASTA windows. Both translation strands published 6,998 records.

| Workload | Startup pinned → current (ms) | Warm pinned → current (ms) |
| --- | ---: | ---: |
| ASCAT S96 | 294.1 → 281.1 | 15.70 → 14.55 |
| ASCAT S100 | 303.0 → 293.1 | 16.70 → 15.40 |
| Six-frame, authored debounce | 383.1 → 352.4 | 276.85 → 240.65 |
| Six-frame, debounce disabled in benchmark | 202.6 → 149.5 | 48.40 → 15.55 |

The warm median improved in all five pairs of each workload. The
debounce-disabled control removes the FASTA source's 200 ms scheduling delay
from the measured interaction. The first run of this control produced an
opening-frame mismatch with identical translation records. Both the immediate
and settled comparison matched on the subsequent short and five-pair runs.
The control table uses the five-pair rerun. The example keeps its authored
configuration.

Separate instrumentation on ASCAT attributed 15,928 S96 and 15,959 S100
startup allocations to Point packing in the pinned adapter. Both fell to
zero. The median Point packing time went from 11.2 to 0.55 ms on S96 and
12.35 to 0.55 ms on S100. Gamma replay reused all Point series. Each update
prepared 13 marks, comprising four rectangles, eight rules, and one text
mark. S96 packing fell from 0.70 to 0.15 ms. Graph settlement remained at
about 11–12 ms. In the current S96 CPU profile, Formula and Aggregate
accounted for about 5.9 and 3.6 ms per update. The separate allocation sampler
estimated 2.61 → 0.86 MiB per update in adapter stacks. CPU samples attributed
about 1.8 → 1.4 ms per update to GC.

Six-frame replacement dropped packing from 45.3 to 2.5 ms in the diagnostic
runs and eliminated 35,010 packed records per pan. Both Arrow and Text
contributed to the savings. Estimated sampled allocations in the adapter
fell from 54.8 to 3.2 MiB per pan, and sampled GC fell from 2.1 to 1.2 ms.
The current graph took about 12 ms and combined mark-config preparation
about 6 ms. Text layout took about 6 ms and still accounted for about 6.2 MiB
per pan in allocation samples. A separate count found 21 distinct strings
among 6,998 labels on each strand and eight among 7,000 reference labels.

ASCAT warm updates submitted approximately 0.21 MB to storage buffers and
six-frame pans approximately 1.14 MB. Storage-write submission took less
than 0.6 ms per update in both workloads, and the end-of-phase queue wait was
about 2.5–3 ms. These results favor measuring reusable layout for repeated
strings before changing the renderer's series interface. A trial can reuse
string layout within one font and layout configuration while retaining
per-instance placement and picking. For ASCAT, the measured CPU targets
remain Formula and Aggregate.

The worktree-local harness is
`tmp/webgpu-column-pilot/genomespy-webgpu-ascat-six-frame.mjs`. Raw timing,
stage, CPU, and heap samples are in `tmp/webgpu-column-pilot/ascat-six-frame/`.

### Reuse repeated WebGPU text layout

The renderer now reuses the emitted glyph span and metrics when a string
appears again in the same layout build. Each occurrence still emits its own
glyph instances and logical string indices. The cache holds up to 256
strings and stops looking up labels if it fills without a hit. It expires
with the build, whose font, spacing, and scale are fixed.

An initial bounded variant kept looking up every distinct label after the
cache filled. On 7,000 unique short labels in Node, that added about 0.13 ms
to a 2.67 ms layout. Dropping the map when the initial cache has no hits
reduced the difference to 0.02 ms. The retained variant was also checked in
Chromium, using the same font for both arms and alternating calls. Layout
for the repeated 6,998-label strand went from 0.85 to 0.10 ms. The mixed
workload went from 8.33 to 8.04 ms, distinct long labels from 10.03 to 9.96
ms, and distinct short labels from 2.28 to 2.26 ms.

The six-frame browser comparison pinned only `outlineTextLayout.js` at
`0b84f363e`. It used the same columnar graph and local FASTA fixtures as the
previous trial. In five alternating pairs, the authored example's pan
median through GPU completion was 240.2 → 235.9 ms. With the source debounce
disabled for measurement, it was 15.7 → 12.8 ms. The median improved in
all five pairs of both runs. In separate stage runs the glyph layout time
per pan was 6.45 → 1.25 ms, with 23,759 glyphs in both arms. Heap
sampling estimated 6.25 → 2.08 MiB allocated in glyph layout per pan.
Graph settlement stayed at about 12.5 ms in the authored example.

The authored opening and panned frames matched. A separate audit compared the
complete layout output for the actual six-frame labels against the pinned
algorithm and matched typed buffers byte for byte, plus all outline metadata.
The first debounce-disabled pair differed by two pixels at startup and four
on replacement, by one channel level at most. The same opening frame
hashes also occurred when both pages used the pinned implementation.
Ordered records and fetches matched.

All 327 renderer unit tests and nine focused GPU tests passed, including
repeated labels with independent picking IDs and replacement of 12,000
labels. The first GPU test run needed worktree-local links to the existing
D3 dependencies because its static server resolves them from the worktree.
Renderer TypeScript and scoped lint passed. The renderer's series API and
configuration contract are unchanged. The local timings and profiles are
under `tmp/webgpu-column-pilot/text-layout/`.

### Deferred inlining of single-use Formula columns

ASCAT gamma replay spends about 6–7 ms in the five scoring formulas between
the second Cross and Aggregate. The formulas visit 775,680 candidate–segment
pairs on S96 and 882,336 on S100. The five dense Float64 outputs allocate
29.6 and 33.7 MiB per replay. LogR decompaction already runs once per segment
before Cross. The two raw estimates take most of the measured Formula time.

A temporary copy of the example inlined both rounding expressions into the
weighted error formula. It dropped 11.8 MiB of numeric output on S96 and
13.5 MiB on S100. Paired Chromium runs used the same columnar branch at
`1bcfb84cd`, the same WebGPU renderer, and the recorded TSV responses.
Ordered scores and rendered frames matched for both gamma values and both
allele modes. These are warm medians through GPU completion.

| Interaction | Authored (ms) | Temporary variant (ms) |
| --- | ---: | ---: |
| S96 gamma, minor allele | 16.45 | 14.20 |
| S100 gamma, minor allele | 16.00 | 15.20 |
| S96 gamma, both alleles | 16.40 | 14.10 |
| S96 toggle both alleles | 9.45 | 9.15 |

The allele toggle showed no consistent gain. The graph already reuses the
upstream raw estimates when changing this option. The temporary variant
still performs rounding in the affected scoring formula on this replay.

A future compiler trial could treat a single-use numeric field as a local
value inside a generated Formula loop. Start with an unbranched chain and
an explicit Aggregate or Project boundary that drops the field before any
readout can observe it. Require complete numeric inputs and deterministic
operations that cannot throw. The ordinary transform path covers other
expressions and preserves the authored order of field and runtime errors.
Keep the arithmetic order and benchmark a downstream-only parameter change
to check that the optimization preserves reuse of expensive upstream work.

This is deferred pending a second independent workload with the same
opportunity. The eligibility rule should follow field use and expression
semantics. ASCAT serves as one benchmark for that rule. Worktree-local
diagnostics are in `tmp/webgpu-column-pilot/ascat-formulas/`.

### Native FigWig window publication

The local ENCODE mouse fetal chromatin recipe exercised its full 256-track
Prrx1 overview and its eight-track detail bookmark. Chromium read fixture byte
ranges from the local recipe output. Cached overview pans published 163,840
ordered bins. In two alternating pairs of browser sessions, each with four
cached overview pans per path, the median conversion from decoded bins to graph
input fell from 27.4 to 3.2 ms. The median through completed draw fell from 277.7
to 256.3 ms with the authored debounce. The eight-track raw view published 7,936
bins and spent about 2 ms less on conversion.

The committed writer took a median 4.3 ms to build the overview block over four
cached replacements in a separate audit. All twelve checked publications
matched the original record counts, viewport domains, and ordered signal values.
The source counts finite bins before allocating dense columns. It forwards the
block through the existing viewport publication, preserving bin order, clipping,
precision, and descriptor conflicts. The existing abort check also protects the
column allocation when an obsolete query finishes.

### BigWig cohort window publication

The local BigWig counterpart of the ENCODE FigWig recipe opened the same 256
tracks. The two 10 Mb replacement windows published 297,374 and 297,437
features. Five local Chromium replacements per loader measured a median 26.6
ms for record creation plus generic packing and 1.9 ms for the direct block
writer. Completion through draw fell from 409.7 to 381.9 ms with the existing
200 ms debounce and 256 range responses per replacement. In the eight-track
raw view, conversion fell from 10.1 to 0.7 ms, with a 3.3 ms difference in the
median through draw. The earlier five-track trial used substantially fewer
rows and a typed BBI path that rounded summarized scores.

The new writer takes the existing BBI features and keeps region, descriptor,
and feature order within the same file batch. Descriptor fields are shared
within each feature range and may be absent in other ranges. The twelve
ordered publications matched the parent revision across opening, summary
replacements, the detail bookmark, and raw replacements, including scores.

### BAM base quality copying

Profiled decoded records from the local HG002 BAM recipe. Replaying the same
14,012 reads from a 20 kb window took a median 28.9 ms to make source records.
Reading the quality getter once and retaining Array.from took 28.7 ms. Reading
once and copying into a preallocated ordinary array took 7.9 ms. A wider
101,865-read decoded window took 229.5 ms before and 76.6 ms after. Each arm
ran thirteen measured passes after warmup. The test compared all ordered
record fields, including qualities and optional tags. A regression test
updates the reader's quality buffer after conversion and confirms that the
published datum retains its values. The source continues to accept ordinary
record semantics for transforms and inspectors.

### GFF3 and remaining lazy source profiles

GFF3 now passes the lines supplied by Tabix to gff-nostream's record parser.
The previous call joined those lines into a string, which the parser split
again. The loaded and neighboring GENCODE windows supplied 8,073 and 5,072
lines. Over 31 alternating pairs on each window, the median paired parsing
savings were 1.08 and 0.60 ms. The feature trees matched in both windows. A
separate parser comparison covered escaped attributes and the FASTA section
boundary.

The chr17 ClinVar VCF window read 26,463 variants. Parsing took about 81 ms
and generic packing took 6.2 ms. A trial that reused the parser's plain record
saved 0.43 ms median paired and won 13 of 23 comparisons. Keep the existing variant conversion. Tabix TSV
packing took 0.04 ms for 157 gene rows and 0.45 ms across the 3,435 chr1 gene
rows. A Tabix TSV made from the local cCRE intervals showed 0.36 ms for 3,693
records in 10 Mb and 0.87 ms for all 9,012 fixture records. Direct TSV ingestion
would need to preserve Vega's parsing and inference for little gain here.

Indexed FASTA publishes one record per fetched sequence interval. The six-frame
example expands sequence into bases and codons in transforms, so loader packing
scales with fetched intervals. Generated axis and legend sources already restrict
publication to their ticks, domain entries, or layout groups. BigBed retains
its measured native path for eligible scalar windows. Revisit the other source
paths when a profile shows meaningful loader or packing cost.

### Delimited text inference and integer storage

Chrome 158 measured two scratch prototypes with the local ASCAT S96
raw TSV and RefSeq hg38 release 232 TSV. All comparisons began with bytes
already available in the browser. The source timings include UTF-8 decoding,
tokenization, inference where specified, and conversion to columns.

A Vega inference control coerced each candidate numeric token once and
deferred the date check until Boolean and numeric types were ruled out. On
ASCAT repeated 32 times (320,000 rows), inference fell from 27.8 to 15.1 ms
and the decode-through-pack path fell from 119.5 to 106.2 ms. Date checks
barely changed on this fixture. On a synthetic column of 320,000 four-digit
years, deferring dates eliminated 320,000 calls to Date.parse and brought
inference from 20.4 to 3.5 ms. The results matched Vega on the fixtures and
19,711 short token sequences. The whole-column scan preserved ASCAT's
numeric-looking chromosome names as text when it encountered a late X.

The integer storage experiment shared the same D3 tokenizer and Vega
inference across all three writers. The first emitted Float64Array for
dense numeric columns. The second collected range and integrality during
conversion and narrowed eligible output at the end. The third started with
Int32Array and widened when a value required it. Each source-stage median
below used 18 measured passes after six warmups, with order rotated, in the
first browser session.

| Fixture | Float64 source (ms) | Narrow at end (ms) | Widen on demand (ms) | Published numeric buffers |
| --- | ---: | ---: | ---: | ---: |
| ASCAT S96 ×32, 320,000 rows | 85.9 | 86.2 | 85.8 | 2.56 → 1.28 MB |
| RefSeq ×8, 225,152 rows | 80.6 | 81.7 | 81.1 | 5.40 → 2.70 MB |
| Synthetic unsigned offsets, 250,000 rows | 60.3 | 61.9 | 60.2 | 4.00 → 2.00 MB |

ASCAT compacted pos. RefSeq compacted start, length, and score. The synthetic
position column required Uint32Array. Buffer counts exclude string and
nullable columns and describe final storage. The repeat session gave similar
source timings. Timing just numeric conversion showed a final narrowing cost
of about 0.6–0.8 ms on the larger integer-heavy inputs. Widening on demand
saved about 0.2–0.4 ms in that phase.

The same inputs went through Filter and grouped sum graphs in 80 alternating
pairs after warmup. Filter was within 0.1 ms across storage types. With the
current Aggregate guard, grouped sums rose from 3.7 to 5.1 ms on scaled
ASCAT, 4.4 to 5.7 ms on scaled RefSeq, and 3.0 to 4.2 ms on synthetic
unsigned offsets. A scratch build admitted Int32Array and Uint32Array to the
existing dense sum loop. In that build the Float64 and compact pairs were
3.7/3.8, 4.6/4.6, and 2.8/2.8 ms, respectively. Filter followed by sum
showed the same pattern. All writers matched the existing reader's values
on the fixtures, including 14 numeric cases covering range boundaries,
late widening, negative zero, and empty cells. Collector selections and
ordered sums matched in both builds.

Treat integer width as a physical storage choice based on every converted
value. Preserve Vega's nulls using ordinary arrays until the engine
supports nullable numeric buffers. For a future parser, measure buffer
construction and downstream typed readers together. The measured benefits
here are smaller published buffers and comparable execution once the sum
loop accepts these arrays. Retain Vega's numeric coercion and date behavior
as the compatibility reference. Both prototypes ran outside production.

### Direct CSV and TSV URL publication

Compared the existing UrlSource reader at a0be6bd6c with the direct column
reader in Chrome 158. The benchmark loaded prebuffered responses through
the actual headless Core URL source and waited for a new collector revision.
Each reader ran in two fresh browser sessions in alternating order, each
with six warmup loads and 17 measured replacements. Every fixture published
the same file URL, row count, and value checksum. The production reader
preserves declared conversion and whole-column inference. It uses Vega's
existing paths for custom date patterns, descriptor field attachment,
separate DSV formats, and other registered readers.

| Input | Rows | Previous median (ms) | Direct median (ms) | Peak renderer RSS increase (MiB) |
| --- | ---: | ---: | ---: | ---: |
| ASCAT S96 raw TSV | 10,000 | 4.8 | 2.4 | 12.6 → 9.8 |
| ASCAT S96 raw TSV ×32 | 320,000 | 129.8 | 72.1 | 150.4 → 96.5 |
| RefSeq hg38 release 232 TSV | 28,144 | 15.2 | 10.7 | 30.7 → 23.2 |
| Synthetic CSV with quoted Unicode descriptions | 180,000 | 99.3 | 74.9 | 142.7 → 128.4 |

Peak RSS is the sampled renderer process increase above its pre-open
baseline during the first load, summarized across both sessions. It
includes the browser runtime and transient parse data. The timings exclude
network transfer, decompression, and drawing. The first collector
publication for scaled ASCAT took 145.6–147.3 ms before and 82.6–85.6 ms
after.

Chrome CPU profiles of eight further direct loads attributed about 59% of
ASCAT's sampled parser stacks to D3 tokenization and token-column writes,
and 24% to numeric conversion and storage. On the text-heavy CSV those
shares were 73% and 11%. GC was also visible on both. These profiles support
testing a byte scanner that replaces the tokenizer and reduces temporary
string and array allocations. Moving numeric conversion alone leaves the
dominant stage on the text-heavy fixture.

The weather-frequency example exposed a converter call-site error.
Array.map supplied the index as Vega's optional date parser argument.
Calling each converter with the token alone restored parity. The Core and
App suites passed 5,224 tests after the fix. The App Agent and release-tool
failures from the monorepo run reproduced on the parent revision.

### Optional Wasm delimited scanner

The [prototype](../../scripts/experiments/wasm-dsv/README.md) normalizes rectangular CSV and TSV
directly from UTF-8 bytes. It handles CRLF, quoted line breaks and delimiters,
doubled quotes, and the file BOM. The caller copies the input once into
private Wasm memory. One Wasm call writes a packed sequence of fields and
the column count. JavaScript decodes the sequence once, splits it into
tokens, and calls the same column writer as the D3 reader. Ragged rows,
malformed quoting, literal NULs, and unsupported options stay on D3. The
scanner retains scratch capacity between reads. Output blocks have
independent storage.

Chrome 158 ran both paths in dedicated workers on preloaded bytes through
a fresh collector publication. Each path ran twice in separate browser
sessions, in alternating order, with six warmups and 17 timed replacements
per session. Row counts and value checksums matched. The speed-optimized
import-free module was 799 bytes (466 bytes gzip). Instantiation on
preloaded module bytes took 0.2 to 0.3 ms.

| Input | Rows | D3 warm median (ms) | Wasm warm median (ms) | Peak renderer RSS growth (MiB) |
| --- | ---: | ---: | ---: | ---: |
| ASCAT S96 raw TSV | 10,000 | 2.1 | 2.0 | 12.1 → 11.4 |
| ASCAT S96 raw TSV ×32 | 320,000 | 66.8 | 62.5 | 92.2 → 90.0 |
| RefSeq hg38 release 232 TSV | 28,144 | 9.7 | 7.3 | 21.1 → 22.0 |
| Synthetic CSV with quoted Unicode descriptions | 180,000 | 69.4 | 40.7 | 116.0 → 83.4 |

RSS is sampled process growth above the pre-parse baseline of the first
load. The Wasm module was already instantiated. The timings exclude fetch,
transfer between threads, and drawing. They also exclude the URL source
setup used by the preceding benchmark. The smaller 651-byte build gave
similar timings, including 40.7 ms warm on the text-heavy fixture.

The first text-heavy load went from 72.2–72.5 ms with D3 to 82.2–83.4 ms
with Wasm using Chrome's default compiler tiers. A diagnostic Chrome run
with Liftoff disabled brought the Wasm first load to 59.1–60.8 ms. Its
warm median stayed around 40 ms. This indicates that Wasm tiering explains
much of the first-load penalty. Keep the prototype opt-in. A future trial
should measure first use in an ordinary browser, including Worker transfer
and startup. Moving numeric conversion into the scanner is a separate
experiment. The local harness and raw results are under tmp/wasm-dsv.

### Delimited scanner across a Worker boundary

Chrome 158 compared the D3 reader on the main thread with three Worker
paths. D3 and Wasm each returned finished columns by transferring typed
buffers and structured-cloning the other columns. A third Worker path
transferred Wasm's entire packed token buffer, then decoded and converted
it on the main thread. Every run began with an owned, preloaded input
buffer and ended at the same main-thread collector. Each path ran twice
in fresh browsers, with six warmups and 15 measured loads per browser.
Column value hashes, row counts, and storage layouts matched.

| Fixture | D3 on main | D3 in Worker | Wasm columns from Worker | Packed tokens from Worker |
| --- | ---: | ---: | ---: | ---: |
| ASCAT S96 ×32, first / warm (ms) | 68.0 / 66.4 | 122.4 / 107.4 | 129.8 / 85.5 | 79.4 / 57.3 |
| RefSeq, first / warm (ms) | 14.2 / 9.9 | 21.2 / 12.5 | 22.3 / 10.1 | 19.2 / 7.4 |
| Quoted Unicode CSV, first / warm (ms) | 71.7 / 72.7 | 107.8 / 91.5 | 103.3 / 51.5 | 80.6 / 37.6 |

The first Worker message took roughly 4 ms to enter the handler, including
Worker setup and script loading on localhost. Fetching and instantiating
the small Wasm module added about 1 ms in that environment. Returning the
completed Wasm columns cost 35.9 ms on scaled ASCAT and 10.1 ms on the
quoted CSV after warmup. About 19.6 and 4.0 ms, respectively, elapsed
while reading the cloned result on the main thread. Transferring the packed
buffer came back in about 0.1 ms. It left 50.3 ms of conversion on the main
thread for scaled ASCAT and 29.4 ms for quoted text. Bulk decode plus split
accounted for 25.8 and 21.3 ms of that work. Main-thread D3 remained the
fastest first load for all tested fixtures.

A hybrid trial transposed the normalized UTF-8 fields into column order
inside Wasm. It converted numeric columns in the Worker and returned
decisively textual columns as packed bytes. When the first token eliminated
Boolean, numeric, and date inference, the Worker could leave the text in
bytes. Numeric, Boolean, and date candidates used the shared Core converter.
This preserved output on the fixtures but added a second pass to count
column bytes and a third to scatter them. Warm loads took 92.7 ms on scaled
ASCAT, 11.8 ms on RefSeq, and 54.2 ms on quoted text, compared with 57.7,
7.3, and 37.5 ms for the packed buffer control in the same run. The hybrid
reduced main conversion to 4.8, 2.0, and 10.6 ms. On scaled ASCAT the
return still took 31.1 ms even though text columns could travel as bytes.
The remaining JavaScript arrays included nullable numeric values. On the
quoted text the return took 2.7 ms, but the byte transpose alone took
18.5 ms. These timings favor the single packed buffer for total throughput
and show the cost of moving more work away from the main thread.

A transport-only validity bitmap isolated the nullable numeric clone cost.
The Worker converted number-or-null arrays into Float64 buffers plus one
validity bit per cell. The main thread restored the usual arrays, preserving
null, negative zero, NaN, and infinities. The worker transport change
reduced return latency from 36.9 to 8.6 ms under D3 and from 36.7 to 8.7 ms
under Wasm in separate paired controls. Packing and unpacking added about
1.6 and 1.0 ms respectively after warmup.

| Scaled ASCAT path | First load (ms) | Warm load (ms) |
| --- | ---: | ---: |
| D3 on main | 68.3 | 67.3 |
| D3 Worker with ordinary nullable arrays | 125.2 | 108.4 |
| D3 Worker with transferable validity buffers | 103.4 | 82.2 |
| Wasm Worker with transferable validity buffers | 106.3 | 61.6 |

The hybrid with the same nullable transport reached 68.7 ms warm. Its byte
transpose still outweighed the saving from avoiding string clones. The
transfer format is a separate optimization from scanning, and the warm
worker does not settle the first-load tradeoff. A general nullable column
contract could remove the repacking and reconstruction costs if other
producers and consumers justify it. No parser or graph changes were made
for these experiments. The handoff harness and raw JSON results are under
tmp/wasm-dsv in the worktree.

### Direct decimal integers in the Wasm scanner

An optional scratch variant validates integer candidates on normalized UTF-8
tokens. The first row selects candidates from the eligible authored parse
directives or auto-inferred fields. Wasm checks each candidate through the
last row and writes a typed buffer. Only a whole column of exact signed or
unsigned 32-bit decimal integers takes that path. Blank cells, late text,
negative zero, nondecimal syntax, and out-of-range values use Core's
existing conversion on the original tokens. The remaining text is compacted
before bulk decoding, so accepted integer cells never become strings.

Chrome 158 measured the same scanner with this pass enabled and disabled
in separate Worker sessions. Both arms published the same values and
physical types. Each arm ran in two fresh sessions, with six warmups and
17 measured reads per session. Inputs were preloaded and the collector ran
in the Worker. ASCAT used a repeated real file and the integer-heavy CSV
used a synthetic chromosome field and four dense integer fields, including
a signed score and an offset above the signed 32-bit range.

| Fixture | Direct integer fields | Token-only first / warm (ms) | Integer pass first / warm (ms) |
| --- | --- | ---: | ---: |
| Dense integer CSV, 320,000 rows | start, end, quality, offset | 95.4 / 67.5 | 55.5 / 21.7 |
| ASCAT S96 ×32, 320,000 rows | pos | 81.9 / 66.9 | 95.1 / 60.1 |
| RefSeq, 28,144 rows | start, length, score | 14.1 / 7.9 | 17.9 / 7.4 |
| Quoted Unicode CSV, 180,000 rows | start | 83.2 / 42.5 | 98.0 / 40.5 |

The dense fixture reduced UTF-8 bytes sent to TextDecoder from 12.0 to
1.8 MB. Sampled first-load renderer RSS growth fell from about 96 to 44
MiB. On ASCAT only pos qualified. A late X kept chr textual, and fractional
or nullable measurements took the existing path. The candidate check and
text compaction together cost about 7 ms warm on ASCAT. The integer-heavy
case recouped those passes by removing most of its string work. The
mixed cases show much smaller throughput changes and a higher first-load
cost in the default browser.

Fusing the digit check with token traversal and combining the fallback
copy with its boundary walk cut the dense fixture's warm compaction from
4.6 to 2.3 ms. The module grew from 1,366 to 1,395 bytes, with no change in
gzip size (793 bytes). In a diagnostic ASCAT run with Liftoff disabled,
the first read was about 73 ms for token-only and 67 ms with the integer
pass. Chrome's default tiering remains part of the real first-load cost.

The scratch implementation passed 17 targeted and 240 generated parity
cases, including explicit string directives and signed/unsigned boundaries.
Keep the detector as an experiment for dense integer workloads. The
existing scanner remains the opt-in baseline. Source, tests, and raw
results are under tmp/wasm-dsv/integer in the worktree.

### Real integer-heavy TSV through the URL source

Exported a chr1 window from the local ENCODE methylation beta BigBed as a TSV
with the stored values and AutoSQL field names. The first 100,000 records
had 64 columns. All values fit an exact decimal integer in 63 columns,
including the two coordinates. The methylation fields were declared
numeric, and the scanner selected their physical width after checking the
values. This was a test of the text export. The indexed BigBed read path was
used only to prepare the fixture.

Chrome 158 opened the fixture through the actual Core UrlSource and
waited for collector publication. D3 used the regular TSV entry point.
The scratch Wasm variants used a registered reader on the existing
owned-block URL boundary, with the same parse directives. There were two
fresh browser sessions per path, four warmup replacements and seven or
eleven timed replacements per session. The measured interval began with
response bytes available. It includes reading the response body, first-use
Wasm module fetch and instantiation on localhost, Worker startup for the
Worker variants, and publication. Rendering, network delivery of the data
file, and decompression were outside the measurement. Ordered value
checksums and physical types agreed in all arms.

| Input | Size | Main D3 first / warm (ms) | Main Wasm first / warm (ms) | Worker Wasm first / warm (ms) |
| --- | ---: | ---: | ---: | ---: |
| Methylation, 5,000 rows | 1.0 MB | 19.0 / 14.6 | 12.7 / 9.0 | 24.8 / 8.3 |
| Methylation, 25,000 rows | 5.1 MB | 70.7 / 67.2 | 37.9 / 20.5 | 53.0 / 21.2 |
| Methylation, 50,000 rows | 10.4 MB | 151.3 / 136.3 | 78.2 / 40.7 | 96.6 / 42.6 |
| Methylation, 100,000 rows | 21.2 MB | 316.6 / 284.3 | 151.5 / 77.0 | 167.9 / 78.6 |
| ASCAT S96 raw TSV ×32 | 9.7 MB | 74.7 / 66.1 | 106.1 / 62.9 | 145.4 / 65.0 |

On the 100,000-row export the direct integer path removed about 20.7 MB
from UTF-8 token decoding. All three paths published 63 Int32 columns.
Sampled first-load renderer RSS growth was 341 MiB with main-thread D3,
104 MiB with main-thread Wasm, and 133 MiB with Worker Wasm. This is
renderer process growth above its pre-load baseline. Chrome reported a
135.5 ms longest main-thread task on the first main-Wasm load and a 70 ms
median on warm reloads. The same Wasm parser in the Worker produced no
observed main-thread long tasks in either phase. Its first publication
took 16.4 ms longer and the warm median changed by 1.6 ms. Worker D3 also
avoided observed long tasks, and its times were 326.5 / 281.3 ms. Moving
work to the Worker and reducing parse cost have separate effects.

At 5.1 MB the main-Wasm path already had no observed long tasks. The
Worker added first-load delay with similar warm throughput. At 10.4 MB,
main-thread Wasm had a 63 ms median longest task on the first load and
no observed long tasks on measured warm reloads. The Worker removed
that cold task and added 18.4 ms to first publication. At 9.7 MB
the mixed ASCAT fixture had one direct integer field. Its first load
still favored D3. Dataset byte size indicates the amount of work. How
much of the file can skip strings also affects the choice.

The first parity check caught a benchmark configuration difference. The
synthetic format name did not trigger TSV's automatic inference on the
ASCAT control. Using the same normalized format in each arm restored
parity before the recorded runs. The benchmark harness, build, and raw
Chrome results are under tmp/wasm-dsv/source-trial. The trial stays opt-in.

### uDSV tokenizer comparison

Tested uDSV 0.7.3 through the same Core URL source and collector. Both
readers used Core's complete-column inference and typed column conversion.
uDSV supplied string columns only. Warm Chrome medians were 66.5 to 60.6 ms
on scaled ASCAT, 73.6 to 66.9 ms on the quoted Unicode CSV, 67.3 to 60.5 ms
on the 25,000-row methylation TSV, and 275.9 to 271.7 ms on the 100,000-row
methylation TSV. Fixture value and storage checksums matched.

The short-record and mixed-line-ending controls each lost a row in the
tested uDSV setup. Schema probing also threw on empty and header-only input
without a trailing newline. Keep D3 as the production tokenizer. The
measured gains are too small to justify compatibility work for a
replacement. Preserve delimiter jumps as a potential tokenizer experiment.
The larger integer-heavy gains came from skipping numeric strings entirely.

### Release cleanup and picking verification

The optional scanner now lives under `scripts/experiments/wasm-dsv` alongside
its build instructions, a runnable Node example, and explicit compatibility
tests. It shares Core's token conversion. The Core tarball and Core and App
bundles exclude the experiment. The standalone scanner tests and its D3
conversion tests passed.

The source adapter audit traced the actual runtime callers. `SourceBatches`
still accepts row-based loaders and native file blocks, carries file and
viewport provenance, and submits success or failure through the graph
scheduler. Public readouts use records for bounded reads, selection and
picking. The remaining FlowNode and Collector machinery also serves loader
lifecycle, row-oriented integration fixtures, and derived dataset bindings.
The deleted row operators had no ordinary execution callers. Window and
JoinAggregate arithmetic and validation tests now exercise the columnar
operators. The real Tabix fixture verifies replacement and per-facet ranks
through the ordinary Core graph.

| Production JavaScript scope | Row master | Before cleanup | After cleanup and picking fix |
| --- | ---: | ---: | ---: |
| Core | 74,096 | 77,773 | 76,949 |
| App | 25,297 | 25,111 | 25,111 |
| Core data and view integration | 13,591 | 19,449 | 18,609 |

These are parser-token line counts for `ade9bb42c`, `8529e9719`, and
`f30b6523c`, using the same scope and exclusions as the previous recount.
Deleting the window family, scored-label filter and values classes removed
845 production lines. With the picking fix, the pass removed a net 824 lines.
Core and App together remain 2,667 production lines above row master.

The cached picking test initially returned the new middle-facet record for a
pixel in the old left facet on both GPU backends. Collector publication had
advanced while the cached buffer still contained a reused picking identifier.
Core now compares current publication to the revision drawn in the frame.
Explicit picks and hover check availability on submission and when resolving
the pixel. Layout invalidation also closes the previous frame. The test
checks a pending read, a second read before the replacement frame, repeat
picks, and hover after that frame. All 34 Core browser tests passed. A local
workspace link made the WebGPU font available to Vite in this linked worktree.

The pinned row control was `79098b094`. The browser runs used the same
recorded local responses, viewport, and GPU within each pair. ASCAT used five
measured pairs per sample after its first pair. ChromHMM used four measured
pairs after warmup and included provenance restore. PISA used five measured
rotations with two copies of the row control.

| Operation | Row median (ms) | Columnar median (ms) |
| --- | ---: | ---: |
| ASCAT S96 gamma replay | 151.0 | 24.1 |
| ASCAT S100 gamma replay | 166.4 | 28.1 |
| ChromHMM WebGL window replacement | 1,853.6 | 1,773.8 |
| ChromHMM WebGL regroup | 1,217.3 | 939.1 |
| ChromHMM WebGL restore | 1,666.8 | 860.1 |
| PISA WebGL first draw | 207.5–207.8 | 180.7 |
| PISA WebGPU first draw | 350.9–351.1 | 318.9 |

These timings include GPU completion. ASCAT score-grid hashes matched for
both samples. ChromHMM record counts and the five captures matched. PISA
matched 541,501 matrix cells, the matrix pixel hash and 1,350 zoomed labels
within each renderer. The PISA harness now checks the columnar readout
instead of requiring a particular backing array type. HCC1954, indexed ClinVar,
DepMap and HG002 matched WebGL canvas pixels and track counts. HG002 resolved
the same record on repeated picks. DynSeq matched opening, covered zoom,
allele change and window replacement records.

Core, App, Inspector and the dataflow benchmark workspace passed 5,268
Vitest tests. The Core, App and benchmark TypeScript checks, production
builds, minimal bundle check and changeset policy passed. A fresh standalone
consumer installed the Core tarball, resolved the typed entries and ran
parameter replay and dataset replacement through root, minimal, full and
browser entries.

A paired canvas capture compared 212 deterministic offline examples per
renderer. The initial full-page screenshots included embed chrome and
produced false discrepancies. Capturing the canvas alone and resolving the
same public fonts in both arms removed those differences. The animated
Gapminder annotations matched after the label transition settled. The
reversed-axes displacement case matched on repeat. The final counts were
211 of 212 in WebGL and 208 of 212 each in WebGPU and Canvas. The remaining
comparisons reproduced on the pre-cleanup `c118f938f` source.

- WebGL and WebGPU differ on the dense displacement stress example.
- WebGPU also differs on the text quality, text baseline and symlog examples.
- Canvas differs on the displacement stress example, the legend-brush
  torus and the two sequence logo examples.

The 25 randomized offline cases all rendered. Ten matched pixels in the
seeded WebGL trial. Exercise the intended behavior of the other randomized
cases without making an identical random pixel buffer the contract. The
broader external and dynamic example inventory still needs paired coverage.
The headless suite covers keyless category selection on a non-picking mark,
including updating the visible encoding from a programmatic write.

### Renderer difference triage and example inventory

The dense displacement example publishes the same 150 label anchors,
measured widths, and plot bounds. The real-clock WebGL captures differed
while the solver was running. The maximum offset difference fell from
about 20 pixels during early frames to below 0.000001 pixel at rest, when
the canvases matched. Canvas could settle at a different placement under
real frame contention. The test stepped the browser clock in both engines
and gave the shared solver the same frame intervals and work budget. The
Canvas offsets then matched exactly at each sampled frame. Both Canvas
and WebGPU produced identical final pixels with the controlled clock.
This check leaves the progressive frame budget in place.

The remaining offline WebGPU text and symlog captures had matching
published records, domains and canvas sizes. Their differing pixels were
29 for text quality, 85 for text baseline, and 19 for symlog, each by
one 8-bit color value. Each Canvas sequence-logo capture differed in 14
pixels by one color value. For the Canvas torus, full ordered hashes of
the million plotted records matched. Native Canvas readbacks also varied
between two row runs and between two columnar runs with those same
records. These comparisons are accepted as raster differences. The
original 212 deterministic offline cases match exactly in WebGL and
209 match exactly in each of Canvas and WebGPU.

The audit ran the 28 remaining external, dynamic, and App cases and the
pending faceted BigWig example on all three renderers. The existing
representative checks cover the seven other externally loaded cases.
Browser cases shared 124 recorded responses keyed by URL and Range,
with verified SHA-256 hashes. All 29 added pairs had matching publication
counts. They rendered in WebGL and Canvas. The only WebGPU runtime error
was shared by both engines. The lambda gene map sets a negative index
domain minimum for its label lane axis. WebGPU's high-precision scale
rejects that domain. The faceted BigWig example matched pixels in all
three renderers. MSA differed in the initial `zoomExtent` flag in two
generated readouts. Its scale domains, data extent and programmatic
zoom behavior matched.

After forcing a settled Canvas redraw, the ASCAT and PISA squid
captures matched exactly, along with their complete ordered mark-record
hashes. Five of the new WebGPU comparisons differed in only three to
nine pixels by one color value, with matching sampled records and
domains. The expression z-score summary was the sole WebGL difference,
covering four pixels. It reports the same six keyed means within
floating-point precision. Columnar App orders the categorical merge
input by the field and the pinned row flow emits the means in the
original group encounter order. A diagnostic with both group order
and rounding aligned produced identical pixels. The example's explicit
scale domain still determines the displayed category order.

All 25 randomized cases rendered in each engine on WebGL, Canvas and
WebGPU. The authored marks checked value ranges, finite coordinates,
interval direction, and non-overlapping pileup lanes as applicable.
Generated axes can change with the independent random samples. A
Shift-drag in the three brush examples matched selection membership
to mark colors and, in the linked example, to the downstream filter
count. Zoom probes exercised geometric and semantic zoom, multiscale
levels, viewport autoscaling and reactive padding. Indexed FASTA
revealed identical bases after zoom and loaded identical replacement
bases in a new window. Changing the empty-region example from Empty
to Signal changed the BigWig count from zero to 2,842 and hid the
message. Returning to Empty restored the message in both engines.

### Experimental named column input

The public named-data API now publishes borrowed columns through the same source
boundary as native loaders. The named binding owns one override and one update
generation. Validation runs before the generation changes, so malformed columns
leave a valid pending load eligible to publish. The field mapping is snapshotted
and backing storage remains read-only after publication.

A headless Core benchmark on Apple M5 with Node 26.8.1 alternated 15 measured
pairs after 10 warmups. The comparison used the pre-change columnar engine
(`b8e27c93e`) with fresh records and the new `setColumns()` with prepared typed
buffers. Timings include settling the graph and exclude preparation and readout.

| Pipeline              | Records (ms) | Prepared columns (ms) |
| --------------------- | -----------: | --------------------: |
| Identity, 24,000 rows |        4.778 |                 0.049 |
| Filter                |        2.624 |                 0.084 |
| Formula               |        3.869 |                 0.093 |
| Branch and Publish    |        4.005 |                 0.075 |
| Foreign Lookup        |        2.776 |                 0.290 |

The collector outputs matched in all cases. The ordinary Array column format
also preserves missing slots, and invalid shapes are rejected before they reach
the graph.

### CIGAR expansion argument allocation

`flattenCigar` now writes each operation's seven values directly to the
existing expansion writer. The previous loop built and spread a temporary
array for every operation.

With 96,000 prepared records and 480,000 output operations, median named-column
update time fell from 103.62 to 64.56 ms across 17 measured pairs. The middle
half moved from 102.71–133.21 ms to 63.89–67.58 ms. The paired outputs matched
and the CIGAR and alignment mismatch suites passed.

### Parameter-selected expression fields

Formula and Filter can bind a computed datum field once per block when the
key is a string supplied by the expression's parameter scope. The generated
kernel indexes the chosen column. The authored evaluator still handles
sparse or absent columns, coercible keys, and expressions that observe the
record as a value. The authored dependency list keeps dynamic key changes
reactive even when the generated kernel only reads the bound column.

At 96,000 rows, the median prepared-column Formula replay for
`datum[metric] + 1` fell from 54.62 to 0.15 ms across 15 measured pairs. Full
replacement fell from 53.95 to 0.18 ms. Ordinary Formula replacement held at
0.22 ms and Filter at 0.17 ms. All collector outputs matched.

### Regex fold field binding

RegexFold now resolves retained and folded fields before iterating a block.
Plain columns use direct reads. Packed nested columns still materialize their
cell values, and missing source fields emit undefined as before. This also
moves sample-map traversal out of the row loop.

The median for 24,000 prepared rows folded into 96,000 output rows fell from
4.07 to 1.19 ms across 21 measured pairs. The paired outputs matched and the
RegexFold suite passed.

### Collect reads within one block

Collect now binds its existing field reader directly when the indexed relation
has one block. If that block has a selection, the comparator translates the
ordinal through that selection. Multi-block order still uses the full
physical-address mapping.

At 96,000 prepared rows across 21 measured pairs, the unsorted numeric case
fell from 17.12 to 13.15 ms and grouped sorting fell from 11.53 to 9.24 ms.
The sorted case fell from 1.37 to 1.14 ms. Output order matched and the
Collect and collector suites passed.

### One-axis displacement reads columns by block

One-axis displacement now gathers positions and lengths through block-bound
readers, solves the same ordered relation, and scatters results through each
input selection. Dense blocks can publish a view of the solver output directly.
The solver still spans all blocks in a facet.

At 96,000 prepared rows across 21 measured pairs, the dense case fell from
6.36 to 0.99 ms. The pipeline with a reverse-sorted input, a Collect sort,
and per-row lengths fell from 14.20 to 5.39 ms against the immediate parent.
All output values matched.

### Remaining costs after the transform pass

A final headless comparison used named records on row baseline `79098b094`
and the new named-column API on the candidate. At 96,000 input rows,
unsorted Collect still cost 13.61 ms against the row engine's 10.90 ms.
FlattenCigar ran in 67.48 ms against 70.34 ms and one-axis displacement ran
in 1.04 ms against 2.98 ms. RegexFold at 24,000 input rows ran in 1.55 ms
against 1.73 ms. These are propagation medians and exclude preparation.

Interleaved MergeFacets with distinct files produced one block per row in
the earlier synthetic stress test. Combining those blocks would require a
representation that preserves per-row file provenance. The measured grouped
coverage workload already benefited from the columnar graph, so there was
insufficient evidence for that broader change. The isolated alignment
mismatch comparison varied with the benchmark configuration. A real BAM
track profile would provide a better basis for that follow-up.

### Raster merge and Hi-C publication

Merged master at `ade9bb42c`, including the raster and Hi-C feature at
`2b9f37ada`. The dry-run merge and raster cherry-pick exposed the same
11 conflicted files. The resolution kept the columnar graph and ported the
active readiness, domain, projection, and renderer boundaries.

The headless ingestion probe found that tile cell arrays and strings survive
column packing with their identity intact. WebGL upload and draw now share the
existing per-publication facet row cache. WebGPU reads the tile fields and
dimensions in packed block order and writes master’s raster buffers. Canvas
and SVG use the ordinary readout path. Raster domains memoize full cell scans
per publication and scan viewport-clipped cells separately.

The HiGlass and .hic sources keep graph publication pending during metadata
loading. The first accepted window completes the publication, including an
empty window. The readiness wait checks window coverage and loading errors.
Headless fixtures exercise this path and verify stale requests cannot
replace a newer window.

The first raster browser run passed 32 of 36 checks. Three gradient-brush
checks still used the retired collector API. One GPU opacity check sampled a
pick invalidated by a redraw. The migrated test waits one frame before
retrying an invalidated pick. The combined rerun passed all 41 raster and
columnar browser checks.

The workspace functional suites passed 5,905 tests. The focused workspace
type checks, Core build, minimal bundle check, API reference generation, and
changeset policy passed. The separate release-fixture suite has pre-existing
failures in this environment.

### Retiring test-only row operators after the raster merge

The columnar path already owns the expansion, axis layout, and one-axis
displacement operators. Their row equivalents survived through test imports.
The three cleanup commits deleted 13 production modules and 1,284 non-comment
JavaScript lines from Core without adding production code. The Core delta
against master `ade9bb42c` fell from +6,565 to +5,281 under the same count,
excluding tests and declarations.

| Cleanup | Commit | Production lines removed |
| --- | --- | ---: |
| Expansion, extraction, and alignment helpers | `1e1791399` | 525 |
| Axis layout and label overlap | `04d7f2178` | 510 |
| One-axis displacement and its solver | `1de572a66` | 249 |

The tests now exercise the active columnar operators and kernels. The
displacement suite uses a headless view to check that parameter updates
recompute placement, and the guide tests cover axis layout across geometry
changes. The retired row scheduler's replay and listener disposal assertions
were specific to the deleted implementations. The remaining row fixture chains
for file-partitioned trees and side inputs still need equivalent graph
coverage before those operators can be removed.

The workspace functional suites passed 5,888 tests. The run excluded the
release-fixture suite because of its pre-existing failures. Core type checking,
lint on the changed tests, the Core production build, and minimal bundle
verification passed.

### Retiring row text layout, two-axis displacement, and genome transforms

This round deleted 808 production JavaScript lines and added 15 in Core
for a net reduction of 793 from `5360dc79c`. The net Core increase against
master `2b9f37ada` fell from 5,281 to 4,488. These counts exclude tests,
comments, blank lines, and declarations.

| Cleanup | Commit | Net production lines removed |
| --- | --- | ---: |
| Text measurement, legend packing, and truncation | `454883d6f` | 235 |
| Two-axis displacement and solver forwarding module | `77e3c8664` | 379 |
| Pileup and genomic coordinate linearization | `e7855f5b4` | 179 |

Legend titles share the active truncation kernel. Headless tests cover font
configuration and reactive text measurement and legend positions. The
displacement tests now exercise columnar file and facet boundaries, keyed
and unkeyed replacement, and elapsed-time easing. Pileup tests verify that
lane state spans files within a facet and resets for the next facet.
Genome resolution lives at the Core binding boundary, which supplies
chromosome offsets to the isolated coordinate transform.

The workspace functional suites passed 5,874 tests with the release
fixtures excluded due to their known failures. Core type checking, lint on
the changed files, the production build, minimal bundle verification,
and release policy checks passed. The cleanup has no independent release
impact.

### Retiring row coverage, set intersections, sampling, and record IDs

This round deleted 433 production JavaScript lines and added 23 in Core,
for a net reduction of 410 from `ee793fd32`. The Core delta against master
`2b9f37ada` is now +4,078. The dedicated columnar directory contains 7,494
production lines, down by five. The counts exclude tests, comments, blank
lines, and declarations.

| Cleanup | Commit | Net production lines removed |
| --- | --- | ---: |
| Coverage and set intersections | `787ce68ec` | 288 |
| Reservoir sampling | `2aa88bfe9` | 75 |
| Record identifier allocation | `42c60263a` | 47 |

Coverage and set-intersection tests now exercise file and facet boundaries
through columnar blocks. Coverage sweeps and set memberships are allocated
per facet, so the kernels no longer need public reset methods. Point marks
share the reservoir kernel with the columnar sample transform. The record-ID
test verifies block reuse and separation across allocator instances without
depending on IDs allocated by other tests.

The first workspace run found one App test that still imported the retired
identifier module. `64c21adb2` updated the import to the shared constant.
The rerun passed 5,870 tests with the release fixtures excluded due to their
known failures. Core and App type checking, lint on changed files, the
Core production build, minimal bundle verification, and release policy
checks passed.

### Retiring the remaining row transforms and replay scheduler

The same Core JavaScript count fell by 1,393 lines from `a87f899d8`, with
1,521 deleted and 128 added. Twelve deleted lines came from the in-tree
`flowTestUtils.js` helper. The code-only reduction excluding that helper
is 1,381 lines. The comparable Core delta against master `2b9f37ada` is
now +2,685.

| Cleanup | Commit | Net lines removed |
| --- | --- | ---: |
| Row side-input transforms and their publication tracking | `8e30c2870` | 649 |
| Row Dendrogram and RegexFold, with file provenance restored | `618e0ab56` | 442 |
| Derived dataset declarations without a row collector | `f39d7611c` | 36 |
| Row Formula, Filter, Clone, and replay scheduling | `5a2891700` | 266 |

The active graph tests cover side-table replacement, ready empty input,
and viewport coverage. Coordinate lookup uses the same authored field
location helper as the other operators. Dendrogram regression tests
reproduced two failures before the fix: a faceted tree lost its edge file
schemas and ungrouped files with identical node keys failed as one tree.
Tree layout now follows the facet or physical file, and emitted edges
retain their file for downstream transformations. A headless Tabix test
also exercises RegexFold against files with different schemas.

Published datasets carry their name, producer, and spec location in the
lexical declaration. The graph owns the published relation. The remaining
loader hooks still handle source publication, readiness, and disposal,
and the loader fixtures still use the row collector. The historical benchmark
loads the row engine from its pinned checkout.

The workspace functional suites passed 5,824 tests. The run excluded the
release fixtures because of their pre-existing failures. Core, App, and
benchmark type checks, lint on changed files, the Core production build,
minimal bundle verification, and release policy checks passed.

### Direct loader publication pilot

The graph now subscribes to `DataSource` publications instead of adding
a `FlowNode` child. A publication carries pending, ready, or failed status.
Ready files carry row chunks or column blocks, with coverage when the
source is windowed. Core packs the accepted revision at settlement. Eager
URL and Tabix loaders pass whole chunks and preserve physical file order.
The URL test with async parsers completes the second descriptor first and
verifies declaration order at publication. Tabix tests verify empty covered
windows and distinct schemas across file boundaries.

Commit `20341cfdc` added 28 net production JavaScript lines in Core.
`ColumnarViewBinding` shrank by 78 lines. The type and the remaining
standalone row fan-out live at the source boundary. Other lazy source
fixtures and App's owner-local metadata load still use that fan-out.

Chromium paired WebGL timings used the recorded file responses and pinned
row checkout `79098b094`. ASCAT and ChromHMM used one warmup and three
measured pairs. GFF3 used one warmup and five measured rotations with an
additional pre-pilot columnar control at `0ef0cd31f`. Timings include the
GPU fence. A separate Chromium allocation sample per arm used a 64 KiB
sampling interval and included objects collected by V8. The MiB figures
estimate JavaScript allocations during the operation.

| Operation | Row median (ms) | Candidate median (ms) | Row sampled MiB | Candidate sampled MiB |
| --- | ---: | ---: | ---: | ---: |
| ASCAT S96 gamma replay | 152.6 | 24.6 | 249.8 | 19.0 |
| ASCAT S100 gamma replay | 168.0 | 26.8 | 271.8 | 18.0 |
| ChromHMM window replacement | 1,909.6 | 1,759.9 | 1,498.2 | 1,629.9 |
| ChromHMM regroup | 1,221.6 | 956.8 | 1,676.3 | 873.3 |
| ChromHMM restore | 1,835.4 | 847.9 | 2,177.2 | 813.2 |
| GFF3 window replacement | 259.5 | 260.9 | 29.0 | 18.5 |

ASCAT hashes matched before and after both gamma replays, and ChromHMM
counts and all five pixel captures matched. GFF3 matched the accepted
window and mark counts in all three arms. The pre-pilot columnar GFF3
replacement took 261.6 ms and sampled 19.8 MiB. The pre-pilot timing range
of 260.1–263.3 ms overlapped the candidate's 258.8–262.2 ms. The single
heap sample per arm cannot establish a pilot allocation gain. The row
comparisons measure the entire columnar branch.

The first workspace run found two fixtures that still reached into the
removed row child. `d76e22b69` moved them to a delayed URL response and
an invalid lazy publication. The rerun passed 5,825 tests with the
known failing release fixtures excluded. Core and App type checks, lint,
the Core production build, minimal bundle verification, and release policy
checks passed.

### Row loader transport retirement

App's owner-local sample identity and the remaining loader fixtures switched
to source publications in `d36dda64a`. The fixture readouts now exercise
Graph settlement with file boundaries and viewport coverage. `67be74b8a`
removed the row collector and its viewport index after moving lookup,
picking, domain, and notification checks to columnar snapshots.
`c96f7e6e6` removed the row node hierarchy and its value-publication fan-out.
`DataSource` retains lifecycle hooks and submits completed publications in
the parameter transaction. A ready file can still contain row chunks for
formats that decode to records. HiGlass tiles and scale groups can publish
their existing row arrays directly.

From `876984a1c`, the standard counter found 108 added and 1,098 deleted
non-comment JavaScript lines under `packages/core/src`. The deletion includes
23 lines in the test-only `flowTestUtils.js` helper. Excluding that helper,
Core runtime code fell by 967 lines. From the raster-merge master baseline
`2b9f37ada`, Core runtime code is 1,758 lines larger with the same policy
(11,006 added and 9,248 deleted). This round measured size. The isolated
grouped-coverage run used one repeat to verify output parity and confirm that
the historical row runner still loads from `d9c18e8fa`.

Type checking caught two test sources that still called the row propagator.
They now stage records for a source publication. The legend browser scripts
still used the old collector API. `0e130e3a0` moved them to columnar readouts. Interactive legends, gradient
legends, and categorical selection passed on Canvas, WebGL, and WebGPU.
The GPU categorical membership test recorded zero ready publications
during 12 selection changes, and the filtered control published once.

The workspace functional run passed 5,798 tests with the known failing
release fixtures excluded. Core, App, and benchmark type checks, lint on
changed code, Core production build, minimal bundle verification, and
release policy checks passed.

### Typed genomic linearization and radix sort prototype

The trial used a scratch copy of `ef8c629fe`. The ordinary Core linearization
bindings passed the resolved contig map and total assembly size. The operator
validated the adjusted coordinate against its own contig and allowed its
exclusive end. It wrote Uint32 through a maximum assembly endpoint of
4,294,967,295 and Float64 for larger assemblies. Numeric strings kept their
ordinary conversion. Missing and non-integer positions failed with the
authored field and contig. The graph test switched from a small assembly to
one with an endpoint over 2^32 and checked the previous snapshot as well.

The stable four-pass radix prototype sorted logical row ordinals for
ungrouped, single-key numeric Collect with plain Uint32 keys in every block.
It reused Collect's physical row mapping and output selection. The separate
ordered-input check returned already ordered facets directly. Descending order,
repeated selections, duplicate keys, and file provenance matched the
comparison sort. Mixed and grouped keys continued through the existing path.

Chrome 158.0.8127.37 on Apple M5 used the 28,144-row RefSeq hg38 release
232 fixture (gzip SHA-256
`cae440420a7b587c1534d650c2c47a45331f0142ffa7beebdf422b9e239e29ef`).
The isolated runs used seven warmups and 21 timed batches per arm in rotating
order. Timings below include the real operators, including Collect's index
setup and output block formation.

| Linearization | Unchecked Float64 (ms) | Checked Float64 (ms) | Checked Uint32 (ms) |
| --- | ---: | ---: | ---: |
| RefSeq | 0.640 | 0.648 | 0.644 |
| RefSeq ×16 | 10.667 | 10.733 | 10.433 |

The coordinate buffer fell from 225,152 to 112,576 bytes for RefSeq.
Validation cost was within the measurement spread.

| Collect with a Uint32 key | Comparison sort (ms) | Radix with ordered-input check (ms) |
| --- | ---: | ---: |
| RefSeq, native order | 6.017 | 0.242 |
| RefSeq, shuffled selection | 8.867 | 0.392 |
| 500,000 shuffled rows, one block | 200.1 | 5.2 |
| 500,000 nearly sorted rows, one block | 11.8 | 6.6 |
| 100,000 shuffled rows, four interleaved files | 46.975 | 5.9 |

The four-file stress case still emitted 74,977 blocks. Radix sorting changes
key ordering cost and preserves the existing provenance representation. The
native RefSeq input had 12,515 adjacent decreases in the linearized start.

A repeat added a comparison-sort control that gathered the keys once. It
brought native RefSeq Collect from 6.400 to 4.325 ms, while radix took
0.242 ms in the same repeat. At 500,000 shuffled rows the gathered comparison
took 107.7 ms and adaptive radix 5.3 ms. On the nearly sorted 500,000-row
control the balance changed. The gathered comparison took 5.9 ms and adaptive
radix 7.1 ms. Key gathering alone helps, and input order still matters when
choosing a production sort path.

The ordinary RefSeq WebGL spec ran 11 measured rotations after four warmups
with a locally replayed TSV response. All three arms produced 27,499
transcript bodies with the same ordered field hash, locus domain and frame
hash.

| RefSeq WebGL | Previous (ms) | Checked Uint32 (ms) | Checked Uint32 and radix (ms) |
| --- | ---: | ---: | ---: |
| Linearization operators | 1.8 | 1.8 | 1.4 |
| All Collect operators | 21.3 | 22.4 | 13.4 |
| Graph settlement | 54.1 | 53.0 | 46.0 |
| Embed through GPU fence | 130.5 | 130.4 | 122.6 |

The median paired savings against the previous arm was 7.1 ms for Collect
and 9.3 ms through the fence. Collect was faster in all 11 runs and the
fence in nine. The paired fence difference ranged from 10.8 ms slower to
15.5 ms faster. Typed storage alone changed size and gave similar latency.

Core and benchmark type checks passed. The functional workspace run passed
5,809 tests including 11 prototype checks, with the known release fixtures
excluded. The prototype stayed outside the shipped engine. A production pass
should review compatibility for authored positions that currently extend
outside a contig and measure the small-input crossover.

#### Reuse Core's existing radix sort

Core already has a stable permutation sorter in
`packages/core/src/utils/radixSort.js`. A follow-up scratch trial used it
with the `ArrayLike<number>` input and descending support from PoC commit
`81f432709`. It kept Collect's exact sortedness check and used the existing
ordinal selection path. The utility and prototype suites passed 27 tests,
including repeated keys and stable descending order.

In the same Chrome benchmark, native RefSeq Collect was 6.008 ms with the
current comparator, 0.233 ms with the new byte-wise kernel, and 0.258 ms
with the shared sorter. At 500,000 shuffled rows the three medians were
198.3, 5.0, and 6.8 ms. At 500,000 nearly sorted rows they were 11.7, 6.8,
and 5.8 ms. These are isolated Collect timings. The WebGL measurements above
still describe the first prototype.

With the timing switches removed, the shared version adds 74 net
non-comment production lines across Core, down from 118 for the first
prototype. The split is 27 for checked typed linearization, 41 for Collect,
and 6 for the existing utility. That is 101 added and 27 deleted overall.
Use the shared sorter if the change is promoted into Core.

#### Production implementation

The first implementation checked every position against its contig. Recorded
browser inputs exposed a probe beyond hg18 chromosome 14 in the legacy ASCAT
example and a fractional label midpoint in Sashimi. Changing the ASCAT
assembly to hg19 did not fit the legacy files. The maintained hg19 recipe
uses different inputs. The final implementation preserves the existing
coordinate values and both original example specs.

Core now passes assembly size and the existing chromosome offsets to the
linearizer. Eligible assemblies start with Uint32 output. A value that would
lose precision or wrap promotes just its output column to Float64 and
preserves earlier values in the column. Wider assemblies start with Float64.
The GenomeSpy v2.0 TODO records the proposed whole-base and contig-bound
checks. The changeset describes the compatible storage and sorting gains.

Collect uses Core's shared stable radix sorter for ungrouped numeric sorts
with a single dense Uint32 key. It preserves repeated logical rows and file
provenance in both directions and reuses an exactly ordered facet. The final
engine changes add 67 net non-comment Core JavaScript lines against
`db20ab4ed`, with 90 added and 23 removed.

The functional workspace suites passed 5,804 tests with the known failing
release fixtures excluded. Core and benchmark type checks, lint on the
changed code, the production build, minimal bundle verification, and
changeset policy passed. All 16 genomic examples in the focused Chrome WebGL
replay completed without source or processing errors.

The production-shaped RefSeq replay used the same fixture and protocol as the
prototype. The previous, Uint32-only, and Uint32 plus radix arms all matched
the 27,499 ordered transcript-body rows, locus domain, and WebGL frame hash.

| RefSeq WebGL | Previous (ms) | Uint32 only (ms) | Uint32 and radix (ms) |
| --- | ---: | ---: | ---: |
| Linearization operators | 1.8 | 1.9 | 1.8 |
| All Collect operators | 23.9 | 25.4 | 15.9 |
| Graph settlement | 55.7 | 58.6 | 49.4 |
| Embed through GPU fence | 134.9 | 136.9 | 127.6 |

Against the previous arm, the median paired savings was 7.7 ms for Collect
and 5.3 ms through the fence. Collect was faster in all 11 pairs. The fence
was faster in nine pairs and the difference ranged from 18.2 ms slower to
33.8 ms faster.

### Grouped Collect and coverage grouping

The paper spec's G score and LOH summaries run weighted coverage on `chr`,
`startpos`, and `endpos`. App inserts a grouped Collect and a k-way merge
before the summary transforms. Core sorts and merges on the detail view's
internally linearized start. With valid local starts and consistent contig
names, that order gives coverage contiguous chromosome runs with ascending
local starts. The authored transforms and locus encodings use local fields
throughout. See `cnv-segments.json` in `genomespy-paper-2024-spec` at
`9cba2d4f52f348ec76789c51986a21e1e98c1126`.

We checked all 2,119 rows of `decider-data/segments.tsv` against Core's hg38
offsets. Each of the 14 samples occupied one contiguous run with zero
decreases in linearized start. The file jumped backward at all 13 sample
boundaries. Both summaries were sorting already ordered sample runs, and the
merge still establishes cohort order across those runs. G score slider
changes reuse the cached preparation and merge. Membership changes rerun
the merge over the prepared runs.

Grouped Collect now scans each group's existing numeric sort key in logical
row order. A group with finite keys in the requested order skips the sort.
Inversions and keys needing the comparator's existing coercion or missing
value handling use the stable comparison sort. Group encounter order, ties,
selections, and file provenance keep their existing behavior.

Isolated Node 26.8.1 timings compare the working tree with `b7c5d3ca2`. The
measurements include grouping, row indexing, and output selections. Each
median uses nine timed batches with alternating execution order.

| Grouped Collect input | Previous (ms) | With order check (ms) |
| --- | ---: | ---: |
| Paper segments, one block | 0.064 | 0.045 |
| Paper segments, already faceted | 0.094 | 0.064 |
| 500,000 sorted rows, one block | 16.0 | 10.4 |
| 500,000 sorted rows, already faceted | 20.1 | 13.3 |

The initial shuffled-input run suggested a large speedup. It did not
reproduce with additional warmup and identical module loading. On 500,000
shuffled rows the follow-up measured 96.8 to 95.2 ms, close to the 1.1%
variation in the baseline-against-itself control. Outputs matched across
all benchmark cases. The 36 focused tests, Core type check, and changed-file
lint passed.

Both coverage transforms accept `chrom` and `asChrom`. The key delimits
sweeps as well as labeling the output. `coverage` starts a new sweep on
each change of chromosome and on file changes in an unfaceted stream.
`categoricalCoverage` requires one contiguous run per chromosome within a
facet. For GenomeSpy v2.0, consider a shared `groupby` field list with
grouping fields carried into the output. Each key would define an
independent sweep within its partition. Contiguous start-sorted groups
could be swept directly, with partitioning and stable sorting as needed.
The v2.0 contract should specify file boundaries explicitly. Until then,
keep the existing options and partition behavior.

### BBI signed coordinate decoding

The pinned `@gmod/bbi` 9.3.3 reader interprets coordinates in raw BigBed
and BigWig blocks with `getInt32`. The file stores unsigned chromosome-local
coordinates. An endpoint of 2,147,483,650 reaches the reader's overlap
check as −2,147,483,646, so the reader drops an otherwise matching interval
before GenomeSpy receives it. The threshold applies to an individual
reference sequence. Genome-wide coordinate linearization happens later.

We reproduced this with separate BigBed and raw BigWig fixtures, each with
one reference sequence of length `2^31 + 16`. The query found the control
interval below `2^31` and dropped both an interval crossing the boundary
and one wholly above it. Replacing the signed coordinate reads with
`getUint32` in memory recovered both intervals in both formats. A broad
query starting below the signed coordinate range also recovered them after
unsigned reinterpretation and client-side filtering. That workaround can
read from the start of the chromosome for a small viewport query. The
decoder fix belongs in `@gmod/bbi`, with the same boundary cases checked in
its typed-array and WebAssembly paths.

This is a decoder correctness issue. The storage optimization in `01818f876`
packs the coordinates returned by the reader into `Uint32Array` and
widens a BigBed or BigWig column if needed to preserve a decoded value.
That change reduces packing time or coordinate buffer size independently
of the decoder's ability to return intervals on very long contigs.

### Native BAM window publication

The local HG002 alignment example provided two chr20 windows for profiling.
With decoded reads already available, converting 13,520 reads into records
took about 7 ms and packing them into columns took about 10 ms. At 101,865
reads, the corresponding medians were about 86 ms and 47 ms. Cached range
queries took about 1–4 ms in the initial profile. Getter work, quality
copies, and the generic record packer account for the remaining source work.

BamSource now fills one block directly from decoded reads. Both publication
paths share the same field mapping, including always-present missing tags
and owned quality arrays. The row adapter can materialize the block in the
original chunk order. The normal graph path skips intermediate source
records and per-field descriptor checks in the generic packer.

Node 26.8.1 measurements used the actual window loader and publication
conversion with the same warmed local BAM reader. Each median uses 13
alternating pairs after four warmup pairs. Every ordered field matched,
including qualities and tags.

| Window | Reads | Previous (ms) | Direct columns (ms) |
| --- | ---: | ---: | ---: |
| 20 kb, default fields | 13,520 | 15.67 | 14.73 |
| 150 kb, HP and PS tags | 101,865 | 139.49 | 120.44 |

Separate prototypes tried column-by-column getters, dense row transposition,
and packing qualities into a single byte buffer with list offsets. Packed
qualities reduced isolated detail conversion to 5.8 ms from 16.3 ms, so
they remain a promising allocation target. Expansion with inherited fields
can currently materialize a packed quality list per output row, and the
mismatch transform reads a full quality list to access an individual value.
The direct writer retains ordinary per-read quality arrays. A packed
representation should be evaluated together with downstream list handling.

### Packed BAM qualities and shared inherited lists

`d029aaca9` gives gathered lists one selection entry per output row and
shares the backing offsets, child indices, and values. Expansion preserves
inherited lists and the existing per-file field shape. AlignmentMismatches
reads individual scores from a packed list. BAM now owns one byte buffer per
window and uses actual quality lengths to build its offsets. Missing values,
empty reads, and the BAM byte value 255 survive the same reader contract.

On the 13,520-read HG002 window in Node 26.8.1, the ordinary writer and packed
writer produced matching ordered output for both the authored field lists
and default all-field expansion. Each variant ran nine warm measurements in
a separate process. The all-field outputs include 16,697
CIGAR segments and 10,865 mismatches.

| All-field Node replay | Ordinary | Packed with shared lists |
| --- | ---: | ---: |
| Cached query and column publication | 14.02 ms | 5.99 ms |
| CIGAR expansion | 5.79 ms | 8.78 ms |
| Mismatch expansion | 11.82 ms | 11.69 ms |
| Full row readback of both outputs | 66.37 ms | 80.69 ms |
| Retained heap and ArrayBuffers after GC | 33.81 MiB | 19.71 MiB |

Packed input with the old expansion behavior retained 52.17 MiB. In the
authored mismatch branch, packed input with the old score reads took 39.78 ms
against 10.19 ms for ordinary qualities. Indexed score reads brought that
phase back to 10.20 ms in the production candidate. A readback-scoped cache
trial reduced distinct arrays but gave no timing gain once both readback
variants bound the field list ahead of iteration.

The unmodified HG002 BAM example ran in Chrome with local range responses
and WebGL. Eight measured alternating replacements per session followed
four warmups. Session medians were 249–262 ms for ordinary qualities and
258–259 ms for packed qualities, including the authored debounce. The
renderer process RSS sampled during four separate replacements peaked at
610–616 MiB with ordinary qualities and 583–590 MiB with packed qualities.
After GC, V8 heap plus backing storage was about 70.6 MiB and 66.2 MiB,
respectively. All sessions agreed on the 2,669 mismatch summary rows at the
final viewport. The plot pixels below the header matched exactly. Pixels in
the header band also varied between the two ordinary control captures.

The GFF3 covered-window and empty-replacement browser test and its error
handling test passed. Core dataflow and view suites passed 1,727 tests.
Core type checking, formatting, and changed-file lint passed.

### Bulk row readback

Tracing the authored HG002 spec in Chrome/WebGL showed 10–76 records
materialized per startup or zoom check, mostly for labels. Setting the
base-quality threshold materialized four records. These records carried no
packed qualities. Eight pointer moves over the alignments materialized eight
quality-bearing picks. Bulk scans remain possible through search, App selection
summaries, and callers that explicitly iterate rows.

Bulk iteration now enumerates the columns of each block once. It keeps
reconstructing plain rows and packed list values on demand. A Node 26.8.1
replay alternated the previous per-row enumeration loop and the production
readout. Each median uses 15 measurements after four warmup pairs. The
ordered output matched, including repeated selections and absent fields.

| Full readback | Per-row enumeration (ms) | Per-block enumeration (ms) |
| --- | ---: | ---: |
| HG002 CIGAR and mismatch outputs, 27,562 rows | 80.73 | 44.15 |
| Scalar control, 150,000 rows | 49.04 | 43.67 |

Reusing the temporary field pairs saved another 2–3 ms on BAM in the
prototype. The production reader keeps the simpler field loop and shares the
packed buffers through the existing column representation.

### Grouping guarantees follow-up

The columnar engine delivers the grouping optimization proposed for Stack.
CategoricalCoverage certifies contiguous span keys within each logical facet
and records their exclusive row ends. Lookup and Formula can carry the
guarantee through writes to other fields. A selective Filter preserves key
contiguity and discards the old positions. File provenance travels with
blocks, including when a group crosses a file boundary. The row-engine
proposal to publish individual groups downstream is retired with that engine.
[ChromHMM verification](#chromhmm-rebaseline-and-coverage-group-ends)

Stack groups one span at a time on certified input, while its output builder
still accumulates a facet-wide array of row references. The old Epilogos
prototype reduced row-engine summary time by 21–23% on the 264-profile,
16 Mb workload. Its largest grouping buffer held about 303,000 rows, and
each span had at most 15. Use that workload to remeasure peak temporary
memory and time against today's columnar Stack before changing output
assembly. Keep stack bounds, row order, and file provenance in the comparison.

Aggregate still groups through maps. Count and dense numeric sums already
avoid buffering measure values. If a workload with exact quantiles or another
buffered reducer warrants it, try finalizing one certified primitive key run
at a time with the existing reducers. Test runs that cross file blocks,
separate facets, and empty inputs. Compound keys need a proof that preserves
the current nested output order. For input `(A,x), (B,y), (A,z)`, the full
tuples each occupy one run and Aggregate emits `A/x, A/z, B/y`. The
sample-ordered Epilogos background has repeating state keys and is a useful
fallback control. A sort can establish a grouping guarantee when its
comparator ties agree with the reducer's key equality.

### End-to-end dictionary encoding after the columnar merge

The t-SNE fixture has 1,500,131 points and 29 `sample` labels. Parquet uses
dictionary encoding for that column in all three row groups. Every group uses
all 29 labels and the later groups assign different codes. The current
Parquet decoder expands those codes before the columnar reader receives the
chunks. In the Core-only Chrome initialization profile, discovering the
nominal domain took about 21 ms on either renderer. WebGPU spent another
24 ms building the per-point color ID series. The WebGL profile likewise
showed a per-point categorical index lookup in vertex preparation.

Keep source-provided integer codes and immutable dictionaries through the
columnar graph. Preserve missing-field and null semantics, and return logical
labels through ordinary field reads, expressions, picking, and row readback.
Filter and Project can share the original code buffers. Derive the domain
from used levels in logical first-use order. A producer can record that
order during decode. A filter or reorder can require scanning the selected
codes to recover it. Map each dictionary to the scale's stable GPU IDs once,
then translate the row codes numerically through the existing renderer API.
Preserve explicit domain order and stable color assignments across updates.

After merging the engine, compare the complete source-to-renderer path
against the merged baseline on t-SNE. Measure initialization through GPU
resource preparation and peak memory. Verify legend order, color assignment,
and picking with multiple dictionaries and a filtered input. The installed
Parquet reader's chunk callback receives expanded values. An equivalent
Arrow IPC fixture can isolate the Core and renderer gains because its
decoder exposes dictionary batches.

Evaluate transform consumers independently after that comparison. Aggregate
and CategoricalCoverage can use direct group slots or counters for small
compatible dictionaries. Reuse the existing grouping and output order
contracts. Stack already skips hash grouping on certified contiguous input.
Measure unordered grouping or category sorting there, with sort ranks that
respect the configured comparator. Keep automatic encoding and expression
rewrites for separate experiments.
[Dictionary column design](columnar-restart-plan.md#dictionary-columns-and-expression-binding)
[CategoricalCoverage controls](#dictionary-codes-and-categorical-grouping)

#### FUSE methylation and grouped Collect

The FUSE methylation BigBed has 61 sample columns. `regexFold` derives the
sample labels from the field names and emits them in CpG-major order. The
samples are interleaved, so Collect partitions the filtered rows by `sample`
before publishing the sample facets. The Chrome navigation profile showed 32.8
ms on the `Map.groupBy` call in `partitionRows` over the captured interaction.

A scratch comparison in Chrome captured the actual input to that call after
navigating to the BRCA1 promoter bookmark with WebGPU. Each arm grouped 528,449
rows into 61 buckets. The arms rotated across 16 measured rounds after four
warmups. Every arm produced the same groups in first-appearance order with the
same ordered row ordinals in each group.

| Grouping kernel                           | Median (ms) | Range (ms) |
| ----------------------------------------- | ----------: | ---------: |
| `Map.groupBy` with the bound field reader |       10.20 | 9.70–10.80 |
| `Map.groupBy` with pre-read string keys   |        8.20 |  7.90–9.00 |
| `Map.groupBy` with `Uint8Array` codes     |        7.65 |  7.20–8.20 |
| Direct buckets indexed by the same codes  |        6.15 |  5.80–6.60 |

The timer covered grouping and bucket allocation. Key preparation, per-facet
sorting, publication, and rendering were outside the timer. The key-type change
alone saved 0.55 ms against the pre-read string control. Direct buckets saved
4.05 ms against the current kernel, about 40% in this replay.

`regexFold` can use its existing schema-derived sample labels as a dictionary
and write one-byte codes during the fold. A grouped Collect path can then index
the buckets directly and resolve the label once per output facet. A filter can
change the first-appearance order, so derive that order from the selected rows.
Use compatible dictionaries or remap codes before grouping across blocks with
different dictionaries. Measure this as part of the dictionary column follow-up,
including code production and viewport completion.

## 2026-11-30

### Packed CIGAR storage behind the existing grammar

The RNA-seq Sashimi example originally expanded the same BAM reads in separate
coverage and junction branches. Moving `flattenCigar` to the shared layer
reduced the chr10 replacement from six expansion passes to four and from 53,709
to 35,722 read visits. The ordered coverage, junction arc, and junction label
records matched at startup and after replacement, excluding generated picking
IDs.

On the original six expansion inputs, the 53,709 read visits contained 1,185
distinct CIGAR strings. One value accounted for 85% of visits. A warm replay of
all six transforms took a median 8.0 ms with the regex, 5.9 ms with a decimal
scanner, 5.7 ms with a one-entry parse cache, and 5.5 ms with a cache scoped to
one replay. The variants published the same operation rows. These timings cover
expansion over prepared inputs.

The BAM reader exposes packed operation words through `NUMERIC_CIGAR`. GenomeSpy
currently asks it to format the words as SAM text at publication and parses that
text again when walking the operations. A follow-up could publish one owned
operation buffer with offsets per read. The field would remain logically a CIGAR
string, with text formatted on demand for expressions, tooltips, and row
readback.

Keep the existing `cigar` field selector and output fields for `flattenCigar`
and `alignmentMismatches`. Bind the operation reader to the selected column's
storage in each block. Packed words and parsed text feed the same operation
semantics. If a Formula replaces the field with text, the transform binds the
text parser for that block. Filters and sorts can share the operation buffer,
and projection, renaming, and `copyFields` should carry its logical values
through the ordinary column operations.

Check ordered output and text readback with sparse fields, `*`, malformed text,
long BAM CIGARs, repeated selections, and copied or renamed columns. Include a
composed case with `alignmentMismatches` and a tooltip that reads `cigar`.
Measure BAM publication through rendering, including peak memory and text
readback, before adopting a packed representation.
[Earlier expansion measurements](#cigar-expansion-argument-allocation)

### MCCA bookmark restore and source readiness

Bookmarks 4 and 5 add and derive sample metadata. Entering bookmark 6 removes
the previous metadata and derives a different attribute. Both engines spend
most of these transitions rebuilding metadata views and reconfiguring shared
scales. The row comparison used `2b9f37ada`, the PR merge base, with the same
MCCA files and browser.

The columnar readiness path repeatedly walked a view's graph dependencies and
scanned the registered sources. It now saves the ordered source bindings on
the bound view. A relation keeps the same input edges for its lifetime, and
readiness still reads the current status from each source. Keeping the list on
the bound view preserves distinct views with identical paths and releases the
list when the view is disposed.

Five paired Chrome experiments compared the existing columnar path with the
dependency cache. Median click-to-dialog times went from 619 to 603 ms for
bookmark 4, 827 to 794 ms for bookmark 5, and 497 to 477 ms for bookmark 6.
Three repeat pairs using the implemented cache measured the following medians
through visible-data readiness and two animation frames.

| Destination | Row engine | Columnar with cache |
| --- | ---: | ---: |
| Bookmark 4 | 622 ms | 656 ms |
| Bookmark 5 | 840 ms | 875 ms |
| Bookmark 6 | 470 ms | 502 ms |

Both engines reached ready with matching view counts on the full tour. One CPU
sample per transition attributed 17, 40, and 26 ms to source-dependency lookup
before the change. The repeat sampled no time there. A control that skipped
`clearTimeout` when there was no timer gave no repeatable improvement.

Computing scale-member sort keys once per sort saved about 100–140 ms on the
same three transitions. Scale ordering is shared with the row engine and is
tracked in [#780](https://github.com/genome-spy/genome-spy/issues/780). Path
strings are sort keys and can be identical for distinct members. Interval
metadata scans also spent about 18–20 ms materializing rows before checking
overlap. That readback work is tracked in
[#781](https://github.com/genome-spy/genome-spy/issues/781).

### Merge closeout

Core and App now use one columnar engine. The [closeout](columnar-restart-plan.md#closeout-for-pr-766)
records the disposition of the working plans and links the remaining work.
The public docs cover the experimental column input, transform hierarchy,
row compatibility, and keyed displacement. The release notes are consolidated
into one fragment for this PR.

The paired audit measured 212 deterministic examples per renderer, checked
25 randomized examples for expected behavior, and covered 29 additional
external, dynamic, or App cases. Manual checks also covered private specs.
The MCCA tour exposed a readiness regression and a larger shared metadata
rebuild cost. The columnar readiness improvement shipped separately from
the metadata follow-ups.

At `c54d72549`, 5,820 tests passed in the development checkout. Release-tool
fixtures could not enumerate the ignored local `packages/private` directory
without a manifest. All 28 release-tool tests passed from a clean tracked
snapshot. The PR's final CI run is recorded on GitHub.
