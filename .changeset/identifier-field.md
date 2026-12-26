---
"@genome-spy/core": patch
---

<!-- category: fix -->

The TypeScript definition and JSON Schema for `identifier` now reject the
ignored `as` option. Remove it from existing specs to pass validation. The
transform still writes to `__uniqueId`.
