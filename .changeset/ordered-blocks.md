---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Reduce memory use when sorting interleaved batches from one file.

Sorting by a numeric field keeps unrelated Arrow strings lazy, and downstream
transforms such as pileup avoid allocating a separate buffer for each short run
of rows.
