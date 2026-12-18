---
fragment_redirects:
  example: genomic-formats/#bed-example
  item-colors: genomic-formats/#item-colors
  example_1: genomic-formats/#bedpe-example
---

# Eager Data Sources

An eager source supplies rows for the dataset you specify, regardless of the
current zoom level. For regional queries, see [lazy data sources](../lazy/index.md).

## Overview

Choose one of these properties inside `data`.

| Property | Input | Example use |
| --- | --- | --- |
| [`values`](#inline-data) | Rows or text in the specification | A handful of labels |
| [`url`](#url-data) | One or more files | A table of samples |
| [`name`](#named-data) | A dataset in scope | Rows updated by an application |
| [`sequence`](#sequence-generator) | Numeric bounds and a step | Regularly spaced positions |

## Inline Data

With `values`, each object in an array becomes a record. A single object
produces one record. GenomeSpy copies the object's own enumerable data
properties.

```json
{
  "data": {
    "values": [
      { "category": "A", "value": 5 },
      { "category": "B", "value": 8 }
    ]
  }
}
```

For an array of primitive values, GenomeSpy wraps each value in a field named
`data`. For example, `"values": [1, 2]` produces `[{"data": 1}, {"data": 2}]`.

For inline text, specify `format.type` explicitly. The same
[field parsing rules](loading-and-parsing.md#parsing-field-types) apply to
delimited text in a string and in a file.

```json
{ "data": { "values": "x,y\n1,2\n3,4", "format": { "type": "csv" } } }
```

## URL Data

Set `url` to an absolute URL or a path relative to the view's `baseUrl`.
A view inherits its parent's base URL. A relative `baseUrl` on a nested view
resolves against the parent's base URL. Without a base URL, paths resolve
relative to the embedding page.

```json
{ "data": { "url": "data.tsv", "format": { "type": "tsv" } } }
```

GenomeSpy can infer the format from the filename. A URL expression can select
another file when a parameter changes. See
[Loading and Parsing Files](loading-and-parsing.md) for compression, file
lists, [download progress](loading-and-parsing.md#download-progress){#download-progress}
and [parsing field types](loading-and-parsing.md#parsing-field-types){#parsing-field-types}.

### Additional formats

- [Tabular formats](loading-and-parsing.md#tabular-formats){#tabular-formats}
  (`"csv"`, `"tsv"`, `"dsv"`, and `"json"`)
- [Genomic formats](genomic-formats.md)
  ([`"wig"`](genomic-formats.md#wig){#wig},
  [`"bed"`](genomic-formats.md#bed){#bed},
  [`"bedpe"`](genomic-formats.md#bedpe){#bedpe},
  [`"vcf"`](genomic-formats.md#vcf){#vcf}, and
  [`"fasta"`](genomic-formats.md#fasta){#fasta})
- [`"arrow"`](arrow-and-parquet.md#arrow){#arrow} and
  [`"parquet"`](arrow-and-parquet.md#parquet){#parquet}

## Named Data

Set `data.name` to read a named input or a
[published table](../../transform/publish.md). To declare a named input, add
an array under `datasets`. GenomeSpy looks for the name in the current view
and then in each enclosing view. The nearest declaration wins.

```json
{
  "datasets": { "myResults": [{ "x": 1, "y": 2 }, { "x": 2, "y": 3 }] },
  "data": { "name": "myResults" }
}
```

For runtime updates, target the view that declares the dataset. Start with
an empty array if the application will supply all the rows.

Each imported instance owns its declarations independently. Thus, repeated
imports can use the same dataset names without collisions.

See [Runtime State](../../../api/runtime-state.md#named-data) for dynamic updates.
During the legacy compatibility period, unresolved names still use the
embed-wide named-data fallback and otherwise produce empty data.

## Sequence Generator

The `sequence` generator produces one row per number. Its parameters can be
expressions, so changing a bound can regenerate the rows. For nucleotide
sequences, see [FASTA](genomic-formats.md#fasta).

```json title="Example: Sequence generator"
{
  "data": {
    "sequence": {
      "start": 0,
      "stop": 5,
      "step": 1,
      "as": "x"
    }
  }
}
```

The result has five rows, one for each integer from 0 through 4.

```json
[{ "x": 0 }, { "x": 1 }, { "x": 2 }, { "x": 3 }, { "x": 4 }]
```

`start` and `stop` are required. The `stop` value is exclusive, `step` defaults
to `1`, and the output field name defaults to `"data"`.
