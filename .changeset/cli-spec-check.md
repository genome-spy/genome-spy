---
"@genome-spy/cli": minor
"@genome-spy/core": minor
---

<!-- category: feature -->

Check Core specifications from the command line with `genomespy check`.

The CLI validates the document, runs its initial dataflow, and reports errors
with specification locations when available. It can return JSON diagnostics and
a small sample of transformed rows for a named view. Node scripts can also read
error locations from the Core headless entry.
