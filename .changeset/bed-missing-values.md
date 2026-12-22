---
"@genome-spy/core": patch
---

<!-- category: fix -->

Read empty values and `.` as `null` in BED and BigBed names and scores. BigBed
also preserves missing values in other numeric columns.
