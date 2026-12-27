# URL Templates and Multiple Files

Choose how the view finds its files. See how the
[dataflow combines their rows](../dataflow.md#multiple-files).

| When to use it | What to put in `url` |
| --- | --- |
| The file list is fixed | An [array of URLs](eager/loading-and-parsing.md#loading-multiple-files) |
| The list lives in a separate file | An eager [`urlsFromFile` manifest](eager/loading-and-parsing.md#loading-multiple-files) |
| A sample ID or partition determines the path | A [URL template](#url-templates) |

Eager URL sources, [BigWig](lazy/bigwig.md), [BigBed](lazy/bigbed.md) and
Tabix readers ([TSV](lazy/tabix-tsv.md), [VCF](lazy/vcf.md) and
[GFF3](lazy/gff3.md)) can load several files from an array or a template.
[BAM](lazy/read-alignments.md), [indexed FASTA and 2bit](lazy/sequence.md)
and [FigWig](lazy/figwig.md) accept a template that resolves to a single file.

## URL Templates

Set `field` to the name inside the braces in `template`. GenomeSpy
substitutes each entry in `values` into the path. This fragment belongs
inside a BigWig source.

```json title="Example: Per-sample URL template"
{
  "url": {
    "template": "signals/{sample}.bw",
    "values": ["S1", "S2"],
    "field": "sample"
  }
}
```

This resolves to two files, `signals/S1.bw` and `signals/S2.bw`. Rows loaded
from the first file receive `"sample": "S1"`, and rows loaded from the second
file receive `"sample": "S2"`.

Eager sources, BigWig, BigBed, FigWig and Tabix readers add the template
field to each row by default. You can group or facet the rows by this field.
If the field already exists, its value must match the template value. Set
`"attach": false` when the rows already carry the identifiers you need.

BAM, indexed FASTA and 2bit use the template value only to select a file.
Their rows have no extra field to encode.

SCHEMA UrlTemplate

## Reactive Values

The `values` property accepts an array of strings, numbers or booleans, or
an [expression](../expressions.md) that returns such an array. When the
parameter changes, GenomeSpy resolves the file list again. In this example,
setting `samplesToLoad` to `["S2"]` leaves only the second sample's signal.

```json title="Example: URL template driven by a parameter"
{
  "params": [
    {
      "name": "samplesToLoad",
      "value": ["S1", "S2"]
    }
  ],
  "data": {
    "lazy": {
      "type": "bigwig",
      "url": {
        "template": "signals/{sample}.bw",
        "values": { "expr": "samplesToLoad" },
        "field": "sample"
      }
    }
  }
}
```

!!! info "GenomeSpy App SampleView"

    GenomeSpy App's SampleView is a common use case for reactive URL templates,
    because the currently visible samples can determine which files are loaded. See
    [Visible sample parameters](../../sample-collections/sample-view-parameters.md#visible-samples)
    for App-specific parameters such as `visibleSamples` and
    `visibleSampleMetadata`.

For hundreds of tracks, consider a single [FigWig](lazy/figwig.md) file
to avoid opening an individual BigWig for every sample.

## Eager Files

Eager URL templates work well when each file can be parsed into compatible rows.
This is useful for sample-specific or patient-specific tabular files.

```json title="Example: Eager per-sample TSV files"
{
  "data": {
    "url": {
      "template": "segments/{sample}.tsv",
      "values": ["S1", "S2"],
      "field": "sample"
    },
    "format": { "type": "tsv" }
  }
}
```

Each loaded row receives the `sample` field from the template value unless the
row already contains the same value.

## Lazy BigWig Files

A [BigWig](lazy/bigwig.md) template requests the current genomic interval
from each selected file. In the [reactive example](#reactive-values), encode
`sample` to distinguish rows with the same genomic coordinates.

### App Example

The App loads one H3K27ac BigWig per visible sample in a 10 Mb region of
the mm10 genome. Right-click a sample label and choose **Filter** followed by
**Retain** to keep one track. The template uses `visibleSamples` to select
files and attaches `sampleId` to each row so the signal stays with its label.

See the [full mouse fetal-development example](https://genomespy.app/examples/encode-mouse-fetal-development-mm10/)
for 24 samples or the [genomic facet example](../facet.md#genomic-tracks)
for the same five tracks using only Core.

EXAMPLE examples/app/multi-url-bigwig.json runtime=app height=260 spechidden

!!! disclaimer ""

    These regional BigWigs retain H3K27ac values from [five released ENCODE
    files](https://www.encodeproject.org/search/?type=File&accession=ENCFF549YDI&accession=ENCFF539MQF&accession=ENCFF587ZRD&accession=ENCFF724HYE&accession=ENCFF896KSI)
    produced by the Bing Ren laboratory for [Gorkin et al.
    (2020)](https://doi.org/10.1038/s41586-020-2093-3). The
    [regional extracts](https://data.genomespy.app/datasets/encode-mouse-fetal-development-mm10/v4/README.md)
    retain four mm10 windows, including the displayed 10 Mb region.

## Indexed Files

For a separate index, put `indexUrl` alongside `url`. Its template reuses
the data template's `field` and `values`. Here each sample has a compressed
TSV file in `intervals/` and a Tabix index in `indexes/`.

```json title="Example: Tabix files with index URL template"
{
  "data": {
    "lazy": {
      "type": "tabix",
      "url": {
        "template": "intervals/{sample}.tsv.gz",
        "values": ["S1", "S2"],
        "field": "sample"
      },
      "indexUrl": {
        "template": "indexes/{sample}.tsv.gz.tbi"
      }
    }
  }
}
```

For `S1`, the reader pairs `intervals/S1.tsv.gz` with
`indexes/S1.tsv.gz.tbi`. Omit `indexUrl` when the index lives alongside the
data file with the default suffix. Tabix appends `.tbi`, BAM appends `.bai`
and indexed FASTA appends `.fai`.

## Limits and missing files {#current-limitations}

GenomeSpy loads each distinct URL once. For indexed inputs, the data URL
and index URL together identify a file pair. If the number of distinct
inputs exceeds `maxValues`, the source loads **no rows**. For an interactive
selection, this lets you prompt the user to narrow the selection before
starting a large download.

By default, a failed load stops the request. With `"onLoadError": "skip"`,
GenomeSpy logs a warning and continues with the remaining files in two cases.

- An eager source cannot download a file. Parsing errors can still fail the
  request.
- A lazy source cannot open a file, for example because its index is missing.
  Once the file is open, a failed range request can still fail the entire
  window.

Skipped files contribute no rows. GenomeSpy publishes the results together
when the current request completes.
