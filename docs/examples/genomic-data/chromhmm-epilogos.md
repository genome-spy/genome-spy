---
title: ChromHMM and Epilogos at Gata4
---

# ChromHMM and Epilogos at Gata4

How does the chromatin around _Gata4_ differ across mouse tissues and stages of
development? The lower panel groups ChromHMM profiles by tissue, with stages
ordered within each group. Tissue and stage come from sample IDs in the loaded
BigBed window. At _Gata4_, all 66 profiles are present. The upper panel uses
Epilogos S1 to compare the pooled local state frequencies with their genome-wide
frequencies.

<!-- prettier-ignore -->
EXAMPLE examples/docs/examples/genomic-data/chromhmm-epilogos.json height=480 spechidden

!!! disclaimer ""

    This example streams all 66 mouse fetal ENCODE ChromHMM profiles,
    covering 12 tissues from embryonic day 11.5 to birth. The
    [UCSC track description](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=mm10&g=encode3RenChromHmm)
    defines the state codes. The
    [hosted example data](https://data.genomespy.app/datasets/encode-mouse-fetal-chromhmm-mm10/v3/README.md)
    provides the genome-wide BigBed and state counts. The
    [dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/tree/main/recipes/encode-mouse-fetal-chromhmm-mm10)
    records the upstream inputs and preparation steps. The ENCODE Consortium
    and Bing Ren laboratory generated the chromatin data. Iros Barozzi and
    colleagues performed the ChromHMM analysis. The UCSC Genome Browser
    distributes the tracks supplied by David Gorkin and Yanxiao Zhang. The
    dashed line marks the annotated start of _Gata4-204_ in GENCODE M25.
    See [Gorkin et al., Figure 2b](https://www.nature.com/articles/s41586-020-2093-3#Fig2)
    and the [companion transcriptome atlas](https://doi.org/10.1038/s41586-020-2536-x).

## What to notice

At the annotated start of _Gata4-204_ (dashed line), Polycomb repression
contributes most to the pooled score. It occurs in 49 of 66 profiles at that
position and covers about 1.1% of called bases genome-wide. Tissues sampled at
more stages contribute more profiles to the pooled score.

At this start site, all seven heart profiles show an active promoter, from E11.5
to birth. All seven forebrain profiles and all five limb profiles show Polycomb
repression at the same site. Drag up or down in the lower panel to scroll
through the tissues. Hover over the upper panel to see local and genome-wide
frequencies. The view opens at _Gata4_ on chromosome 14. Pan to explore other
loci in mm10. The tracks load when the visible span is 1 Mb or less.

Each colored segment in the upper track is a signed contribution to
[Epilogos S1](https://pmc.ncbi.nlm.nih.gov/articles/PMC12262391/), calculated as
`p × log₂(p / q)` for one state. Here `p` is the fraction of called profiles in
that state at the position, and `q` is the fraction of called bases in that
state across all 66 full profiles. A state contributes above zero when it is
more frequent locally than in the background, and below zero when it is less
frequent. States absent at that position contribute zero.

## GenomeSpy Features

- [Lazy BigBed data](../../grammar/data/lazy/bigbed.md) loads the genomic window
  for both panels using HTTP byte ranges.
- The shared color scale gives each state code a [readable label](../../grammar/scale.md#category-labels)
  through `labelRange`. The legend and both tooltips show the same names
  while the coverage and frequency calculations use the original codes.
- A [band scale](../../grammar/scale.md#band-and-point-scales) gives each
  biosample one row. The row order and tissue gaps come from the BigBed sample
  IDs via [`values`](../../grammar/transform/values.md).
- [`categoricalCoverage`](../../grammar/transform/categorical-coverage.md)
  counts overlapping state calls and emits a new span when the counts change.
- [`lookup`](../../grammar/transform/lookup.md) attaches each state's
  genome-wide frequency, and [`formula`](../../grammar/transform/formula.md)
  computes its contribution.
- [`stack`](../../grammar/transform/stack.md) stacks positive and negative
  contributions separately around zero.
- [`vconcat`](../../grammar/composition/concat.md) aligns the summary and tissue
  tracks on one genomic scale for synchronized panning and zooming.

The same visualization can use a GenomeSpy App sample view for interactive
filtering and grouping. See the
[sample view documentation](../../sample-collections/visualizing.md#specifying-a-sample-view)
and the
[App spec in the dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/blob/main/recipes/encode-mouse-fetal-chromhmm-mm10/specs/overview.json).
