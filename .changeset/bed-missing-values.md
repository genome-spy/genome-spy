---
"@genome-spy/core": patch
---

<!-- category: fix -->

Read empty values and `.` as `NaN` for numeric BED and BigBed fields and as
`null` for names and item colors. Use `isValid(datum.score)` to exclude missing
scores while keeping zeroes.
