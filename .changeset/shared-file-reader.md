---
"@genome-spy/core": minor
"@genome-spy/app": minor
"@genome-spy/playground": minor
---

<!-- category: improvement -->

GenomeSpy now uses the same file reader for visualizations, metadata imports and
Playground previews. Inline and multi-file delimited data can load directly into
columns, and header-only files retain their field names in one pass.

GenomeSpy no longer uses Vega Loader. If you relied on its format registry or
TopoJSON reader, decode the file in your application and provide the resulting
data with `datasets.set()` or `datasets.setColumns()`. For remote bookmarks, use
relative URLs or HTTP, HTTPS or data URLs.
