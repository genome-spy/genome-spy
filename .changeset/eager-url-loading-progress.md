---
"@genome-spy/core": minor
---

<!-- category: feature -->

Show download progress for eager URL data with a known transfer size.

The indicator reveals a fixed-width percentage after half a second and switches
to `Processing...` while GenomeSpy prepares the downloaded data. Embedders can
observe the same activity through `dataLoading`.
