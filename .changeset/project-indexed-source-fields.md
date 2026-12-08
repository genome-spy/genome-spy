---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Skip extracting unused BAM read details and indexed VCF samples when the
source's declaring view starts with a `project` that excludes those fields.
