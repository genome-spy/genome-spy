---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix `setIntersection` splitting an element’s memberships at file boundaries.

Each facet now combines all its files. Conflicting memberships for the same
element and set cause an error. If independent samples reuse IDs, include a
cohort identifier in `element`. Use separate facets for independent profile
tables.
