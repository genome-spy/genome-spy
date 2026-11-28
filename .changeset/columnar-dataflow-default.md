---
"@genome-spy/core": patch
"@genome-spy/app": patch
---

<!-- category: improvement -->

Run Core and App visualizations on the columnar dataflow engine. Inline and
named datasets still accept rows, and existing file format and renderer
registrations continue to work.

Embedded Arrow IPC and Parquet visualizations can load directly into columns,
reducing the time to the first draw for large inputs.

Large faceted genomic views update more quickly when a pan or zoom loads a new
window. FigWig, BigWig, and eligible BigBed tracks load window data directly
into columns. Dense BAM alignment windows also load faster.
