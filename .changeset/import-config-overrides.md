---
"@genome-spy/core": patch
---

<!-- category: fix -->

Let an import override defaults from a template or URL for one instance.

When both configurations set the same property, the import site now wins. This
includes properties of named styles. To keep the imported default, omit the
conflicting property at the import site.
