# Source projection and field inspection

## Implemented

- A leading \`project\` with an explicit field list on the source-owning view
  supplies a top-level projection to Parquet, BAM, and indexed VCF readers.
  Equivalent Parquet projections share a read. Inherited projections operate
  on the table already published by the source.
- The \`exclude\` form drops named top-level columns. A subsequent field list
  can drive pruning when all selected columns survive the leading exclusions.
  Project retains ownership of aliases, nested access, and field diagnostics.
- Parquet reads the footer and selected column chunks when the server supports
  HTTP ranges. The full-download fallback reads its own footer and still
  decodes selected columns. Range reads show an indeterminate loading state,
  and full responses use the standard download-progress path.
- BAM skips extracting unused read details, base qualities, and tags. Indexed
  VCF skips materializing \`SAMPLES\` when absent from the source projection,
  while retaining descriptor collision diagnostics.
- The Inspector and debug snapshot expose available, requested, and loaded
  fields. Requests come from the reader configuration. Source declarations and
  explicit Project output names remain inspectable on empty publications.

## Verification

The full suite passed 5,963 unit tests and four Chromium loading-progress
checks after integrating the progress changes from \`master\`. Workspace type
checks, schema builds, dependency checks, and changeset validation also passed.
The final rebase added only the two upstream documentation commits to the base.
The projection patches matched the tested revisions, and all 67 focused
source tests passed again.

The tests cover equivalent source sharing, views attaching new projections,
zero-row Parquet files, range fallback with an errored body and a replacement
file, full-response progress, BAM extraction, and indexed VCF sample handling.

## Prototype measurements

- The eager Parquet loader transferred 0.96 MB in seven requests when selecting
  two of 66 fields from a synthetic 100,000-row file. The full-response path
  transferred 26.08 MB in one request. Both returned 100,000 rows.
- A warm Node parser replay on 256 synthetic VCF variants with 1,000 samples
  took about 0.1 ms for fixed fields and about 89 ms with \`SAMPLES\` materialized.
  The measurement covered parsing only.

## Deferred

- General field-dependency inference and schema-backed validation before rows
  arrive are outside the merge scope. The Inspector reports metadata for source
  projections already supported by the loaders.
- Selective VCF FORMAT parsing and pushdown for more sources require separate
  adapter work. [VCF sample expansion with flatten](https://github.com/genome-spy/genome-spy/issues/812)
  is tracked separately.
