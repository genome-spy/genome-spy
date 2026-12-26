---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix `visibility.setOverride(true)` succeeding on a retry while the view's failed
first computation still prevents reading its data.
