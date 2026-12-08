---
"@genome-spy/core": minor
---

<!-- category: feature -->

Show download progress for eager URLs and BigWig, BigBed, BAM, Tabix, and raw
FigWig viewport reads when a single download or reader call provides a byte
total.

The indicator reveals a fixed-width percentage after half a second and switches
to `Processing...` while GenomeSpy prepares the downloaded data. Embedders can
observe the same activity through `dataLoading`.
