---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Speed up Collect sorts by a repeated dictionary-encoded text field followed by
an unsigned 32-bit field, such as chromosome and position, within one data block.
