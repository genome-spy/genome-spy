---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Reduce memory use in worker replies that repeat long strings, such as a sequence
retained on every row produced by `flattenSequence`.
