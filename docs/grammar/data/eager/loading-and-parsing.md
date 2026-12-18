# Loading and Parsing Files

## Loading Multiple Files

GenomeSpy can load multiple files and concatenate their rows. This is
useful when later transforms reshape each file into a common form before the
results are concatenated. Each input file is processed as its own batch, so
batch-sensitive transforms can reset their internal state between files. For
example, this works well when each patient has a separate mutation file with
different sample-specific VAF columns that are folded into a compatible long
format with [`"regexFold"`](../../transform/regex-fold.md).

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

## Compressed Files

GenomeSpy also supports gzip-compressed eager files transparently. URLs ending
in `.gz`, `.bgz`, or `.bgzf` are decompressed automatically, and format
inference uses the uncompressed extension. For example, `variants.tsv.gz` is
treated as a TSV file.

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

## Tabular Formats

GenomeSpy supports the following general-purpose eager formats:

- `"csv"` for comma-separated text
- `"tsv"` for tab-separated text
- `"dsv"` for delimited text with a custom single-character delimiter
- `"json"` for JSON arrays and nested JSON documents

In many cases, the format can be inferred from the file extension. For example,
`data.csv`, `data.tsv`, and `data.json` are recognized automatically. If the
extension is ambiguous or does not reflect the real contents, specify
`data.format.type` explicitly.

In bioinformatics, files with a `.csv` extension are often actually
tab-delimited. In such cases, use `"tsv"` explicitly instead of relying on the
filename.

For `"dsv"`, you must also specify the delimiter:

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

For `"json"`, you can optionally use `format.property` to read a nested array
from the loaded JSON document:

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

The `format.parse` property controls how field values are converted from text to
typed values.

For `"csv"`, `"tsv"`, and `"dsv"`, GenomeSpy enables automatic type inference by
default. Numeric fields are converted to numbers, booleans to booleans, and so
on. If you want full control over parsing, provide an explicit parse mapping.
This is also faster, because GenomeSpy does not need to scan the data to infer
field types. For large delimited files, explicit `format.parse` mappings are
strongly recommended.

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

When `parse` is an object, only the listed fields are converted. Other fields
remain strings.

If `parse` is omitted for `"csv"`, `"tsv"`, and `"dsv"`, GenomeSpy uses
automatic type inference. If `parse` is set to `null`, type inference is
disabled and delimited fields remain strings.
