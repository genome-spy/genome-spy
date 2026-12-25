---
"@genome-spy/core": patch
---

<!-- category: fix -->

Reject a literal `sample` size of zero, just like an expression that evaluates
to zero. Omitting the size still selects up to 500 rows.
