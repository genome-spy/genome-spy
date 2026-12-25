---
"@genome-spy/core": patch
---

<!-- category: fix -->

Report complete transform schemas in dataflow debug snapshots even on empty
tables. Transforms that add fields while keeping unknown input columns now
report their field list as incomplete.
