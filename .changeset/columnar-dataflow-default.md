---
"@genome-spy/core": minor
"@genome-spy/app": patch
"@genome-spy/inspector": patch
---

<!-- category: improvement -->

GenomeSpy Core and App now use a columnar dataflow engine. The change spans data
loading, transforms, and rendering. Arrow IPC, Parquet, CSV, and TSV sources can
supply columns directly. Transforms can share those buffers, and renderers can
read columns when preparing marks. This reduces allocations and speeds up
interactions such as regrouping samples and loading new windows in large genomic
tracks. Dense BAM views also use less memory.

The new architecture lays the groundwork for running parts of a visualization
pipeline in Web Workers, WebAssembly, on GPUs, or on remote servers. Typed
buffers give those integrations a way to avoid repeatedly serializing and
rebuilding JavaScript records. Arrow IPC provides a standard way to exchange
columnar batches with external processes.

The engine supports existing specifications and documented embedding APIs,
including row-based inputs. Supply inherited values and values from getters as
own enumerable data properties on JavaScript rows. Set a stable `key` on
`displace2d` to retain progressive label placement across data updates. Keyless
placement starts fresh when upstream data changes. Integrations that imported
internal row-engine modules should migrate to the documented embedding or
readback APIs.

App summary tracks merge locus, index, and quantitative x positions in ascending
order. For categorical x, they follow the group's sample order and preserve row
order within each sample.

Applications that already have data in columns can update named datasets with
the experimental `datasets.setColumns()` API. GenomeSpy borrows the supplied
arrays and buffers, so treat them as read-only after publication. The Dataflow
inspector highlights unfinished nodes.
