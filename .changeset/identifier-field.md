---
"@genome-spy/core": patch
---

<!-- category: fix -->

Remove the ignored `as` option from the `identifier` transform’s TypeScript
definition and JSON Schema. The transform always writes to `__uniqueId`.
