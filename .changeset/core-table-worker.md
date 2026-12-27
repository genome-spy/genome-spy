---
"@genome-spy/core": minor
"@genome-spy/app": minor
"@genome-spy/doc-embed": minor
"@genome-spy/playground": minor
---

<!-- category: feature -->

Add experimental worker execution to keep zooming and brushing responsive.

Set `"execution": "worker"` on a view to run supported transforms, sequence
generation, built-in URL readers, genomic window reads and contact map tile
decoding off the main thread. Workers can also prepare genomic coordinates,
picking IDs and sorted or grouped tables for marks. Workers can fold columns by
name or pattern with `fold` and `regexFold`. They can compute numeric ranges and
small categorical domains for scales as they prepare those tables. For large
interval layers, workers can also build the indexes that Canvas and WebGPU use
to find visible rows while zooming and panning. Custom formats load on the main
thread. Loading indicators include the time spent processing new genomic
windows.

Sequences on either thread require finite bounds and a positive, finite step
large enough to advance the current value.
