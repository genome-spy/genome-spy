---
"@genome-spy/core": major
---

<!-- category: fix -->

Reject parameter names that conflict with built-in expression constants.

Rename any conflicting parameter such as `PI` or `E` and update its references.
Expressions previously resolved these names to the constant even when a
parameter had the same name.
