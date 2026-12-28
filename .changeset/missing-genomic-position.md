---
"@genome-spy/core": patch
---

<!-- category: fix -->

Keep missing genomic positions from appearing at the start of a chromosome or
entering a coordinate lookup window.

Marks with missing positions in unconditional index or locus fields are omitted
from the plot. The records remain searchable.
