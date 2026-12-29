---
"@genome-spy/core": patch
"@genome-spy/app": patch
---

<!-- category: fix -->

Prevent a point selection from highlighting a different record after filtering
or replacing data.

Records leave the selection when their IDs are regenerated. Check that
`selected.datum` is present before reading its fields. To preserve identity
through a filter, place an `identifier` transform before it. The App keeps saved
selection keys for later restoration.
