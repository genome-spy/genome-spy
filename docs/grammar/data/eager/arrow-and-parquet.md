# Arrow and Parquet

## Arrow

[_Apache Arrow_](https://arrow.apache.org/) IPC is a column-oriented binary
format for transferring tabular data. GenomeSpy supports both the Arrow IPC
file and stream encodings. URL sources can feed decoded columns directly into
transforms and marks.

The format type is `"arrow"`:

```json
{
  "data": {
    "url": "data.arrow",
    "format": {
      "type": "arrow"
    }
  }
}
```

The format is inferred automatically for URLs ending in `.arrow`. For other
file extensions, specify the format type explicitly.

Arrow dates and timestamps are decoded as numeric values, and 64-bit integers
are converted to JavaScript numbers. Arrow IPC buffer compression requires
separate LZ4 or Zstandard codecs and is not currently supported. Gzip
compression of the complete file, such as `data.arrow.gz`, is supported.

The implementation is based on
[Flechette](https://github.com/uwdata/flechette).

## Parquet

[_Apache Parquet_](https://en.wikipedia.org/wiki/Apache_Parquet) is a
column-oriented binary storage format designed for efficient analytics on large
tables. Compared to row-oriented text formats, it usually provides better
compression and faster column scans. For larger datasets, Parquet is strongly
recommended over delimited text formats because it can be processed much more
quickly. As with [Arrow IPC](#arrow), URL sources can use decoded columns
directly.

The format type is `"parquet"`. For a wide table, an explicit field list in a
[leading `project`](../../transform/project.md#source-pruning) limits decoding to
the selected columns.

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

Current constraints:

- Only Snappy-compressed Parquet files are supported.
- 64-bit integer values that require JavaScript `BigInt` are not supported.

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

The implementation is based on
[hyparquet](https://github.com/hyparam/hyparquet).
