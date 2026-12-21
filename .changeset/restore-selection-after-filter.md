---
"@genome-spy/app": patch
---

<!-- category: fix -->

Undoing a filter change or opening a bookmark now restores the point selection
together with the filter. Earlier, a selected row that the filter brought back
could return without its selection.
