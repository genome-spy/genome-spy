---
"@genome-spy/core": patch
---

<!-- category: fix -->

Read dots and empty strings in custom BigBed scalar text fields as `null`.
Expressions can now access these fields even when the file also contains array
columns.
