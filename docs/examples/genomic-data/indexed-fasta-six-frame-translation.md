# Indexed FASTA Six-Frame Translation

This example translates the visible reference sequence in all three reading
frames on both strands. A reference sequence track sits above the six
translation lanes.

EXAMPLE examples/docs/examples/genomic-data/indexed-fasta-six-frame-translation.json height=170 spechidden

!!! disclaimer ""

    The visualization uses a mirrored, indexed copy of UCSC's hg38 / GRCh38
    reference FASTA from
    [goldenPath/hg38/bigZips/latest/hg38.fa.gz](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/hg38.fa.gz).
    UCSC states that its downloadable data files and database tables are freely
    available for public and commercial use, subject to any upstream
    restrictions noted for the original assembly data.

## What to notice

The `indexedFasta` source returns lazily loaded sequence chunks for the visible
region. These chunks are expanded into base-level rows with absolute genomic
coordinates. The concatenated reference and translation views inherit those
rows, so the two tracks remain aligned while panning.

The translation view uppercases bases, looks up nucleotide complements, and
uses four `window` `lead` operations to gather the following two bases and
complements. Grouping by chromosome keeps each codon on one chromosome even
when a loaded window crosses a boundary. Rows without two following bases on
that chromosome are removed before translation.

For each position, the translation view assembles a forward codon from the
three bases and a reverse codon from their complements in reverse order.
`fold` turns these two columns into two rows. Each row carries the strand
and the codon, so both strands share the same genetic code lookup, arrows
and labels. The strand sets the arrow direction. The genomic position modulo
three selects the reading frame, keeping it stable as the window moves.

Start codons are green and stop codons are red. Each arrow spans three bases
and carries the one-letter amino acid label.

## GenomeSpy Features

This example combines several GenomeSpy capabilities in one track:

- [Lazy data sources](../../grammar/data/lazy/sequence.md#indexed-fasta) load reference sequence only
  for the visible region.
- [`flattenSequence`](../../grammar/transform/flatten-sequence.md) and
  [`formula`](../../grammar/transform/formula.md) turn sequence chunks into
  base-level genomic rows.
- [`lookup`](../../grammar/transform/lookup.md) maps nucleotide complements and
  codons through root-level lookup tables.
- [`window`](../../grammar/transform/window.md) uses sorted `lead` values to
  create overlapping three-base windows without sequence-specific logic.
- [`fold`](../../grammar/transform/fold.md) creates one row per strand and
  [`project`](../../grammar/transform/project.md) keeps just the coordinates,
  strand and codon for translation.
- [`vconcat`](../../grammar/composition/concat.md) keeps the reference sequence
  and translation tracks separate while sharing their x scale.
- [`arrow`](../../grammar/mark/arrow.md) marks show the forward and reverse
  reading directions for each amino-acid block.
