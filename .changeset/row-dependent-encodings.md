---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix rendering and scale domains for encoding expressions that read the current
row without naming a field.

Expressions inside `value` or `datum` now reject these row reads as well. Move
the expression to the channel's `expr` property and set `"scale": null` if it
returns a visual value.
