---
"@genome-spy/core": minor
---

<!-- category: improvement -->

Reject new scale declarations that would change an existing shared scale during
view insertion.

Declare shared scale settings before inserting views, or use an independent
scale in the inserted view. Inserted tracks can still contribute data to
inferred shared domains.

Removing a track keeps surviving shared-scale declarations applied.
