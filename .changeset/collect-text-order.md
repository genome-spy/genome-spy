---
"@genome-spy/core": patch
---

<!-- category: fix -->

Collect now sorts a single field using the same comparison rules as multiple
fields.

Strings sort lexicographically, so `"10"` comes before `"2"` in ascending order.
Convert numeric strings to numbers before sorting to keep numeric order.
