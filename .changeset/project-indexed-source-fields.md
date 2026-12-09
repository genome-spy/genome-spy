---
"@genome-spy/core": minor
---

<!-- category: feature -->

Use `project.exclude` to remove columns while keeping the rest.

A leading `project` with an explicit field list lets Parquet, BAM, and indexed
VCF sources skip reading unused fields, even after leading exclusions. Parquet
can also fetch fewer bytes when the server supports HTTP range requests.
