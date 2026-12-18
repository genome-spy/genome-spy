# Eager Data Sources

_Eager_ data sources load and process all available data during the
initialization stage. They are suitable for small data sets as they do not
support partial loading or loading in response to user interactions. However,
eager data sources are often more flexible and straightforward than
[lazy](../lazy/index.md) ones.

The `data` property of the view specification describes an eager data source.
GenomeSpy supports four eager source forms directly in a view specification:
loading data from `url`, embedding it inline with `values`, binding it by
`name`, and generating numeric rows with `sequence`. This model is based on
Vega-Lite and is mostly compatible, but the sections below describe GenomeSpy's
behavior directly.

Whatever the source, the data is treated as a table of records that can be
further processed with [transforms](../../transform/index.md).

## Overview

The following eager source forms are available:

| Form       | Purpose                                  | Typical use                                    |
| ---------- | ---------------------------------------- | ---------------------------------------------- |
| `values`   | Embed data directly in the specification | Small examples, constants, test data           |
| `url`      | Load data from one or more files         | CSV/TSV/JSON and other eager file formats      |
| `name`     | Bind a dataset by name                   | Lexically scoped `datasets` declarations       |
| `sequence` | Generate a numeric sequence              | Derived coordinates, bins, synthetic data      |

## Inline Data

Use `values` when the data is already available in the specification. The most
common form is an array of objects, where each object becomes one data record.
For JavaScript object rows, GenomeSpy copies own enumerable data properties.

```json title="Example: Inline object array"
{
  "data": {
    "values": [
      { "category": "A", "value": 5 },
      { "category": "B", "value": 8 }
    ]
  }
}
```

A single object is treated as a one-row dataset:

```json title="Example: Inline single object"
{
  "data": {
    "values": { "x": 1, "y": 2 }
  }
}
```

Arrays of primitive values are also allowed. In that case, GenomeSpy wraps each
value into an object with a `data` field.

```json title="Example: Inline scalar array"
{
  "data": {
    "values": [1, 2, 3]
  }
}
```

This produces rows equivalent to:

```json
[{ "data": 1 }, { "data": 2 }, { "data": 3 }]
```

Finally, `values` may also be a string. String values are parsed according to
`data.format`, so the format type must be specified explicitly.

```json title="Example: Parsing inline CSV text"
{
  "data": {
    "values": "x,y\n1,2\n3,4",
    "format": { "type": "csv" }
  }
}
```

!!! warning "Type inference"

    GenomeSpy uses
    [vega-loader](https://github.com/vega/vega/tree/master/packages/vega-loader)
    to parse tabular data and infer its data types. Vega-loader is sometimes
    overly eager to interpret strings as dates. In such cases, the field types
    need to be specified explicitly. On the other hand, explicit type
    specification also gives a significant performance boost to parsing
    performance.

!!! warning "Handling empty (NA) values"

    Empty or missing values must be presented as **empty strings** instead of `NA`
    that R writes by default. Otherwise type inference fails for numeric fields.

## URL Data

Use `url` to load eager data from files. The URL may be absolute or relative to
the page where GenomeSpy is embedded.

Relative URLs are resolved against the current view's effective `baseUrl`.
Base URLs are inherited through the view hierarchy and can be overridden in
nested views. If a nested view defines a relative `baseUrl`, it is resolved
against the parent view's `baseUrl`.

```json title="Example: Loading a single file"
{
  "data": {
    "url": "data.tsv",
    "format": { "type": "tsv" }
  }
}
```

See [Loading and Parsing Files](loading-and-parsing.md) for multiple files,
compression, [download progress](loading-and-parsing.md#download-progress){#download-progress},
and [parsing field types](loading-and-parsing.md#parsing-field-types){#parsing-field-types}.

### File formats {#additional-formats}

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

Use `data.name` to read a named input or a
[published table](../../transform/publish.md). Declare named inputs as arrays under
`datasets`. A named data reference first checks its own view and then its
enclosing views. A declaration in a more deeply nested view shadows an enclosing
declaration with the same name.

```json title="Example: Named dataset"
{
  "datasets": {
    "myResults": [
      { "x": 1, "y": 2 },
      { "x": 2, "y": 3 }
    ]
  },
  "data": {
    "name": "myResults"
  }
}
```

For writable datasets, target runtime updates at the declaring view. An empty
array is useful when all rows will be supplied dynamically:

```json
{
  "datasets": {
    "myResults": []
  },
  "data": {
    "name": "myResults"
  }
}
```

Each imported instance owns its declarations independently. Thus, repeated
imports can use the same dataset names without collisions.

See [Runtime State](../../../api/runtime-state.md#named-data) for dynamic updates.
During the legacy compatibility period, unresolved names still use the
embed-wide named-data fallback and otherwise produce empty data.

## Sequence Generator

Use `sequence` to generate a numeric sequence instead of loading rows from an
external source. This is useful for synthetic coordinates, repeated structures,
and examples.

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

This generates the rows:

```json
[{ "x": 0 }, { "x": 1 }, { "x": 2 }, { "x": 3 }, { "x": 4 }]
```

`start` and `stop` are required. The `stop` value is exclusive, `step` defaults
to `1`, and the output field name defaults to `"data"`. Sequence parameters may
also use expression references.
