---
"@genome-spy/core": minor
"@genome-spy/app": minor
---

<!-- category: feature -->

Views can now run supported table transforms in a worker with the experimental
`"execution": "worker"` property. A table named by `publish` stays in the worker
until an external reader needs it. When a branch changes, the worker
can skip sending unchanged results from other branches.

The Core ES browser bundle includes a worker. Embedders using GenomeSpy App or
bundling Core from source can supply `dataflowWorkerFactory` and import
`@genome-spy/core/worker` from their worker entry. Sample actions wait for
current results, and restored selections can appear when their worker finishes.
