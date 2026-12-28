# Arrow and Parquet

Both formats store tables by column. Use the column names as fields in
transforms and encodings. For a wide table where you need only a few
columns, Parquet can also reduce the amount of data downloaded.

GenomeSpy uses the field types stored in Arrow and Parquet files and ignores
`format.parse`. To convert values after loading, use a
[`formula` transform](../../transform/formula.md).

## Arrow

GenomeSpy reads [Apache Arrow](https://arrow.apache.org/) IPC files and
streams. It recognizes the `.arrow` extension. For other extensions,
specify the format explicitly.

```json
{ "data": { "url": "samples.arrow", "format": { "type": "arrow" } } }
```

Arrow dates and timestamps are decoded as numeric values, and 64-bit integers
are converted to JavaScript numbers. Arrow IPC buffer compression requires
separate LZ4 or Zstandard codecs and is not currently supported. Gzip
compression of the complete file, such as `data.arrow.gz`, is supported.

## Parquet

For a Parquet file, an explicit field list in a
[leading `project`](../../transform/project.md#source-pruning) limits
decoding to the selected columns. Here the resulting rows have just `x` and `y`.

```json
{
  "data": {
    "url": "data.parquet",
    "format": {
      "type": "parquet"
    }
  },
  "transform": [{ "type": "project", "fields": ["x", "y"] }]
}
```

When the server supports HTTP range requests and exposes `Content-Range`,
GenomeSpy can fetch the footer and the selected column chunks. The loading
indicator shows `Loading...` during these reads because their combined download
size is unknown. If range reads are unavailable or exposed ETags differ between
responses, GenomeSpy downloads the full file and still decodes only the selected
columns. Use versioned URLs for files that may change while a view is loading.

### Preparing a compatible file

Use uncompressed or Snappy-compressed Parquet. Avoid 64-bit integers that
require JavaScript `BigInt`. If the values fit in 32 bits, you can cast them
before writing the file.

!!! info "Writing compatible Parquet files in R"

    The following example shows how to write compatible Parquet files in R
    using the `arrow` package:

    ```r
    library(arrow)
    library(dplyr)

    data.frame(x = 123L, y = 1.23) |>
      arrow_table() |>
      mutate(
        across(where(is.integer), ~ arrow::cast(., int32())),
        # Using float32 instead of double is optional but can significantly reduce file size
        across(where(is.double),  ~ arrow::cast(., float32()))
      ) |>
      write_parquet("data.parquet")
    ```
