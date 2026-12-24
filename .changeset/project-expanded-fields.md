---
"@genome-spy/core": patch
---

<!-- category: improvement -->

GenomeSpy skips unused columns when expanding nested lists, summarizing
alignment mismatches, and folding wide tables with `regexFold`.

Missing-field errors keep the available alternatives when a requested column is
absent or has gaps.
