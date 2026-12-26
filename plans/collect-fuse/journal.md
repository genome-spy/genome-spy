# Collect on FUSE, FigWig and MCCA

## Final revision

The final implementation at `f60359332` keeps the three optimizations described
in [the cross-browser results](#final-branch-results). After the
[consolidation experiments](#consolidation-experiments) we removed the
[redundant permutation copy](#one-redundant-copy) and documented the criteria
for specializing Collect. The net increase is 92 production lines in one file.
Earlier entries record intermediate experiments and decisions.

Warm Chromium 156 medians in milliseconds against `1751d157e`, with 25 rounds
using the same setup as the cross-browser comparison. The dense FUSE baseline
varied between runs. The branch stayed near 3 ms in Collect.

| Operation                | Master | Final |
| ------------------------ | -----: | ----: |
| FUSE bookmark Collect    |    5.7 |   1.5 |
| FUSE bookmark pipeline   |   16.1 |   9.9 |
| FUSE dense Collect       |   15.0 |   2.9 |
| FUSE dense pipeline      |   31.7 |  19.3 |
| FigWig Prrx1, 256 tracks |  3.110 | 0.333 |
| FigWig annotation exons  |  3.825 | 3.090 |
| MCCA mutations           |  1.865 | 0.160 |
| MCCA copy ratios         |  1.027 | 0.106 |
| MCCA annotation exons    |  3.775 | 3.010 |

The FUSE pipeline starts with decoded features and ends at Collect. All other
rows time Collect alone. No timings include rendering or network transfers.

The final revision matched master on all three workloads and 2,312 grouping
cases. It matched the preceding implementation on 1,344 sort cases. The
allocation probe confirmed a saving of 1,163,248 bytes for 290,812 rows with and
without an input selection. All 586 columnar and worker tests, Core TypeScript,
focused lint, formatting and release checks passed. See the
[controls and limitations](#controls-and-limitations) for slower fallback cases.
The grouping paths did not change after those measurements.

## Recommendation

Count dictionary codes first and write physical row indices directly into one
Uint32Array, with a disjoint view per facet. In three fresh Chromium runs on
dense chr1, median Collect time fell from 11.0–11.1 to 3.0 ms. The pipeline from
parsing already decoded BigBed features through Collect fell from 29.1–29.5 to
19.4–19.7 ms. The prototype runs locally. No product code changed.

Keep this optimization in
[Collect](../../packages/core/src/data/columnar/transforms/collect.js). The data
itself is enough to recognize the case. No FUSE, BigBed or RegexFold knowledge
needs to cross the operator boundary.

## Observed workload

Started from master `1751d157e` with #1023 merged. Loaded the local FUSE
specification in the current App using Chromium, keeping the data tracks,
assembly and opening bookmark. Omitted unrelated remote annotation tracks. A
temporary Vite probe captured the graph inputs and output at Collect. The
relevant track uses the integer-schema BigBed with 61 sample columns.

The operator groups by `sample` and sorts each group by `_start` ascending. One
block, a filter selection, byte dictionary codes and a full Uint32 position
column reach `collectBlockGroups`. The two windows contain the following rows
after linearizing, folding and filtering on `beta >= 0`.

| Window, half-open            |  Sites |    Folded |  Selected | Rows per sample |
| ---------------------------- | -----: | --------: | --------: | --------------: |
| chr17 [7,559,438, 7,819,438) | 11,418 |   696,498 |   685,818 |    8,073–11,418 |
| chr1 [1,000,000, 1,260,000)  | 21,776 | 1,328,336 | 1,308,411 |   17,279–21,776 |

Both inputs had zero position inversions. Each sample therefore sees a sorted
subsequence. Comparing output with grouping alone confirmed that no sample
changed order. Filtered sample sizes vary, ruling out fixed-size slices based on
the number of sites.

## Where time goes

[collectBlockGroups](../../packages/core/src/data/columnar/transforms/collect.js#L211)
appends each selected physical row to a JavaScript array, then checks each
group's order and converts its array to a typed selection. The ungrouped
dictionary sort and radix sort are outside this path.

A separate instrumented Chromium run on dense chr1 measured medians of 11.3 ms
for grouping and growing the arrays, 1.2 ms for checking order and 0.7 ms for
publishing the selections. Medians need not sum to the median total. Removing
the order check alone left most of the cost. Preallocating ordinary arrays
reduced 13.0 to 10.0 ms in one comparison. Changing `Uint32Array.from(rows)` to
`new Uint32Array(rows)` increased 12.8 to 15.7 ms in another.

Chromium DevTools sampled each arm for 1.8 s after 12 warmups, requesting 150 µs
intervals. In the dense pipeline, Collect accounted for about 41% of baseline
samples and 16% with the recommended prototype. Parsing took roughly half the
latter profile. In isolated Collect, garbage collection accounted for 2.7% and
0.2% respectively. These are sample shares. V8 inlined different helpers across
runs, sometimes attributing a hot loop to a lookup that runs only once per
block. Node inspector profiles with and without TurboFan inlining and direct
phase timers support attributing the bulk of the time to grouping. Individual
inlined function names are poor evidence of the cost of a map lookup.

Node 26.8.1 V8 heap allocation counters over 40 calls after 15 warmups showed
about 40.3 MB allocated per dense Collect on master and 0.064 MB with the
prototype. These figures measure cumulative allocation per call. Peak memory was
not measured. The final typed index storage, measured separately, was 5,233,644
bytes in both cases. The prototype uses one backing buffer instead of 61.
Keeping any one facet alive can therefore retain the whole index buffer.

## Experiment design

The candidate called `repair` in the local scripts uses the existing
single-block, single flat dictionary grouping case. It requires an unmasked
repeated dictionary, at least 256 logical rows and either no sort or one direct,
complete Uint32 sort column. The size cutoff is provisional. Other inputs follow
the current implementation.

1. Visit logical rows in input order. Count each physical code and record the
   order in which codes appear. Check numeric order during this pass, stopping
   the check at the first inversion but finishing the counts.
2. Resolve only the observed codes in a Map after counting. This preserves
   first-seen group order and the existing handling of signed zero. Fall back
   for aliases or invalid codes. A Map operation in the counting loop was
   slower, even when limited to first occurrences.
3. Turn counts into start offsets and create disjoint selection views. Visit
   logical rows again and write each physical index to its sample's next slot.
   This retains ties and repeated selections.
4. If global order broke, check the groups and stably sort only those with an
   inversion. The probe copies an affected group's indices to an ordinary array
   for the numeric sort and copies them back before publishing. A production
   version should look for a simple way to reuse the existing sort checks, keep
   the fallback removable and cover shared buffer ownership.

The simpler `defer` probe abandoned the count pass on an inversion. That cost
extra work for an inversion near the end. On a modified bookmark in Chromium,
replacing just the last selected index with the first took 5.6 ms on master, 4.1
ms with selective sorting and 12.4 ms with a global radix sort. Reversing the
selection measured 9.9, 5.9 and 9.9 ms. Radix won on a shuffled 78,771-row
control (7.7, 7.1 and 1.2 ms). Sorting the typed selections directly with a
comparator was particularly slow on reversed input. The ordered FUSE results do
not justify adding a new general-purpose sorting strategy.

## Final comparison

Local headless browsers. Median milliseconds [p25, p75] across 25 alternating
rounds after nine warmups per arm. Master → `repair`. The bookmark ran before
dense chr1 in each browser. Collect reused the same filtered input. The pipeline
rebuilt columns from decoded features, linearized coordinates, folded, filtered
and collected. It excludes file reads, decompression, transport, GPU work and
rendering.

| Operation         | Chromium 156                          | Firefox 157               | WebKit 27.2               |
| ----------------- | ------------------------------------- | ------------------------- | ------------------------- |
| Bookmark Collect  | 5.2 [5.0, 5.3] → 1.5 [1.5, 1.6]       | 11 [10, 12] → 2 [2, 2]    | 5 [5, 5] → 2 [2, 3]       |
| Bookmark pipeline | 15.6 [15.5, 15.9] → 9.7 [9.6, 9.9]    | 23 [22, 23] → 13 [12, 13] | 12 [11, 12] → 9 [9, 9]    |
| Dense Collect     | 15.2 [15.0, 15.3] → 3.0 [2.9, 3.0]    | 24 [23, 25] → 4 [3, 4]    | 9 [9, 9] → 4 [4, 5]       |
| Dense pipeline    | 31.7 [31.3, 32.1] → 19.3 [19.1, 19.6] | 45 [43, 45] → 25 [25, 26] | 20 [20, 21] → 15 [15, 16] |

Chromium's baseline varied between sessions. The three dense-only runs in the
recommendation used fresh browsers, 12 warmups and 17 measured rounds each,
reversing the starting arm between runs. Their lower baseline gives a more
conservative estimate. Firefox and WebKit have coarse clocks at these durations.

## Verification and reproduction

Compared every physical index, facet key and facet order against master,
checking file identity and column reuse. The actual App bookmark's checksum over
numeric values, chromosome and sample codes, sample labels and ordered indices
matched. A separate differential probe matched 2,048 cases covering 1,305,068
output rows and corresponding errors. The candidate handled 363 cases directly.
The rest exercised the fallback. Cases included sparse, repeated and reversed
selections, aliases, first-use order, masked and out-of-range codes, non-numeric
and short sort columns, descending and compound sorts, and multiple blocks.

The local worktree keeps private inputs external and scripts, logs and profiles
in ignored `tmp/`. The scripts bundle the real modules and supply alternate
Collect implementations only to the probes. The following commands reproduce the
main runs in this worktree with the local fixtures available.

```sh
python3 tmp/make.py
node tmp/verify.mjs
ARM=repair node tmp/verify.mjs
ARM=repair node tmp/parity.mjs
N=25 WARM=9 ARMS=base,repair STAGES=collect,pipeline node tmp/bench.mjs chromium firefox webkit
N=17 WARM=12 WINDOWS=dense ARMS=repair,base STAGES=collect,pipeline node tmp/bench.mjs chromium
N=21 ARMS=base,phase,copy STAGES=collect,group node tmp/bench.mjs chromium firefox webkit
PROFILE=1 ARMS=base,repair STAGES=collect,pipeline node tmp/bench.mjs chromium
node tmp/cpu-summary.mjs tmp/collect-*-pipeline-{base,repair}.cpuprofile
ARMS=base,repair node --expose-gc tmp/heap.mjs node
TAG=v8 WINDOWS=dense ARMS=base,defer node tmp/v8.mjs node
TAG=v8outline WINDOWS=dense ARMS=base,defer node --no-turbo-inlining tmp/v8.mjs node
node tmp/profile.mjs tmp/v8*.cpuprofile
```

## FigWig and MCCA

Both specifications have a simpler grouping case than FUSE. Each sample occupies
one contiguous run, already sorted by linearized genomic position. Positions
restart between samples. These blocks have no selection. FigWig uses byte
dictionary codes, while both MCCA Parquet sources deliver ordinary string
arrays. The dictionary prototype therefore leaves both MCCA tracks on master’s
path.

The local `runs` probe checks for contiguous samples before trying `repair`. For
a single block with a direct ascending Uint32 key, it writes physical indices in
order, compares positions within runs and checks each new label against a Set.
Disjoint views of those indices become the selections. A reappearing label, an
inversion or unsupported storage sends the input back through the existing
paths. A late failure can waste the scan and allocations. The probe limits
speculation to unselected blocks with at least 256 rows, string labels and
matching first two keys. FUSE has interleaved samples and uses the counting
approach. No new ordering metadata is needed.

### Warm Collect timings

Loaded the local App with the full FigWig and MCCA specs at 1250 × 840. Captured
the inputs at Collect and replayed the same blocks through separate versions of
the operator. Times are median milliseconds per call over 25 rotating rounds
after eight warmups, in batches of at least 10 ms. These measure repeated
operator calls and exclude loading, rendering and other transforms. For FigWig
the table uses the larger input when startup issued multiple queries.

| Chromium 156           |    Rows | Groups | Master | Dictionary |  Runs |
| ---------------------- | ------: | -----: | -----: | ---------: | ----: |
| FigWig Prrx1 landscape | 315,392 |    256 |   3.10 |       1.88 |  0.32 |
| FigWig whole chr1      | 190,976 |    256 |   1.95 |       1.16 |  0.19 |
| FigWig Prrx1 detail    |  12,800 |      8 |  0.137 |      0.081 | 0.012 |
| MCCA copy ratios       |  62,693 |    590 |   1.05 |       1.05 |  0.10 |
| MCCA mutations         | 130,380 |    200 |   1.90 |       1.90 |  0.15 |

| Master → runs          | Firefox 157 | WebKit 27.2 |
| ---------------------- | ----------: | ----------: |
| FigWig Prrx1 landscape | 3.33 → 0.48 | 1.83 → 0.26 |
| MCCA copy ratios       | 1.11 → 0.18 | 0.56 → 0.07 |
| MCCA mutations         | 2.00 → 0.23 | 1.00 → 0.10 |

Chromium CPU profiles of the initial probes attributed about 70–75% of master
samples to `collectBlockGroups` including its callees. On FigWig the dictionary
probe still spent 21% in the comparator checking groups after the first reset.
Every compared output matched master for facet order, keys, selections and
column and file identity. Another 264 generated comparisons passed, including
late inversions, a label reappearing at the end, aliases, masks and short keys.

### Shared annotation cost

Both specs also sort 290,812 exons by `exonStart` without grouping. Chromium
profiles attributed about 49% to radix sorting and 32% to gathering and
validating keys.
[expandBlock](../../packages/core/src/data/columnar/transforms/expandBlock.js#L49)
already marks the generated arrays dense. A separate probe asked
`getDenseFlatColumn` once per block in `radixKeys`, skipping the per-row
`Object.hasOwn` only for known dense columns. The numeric range and type checks
remained. This is independent of sample grouping.

WebKit varied substantially but consistently benefited. The first paired run
took 25 → 2.5 ms on FigWig and 22 → 2.5 ms on MCCA. A repeat on FigWig took 30 →
2.75 ms. Chromium measured 4.18 → 3.47 ms. Firefox initially measured 3.67 →
4.00 ms. Longer batches showed little difference. At 60 ms per batch Firefox
measured 3.94 → 3.88 ms on FigWig and 3.71 → 3.88 ms on MCCA, with overlapping
interquartile ranges for both.

The branch worktree retains these local probes under ignored `tmp/`. The FigWig
suffixes select zero-based bookmark indices. The profiling command uses the
original dictionary comparison. The exon probe now uses 60 ms batches.

```sh
python3 tmp/runs.py
BENCH=1 node tmp/other.mjs fig fig3 fig1 mc
BROWSER=firefox BENCH=1 node tmp/other.mjs fig mc
BROWSER=webkit BENCH=1 node tmp/other.mjs fig mc
BENCH=1 PROFILE=1 ARMS=repair node tmp/other.mjs mc fig
node tmp/profile.mjs tmp/other-*.cpuprofile
node tmp/check-runs.mjs
BROWSER=webkit BENCH=1 ARMS=certified node tmp/exon.mjs fig mc
```

## Final branch results

Compared `7e26815d9` with `1751d157e` on the same fixtures. All three changes
stay in Collect. Each can be removed locally. Interleaved dictionary groups use
stable counting, contiguous sample runs share slices of one index buffer and
radix key validation reuses the existing density guarantee. The generic path
still handles unsupported inputs. A single surviving facet can retain all
sibling selection indices, though their total byte size is unchanged.

Review identified a restart after a late position inversion. The final code
sorts just the affected run, checks the first label before allocating and
iterates by index in the shared single-key sorter. Tests cover a nonzero run
offset, ties, returning labels, sparse selections and dense sort columns.
Trimming reduced the net production change from 113 to 93 non-comment lines (106
added, 13 deleted in Core JavaScript, excluding tests). Using `physicalIndex`
for both scatter loops increased dense FUSE time from 3.0 to 7.0 ms in Chromium,
so both keep direct selection indexing.

### Final median milliseconds, master → branch

| Operation                |  Chromium 156 | Firefox 157 | WebKit 27.2 |
| ------------------------ | ------------: | ----------: | ----------: |
| FUSE bookmark Collect    |     5.7 → 1.6 |      10 → 2 |       5 → 2 |
| FUSE bookmark pipeline   |   13.8 → 10.0 |     23 → 14 |      12 → 9 |
| FUSE dense Collect       |    11.8 → 2.9 |      23 → 4 |       9 → 4 |
| FUSE dense pipeline      |   28.4 → 19.6 |     44 → 25 |     20 → 15 |
| FigWig Prrx1, 256 tracks |   3.02 → 0.33 | 3.56 → 0.63 | 1.77 → 0.22 |
| MCCA copy ratios         | 1.052 → 0.107 | 1.11 → 0.17 | 0.57 → 0.08 |
| MCCA mutations           | 1.847 → 0.165 | 2.07 → 0.21 | 1.03 → 0.12 |
| FigWig annotation exons  |   3.88 → 3.08 | 3.75 → 3.56 | 18.5 → 2.29 |
| MCCA annotation exons    |   3.85 → 3.19 | 3.75 → 3.75 | 19.5 → 2.31 |

The FUSE harness used 25 alternating rounds after nine warmups, starting with
the bookmark. The dense-only Chromium repeat, starting with the branch, took
11.3 → 3.0 ms in Collect and 29.1 → 19.4 ms from decoded features through
Collect. Node heap allocations averaged 40.3 MB → 62 kB per dense call, plus
5,233,644 bytes of typed index storage in both versions.

The other rows measure isolated Collect on App inputs with 25 rotating rounds
after eight warmups, increasing the batch minimum to 30 ms. Chromium also
measured 1.89 → 0.19 ms on whole chr1 and 0.132 → 0.017 ms on the eight-track
detail. No timings include rendering or network transfers.

### Controls and limitations

In Chromium, the late FUSE inversion measured 5.9 → 2.9 ms, reversed input 10.2
→ 7.6 ms and the shuffled control 7.8 → 7.7 ms. Synthetic Node controls with
400,000 rows and 100 runs confirmed the benefit of sorting one inverted run
(3.29 → 0.45 ms). A plain label returning at the last row cost 3.78 → 5.29 ms, a
final code aliasing the first label 3.68 → 6.41 ms, and an identity selection
over otherwise contiguous dictionary groups 3.64 → 4.28 ms. Late discoveries can
waste speculative work before regrouping. These cases were absent from the three
real inputs. Avoid assuming that a contiguous prefix guarantees the rest of the
block.

The App bookmark checksum matched the original. The three workloads matched on
facet keys, ordering, physical indices, columns and files. Both differential
probes passed (2,312 cases), as did 585 columnar and worker tests, Core
TypeScript, focused lint, formatting and release checks. The patch changeset
covers all three optimizations.

The local harness uses the original Collect file in ignored `tmp/base.js` and
reads `branch` from the worktree. The prototype entries above describe earlier
runs. Reproduce the final comparison in this worktree with the original private
fixtures.

```sh
N=25 WARM=9 ARMS=base,branch STAGES=collect,pipeline node tmp/bench.mjs chromium firefox webkit
N=19 WARM=10 WINDOWS=dense ARMS=branch,base STAGES=collect,pipeline node tmp/bench.mjs chromium
N=17 WARM=9 WINDOWS=bookmark-late,bookmark-reverse,medium-shuffle ARMS=base,branch STAGES=collect node tmp/bench.mjs chromium
ARMS=base,branch node --expose-gc tmp/heap.mjs node
BENCH=1 ARMS=branch node tmp/other.mjs fig fig3 fig1 mc
BROWSER=firefox BENCH=1 ARMS=branch node tmp/other.mjs fig mc
BROWSER=webkit BENCH=1 ARMS=branch node tmp/other.mjs fig mc
node tmp/verify.mjs
node tmp/check-runs-branch.mjs
node tmp/parity-branch.mjs
node tmp/run-controls.mjs base trimmed
```

## Consolidation experiments

Compared isolated local variants with the trimmed branch at `7e26815d9`. Keep
the main paths separate. The useful simplification is to reuse the single-block
radix permutation in
[select](../../packages/core/src/data/columnar/transforms/collect.js#L74). No
runtime changes were made in this investigation.

### Cost of removing paths

Median milliseconds per Collect call in Chromium 156. The first four rows use
App inputs. The fifth uses a modified FUSE window with a validity mask. The rest
use generated inputs with 65,536 rows. Each row compares the branch with one
variant and checks output order.

| Workload                               | Change                                                      | Branch | Variant |
| -------------------------------------- | ----------------------------------------------------------- | -----: | ------: |
| FigWig, 256 tracks                     | Skip contiguous runs                                        |   0.33 |    1.58 |
| MCCA copy ratios                       | Skip contiguous runs                                        |  0.108 |   1.025 |
| MCCA mutations                         | Skip contiguous runs                                        |  0.166 |   1.857 |
| MCCA annotation exons                  | Drop radix sorting of ordinary arrays                       |   3.20 |    8.50 |
| Masked FUSE, 78,771 selected           | Replace the single-block fallback with generic partitioning |    0.6 |     2.5 |
| Unsigned positions                     | Use the multi-block index everywhere                        |   0.44 |    0.88 |
| Finite Float32 positions               | Drop float radix keys                                       |   0.59 |    11.7 |
| Plain constant prefix, random position | Keep the prefix in comparisons                              |   0.50 |    22.9 |
| Repeated text dictionary               | Compare rows directly                                       |   0.41 |     8.7 |
| Repeated text and position             | Compare rows directly                                       |   0.92 |    14.6 |
| Already ordered chromosome runs        | Skip the pair order check                                   |   0.23 |    0.68 |
| Lazy text, full block                  | Disable bulk decoding                                       |   13.9 |    32.4 |
| Lazy text, half selected               | Disable the sparse cache                                    |   18.4 |    71.2 |

Skipping the ordered pair check also lost facet identity. Replacing the pair
comparison with the shared two-key comparator retained identity but took 0.69
ms. Directly sorting typed group selections gave mixed results. A single late
inversion improved from 0.43 to 0.30 ms, but reversed groups slowed from 0.93 to
2.33 ms. The latter penalty varied by engine.

### Why keep the dictionary loops separate

Grouping needs encounter order. Sorting needs label order, sometimes after a
stable position permutation. Both must merge equal labels across codes. The
existing logical bucket helper is already shared with Aggregate. Sharing the
full count and scatter loops through that helper saved 17 non-comment lines in
the formatted prototype but slowed dense FUSE from 2.9 to 12.5 ms in Chromium, 4
to 14 ms in Firefox and 4 to 11 ms in WebKit. Reusing the general partitioner
from Window saved 19 lines but slowed the masked case above. These are prototype
estimates from the repository token counter, without final typing or tests.

A shared raw-code histogram preserved dense FUSE speed and improved the Chromium
label sort from 0.41 to 0.10 ms. Its comparator fallback cost 10 ms for aliased
labels and 15.6 ms for masked pairs, up from 0.37 and 0.63 ms. Resolving aliases
per used code and expanding masked codes up front took 3.3 ms versus 3.0 ms on
dense FUSE and added three lines. It also scales with the whole physical block
for a sparse masked selection. That tradeoff does not justify merging the two
loops.

### One redundant copy

[radixSortIntoLookupArray](../../packages/core/src/utils/radixSort.js#L88)
returns a fresh Uint32Array. For one block, Collect can publish it directly,
mapping logical indices to physical rows in place when the input has a
selection. Keep borrowed input selections immutable and keep ordinary comparator
output and multi-block publication separate.

A constructor counter on 290,812 generated ordinary array keys measured
4,661,184 → 3,497,936 bytes allocated in Uint32Arrays. This saves four bytes per
sorted row. On 131,072 unsigned keys Chromium took 0.90 → 0.88 ms, with little
change in the other browsers. A local probe matched the current branch on 1,344
cases including repeated and reordered selections, input immutability, facet
identity and column reuse. The saving is in allocation, with no meaningful SLOC
reduction.

### Reproduction

The ignored `tmp/consolidate.py` generates variants from the current file. The
App probe uses 25 rotating rounds with batches of at least 12 ms after eight
warmups. The synthetic probe uses 11 rotating rounds with batches of at least 5
ms after five warmups. Its smaller differences are indicative. The FUSE and
generated sort comparisons ran in Chromium, Firefox and WebKit.

```sh
python3 tmp/consolidate.py
N=17 WARM=8 WINDOWS=bookmark,dense,medium-mask,medium-float,medium-plain ARMS=branch,unified,unifiedRaw,generalGroup,mapGroup,plainMap STAGES=collect node tmp/bench.mjs chromium firefox webkit
N=17 WARM=8 WINDOWS=bookmark,dense,medium-mask,medium-plain ARMS=branch,slotsSafe,slots,slotsRaw,insert STAGES=collect node tmp/bench.mjs chromium firefox webkit
node tmp/sortprobe.mjs chromium firefox webkit
BENCH=1 ARMS=noRun,reuseTrim,noArray node tmp/cons-app.mjs fig mc
ALL=1 ARMS=current,lean,reuse,directPerm,typedPerm CASES=uint,selected,float,array,plainConstant,mixed,reverseGroup TIME=12 LEN=131072 N=15 node tmp/sortprobe.mjs chromium firefox webkit
node tmp/check-reuse.mjs
node tmp/variant-size.mjs current unified unifiedRaw slotsRaw generalGroup reuse
```
