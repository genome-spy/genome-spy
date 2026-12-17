---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Speed up formula and filter transforms that repeat the same scale or math
calculations across rows.

For example, expressions can reuse a scale span, a viewport domain in
`inrange()`, or a distance calculated with `hypot()` from parameters.
