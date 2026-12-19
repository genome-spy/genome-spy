---
"@genome-spy/core": minor
---

<!-- category: feature -->

Views can now run supported table transforms in a worker with the
experimental `"execution": "worker"` property.

The ES browser bundle includes a worker. Applications bundling Core from
source can supply `dataflowWorkerFactory` and import `@genome-spy/core/worker`
from their worker entry. Loading and rendering stay on the main thread.
