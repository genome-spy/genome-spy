# BAM window reuse

The #890 baseline is 563729381. The reader-only prototype saved 3.57 MB of HTTP
requests but did not reduce graph work. An early viewport filter could keep two
bins instead of one during animation. Use exact aligned bounds for a smaller
query and keep the public viewport filter unchanged.

## Correctness

A source can now republish the same resident ID with a different logical domain.
Only the accepted reader can supply the selector. The existing worker processor
consumes each publication once. It keeps the original packed block through the
reader selector. Both local and worker readers use the same overlap predicate
and immutable selection.

Compared the packed selection from chr6:34,601,677–34,641,676 to a separate
BamFile query of chr6:34,616,677–34,621,676 (one-based inclusive). All 69 rows
matched in order, as did 51,034 expanded events including read names and
quality. 46 reads crossed the left edge. The next pan returned the expected 58
reads and 49,037 events per branch. No partial read selection was published
during the wait. Existing downstream viewport filters can still update on the
previous publication during that wait.

A covered zoom out and back in made zero BAM requests in either direction and
restored an identical detail screenshot. A slow 1,500 ms zoom also selected an
intermediate two-bin window of 89 reads for the summary, then 69 for the final
window. The optimization avoids reprocessing the full overview but can still
process successive aligned windows during navigation. Metadata and multi-contig
queries retain the original behavior. A larger physical block can remain live
until the next accepted read.

## Chrome replay

Compared 563729381 (A) to this branch (B) in order BAABBA, fresh page and worker
per run. Chrome 151 with Metal WebGPU, 1280 × 850, local HTTP range server
replaying public BAM bytes, no browser HTTP cache. Used
examples/core/lazy-data/na12878-ont-pileup.json with its default debounce.
Settle at chr6:34,612,972–34,624,321, zoom to chr6:34,618,869–34,618,929 over
700 ms and jump to chr6:34,668,869–34,668,929. Times are medians.

| Zoom                      |       A |       B |
| ------------------------- | ------: | ------: |
| Extra BAM requests        |       8 |       0 |
| Extra BAM MB              |    3.57 |       0 |
| MD parses                 |     638 |     138 |
| Events across both layers | 278,404 | 102,068 |
| Worker compute ms         |     368 |     219 |
| Transfer list MB          |   27.16 |   10.45 |
| Final draw ms             |   1,103 |     715 |

The compute probe sums graph and packing time, excluding reads, dispatch,
resident selection and rendering. Transfer sizes exclude structured clones.
Final draw is the first render call to return at the target after the last
data-bearing reply. This includes the animation, not GPU presentation. All
settled screenshots in this replay matched pixel for pixel. Padding retained by
the downstream viewport filter still depends on timing.

The subsequent pan alone needed 5.89 MB versus 4.75 MB on A because skipping the
detail fetch changes the BAM reader's chunk cache. Its median final draw was 402
ms versus 379 ms. Combined downloads fell from 8.32 MB to 5.89 MB. Remote range
latency can affect the tradeoff. The results support keeping the change for BAM.
Other formats require separate evidence of equivalent interval, metadata and
resolution semantics.

## Review and simplification

The reviewer found that fatal worker failure while idle could leave a stale
resident ticket. Reproduced this with the worker fixture. The source now
discards the ticket and its coverage on failure, even outside a foreground load.
Cache hits publish the selected block directly. They no longer retain file
handles or need a second path for cancelling superseded reads.

Repeated the same Chrome workload after trimming (ABBAAB). Median time to final
draw was 1,123 ms on the baseline and 716 ms on the branch. Each zoom still
avoided eight requests and reduced MD parses from 638 to 138. All plot pixels
matched after zoom and pan. One screenshot differed by 51 pixels in the controls
below the plot. The subsequent uncached pan took 377 ms and 398 ms respectively,
with the same download tradeoff as above.

## Final verification

The final refactor keeps the selector with the accepted worker input. Each
dispatch consumes its table, and the next acceptance can select from the same
original block. The domain and window debounce modes share cancellation. The 310
focused lazy source and worker tests passed.

Repeated the Chrome workload above against 563729381 (A) with the final code at
58074e945 (C) in order ACCAAC. All settled zoom and pan screenshots matched
pixel for pixel. Median zoom time to final draw fell from 1,102 to 716 ms. The
branch avoided all eight extra BAM requests and reduced MD parses from 638
to 138. Worker compute fell from 376 to 229 ms. The two layers expanded 102,068
events instead of 278,404. Transfers fell from 27.16 to 10.45 MB.

The following uncached pan made 11 requests instead of four and fetched 5.89 MB
instead of 4.75 MB. Median time to final draw rose from 385 to 393 ms. Together
the zoom and pan fetched 5.89 MB instead of 8.32 MB.

An isolated BigBed trial also matched fresh reads on single-file scalar data.
Preserving ordered file batches for multiple files would require extending the
selector contract. We discarded the trial because we have no representative
BigBed workload that frequently shrinks its window. Only BAM opts into reuse.
