---
"@genome-spy/core": minor
---

<!-- category: feature -->

Core now includes an experimental worker for table transforms.

The ES browser bundle provides `createDataflowWorker()`. Applications that
bundle Core from source can import `@genome-spy/core/worker` from their own
worker entry. Placement is still experimental and requires the lab adapter.
