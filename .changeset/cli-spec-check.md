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

Run `genomespy dev` to open a live browser preview with the installed Core
runtime. The preview serves the local files referenced by the spec and accepts
explicit grants for additional data paths. Browser tools can inspect the live
embed through the same debug hooks as the Inspector.

Use `--target app` to check an entry specification against the installed App
schema or preview the sample collection with the App browser runtime.
