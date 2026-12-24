---
"@genome-spy/core": minor
---

<!-- category: feature -->

Declare fields for programmatic access with `encoding.retain`.

GenomeSpy checks the requested fields against the view's transformed data,
including nested properties. It also checks empty published datasets when
the output fields are known.

Existing views continue to expose the same records by default. Explicit tooltip
rows now remain visible when they repeat a genomic coordinate.
