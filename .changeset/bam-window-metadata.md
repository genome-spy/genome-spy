---
"@genome-spy/core": minor
---

<!-- category: feature -->

Use `metadataParam` on a BAM source to adapt a view to the number of reads,
bases and CIGAR operations in the loaded window.

The read-only parameter also reports the window span in base pairs. Filters can
use these statistics to skip expensive work on dense regions. BigBed, Tabix TSV,
VCF and GFF3 sources can publish row and file counts with the loaded span. GFF3
also reports the number of feature lines before nesting. VCF reports the number
of samples per file.

Figwig reports the bin size, track count and whether the resolution uses
summaries. BigWig reports how many files used summaries.

Hi-C sources report bin size, normalization and tile and cell counts.
