---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Load Tabix TSV windows faster by keeping parsed columns in memory instead of
converting them to row objects and back.
