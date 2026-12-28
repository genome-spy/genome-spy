# Loading and Parsing Files

For [URL data](index.md#url-data), GenomeSpy infers the format from the file
extension. Specify `format.type` if the URL has no extension or the contents
use a different format. For [inline text](index.md#inline-data), always
specify the format.

```json
{ "data": { "url": "samples.txt", "format": { "type": "tsv" } } }
```

See also [genomic formats](genomic-formats.md) and
[Arrow and Parquet](arrow-and-parquet.md).

For other file formats, decode the file in your application and provide
[the resulting rows or columns as a named dataset](../../../api/runtime-state.md).

## Tabular Formats

The first row of a CSV or TSV file supplies the field names. Check the
delimiter if all the values appear in one field. For example, set
`"format": { "type": "tsv" }` for a tab-delimited file named `samples.csv`.

For other delimiters, choose `"dsv"` and supply a single character.

```json title="Example: Custom-delimited text"
{
  "data": {
    "url": "data.txt",
    "format": {
      "type": "dsv",
      "delimiter": "|"
    }
  }
}
```

Headerless delimited files can provide field names explicitly with
`format.columns`. When `columns` is present, GenomeSpy treats the first row as
data instead of a header row.

```json title="Example: Headerless TSV with explicit columns"
{
  "data": {
    "url": "samples.tsv",
    "format": {
      "type": "tsv",
      "columns": ["sample", "value"]
    }
  }
}
```

For `"json"`, supply an array of records or select an array within a document
using `format.property`. Here the rows come from the `items` array inside `values`.

```json title="Example: Reading nested JSON data"
{
  "data": {
    "url": "data.json",
    "format": {
      "type": "json",
      "property": "values.items"
    }
  }
}
```

## Parsing Field Types

GenomeSpy infers field types for CSV, TSV and DSV by default. Type inference and
parsing follow Vega Loader’s conventions. If JavaScript’s `Date.parse()` accepts
every label in a column, GenomeSpy may treat those labels as dates.

Type inference can also remove leading zeros from identifiers. Set
`format.parse` to keep an identifier such as `0012` as text while converting the
measurement to a number.

```json title="Example: Explicit parse mapping"
{
  "data": {
    "url": "samples.tsv",
    "format": {
      "type": "tsv",
      "parse": {
        "sample_id": "string",
        "value": "number"
      }
    }
  }
}
```

A mapping converts only the listed fields. Other fields remain strings.
Set `"parse": null` to keep all fields as strings. Explicit types also avoid
scanning the data to infer types.

For a missing numeric value, leave the field empty. A literal `NA` can cause
the entire column to be inferred as text. When exporting from R, specify
`na = ""` in `write.table()`.

## Compressed Files

GenomeSpy decompresses gzip files automatically. For URLs ending in `.gz`,
`.bgz` or `.bgzf`, it infers the format from the preceding extension. For
example, `samples.tsv.gz` is a compressed TSV file.

## Loading Multiple Files

An array of URLs [combines rows from several files](../../dataflow.md#multiple-files).
For example, [`regexFold`](../../transform/regex-fold.md) can reshape
different patient-specific columns into the same set of fields.

```json title="Example: Loading multiple files"
{
  "data": {
    "url": ["part1.tsv", "part2.tsv"],
    "format": { "type": "tsv" }
  }
}
```

For advanced cases where URLs are generated from sample or cohort state and the
loaded rows should be tagged with the source identity, see
[URL templates and multiple files](../multi-url.md).

If you have many files, you can place the file list in a separate file with
`urlsFromFile`.

```json title="Example: Loading file URLs from a manifest"
{
  "data": {
    "url": { "urlsFromFile": "variant-file-list.tsv", "type": "tsv" },
    "format": { "type": "tsv" }
  }
}
```

The manifest file must be either a JSON array of strings or a CSV/TSV file
with a single column named `url`.

Relative URLs inside a `urlsFromFile` manifest are resolved relative to the
manifest file itself, not the surrounding view specification.

## Download progress

GenomeSpy can show a percentage after half a second when loading a single file
with a usable `Content-Length` and no `Content-Encoding` header. A `.gz` file
served this way reports progress against the compressed file size.

To enable percentages for a cross-origin file that already loads via CORS,
include both names in the server or CDN's `Access-Control-Expose-Headers`
response header.

```http
Access-Control-Expose-Headers: Content-Encoding, Access-Control-Expose-Headers
```

Keep any other names already in the list. Exposing the list itself lets GenomeSpy
verify that `Content-Encoding` would be visible if the server sent it. GenomeSpy
shows `Loading...` when it cannot verify that the byte total matches what the
browser reads, and `Processing...` while preparing the downloaded data.
