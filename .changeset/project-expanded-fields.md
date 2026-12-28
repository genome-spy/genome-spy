---
"@genome-spy/core": patch
---

<!-- category: improvement -->

GenomeSpy skips unused columns when expanding nested lists, summarizing
alignment mismatches, and folding wide tables with `regexFold`. This also works
when `truncateText`, `measureText`, `pileup`, or `stack` follows the expansion.

Missing-field errors keep the available alternatives when a requested column is
absent or has gaps.
