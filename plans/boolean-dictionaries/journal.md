# Boolean dictionary columns

## Why the main thread stalled

The [ONT pileup example](../../examples/core/lazy-data/na12878-ont-pileup.json)
expands alignments into many rows. When mismatch detail appeared, the backbone,
deletion and insertion layers each carried two ordinary arrays of boolean flags.
Across those layers the browser had to recreate 304,760 boolean entries on the
main thread.

In a local replay, removing either flag from the reply saved about 3 ms.
Transferring every remaining typed buffer saved about 0.2 ms. The repeated
values made the existing dictionary representation a good fit.

## Implementation and audit

BAM flags and set intersection membership have known values, so their producers
write one byte per row directly. Arrow boolean batches use the same mapping with
an extra code for null when needed. The source and worker encoders can also
compact ordinary boolean arrays under their existing budgets. No new worker
protocol or public column type is required.

- Equivalent labels such as `true` and `"1"` can compare equal during a sort.
  Only strings and nulls use the optimized text sort so ties remain stable.
- Review identified a case where one boolean among hundreds of string labels
  bypassed the transfer size check. The exception now applies only to boolean
  columns with optional nulls.
- Sparse inputs and undefined values retain their existing semantics. In
  particular, the optional numeric BAM tag `tag_PS` remains an ordinary array.
  It accounts for 152,380 of the remaining 153,035 array entries.
- Comparisons with ordinary arrays covered filtering, grouping, aggregate
  counts, sorting, CIGAR expansion, field domains, renderer category IDs and
  worker publication. The checks included opposite dictionary orders across
  blocks and selections that omitted categories.

## Final comparison

The comparison used
[the base](https://github.com/genome-spy/genome-spy/commit/74f6d4ae4a79d5f15af1aa2f57f89173a9314e10)
and
[the final code](https://github.com/genome-spy/genome-spy/commit/0809f5e10e3656c5750ec0a7d043a47f857daf25).
Chrome for Testing 151.0.7922.34 ran WebGPU on Apple Metal with a 1280 × 850
viewport, device pixel ratio 1 and a 60 Hz display. A wheel gesture zoomed from
3,201 to roughly 430 bp near chr6 32,586,620 over 1.1 seconds and back over
another 1.1 seconds. Both builds used the default field policy and the same
cached public BAM ranges. No new BAM requests occurred during the sweeps.

The final build ran first. Each build had one warmup and three traced sweeps.
The main-thread read measures first access to `MessageEvent.data` on the large
reply. The handler also includes synchronous publication. A separate replay
reran the worker packer on the computed exports and sent real worker messages
one at a time, with three warmups and 14 measured round trips per build. The
replay excludes upstream computation and rendering.

| Median duration in ms              |  Base | Final |
| ---------------------------------- | ----: | ----: |
| Main-thread read during zoom       | 10.80 |  4.20 |
| Whole message handler during zoom  | 11.20 |  4.60 |
| Receipt to first render completion | 15.90 | 16.30 |
| Worker postMessage in replay       |  8.25 |  3.50 |
| Round trip in replay               | 46.75 | 34.85 |

All six output sizes, per-layer boolean counts and order checksums, and settled
overview images matched. Both builds showed a 33.3 ms peak presentation interval
in the 110 ms following the detail reply in every measured sweep. The small
sample supports a reduction in main-thread CPU time. It leaves the effect on
perceived smoothness unresolved.

Encoding ordinary arrays shifts work to the sender. In a separate Node
comparison with 300,000 booleans, packing plus synchronous structured clone took
1.94 ms before and 2.11 ms after. For Arrow reads of the same size, non-nullable
booleans took 0.39 versus 0.19 ms and nullable booleans took 1.54 versus 1.64
ms. These are medians of 24 iterations per version after eight warmups,
alternating the execution order and checking logical values.
