---
"@genome-spy/core": patch
---

<!-- category: fix -->

`awaitVisibleLazyData()` now stops waiting for a layer once it fades out, so chart capture can proceed when the remaining visible data is ready.
