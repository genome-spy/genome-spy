---
"@genome-spy/core": patch
"@genome-spy/app": patch
---

<!-- category: improvement -->

Run Core and App visualizations on the columnar dataflow engine. Inline and
named datasets still accept rows, and existing file format and renderer
registrations continue to work. Bulk operations such as search reconstruct
records faster when reading from columnar data.

For JavaScript row inputs, publish plain records with own enumerable data
properties. Convert class instances and getter-backed fields to plain data
before publishing them.

Formula and Filter errors show the expression written in the specification.

Dendrogram edges retain their source file so downstream transforms can fold
columns using each file's schema.

Embedded Arrow IPC, Parquet, CSV, and TSV visualizations can load directly into
columns, reducing data load time for large inputs. CSV and TSV inputs use
compact integer storage where the values fit exactly.

Large faceted genomic views update more quickly when a pan or zoom loads a new
window. FigWig, BigWig, and eligible BigBed tracks load window data directly
into columns. Dense BAM alignment windows also load faster and use less memory.

Bookmark transitions that rebuild metadata views spend less time checking which
data sources are ready.

Linearized genomic coordinates use compact unsigned 32-bit storage when the
assembly and values fit exactly. Sorting by a single unsigned integer column is
faster.

Picking reports an invalidated result when data changes before its next frame,
keeping cached picking pixels associated with the records they were drawn from.

Set a stable `key` on `displace2d` to retain progressive label placement across
data updates. Keyless placement starts fresh when upstream publishes new data.
