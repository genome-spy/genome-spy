---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Speed up zooming into BAM tracks with a dynamic `windowSize` by reusing already
loaded reads that overlap the detail window.
