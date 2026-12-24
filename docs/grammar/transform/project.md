# Project

The `"project"` transform selects columns from each row. Use `fields` to keep
specific fields or `exclude` to remove named columns and keep the rest.

## Parameters

### Keep fields

SCHEMA ProjectFieldsParams fields as description

### Exclude columns

SCHEMA ProjectExcludeParams exclude description

Provide exactly one of `fields` and `exclude`. Aliases with `as` apply to
`fields`. The `exclude` option is a GenomeSpy extension.

## Examples

```json
{
  "type": "project",
  "fields": ["lane", "start", "exons"]
}
```

```json
{
  "type": "project",
  "exclude": ["SAMPLES"]
}
```

## Source pruning

A `project` with `fields` can limit what a Parquet, BAM, or indexed VCF source
reads when it starts the transform pipeline on the view that declares the
source. It can also follow one or more `project` steps with `exclude` if every
selected field survives those exclusions. An exclusion by itself removes columns
after the source reads them. See [field pruning](../dataflow.md#field-pruning)
for how the placement of a project affects views that share data.
