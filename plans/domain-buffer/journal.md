# Viewport filtering experiments

## Pfam

Compare the local hg38 track before and after the change on the same Core
development build. The buffered spec uses the example in the plan. Run in
headless Chrome with a 1000 × 420 CSS pixel container. Start at whole genome,
zoom to 100 kb at chr1 position 1,000,000, pan by 5 kb per animation frame for
80 frames, then grow the span by 10% per frame for 60 frames from the original
location. Return to the first detail view for SVG and picking.

| WebGL measurement                    |    Original |    Buffered |
| ------------------------------------ | ----------: | ----------: |
| Rows per detail layer at overview    |      61,314 |           0 |
| Rows per layer at first detail       |      61,314 |          56 |
| Live array buffer bytes at overview  |  87,387,720 |       2,760 |
| Peak array buffer bytes during trace |  87,387,720 |   1,469,640 |
| Pan median / p95 in ms               | 16.7 / 17.3 | 16.7 / 17.4 |
| Zoom p95 in ms                       |        17.3 |        18.3 |

These are requested WebGL ARRAY_BUFFER sizes tracked at allocation and deletion
across the whole scene. The peak depends on the regions visited. The five count
changes came 16 frames apart, with 16–17 ms boundary frames in this run. Embed
to two animation frames took 175 vs 127 ms. Cache state and browser startup
affected timings. The stronger result is the reduction in allocated bytes.

On WebGPU the first detail zoom through two animation frames took 84 vs 34 ms.
Pan p95 was 16.9 vs 18.4 ms and zoom p95 was 16.8 vs 19.3 ms. Boundary frames
took 17–20 ms. One buffered frame elsewhere took 66 ms. These samples include
scheduling and rendering. They do not isolate packing or demonstrate a frame
rate improvement. The bundled headless Chromium reported device loss, so the
comparisons above use installed Chrome.

On both backends the two layers had matching ordered checksums of visible fields
and lanes at both ends of the pan, with 37 and 24 visible rows. The same
rectangle was picked after the return zoom. Both SVG exports contained 40 rect
and three text elements with no warnings.

## Long reads

Run the public ONT example in the same Chrome setup with and without the new
transform. Count unique ArrayBuffer backing bytes per worker reply. This
excludes strings, object overhead and retained worker memory. The initial
inclusive chr6 domain covers 137 positions. The 780 visible mismatches here
differ from the issue's 136 bp sample.

| Measurement                                   |   Original |   Buffered |
| --------------------------------------------- | ---------: | ---------: |
| Rows per mismatch layer                       |    114,234 |      2,012 |
| Initial worker buffer bytes across all layers | 22,042,688 | 14,682,960 |
| Peak WebGL array buffer bytes                 | 71,691,228 | 33,984,636 |
| Additional worker bytes after a 200 bp pan    |          0 |    178,443 |

Both layers matched the original visible row checksums before and after the pan,
including lanes and bases. The shared y extent stayed at [0, 102]. The pan
needed another worker reply without another BAM read. Keep the transform after
expansion. Initial parsing and worker storage remain costs.

## Limits

The traces cover settled correctness and representative frame intervals. They do
not quantify retained heap, isolate formula allocation or measure every
transient gap during rapid asynchronous navigation. Delayed worker replies and
small-pan request reuse have focused automated coverage. Leave deeper memory
profiling and padding changes for a demonstrated bottleneck.

## Sharing filtering work after the rebase

On Node 26.8.1 compare the rebased baseline (192b39c19), a shared per-row
predicate loop and a shared selection finalizer. Use the same 61,314 retained
Pfam rows. Cycle through all three operators for six warmup rounds and 21
measured rounds of 16 calls each. Slide 300 kb windows from 900 kb by 80 kb per
call. For buffering, assign synthetic contig offsets in 300 Mb steps. For
coordinate lookup use raw starts and a one-row side table. For expression
filtering disable generated block loops and compare starts to a threshold
beginning at 60 Mb. All variants returned the same total row count.

| Median ms per call  | Baseline | Shared predicate | Shared finalizer |
| ------------------- | -------: | ---------------: | ---------------: |
| Viewport filtering  |    0.590 |            0.737 |            0.590 |
| Coordinate lookup   |    0.194 |            0.360 |            0.200 |
| Expression fallback |    0.395 |            0.348 |            0.400 |

The shared predicate slowed both coordinate scans in this mixed workload. Keep
the loops inline. Share only full-block reuse and selection storage. The
retained domain window still copies its indices so it can release the unused
capacity. These timings describe CPU work in this microbenchmark. The browser
measurements above predate the rebase.

## Final WebGL check

After rebasing onto 13876e5df, repeat the Pfam trace on one build with the
transform disabled and enabled. Peak requested array buffer sizes reproduced
exactly. Visible row and lane checksums, picking and SVG element counts agreed.
Pan p95 changed from 17.2 to 17.7 ms and zoom p95 from 17.5 to 18.7 ms.
This comparison isolates the spec change within the feature build. The WebGPU
and long-read results above are from the earlier build.
