# Stack output memory, issue #771

## Decision

Write rows to the existing ordered output builder as soon as both stack bounds
are ready. Stack can then release each completed contiguous group. Hash grouping
still retains its partition arrays. The final coordinate and selection buffers
still scale with the number of rows.

The first prototype allocated a selection for every input row. On an information
stack with 100,000 rows and 99% gaps, the result retained 400,000 bytes for a
4,000-byte selection. Keep the existing builder when `baseField` can exclude
rows. This preserved the original buffer sizes at 0%, 90% and 99% gaps.

## Method

Compare master `7828e62fe` with `96b3c033f` on arm64. Use the
[historical ChromHMM loader](https://github.com/genome-spy/genome-spy/blob/af0891ea1fbb7f4c1089801f92e15b9eaf21d10b/packages/dataflow-bench/src/chromhmm/workload.js)
and its `264x16` case. It expands 66 mouse fetal profiles with three
deterministically shifted copies of each. The 16 Mb window on chr14 starts at
53,529,800. Collect the 775,814 decoded intervals by sample and sort by start.
Prepare pooled state frequencies from the loader.

Resubmit the prepared sample facets to Graph.settle, merging by tissue and
running categorical coverage, lookup, S1 formula, filter, diverging Stack
grouped by chromosome and start and sorted by state index, then the collector.
Time Stack separately on prepared, contiguous input. This excludes decoding,
initial sample sorting, rendering and workers.

Compare all columns, bounds, selections, facet keys and file identities in Node.
The outputs matched across 12 facets, 476,313 spans and 2,212,113 rows.
Splitting a span after row 31 of the largest facet also matched for both shared
and distinct files. The largest facet contained 302,603 rows, while the largest
span contained only 13.

## Final measurements

For timing, alternate the two implementations within each of three fresh
Chromium 156 pages. Use three warmups and seven timed pairs per page. Report
medians across 21 runs.

Measure memory separately. Sample heap growth from a collected baseline roughly
every 4,096 rows and at facet boundaries. These sampled peaks include garbage
awaiting collection. They estimate JS heap pressure and do not measure total
process memory. To isolate live references, force collection after coordinate
allocation and again before publishing the largest facet. Use medians over five
runs. Node 26.8.1 heapUsed excludes the typed backing buffers, including the
final 1.15 MiB selection for that facet.

| Measurement                                            |     Master | Guarded output |
| ------------------------------------------------------ | ---------: | -------------: |
| Chromium Stack                                         |   155.2 ms |       136.7 ms |
| Chromium summary settlement                            |   362.0 ms |       345.3 ms |
| Chromium sampled peak heap growth during Stack         |  48.09 MiB |      32.04 MiB |
| Node sampled peak heap growth during Stack             | 142.01 MiB |     113.20 MiB |
| Node live heap growth before largest facet publication |  14.55 MiB |       0.06 MiB |

The main benefit is eliminating the temporary output references. Settlement time
includes other operators and varies across pages. Its middle 50% ranged from
358.9 to 368.2 ms on master and 340.6 to 352.2 ms with the change.
