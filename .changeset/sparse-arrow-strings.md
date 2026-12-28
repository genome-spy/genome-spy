---
"@genome-spy/core": patch
---

<!-- category: fix -->

Reduce worker reply sizes for sparse Arrow results by sending selected labels
when the rest of the string data is unused.
