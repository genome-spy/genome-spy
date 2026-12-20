---
"@genome-spy/core": minor
"@genome-spy/app": minor
"@genome-spy/doc-embed": minor
"@genome-spy/playground": minor
---

<!-- category: feature -->

Add experimental worker execution to keep zooming and brushing responsive.

Set `"execution": "worker"` on a view to run supported transforms and BAM,
BigBed, BigWig, or FigWig reads off the main thread. Loading indicators include
the time spent processing new genomic windows.
