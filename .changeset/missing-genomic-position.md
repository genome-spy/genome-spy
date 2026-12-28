---
"@genome-spy/core": patch
---

<!-- category: fix -->

Keep missing genomic positions from matching the start of a coordinate lookup
window. Marks with missing index or locus field values are omitted from the
plot. The records remain available to search.
