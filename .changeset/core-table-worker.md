---
"@genome-spy/core": minor
"@genome-spy/app": minor
---

<!-- category: feature -->

Views can now run BigWig and FigWig reads and supported table transforms in a
worker with the experimental `"execution": "worker"` property.

Both formats can load in a worker without transforms. A multi-file BigWig source
uses one worker for all its files. Transforms in that worker use the loaded
columns directly. A view showing only a summary receives just the result.
Raw windows and branch results, including tables named by
`publish`, stay in the worker until an external reader needs them. When a branch
changes, the worker can skip sending unchanged results from other branches.

The Core ES browser bundle includes a worker. Embedders using GenomeSpy App or
bundling Core from source can supply `dataflowWorkerFactory` and import
`@genome-spy/core/worker` from their worker entry. Sample actions wait for
current results, and restored selections can appear when their worker finishes.
