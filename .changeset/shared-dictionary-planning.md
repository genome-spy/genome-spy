---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Speed up grouping by repeated labels that pass through `window` or
`joinaggregate`. GenomeSpy can now use compact codes for those labels even when
a transform adds or replaces other fields. Grouping by one field in a single
data block is also faster when the labels are stored as plain values.

Interactive filters can compare a parameter with each distinct label once, even
when the filter also checks a numeric bin or another field row by row. This
works with both strict and loose equality and inequality comparisons.
