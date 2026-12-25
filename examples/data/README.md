# Example Data Fixtures

This directory contains small data files that are owned by the GenomeSpy repo.

Use this directory for:

- tiny synthetic tabular fixtures
- small generated genomic interval files
- adapted lightweight fixtures when the upstream dataset shape used in examples
  differs from the original source package
- other lightweight files that support docs, tests, and shared examples

Do not use this directory for:

- vendored upstream datasets from `vega-datasets`
- large mirrored genomic datasets
- files whose provenance is maintained elsewhere

Use these dataset classes instead:

- `data/...` for the local fixtures in this directory
- `vega-datasets/...` for files served from the `vega-datasets` package
- `https://data.genomespy.app/...` for larger externally hosted genomic assets

Keep fixture files small, stable, and easy to understand.

If a local fixture is adapted from an external public dataset, document the
provenance in the consuming example or docs page instead of treating it as an
opaque vendor drop.

## BED intervals

`bed8.bb` and `bed12.bb` contain synthetic records on hg38 chr1 (248,956,422
bases). Biopython 1.88's `Bio.Align.bigbed.AlignmentWriter` wrote both with
`blockSize=2` and the corresponding `bedN`. The BED12 file adds three float
columns for signal, p-value and q-value.

| File | Name | Span | Thick range | Block offsets | Sizes |
| --- | --- | --- | --- | --- | --- |
| bed8.bb | Interval | [10, 90) | [28, 67) | | |
| bed12.bb | Blocks | [10, 90) | [28, 67) | 0, 33, 50, 75 | 24, 12, 20, 5 |
| bed12.bb | Peak | [20, 73) | [0, 0) | 0, 15, 33 | 7, 12, 20 |

## Synthetic GWAS

`gwas-manhattan.tsv` contains 5,000 unique zero-based positions sampled
uniformly across hg38 chromosomes 1–6 with Python's `random.Random(7281)`. In
genomic order, the same generator draws z-scores with unit variance and a zero
mean except for Gaussian mean shifts near three simulated loci. Their center,
width (standard deviation), and peak shift are 97 Mb, 1.5 Mb, and 5.1 on `chr2`,
118 Mb, 1.1 Mb, and 6.4 on `chr4`, and 76 Mb, 1.7 Mb, and 4.5 on `chr6`. The `p`
column stores two-sided normal p-values to four significant digits.

## Weighted network

`weighted-network.json` contains 20 nodes and 48 undirected links, sampled
without replacement from the 190 possible pairs using Python's
`random.Random(657)`. The same generator assigns independent uniform weights
between 0 and 1, rounded to three decimal places. Node positions were
precomputed from the connected graph with NetworkX 3.7's weighted
Fruchterman–Reingold layout (`spring_layout`, seed 657, 1,000 iterations), then
uniformly scaled and centered within `[0.06, 0.94]`.

## Simulated chromatin profiles

`chromatin.csv` contains 400 consecutive 100 bp bins. The `start` and `end`
columns give positions in kilobases. The simulated ATAC-seq read counts and
H3K27ac fold enrichment use narrow and broad peaks at the same sites.
