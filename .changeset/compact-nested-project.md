---
"@genome-spy/core": patch
---

<!-- category: fix -->

Avoid allocating a file-sized column for each short run when `project` reads
nested fields after sorting multiple files.
