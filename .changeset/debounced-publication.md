---
"@genome-spy/core": patch
---

<!-- category: fix -->

Prevent data reads and selection restoration from using stale rows while a
debounced transform is waiting to run.

The chart keeps displaying the previous rows. Reads through `view.data.read()`
report that data is not ready until the updated result arrives.
