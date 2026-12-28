---
"@genome-spy/core": patch
---

<!-- category: fix -->

Arrow and Parquet now reject `format.parse` mappings because both formats store
field types in the file.

Remove the mapping or set `parse` to `null`. If you relied on a conversion,
write the desired type into the file or use a `formula` transform after loading.
