---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix WebGL picking for records with identifiers above 2,147,483,647. Generated
identifiers now use half as much column storage.
