---
"@genome-spy/core": minor
"@genome-spy/app": minor
"@genome-spy/playground": minor
---

<!-- category: feature -->

Views can now run BAM, BigBed, BigWig and FigWig reads and supported table
transforms in a worker with the experimental `"execution": "worker"` property.

All four formats can load in a worker without transforms. Multi-file BigBed
and BigWig sources use one worker per source. BAM tracks can compute pileups,
coverage and mismatches in the same worker that reads the alignments. A view
showing only a summary receives just the result. Raw windows and branch results,
including tables named by `publish`, stay in the worker until an external reader
needs them. When a branch changes, the worker can skip sending unchanged results
from other branches. For large filtered results, workers can send just the
selected rows and transfer packed columns to reduce pauses during zooming.

Playground, the Core and App development servers and the Core ES browser bundle
include worker support. Embedders using GenomeSpy App or bundling Core from
source can supply `dataflowWorkerFactory` and import
`@genome-spy/core/worker` from their worker entry. Sample actions wait for
current results, and restored selections can appear when their worker finishes.
