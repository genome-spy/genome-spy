# Tabix TSV

The `"tabix"` source retrieves rows from a bgzip-compressed, Tabix-indexed TSV
file. For `intervals.tsv.gz`, the default index is `intervals.tsv.gz.tbi`. The
two files must describe the same records.

```json
{
  "data": {
    "lazy": {
      "type": "tabix",
      "url": "intervals.tsv.gz",
      "columns": ["chrom", "start", "end", "id", "score"],
      "parse": { "start": "number", "end": "number", "score": "number" }
    }
  }
}
```

## Returned fields

For a headerless file, list `columns` in file order as above. Otherwise
GenomeSpy looks for a commented header such as `#chrom` followed by
tab-separated names, then tries a plain header in the first row.

The first field holds the chromosome name as a string. Check the file's
[coordinate convention](../../genomic-coordinates.md#coordinate-counting) before
encoding positions. If the file uses `1` and the assembly uses `chr1`, set
`addChrPrefix` to `true` to match the index to the assembly. The returned
records retain their original chromosome names.

## Parsing field types

By default, GenomeSpy infers types separately for each fetched region. An ID
such as `001` can become the number `1` in one region and the string `"001"` in
another that also contains `ABC`. This can change which rows pass a filter as
you pan.

To keep [field types](../eager/loading-and-parsing.md#parsing-field-types)
stable, list all numeric fields in `parse`, including coordinates. The example
above leaves `id` as text and converts `start`, `end` and `score` to numbers.

For a missing score, leave the field empty to get `null`. A literal `.` can
cause the reader to infer the entire column as text. With `"score": "number"`, a
literal `.` becomes `NaN`.

## Parameters

SCHEMA TabixTsvData

## Example

For a file with a header and a separately hosted index, specify `indexUrl`
alongside `url`.

```json
{
  "data": {
    "lazy": {
      "type": "tabix",
      "url": "intervals.tsv.gz",
      "indexUrl": "indexes/intervals.tbi"
    }
  }
}
```

For partitioned data, see [index URL templates](../multi-url.md#indexed-files).
When switching between files at different resolutions, use the same parameter in
the `url` and `windowSize` expressions. Set `debounce` to zero to request each
resolution during continuous zoom.
