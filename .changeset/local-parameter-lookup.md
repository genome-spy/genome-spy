---
"@genome-spy/core": patch
---

<!-- category: fix -->

Resolve parameter expressions in the nearest scope regardless of declaration
order.

A later local declaration now shadows a same-named ancestor throughout the view.
A parameter that previously referred to its own name to read an ancestor now
reports a dependency cycle. Give the ancestor a distinct name and update the
expression to use it.
