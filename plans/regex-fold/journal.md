# RegexFold investigation

## Final comparison with master

Compared `bbd9a8e5d` with `40be592e7` after independent review and trimming. The
[shared expansion](#shared-expansion) section records the design, inputs and
earlier comparisons. Medians in milliseconds over 21 alternating rounds in local
headless browsers. The FUSE pipeline starts with decoded BigBed features and
ends after grouping and sorting. It excludes file reads, transport and
rendering.

| Operation                             | Chromium 156  | Firefox 157   | WebKit 27.2   |
| ------------------------------------- | ------------- | ------------- | ------------- |
| RegexFold, bookmark                   | 6.7 → 2.5     | 7 → 2         | 3 → 1         |
| Pipeline, bookmark                    | 19.2 → 15.2   | 28 → 24       | 15 → 12       |
| RegexFold, dense chr1                 | 13.4 → 5      | 13 → 5        | 5 → 3         |
| Pipeline, dense chr1                  | 36.8 → 28.5   | 56 → 48       | 25 → 23       |
| RegexFold, 3 measures and 2 endpoints | 0.414 → 0.186 | 0.571 → 0.357 | 0.214 → 0.143 |
| Fold, 61 numeric fields projected     | 5.8 → 2.6     | 5 → 3         | 3 → 2         |
| Fold, 8 numeric fields all retained   | 2.2 → 1.65    | 4 → 2         | 4.5 → 2.5     |
| Cross, 61 copies                      | 4.2 → 1.4     | 4 → 2         | 2 → 1         |
| Cross, 101-copy grid                  | 1.9 → 1.8     | 5 → 3         | 1 → 1         |

On Firefox the two-field mixed Fold control measured 0.167 → 0.333 ms with six
calls per batch. Both interquartile ranges were 0.167–0.333 ms. Rechecking with
60 calls per batch over 31 rounds gave 0.267 → 0.233 ms. This comparison is
sensitive to timer resolution and does not establish a regression or gain.

Review found one edge case in Fold. A path made entirely of separators could
read a column named `undefined`. It now fails validation. The reviewer also
checked 720 aggregate comparisons across Fold, RegexFold and Cross. The final
code passed the same Vega and RegexFold comparisons reported below.

The first trim exposed a small Firefox slowdown when all eight numeric fields
were retained (4 → 4.5 ms). Direct copying for short Float64 runs removed it.
Extending that loop to all numeric types slowed WebKit, so short integer and
dictionary runs still use the gather. The trim including this adjustment saved
14 non-comment production lines. Relative to master the branch adds 51 net lines
of Core runtime JavaScript, excluding tests.

Local commands for the final comparison used the same ignored scripts as below.
The reference Fold and Cross in `8e980d0e4` are identical to master.

```sh
N=21 STAGES=fold,pipeline node tmp/final.mjs chromium firefox webkit
N=21 node tmp/share.mjs chromium firefox webkit
N=21 STAGES=fold MULTI=1 WINDOWS=bookmark-2 node tmp/final.mjs chromium firefox webkit
CASES=fold2-mix N=31 node tmp/batch.mjs firefox
```

## Original investigation

On `40be592e7` (merged #1022), the expensive work in
[RegexFold](../../packages/core/src/data/columnar/transforms/regexFold.js) is
expanding the data. Schema matching accounted for less than 0.1% of the baseline
Chromium samples. A local prototype cut the dense 61-sample fold from 13.5 to
5.0 ms in Chromium. The pipeline from decoded BigBed features through sample
grouping went from 38.9 to 30.5 ms. This initial trial left product code
unchanged.

**Recommendation.** Keep the existing schema discovery, field projection and
sample dictionary. Try a flat loop for one complete numeric measure. For wide
folds, fill runs of parent values directly when the column representation
permits it. Keep the existing gather as the fallback. Measure grouping
separately before considering a change to Collect.

## What the App requests

Loaded the local cohort via this checkout's App in Chromium, keeping the data
tracks, their imports, assembly and opening bookmark. Omitted unrelated
annotation tracks with remote dependencies. The private HTML pins an older
release, so this measures current code running that spec. The probe intercepted
local requests and instrumented the graph through a temporary Vite plugin.

- The opening bookmark requested chr17 [7,559,438, 7,819,438). 11,418 rows
  became 696,498 rows. The filter `datum.beta >= 0` kept 685,818. Collect
  grouped by sample and sorted by `_start` within 61 facets.
- The default [binding](../../packages/core/src/data/columnarViewBinding.js)
  preserved all fields. RegexFold emitted `chrom`, `chromStart`, `chromEnd`,
  `_start`, `sample` and `beta`. Disabling the mark tooltip did not narrow
  public data.
- Enabling `experimentalEncodedPublicFields` kept only `_start`, `sample` and
  `beta`. In a separate Chromium trial, fold through Collect went from 14.1 to
  11.6 ms with that narrower projection. It changes what callers can read. All
  comparisons below keep the default public fields.

## Profiles

Chromium 156, Apple silicon, DevTools CPU profiler, requested 150 µs sampling
interval, 12 warmups, then 1.8 s per profile. The opening bookmark yielded 9,323
baseline and 9,468 prototype samples for the chain below. Values are inclusive
shares. Parent copying is already included in RegexFold.

| Scope                           | Baseline | Guarded prototype |
| ------------------------------- | -------: | ----------------: |
| RegexFold                       |    51.8% |             30.1% |
| Parent copying inside RegexFold |    20.1% |             15.3% |
| Filter                          |     5.5% |             10.8% |
| Collect                         |    39.8% |             55.5% |
| Garbage collection              |     2.3% |              2.6% |

The chain starts with linearized data. A larger share of a shorter run does not
by itself show a slower stage. In the isolated baseline fold profile (9,440
samples), gathering inherited columns accounted for 40.3%, including 20.5% in
dictionary gathering. The chromosome codes are the only inherited dictionary
here. Schema discovery accounted for 0.03%.

## Experiments

Browser medians in ms on chr1 [1,000,000, 1,260,000), using the 61 numeric
fields in the integer-declared file. 21,776 sites expand to 1,328,336 rows. The
filter keeps 1,308,411. This first set isolates costs with probes specialized to
this layout. Compare within each run.

| Fold only                                    | Chromium | Firefox | WebKit |
| -------------------------------------------- | -------: | ------: | -----: |
| Current implementation                       |     13.9 |      13 |      6 |
| Float64 output alone                         |     12.8 |      12 |      5 |
| Direct numeric reads, ordinary output array  |      8.8 |       9 |      4 |
| Direct numeric reads and Float64 output      |      8.4 |       8 |      4 |
| Parent runs alone                            |     11.3 |      10 |      4 |
| Direct reads, Float64 output and parent runs |      5.6 |       5 |      3 |

The current loop visits rows, then samples, then measures, calling a bound
reader for each output cell. The probe flattens the single measure to a list of
source buffers. Bound readers in a flat loop were close to direct indexing in
the guarded comparison below (5.9 vs 5.0 ms in Chromium on chr1). A separate
pass per measure with the existing readers and parent gather also helped in
Chromium (14.0 to 10.1 ms) but tied in WebKit (6 ms).

The current parent gather writes one Uint32 row index per expanded row, then
reads that vector for each inherited field. Repeating each source value with
typed-array `fill` skips the vector and its reads, saving 5,313,344 temporary
bytes on chr1. The output columns are still materialized. Per-parent calls were
expensive on narrow inputs. With only the first two samples in Chromium,
unconditional fills took 1.02 ms against 0.43 ms for the baseline. A manual copy
loop regressed on wide inputs in Firefox and WebKit.

## Guarded comparison

The scratch version uses a flat loop when the sample key has dictionary codes,
one measure survives projection, and all its inputs are full-length
Float64Arrays. It writes one Float64Array and the existing dictionary codes in
row-major order. At 32 or more samples, if all retained fields are full-length
Uint32Arrays or dictionaries without validity masks, it repeats their values or
codes in runs. Otherwise it keeps the original gather. The cutoff is a working
choice from 2, 8, 16, 32 and 61 samples. It needs broader validation.

Medians [p25, p75] in ms. Pipeline includes BigBed field parsing, coordinate
linearization, RegexFold, Filter and Collect. Excludes file reads, decoding,
rendering and interaction. The fold-only case reuses linearized input.

| Window and stage    |                          Chromium 156 |               Firefox 157 |               WebKit 27.2 |
| ------------------- | ------------------------------------: | ------------------------: | ------------------------: |
| Bookmark fold       |       8.4 [8.2, 8.5] → 2.6 [2.6, 2.7] |       7 [6, 7] → 3 [2, 3] |       3 [3, 3] → 2 [1, 2] |
| Bookmark pipeline   |     20 [19.5, 21.3] → 16 [15.2, 16.6] | 28 [27, 29] → 23 [23, 24] | 14 [14, 15] → 12 [12, 13] |
| Dense chr1 fold     |      13.5 [13.2, 14.3] → 5 [4.9, 5.1] |    13 [12, 13] → 5 [5, 5] |       6 [6, 6] → 4 [3, 4] |
| Dense chr1 pipeline | 38.9 [37.7, 39.6] → 30.5 [29.9, 30.9] | 55 [52, 56] → 47 [46, 48] | 25 [24, 25] → 22 [21, 22] |

Each browser rotated baseline, direct indexing and flat bound readers for 19
rounds after 7 warmups. The table compares baseline with direct indexing.
Firefox and WebKit clocks are coarse at these durations. On the two-sample
control the guarded variant took 0.27 vs 0.42 ms in Chromium. At 32 samples
WebKit tied at 3 ms with substantial spread. A three-measure, two-endpoint
control using dictionary, numeric and text data took 1.07 vs 1.00 ms in Firefox
with overlapping quartiles and was close to tied elsewhere.

For each arm, checked field order, values with Object.is, dictionary levels and
codes, file identity, filtered indices, facet keys and every facet's selection.
A control reordered and repeated physical rows and included negative zero, NaN
and infinity. A separate run through the App at the bookmark produced matching
checksums for numeric values, chromosome codes, sample labels and codes, and
per-facet row order. The measure backing changed from Array to Float64Array. No
claim about frame rate or whole-app latency.

## Local file check

Node 26.8.1 with the local BBI reader and a warm file cache. Alternated order
for 21 rounds after 9 warmups. Median read through Collect was 28.1 → 22.6 ms on
chr17 and 55.1 → 44.3 ms on chr1. On chr1, Filter rose from 1.51 to 1.86 ms and
Collect from 13.83 to 16.29 ms. File read medians also varied (10.25 vs 7.62 ms)
despite identical inputs. Use the browser comparison to judge the operator. Node
profiles over 38 dense windows per arm showed RegexFold at 31.5% → 13.6% and
Collect at 26.3% → 33.0% of samples.

## Reproduction and limits

These prototype commands describe the checkout at `57d191e47`.

The investigation worktree keeps the local input paths, experiment scripts, raw
timings and profiles under ignored `tmp/`. Run from its root with the original
local fixtures available. The scripts bundle the source with esbuild and swap
only the body after the file layout is resolved. No private records are tracked.

```sh
node tmp/trace.mjs
ENCODED=1 node tmp/trace.mjs
node tmp/verify.mjs
GUARD=1 node tmp/verify.mjs
STAGES=fold node tmp/study.mjs chromium firefox webkit
ARMS=base,guard,reader STAGES=fold,pipeline node tmp/guards.mjs chromium firefox webkit
ARMS=base,guard WINDOWS=dense-2,dense-8,dense-32 STAGES=fold node tmp/guards.mjs chromium firefox webkit
MULTI=1 ARMS=base,guard,byMeasure WINDOWS=dense-2 STAGES=fold node tmp/guards.mjs chromium firefox webkit
SELECT=1 ARMS=base,guard WINDOWS=bookmark STAGES=fold node tmp/guards.mjs chromium firefox webkit
PROFILE=1 ARMS=base,guard WINDOWS=bookmark STAGES=fold,chain node tmp/guards.mjs chromium
node tmp/report.mjs tmp/bookmark-*.cpuprofile
node tmp/load.mjs
node tmp/profile.mjs tmp/node-*.cpuprofile
```

## First implementation

Compared `40be592e7` with `7e04fc3b8`. The implementation in `d247abc59` writes
a single projected measure directly into a Float64Array when all sample columns
are complete Float64Arrays and the sample key uses a dictionary. At 32 or more
samples, complete Uint32Array and unmasked dictionary parents can be repeated
directly. This saves a 5,313,344-byte temporary index on the dense window. Other
layouts keep the general readers or gather.

Independent review found no correctness blockers. In `640320964` the operator
resolves source columns once per block and tests distinguish absent samples,
short columns and dictionary validity. Sharing the expansion loop in `7e04fc3b8`
removed 21 production lines. The final operator has 171 production lines
compared with 120 on master. Schema discovery, projection policy, BigBed and
Collect are unchanged.

### Browser timings

Median milliseconds [p25, p75] over 21 rounds with rotating order after seven
warmups per arm. Fold reuses linearized input. Pipeline includes parsing decoded
BigBed features, linearizing coordinates, folding, filtering and grouping and
sorting by sample. It excludes file reads, decompression, transport and
rendering.

| Window and stage    | Chromium 156                        | Firefox 157               | WebKit 27.2               |
| ------------------- | ----------------------------------- | ------------------------- | ------------------------- |
| Bookmark fold       | 6.9 [6.8, 7.4] → 2.6 [2.6, 2.7]     | 7 [7, 7] → 3 [2, 3]       | 3 [3, 3] → 2 [1, 2]       |
| Bookmark pipeline   | 19.3 [19, 20.5] → 16.1 [14.9, 19.7] | 27 [27, 28] → 23 [23, 24] | 14 [13, 15] → 12 [12, 13] |
| Dense chr1 fold     | 13.6 [13.3, 14.3] → 5.2 [5.1, 5.3]  | 13 [12, 14] → 5 [5, 6]    | 6 [6, 8] → 4 [3, 4]       |
| Dense chr1 pipeline | 37.9 [37.3, 38.6] → 31 [30, 31.8]   | 59 [58, 59] → 52 [51, 54] | 24 [24, 24] → 22 [21, 23] |

Two and eight samples improved in all three engines. The synthetic three-measure
control took 0.779 → 0.814 ms in Chromium and tied in Firefox and WebKit. The
App bookmark checksum matched across values, dictionary codes, labels and facet
order. A separate comparison with master matched all 4,815,360 decoded rows
across 300 cases, including reordered selections, masks, sparse and nested
values, projection and key collisions.

### Where time went

In Chromium profiles of fold, filter and Collect at the bookmark, the inclusive
share of RegexFold fell from 53.0% to 32.5%. Collect now leads at 53.7%, up from
38.6%. A higher share alone does not establish a slowdown.

With the warm local file in Node 26.8.1, median read through Collect over 21
rounds fell from 28.40 to 25.07 ms at the bookmark and 54.69 to 46.74 ms on
dense chr1. Dense fold went from 18.99 to 7.74 ms, filter from 1.53 to 1.89 ms
and Collect from 14.59 to 16.37 ms. File read medians varied from 10.30 to 8.04
ms. Use the isolated browser timings to estimate the fold improvement.

The final runs used these local scripts in the same ignored directory.

```sh
STAGES=fold,pipeline N=21 node tmp/final.mjs chromium firefox webkit
PROFILE=1 WINDOWS=bookmark STAGES=fold,chain node tmp/final.mjs chromium
node tmp/report.mjs tmp/production-bookmark*.cpuprofile
node tmp/full.mjs
node tmp/verify.mjs
node tmp/differential.mjs
```

## Shared expansion

`fold` and `regexFold` now share the code that writes one column per measure.
They resolve input columns and projection separately. Both folds and `cross`
repeat inherited fields with the same helper. It preserves sparse cells for
`fold` and `cross`, fills missing file fields in `regexFold`, and records runs
of primitive values so Aggregate can reuse them. Cross still owns its caches.
Variable-length expansions still use the existing gather helpers.

The first version used an array fill per source row. On a two-column string fold
this cost 1.19 ms in Node compared with 0.69 ms before sharing. A short loop now
copies plain values. Keeping a typed output for each compatible measure in a
mixed fold raised the WebKit bookmark control from 0.21 to 0.50 ms. Limiting
typed output to single measures removed that regression. The typed key codes and
numeric foreign columns repeat by doubling a filled prefix.

### Compatibility

Compared 2,712 rows with the local Vega Fold transform at `1f8b7396`. Field
order, repeated fields, nested paths, escaped names, nulls, missing leaves,
alias collisions and output order matched. The unpublished `fold` now uses the
same path resolution as Project, with optional top-level inputs. Repeated labels
use plain keys to avoid assigning distinct codes to the same label. A
main-thread and worker test combines a literal dotted name and a nested path
into one aggregate group. GenomeSpy still validates nonempty inputs and reserves
internal and unsafe output names.

A missing measure in `regexFold` could previously pick up the literal column
`undefined`. A focused test covers this correction. The 300 other differential
cases matched master across 4,815,360 rows. The benchmark checks decoded values
and presence for Fold and Cross, and repeats the earlier FUSE checks.

### Measurements

Median milliseconds over 21 alternating rounds comparing `0c4315fe2` with
`8e980d0e4`. Synthetic inputs have 17,000 primary rows, a Uint32 identifier and
a dictionary chromosome. The projected fold retains just those parents. Cross
gets a new primary block and reuses a prepared numeric side. The grid control
uses 9,191 rows with plain and Float64 keys. The two regex controls use FUSE
input or the same synthetic mixed measures as above. Coarse clocks limit
sub-millisecond comparisons.

| Operation                             | Chromium      | Firefox       | WebKit        |
| ------------------------------------- | ------------- | ------------- | ------------- |
| Fold, 61 numeric fields projected     | 5.9 → 2.6     | 5 → 3         | 3 → 1         |
| Fold, 8 numeric fields all retained   | 2.2 → 2.15    | 4.5 → 4.5     | 4.5 → 4       |
| Fold, 2 strings all retained          | 0.567 → 0.383 | 0.5 → 0.5     | 2.667 → 2.167 |
| Cross, 61 copies                      | 4.2 → 1.4     | 5 → 2         | 2 → 1         |
| Cross, 101-copy grid                  | 1.9 → 1.7     | 5 → 3         | 1 → 1         |
| RegexFold, dense chr1                 | 4.8 → 4.8     | 5 → 5         | 3 → 3         |
| RegexFold, 3 measures and 2 endpoints | 0.421 → 0.186 | 0.571 → 0.357 | 0.214 → 0.143 |

A separate run compares `0c4315fe2` with merged master at `40be592e7`. The
pipeline has the same boundaries as the first implementation.

| Operation           | Chromium    | Firefox | WebKit  |
| ------------------- | ----------- | ------- | ------- |
| Bookmark fold       | 7.4 → 2.6   | 7 → 2   | 3 → 1   |
| Bookmark pipeline   | 19.7 → 15.5 | 28 → 24 | 14 → 12 |
| Dense chr1 fold     | 13.6 → 5    | 12 → 5  | 6 → 3   |
| Dense chr1 pipeline | 38.7 → 30.5 | 53 → 46 | 25 → 22 |

The comparison scripts, browser logs and local fixtures are outside Git.

```sh
node tmp/vega-compare.mjs
node tmp/differential.mjs
N=21 node tmp/share.mjs chromium firefox webkit
REF=8e980d0e4 N=21 STAGES=fold WINDOWS=dense,dense-2 node tmp/final.mjs chromium firefox webkit
REF=8e980d0e4 N=21 STAGES=fold MULTI=1 WINDOWS=bookmark-2 node tmp/final.mjs chromium firefox webkit
N=21 STAGES=fold,pipeline node tmp/final.mjs chromium firefox webkit
```
