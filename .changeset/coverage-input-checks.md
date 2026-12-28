---
"@genome-spy/core": patch
---

<!-- category: fix -->

Reject invalid `coverage` intervals and weights before they can corrupt
overlapping spans. Use finite numbers with `start < end`.
