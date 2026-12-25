---
"@genome-spy/core": patch
---

<!-- category: fix -->

Prevent excessive memory use when transforms such as `stack`, `window` and
`formula` add columns after sorting rows from multiple files together.
