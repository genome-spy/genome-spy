---
"@genome-spy/core": minor
---

<!-- category: feature -->

Tabix TSV, VCF and GFF3 sources can now reuse decoded records when revisiting a
region.

Set `windowCacheSize` to a positive integer to keep recent windows in memory.
This changes which records outside the viewport reach downstream transforms. The
default of zero preserves fixed windows.
