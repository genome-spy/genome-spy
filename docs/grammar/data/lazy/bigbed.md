# BigBed

The `"bigbed"` source enables the retrieval of segmented data, such as annotated
genomic regions stored in BigBed files. The fields and their types are determined
by the file's embedded AutoSQL schema, or by the standard BED schema when the
file does not include one.

## Parameters

SCHEMA BigBedData

## Example

The visualization below displays the "ENCODE Candidate Cis-Regulatory Elements (cCREs) combined from all cell types" dataset for the hg38 genome.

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

The data source is based on [GMOD](http://gmod.org/)'s
[bbi-js 9.2.1](https://github.com/GMOD/bbi-js/tree/v9.2.1) and
[bed-js 2.2.6](https://github.com/GMOD/bed-js/tree/v2.2.6) libraries.
