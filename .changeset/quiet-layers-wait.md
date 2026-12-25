---
"@genome-spy/core": patch
---

<!-- category: fix -->

`awaitVisibleLazyData()` now stops waiting for layers that fade out and resolves
when data for layers that fade in becomes ready.
