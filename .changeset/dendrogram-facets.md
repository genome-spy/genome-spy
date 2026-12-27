---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix `dendrogram` failing to connect nodes to parents in another file.

All files in a facet now form one tree with unique node IDs and a single root.
To display independent trees, facet by tree ID before applying `dendrogram`.
Publishing a domain with `domainParam` still requires a single unfaceted tree.
