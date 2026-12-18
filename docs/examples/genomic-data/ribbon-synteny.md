# Human–Mouse Synteny Ribbons

Three syntenic blocks connect the long arm of human chromosome 16 (hg38) to
mouse chromosome 8 (mm10). Each ribbon joins a pair of corresponding intervals.
The blue ribbons preserve the order of the endpoints. The orange ribbon twists
because the middle block runs in opposite directions in the two genomes.

EXAMPLE examples/docs/examples/genomic-data/ribbon-synteny.json height=350 spechidden

!!! disclaimer ""

    The three blocks are regions 51562–51564 from the GRCh38–GRCm38 analysis in
    [Ensembl Compara release 102](https://ftp.ensembl.org/pub/release-102/mysql/ensembl_compara_102/)
    ([Dyer et al., 2025](https://doi.org/10.1093/nar/gkae1071)). The
    [dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/tree/9038c822c8aab914c6bf416d481c23441bff7f96/recipes/ensembl-human-mouse-synteny/)
    converts the intervals to zero-based, half-open BEDPE coordinates and
    combines UCSC Genome Browser cytobands for the reference chromosomes.
    The example selects bands overlapping the displayed regions from the
    [hg38](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/database/cytoBand.txt.gz)
    and [mm10](https://hgdownload.soe.ucsc.edu/goldenPath/mm10/database/cytoBand.txt.gz)
    tables.

## What to notice

Follow the left edge of the orange block from about 70.1 Mb on the human
track. It crosses to the **right** edge of the mouse block at 111.2 Mb.
The other edge connects 74.3 Mb in human to 107.6 Mb in mouse.

Zoom in around 72 Mb on the human track. The top of the orange ribbon widens
while the bottom stays in place. Now zoom around 109 Mb on the mouse track
to inspect the other end. The gray bands and their labels move with each
chromosome.

The ribbons summarize the order and orientation of whole blocks. A block can
span gaps and local rearrangements, so following a point inside a ribbon
cannot identify a matching base in the other genome.

## GenomeSpy Features

- Each chromosome has an independent [locus scale](../../grammar/scale.md#locus-scale).
  The [ribbon](../../grammar/mark/ribbon.md) borrows both scales with
  [`scale.neighbor`](../../grammar/composition/concat.md#connecting-adjacent-plots).
  The upper track supplies `x` and `xEnd`, and the lower track supplies `x2`
  and `x2End`.
- [BEDPE](../../grammar/data/eager/genomic-formats.md#bedpe) stores both intervals in ascending
  order. The [formula transforms](../../grammar/transform/formula.md) swap
  the mouse endpoints when the strands differ, producing the twist.
- A [named template](../../grammar/import.md#repeating-with-named-templates)
  draws both [cytoband tracks](cytobands.md). Each track's `region` parameter
  sets its initial domain and [filters](../../grammar/transform/filter.md)
  the bands to keep the [zoom extent](../../grammar/scale.md#zoom-extent)
  local to that region.
