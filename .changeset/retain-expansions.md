---
"@genome-spy/core": patch
---

<!-- category: fix -->

Report invalid `encoding.retain` fields after expanding lists, delimited values,
exons, sequences or CIGAR operations, even when the input has a known schema but
no rows.
