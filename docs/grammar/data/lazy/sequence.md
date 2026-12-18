# Indexed FASTA and 2bit

Both readers fetch reference bases for the visible locus. Match the file's
contig names and lengths to the [assembly](../../genomic-coordinates.md).
For one record per complete sequence, see [eager FASTA](../eager/genomic-formats.md#fasta).

Each row is a chunk with a chromosome name (`chrom`), a zero-based start
position (`start`) and a string of bases (`sequence`). The readers request
sequence when the visible span is at most `windowSize`. Start with a narrow
locus domain to show bases immediately.

## Indexed FASTA

The `"indexedFasta"` source reads a FASTA file and a separate index. For
`reference.fa`, GenomeSpy looks for `reference.fa.fai`. Supply `indexUrl` if
the index is elsewhere.

```json
{ "data": { "lazy": { "type": "indexedFasta", "url": "reference.fa" } } }
```

### Parameters {#indexed-fasta-parameters}

SCHEMA IndexedFastaData

### Example {#indexed-fasta-example}

The [`flattenSequence`](../../transform/flatten-sequence.md) transform gives
each base an offset within its chunk. Add `start` to get the position on the
chromosome. Pan along the track to load adjacent bases. The
[Indexed FASTA Six-Frame Translation](../../../examples/genomic-data/indexed-fasta-six-frame-translation.md)
example also displays translated reading frames.

EXAMPLE examples/docs/grammar/data/lazy/indexed-fasta-sequence-track.json height=60 spechidden

!!! disclaimer ""

    The visualization uses a mirrored, indexed copy of UCSC's hg38 / GRCh38
    reference FASTA from
    [goldenPath/hg38/bigZips/latest/hg38.fa.gz](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/hg38.fa.gz).
    UCSC states that its downloadable data files and database tables are freely
    available for public and commercial use, subject to any upstream
    restrictions noted for the original assembly data.

## UCSC 2bit

The `"twobit"` source reads a UCSC 2bit file with an embedded index. The
server must support HTTP byte-range requests. The reader accepts little-endian
files and preserves unknown bases and lowercase soft masking.

```json
{ "data": { "lazy": { "type": "twobit", "url": "reference.2bit" } } }
```

### Parameters {#twobit-parameters}

SCHEMA TwoBitData

### Example {#twobit-example}

The track shows the same hg38 interval as the indexed FASTA example above.

EXAMPLE examples/docs/grammar/data/lazy/twobit-sequence-track.json height=60

!!! disclaimer ""

    Reference sequence from the UCSC Genome Browser's hg38 (GRCh38) assembly.
    The track reads `hg38.2bit` directly from UCSC.
    [UCSC hg38 downloads](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/)
