---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Remove the redundant `SingleAxisLazySource.requestRender()` helper.

If you subclass this internal source, delete calls to `this.requestRender()`
after `publishData()`. The collector already requests a render.
