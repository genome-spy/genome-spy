---
"@genome-spy/core": patch
---

<!-- category: fix -->

Treat missing BAM base qualities as `undefined` instead of an array of 255s.

Reads that consume no reference bases now span one base for interval queries,
matching SAMtools.
