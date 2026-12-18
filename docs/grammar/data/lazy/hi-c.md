# Juicer and HiGlass

Use `"hic"` for a Juicer file or `"higlass"` for a tileset on a HiGlass
server. Both readers select a resolution as you zoom. Match the view's
assembly to the matrix, including chromosome names, order and lengths.

Each record is a [raster tile](../../mark/raster.md#tile-format). Bind
`column` and `row` to `x` and `y` with `"type": "locus"`. Encode color
with `value` to read the contact values in `fields.value`. The tile's
`binSize` gives the matrix resolution in base pairs.

## Juicer .hic

The server hosting the file must support HTTP byte-range requests.
For a cross-origin file, allow the page's origin and expose `Content-Range`
so GenomeSpy can validate the returned byte range.

```json
{ "data": { "lazy": { "type": "hic", "url": "contacts.hic" } } }
```

A genome-wide view can require too many tiles even at the largest bin size
in the file. Start with a smaller locus scale `domain` in that case. At a
chromosome's end, the final cell can have a shorter `step`.

Raw counts are the default. To switch methods interactively, bind
`normalization` to a parameter. The file must contain the chosen normalization
for the visible chromosomes and resolution.

### Parameters {#hic-parameters}

SCHEMA HicData

### Example

Switch from KR normalization to raw counts to compare the same contacts.
Zoom in on chromosome 7 to load a finer resolution.

EXAMPLE examples/docs/grammar/data/lazy/hic-triangle-track.json height=240 spechidden

!!! disclaimer ""

    This example shows part of chromosome 7 in the hg19 GM12878 DpnII contact map.
    The file was rebuilt for the GenomeSpy examples with only intrachromosomal
    contacts and recalculated normalization, following the [dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/tree/main/recipes/geo-gm12878-dpnii-hic).
    The data come from Rao et al. (2014), the Aiden lab at Baylor College of
    Medicine, and the ENCODE Consortium. Source records are in
    [GEO GSE63525](https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE63525)
    and [ENCODE ENCSR968KAY](https://www.encodeproject.org/experiments/ENCSR968KAY/).

## HiGlass

Supply the HiGlass API URL and the identifier of a square-bin matrix
tileset. This example uses the hg19 assembly.

```json
{
  "data": {
    "lazy": {
      "type": "higlass",
      "url": "https://higlass.io/api/v1/",
      "tileset": "CQMd6V_cRw6iCI_-Unl3PQ"
    }
  }
}
```

For these tiles, `binSize` equals the `step` of both dimensions.

### Parameters {#higlass-parameters}

SCHEMA HiGlassData

### Example {#triangle-track}

Set the [view projection](../../projection.md#triangle-projection) to `"triangle"`
and bind both raster dimensions. HiGlass selects tiles for the projected
viewport, and the raster draws them against a single horizontal locus axis.
Track height limits the visible contact distance. Set `projection: null` to
display a [rectangular matrix](../../mark/raster.md#rectangular-contact-map) with the same encodings. The logarithmic color
domain follows the loaded tiles and stays stable while you pan within the same
tile set. Cells in clipped parts of a tile can affect the visible contrast.

EXAMPLE examples/docs/grammar/data/lazy/higlass-triangle-track.json height=210 spechidden

!!! disclaimer ""

    This example loads raster tiles from [higlass.io](https://higlass.io) for the
    hg19 GM12878 MboI contact map (all replicates) from
    [Rao et al. (2014)](https://pmc.ncbi.nlm.nih.gov/articles/PMC5635824/).
