---
"@genome-spy/core": minor
---

<!-- category: feature -->

Use `metadataParam` on a lazy genomic source to adapt a view to the data in the
loaded window. Filters can use the read-only statistics to skip expensive
transforms before expanding dense regions.

BAM reports read, base and CIGAR operation counts. BigBed and Tabix sources
report row and file counts. GFF3 also counts feature lines before nesting, and
VCF reports sample counts per file. Figwig and BigWig indicate summary use. Hi-C
and HiGlass report bin size and tile and cell counts.
