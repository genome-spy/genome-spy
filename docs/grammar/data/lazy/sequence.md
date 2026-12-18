# Indexed FASTA and 2bit

## Indexed FASTA

The `"indexedFasta"` source enable fast random access to a reference sequence.
It loads the sequence as three consecutive chuncks that cover and flank the
currently visible region (domain), allowing the user to rapidly pan the view.
Each row in the chunks has the following fields: `chrom`
(string), `start` (integer), and `sequence` (a string of bases).

### Parameters {#indexed-fasta-parameters}

SCHEMA IndexedFastaData

### Example {#indexed-fasta-example}

The visualization below shows a sequence track backed by an indexed FASTA
source. GenomeSpy fetches new sequence only when the visible region is smaller
than the source window size (default: 7000 bp). The [Indexed FASTA Six-Frame
Translation](../../../examples/genomic-data/indexed-fasta-six-frame-translation.md)
example builds on this source with reference bases and translated reading frames.

EXAMPLE examples/docs/grammar/data/lazy/indexed-fasta-sequence-track.json height=60 spechidden

!!! disclaimer ""

    The visualization uses a mirrored, indexed copy of UCSC's hg38 / GRCh38
    reference FASTA from
    [goldenPath/hg38/bigZips/latest/hg38.fa.gz](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/hg38.fa.gz).
    UCSC states that its downloadable data files and database tables are freely
    available for public and commercial use, subject to any upstream
    restrictions noted for the original assembly data.

The data source is based on [GMOD](http://gmod.org/)'s
[indexedfasta-js 5.0.7](https://github.com/GMOD/indexedfasta-js/tree/v5.0.7)
library.

## UCSC 2bit

The `"twobit"` source reads the visible reference sequence from a UCSC 2bit
file. The file contains its own index. Configure the locus scale with an
assembly whose contig names and lengths match the reference.

Like indexed FASTA, the source returns rows with `chrom`, a zero-based `start`,
and `sequence`. The sequence preserves unknown bases and lowercase soft masking.
The reader supports little-endian 2bit files.

### Parameters {#twobit-parameters}

SCHEMA TwoBitData

### Example {#twobit-example}

The track shows the same hg38 interval as the indexed FASTA example above.

EXAMPLE examples/docs/grammar/data/lazy/twobit-sequence-track.json height=60

!!! disclaimer ""

    Reference sequence from the UCSC Genome Browser's hg38 (GRCh38) assembly.
    The track reads `hg38.2bit` directly from UCSC.
    [UCSC hg38 downloads](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/)

The data source is based on [GMOD](https://gmod.org/)'s
[twobit-js 6.0.14](https://github.com/GMOD/twobit-js/tree/v6.0.14) library.
