# Genomic Formats

These [URL sources](index.md#url-data) read the entire file. When encoding
genomic positions, check the field names and
[coordinate convention](../../genomic-coordinates.md#coordinate-counting)
of the returned records.

## WIG

A [WIG](https://www.genome.ucsc.edu/goldenPath/help/wiggle.html) file
describes a genomic signal using `fixedStep` or `variableStep` records.
GenomeSpy recognizes `.wig` and `.wig.gz` URLs.

```json
{ "data": { "url": "scores.wig", "format": { "type": "wig" } } }
```

Each row has `chrom`, `start`, `end` and `score`. GenomeSpy converts WIG's
one-based, closed coordinates to zero-based, half-open intervals. For example,
a span of five bases starting at position 1 produces `start: 0` and `end: 5`.

For zoom-dependent resolution, use a [BigWig file](../lazy/bigwig.md).

## BED

Each tab-delimited [BED](https://genome.ucsc.edu/FAQ/FAQformat#format1)
record describes one interval. GenomeSpy accepts BED3 through BED12.

```json
{ "data": { "url": "regions.bed", "format": { "type": "bed" } } }
```

Bind `chrom` and `chromStart` to `x` and `chrom` and `chromEnd` to `x2`.
The interval includes the start and excludes the end. Both positions are
zero-based. Additional columns can supply `name`, `score` and `strand`.

- Leading `browser`, `track`, and `#` lines are skipped before the first data
  row.
- An empty field or `.` gives `null` for `name` and `NaN` for `score`.
  Use [`isValid(datum.score)`](../../expressions.md) to keep only intervals
  with a score. BED3 records have neither field.
- BED12 rows use BED12 field names (for example `thickStart`, `thickEnd`,
  `blockCount`, `blockSizes`, `blockStarts`).
- `itemRgb` contains the raw text from column 9, or `null` when the column is
  absent, empty, or contains `.`.
- `strand` is normalized to numeric codes: `"+"` -> `1`, `"-"` -> `-1`, and
  any other value -> `0`.
- `blockSizes` and `blockStarts` are parsed from comma-separated text into
  numeric arrays.
- Non-BED12 extra columns are preserved as positional fallback fields (`fieldN`).

### BED example

Here `name` places each interval on a row and `strand` determines its color.

EXAMPLE examples/docs/grammar/data/eager/bed.json height=160

### Item colors

The [`bedColor()`](../../expressions.md#bedColor) expression function converts BED
`itemRgb` values such as `123,123,123` into CSS colors. Use
`bedColor(datum.itemRgb, '#4c78a8')` in a color encoding with `scale: null` to
apply the color directly to the mark. The second argument supplies a fallback
for intervals without an item color. A value of `0` produces black.
For a fixed set of colors, [name the colors](../lazy/bigbed.md#naming-item-colors)
with a categorical identity scale and substitute `itemRgb` for `reserved`.

The BED3 track below uses the blue fallback, while the BED9 and BED12 tracks
use their item colors from column 9. All three tracks share a reusable
[named template](../../import.md#repeating-with-named-templates).

EXAMPLE examples/docs/grammar/data/eager/bed-item-colors.json height=120 spechidden

For regional queries on a large set of intervals, convert the file to
[BigBed](../lazy/bigbed.md).

## BEDPE

A [BEDPE](https://bedtools.readthedocs.io/en/latest/content/general-usage.html#bedpe-format)
record pairs two genomic intervals, for example the breakpoints of a
structural variant.

```json
{ "data": { "url": "events.bedpe", "format": { "type": "bedpe" } } }
```

The first six tab-separated fields are `chrom1`, `start1`, `end1`, `chrom2`,
`start2` and `end2`. Each pair of coordinates describes a zero-based,
half-open interval. Optional fields include `name`, `score`, `strand1` and
`strand2`.

- Leading `browser`, `track`, and `#` lines are skipped before the first data
  row.
- If a header row is present, it is detected when the first six columns match
  the required BEDPE prefix. Headerless files use the default BEDPE column
  order or explicit names from `format.columns`.
- GenomeSpy returns `null` for `.` in chromosome names or `name`, for `-1` or
  empty coordinates, and for an empty `score`.
- `strand1` and `strand2` are normalized to numeric codes: `"+"` -> `1`,
  `"-"` -> `-1`, and any other value -> `0`.
- Extra trailing columns are preserved as positional fallback fields (`fieldN`,
  with 1-based indexing).
- Rows with fewer than six columns are rejected with a parse error.

### BEDPE example

Each link connects `start1` on `chrom1` to `start2` on `chrom2`. Its height
encodes `score`.

EXAMPLE examples/docs/grammar/data/eager/bedpe.json height=160

## VCF

Read an entire [VCF](https://samtools.github.io/hts-specs/VCFv4.3.pdf)
when you need all variants, for example to draw links across chromosomes.
No index is required. For regional queries on large files, see
[indexed VCF](../lazy/vcf.md).

!!! warning "Breaking changes to VCF sample calls expected in GenomeSpy 2.0"

    Both eager and [indexed VCF](../lazy/vcf.md) store sample calls in
    `SAMPLES`, keyed by sample ID. In GenomeSpy 1.x, this object cannot be
    flattened directly into one row per sample. Specifications that read
    `SAMPLES` may need updating in 2.0. See
    [issue #812](https://github.com/genome-spy/genome-spy/issues/812).

```json
{ "data": { "url": "variants.vcf.gz", "format": { "type": "vcf" } } }
```

GenomeSpy recognizes `.vcf` and `.vcf.gz` URLs. Each row represents one
variant record with the [same fields as indexed VCF](../lazy/vcf.md#returned-fields).
Use `CHROM` and the one-based `POS` with `"offset": 1` to position a point.

The [HCC1954 example](../../../examples/genomic-data/hcc1954-sv-cnv.md)
reads the structural variant type from `INFO.SVTYPE[0]` and a named sample's
genotype from `SAMPLES.wakhan_haplotagged.GT[0]`.

## FASTA

To read complete sequences, set `format.type` to `"fasta"`. This also works
for a FASTA alignment with a different filename extension.

```json
{ "data": { "url": "sequences.aln", "format": { "type": "fasta" } } }
```

Each header starts a new record. The first word after `>` becomes
`identifier`. GenomeSpy joins the sequence lines and removes whitespace to
produce `sequence`. The [`flattenSequence`](../../transform/flatten-sequence.md)
transform expands a sequence into one row per base.

To retrieve reference bases near the visible locus, see
[indexed FASTA and 2bit](../lazy/sequence.md).
