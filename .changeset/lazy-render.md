---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Custom lazy sources can remove calls to `this.requestRender()` after `publishData()`.
The collector already requests a render. The protected method remains available
for existing subclasses but is deprecated.
