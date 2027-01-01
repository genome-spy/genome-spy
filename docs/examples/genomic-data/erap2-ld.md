# GWAS and LD for ERAP2 Expression

Why do so many variants near _ERAP2_ have similar scores in a genome-wide
association study (GWAS) of its expression? Compare the peak on chromosome 5
with the linkage disequilibrium (LD) matrix for the same 344 donors.

EXAMPLE examples/docs/examples/genomic-data/erap2-ld.json height=auto spechidden

!!! disclaimer ""

    The [dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/tree/39db150e531d22fc279862d37ab72e6bab935536/recipes/geuvadis-erap2-eqtl)
    matches [David Laub’s GEUVADIS expression data](https://doi.org/10.5281/zenodo.15596289)
    ([Lappalainen et al., 2013](https://doi.org/10.1038/nature12531)) with
    [Steven Gazal’s S-LDSC reference files](https://doi.org/10.5281/zenodo.7768714)
    ([1000 Genomes Project Consortium, 2015](https://doi.org/10.1038/nature15393)).
    Both deposits use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
    The recipe computes marginal associations and groups variants by genomic
    position. The LD tables contain individual genotypes without donor labels.
    UCSC and NCBI/NLM provide the hg19 reference and RefSeq gene annotations.

## What to notice

Each point represents a variant. Higher points have smaller _p_-values.
Move the cutoff slider to highlight points above the dashed line in light
blue. The cutoff leaves the matrix unchanged.

Follow the curved lines from genomic positions to equally spaced matrix
columns. Hover over a cell to see both variant IDs and their squared
correlation (r²).

Dark cells indicate variants that tend to be inherited together. This can
give several nearby variants similar scores.

When you zoom out beyond 10 kb, the matrix shows the variant most strongly
associated with _ERAP2_ expression in each bin. LD blocks near the peak can
look more pronounced because variants in neighboring bins may tag the same
signal. The r² for any given pair stays the same as you zoom.

The scan does not adjust for ancestry or technical variation and cannot
identify a causal variant on its own.

## How it works

Zoom out to see the sampled overview across all autosomes. As you zoom in,
[Tabix](../../grammar/data/lazy/tabix-tsv.md) loads smaller genomic windows.
A [web worker](../../api/worker-execution.md) selects variants and computes
[pairwise r²](../../grammar/transform/aggregate.md#correlation-matrices)
within each chromosome. At spans of 10 kb or less, the matrix includes all
tested variants in the window. A [raster mark](../../grammar/mark/raster.md)
draws the lower triangle.
