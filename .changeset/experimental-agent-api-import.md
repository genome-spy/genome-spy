---
"@genome-spy/app": patch
---

<!-- category: improvement -->

Load the experimental Agent API statically to fix a build warning and avoid a
larger compressed startup payload in the standalone browser build. Import
`createAgentApi` from `@genome-spy/app/agentApi`.
