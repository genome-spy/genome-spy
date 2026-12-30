# BigBed

The `"bigbed"` source reads intervals in the current genomic region from a
BigBed file with an embedded index. For plain BED text, see
[eager BED](../eager/genomic-formats.md#bed).

```json
{ "data": { "lazy": { "type": "bigbed", "url": "regions.bb" } } }
```

Each row describes one interval. The file's AutoSQL schema determines field
names and types. Without it, GenomeSpy uses the standard BED schema.
Check the schema before reusing a color or label field from another track.
For one file per sample, see [URL templates](../multi-url.md#url-templates).

GenomeSpy reads empty values and `.` as `NaN` in numeric columns such as
`score` and as `null` in `name`. Use [`isValid(datum.score)`](../../expressions.md)
to filter out missing scores. A BED3 file has no `name` or `score` column.

Column 9 can contain RGB triples or packed RGB integers. GenomeSpy preserves
comma-separated triples even when AutoSQL declares `reserved` or `itemRgb`
as an integer. Missing colors become `null`. To use either format, pass the field to
[`bedColor()`](../../expressions.md#bedColor) with `scale: null`.

```json
{ "color": { "expr": "bedColor(datum.reserved)", "scale": null } }
```

### Naming item colors

For a fixed color key, a categorical identity scale maps each listed color to
itself. The legend stays complete as you pan. The default tooltip shows the
label when the expression inputs are visible. A configured tooltip can request
it with `scaleLabel('color', bedColor(datum.reserved))`.

```json
{
  "color": {
    "expr": "bedColor(datum.reserved)",
    "title": "Feature",
    "type": "nominal",
    "scale": {
      "type": "identity",
      "domain": ["#ff0000", "#ffa700", "#ffcd00"],
      "labelRange": ["Promoter", "Proximal enhancer", "Distal enhancer"]
    },
    "legend": { "title": null }
  }
}
```

List every color in the lowercase six-digit hex form returned by `bedColor()`.
Unlisted values are unmapped. For a legend-bound point selection, compute
`bedColor(datum.reserved)` in a [formula](../../transform/formula.md) and
encode the resulting field. Clicking “Promoter” then selects `#ff0000`.

## Parameters

SCHEMA BigBedData

## Example

The ENCODE track combines candidate cis-regulatory elements (cCREs) from
all cell types. Each rectangle spans `chromStart` to `chromEnd` on `chrom`.
Its color comes from `ucscLabel`, a field specific to this dataset.

EXAMPLE examples/docs/grammar/data/lazy/bigbed-ccre-track.json height=85 spechidden

!!! disclaimer ""

    The visualization uses the ENCODE Registry of candidate cis-Regulatory
    Elements (cCREs), distributed by UCSC as
    [gbdb/hg38/encode3/ccre/encodeCcreCombined.bb](https://hgdownload.soe.ucsc.edu/gbdb/hg38/encode3/ccre/encodeCcreCombined.bb);
    see ENCODE Encyclopedia Version 2: [Genomic and Transcriptomic
    Annotations](https://www.encodeproject.org/data/annotations/). ENCODE data
    may be freely downloaded, analyzed, and published without restriction, and
    UCSC also states that its downloadable data files are freely available for
    public and commercial use.
