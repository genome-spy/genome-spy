---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Speed up grouping by repeated labels that pass through `window` or
`joinaggregate`. GenomeSpy can now use compact codes for those labels even when
a transform adds or replaces other fields.

Interactive filters can compare a parameter with each distinct label once, even
when the filter checks other fields. This works with both strict and loose
equality and inequality comparisons.
