---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix `lookup` losing matches when sorting interleaves rows from several files.

With `from: { "source": "input" }`, all files in a facet now share one lookup
table. Unfaceted input also shares one table. Keys must be unique within that
table. To prevent matches between independent samples, include a sample or
call-set identifier in both `key` and `fields`.
