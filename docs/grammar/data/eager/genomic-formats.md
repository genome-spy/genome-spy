# Genomic Formats

The following additional formats are supported by the eager `url` data source.
Most bioinformatic data formats are supported through [lazy](../lazy/index.md) data.

## WIG

[WIG](https://www.genome.ucsc.edu/goldenPath/help/wiggle.html) parsing supports
`fixedStep` and `variableStep` records. The parser outputs objects with the
normalized fields `chrom`, `start`, `end`, and `score`.
WIG's 1-based, fully closed coordinates are converted to GenomeSpy's 0-based,
half-open intervals.

WIG is an eager format, so the complete file is downloaded and parsed. For
large signal tracks, use the lazy [BigWig data source](../lazy/bigwig.md) instead.

```json
{
  "data": {
    "url": "scores.wig",
    "format": { "type": "wig" }
  }
}
```

The format is inferred for URLs ending in `.wig`, including compressed suffixes
such as `.wig.gz`.

## BED

[BED](https://genome.ucsc.edu/FAQ/FAQformat#format1) parsing is based on
[@gmod/bed](https://github.com/GMOD/bed-js) and supports tab-delimited
BED3-BED12 files. Output uses standard BED field names such as `chrom`,
`chromStart`, and `chromEnd`.

Behavior details:

- Leading `browser`, `track`, and `#` lines are skipped before the first data
  row.
- BED12 rows use BED12 field names (for example `thickStart`, `thickEnd`,
  `blockCount`, `blockSizes`, `blockStarts`).
- `itemRgb` contains the raw text from column 9, or `null` when the column is
  absent or contains `.`.
- `strand` is normalized to numeric codes: `"+"` -> `1`, `"-"` -> `-1`, and
  any other value -> `0`.
- `blockSizes` and `blockStarts` are parsed from comma-separated text into
  numeric arrays.
- Non-BED12 extra columns are preserved as positional fallback fields (`fieldN`).

### Example

EXAMPLE examples/docs/grammar/data/eager/bed.json height=160

### Item colors

The [`bedColor()`](../../expressions.md#bedColor) expression function converts BED
`itemRgb` values such as `123,123,123` into CSS colors. Use
`bedColor(datum.itemRgb, '#4c78a8')` in a color encoding with `scale: null` to
apply the color directly to the mark. The second argument supplies a fallback
for intervals without an item color. A value of `0` produces black.

The BED3 track below uses the blue fallback, while the BED9 and BED12 tracks
use their item colors from column 9. All three tracks share a reusable
[named template](../../import.md#repeating-with-named-templates).

EXAMPLE examples/docs/grammar/data/eager/bed-item-colors.json height=120 spechidden

For larger BED files, consider using the lazy [BigBed data
source](../lazy/bigbed.md) instead of the eager `url` source.

## BEDPE

[BEDPE](https://bedtools.readthedocs.io/en/latest/content/general-usage.html#bedpe-format)
is parsed as tab-delimited text with positional columns. It is commonly used
for paired loci, such as structural variant breakpoints and link/arc
annotations between two regions. The required leading fields are
`chrom1, start1, end1, chrom2, start2, end2`; common optional fields are
`name, score, strand1, strand2`. BEDPE files are typically headerless.

Behavior details:

- Leading `browser`, `track`, and `#` lines are skipped before the first data
  row.
- If a header row is present, it is detected when the first six columns match
  the required BEDPE prefix; headerless files use the default BEDPE column
  order or explicit names from `format.columns`.
- Sentinel normalization: `.` -> `null` for string fields (`chrom*`, `name`);
  `-1` and `""` -> `null` for coordinates; `""` -> `null` for `score`.
- `strand1` and `strand2` are normalized to numeric codes: `"+"` -> `1`,
  `"-"` -> `-1`, and any other value -> `0`.
- Extra trailing columns are preserved as positional fallback fields (`fieldN`,
  with 1-based indexing).
- Rows with fewer than six columns are rejected with a parse error.

### Example

EXAMPLE examples/docs/grammar/data/eager/bedpe.json height=160

## VCF

[VCF](https://samtools.github.io/hts-specs/VCFv4.3.pdf) parsing is based on
GMOD's [vcf-js](https://github.com/GMOD/vcf-js) library. Each VCF row produces
an object with fields such as `CHROM`, `POS`, `ID`, `REF`, `ALT`, `QUAL`,
`FILTER`, and `INFO`.

!!! warning "Breaking changes to VCF sample calls expected in GenomeSpy 2.0"

    Both eager and [indexed VCF](../lazy/vcf.md) store sample calls in
    `SAMPLES`, keyed by sample ID. In GenomeSpy 1.x, this object cannot be
    flattened directly into one row per sample. Specifications that read
    `SAMPLES` may need updating in 2.0. See
    [issue #812](https://github.com/genome-spy/genome-spy/issues/812).

VCF files can be loaded directly with the eager `url` data source:

```json
{
  "data": {
    "url": "variants.vcf.gz",
    "format": {
      "type": "vcf"
    }
  }
}
```

The format is inferred for URLs ending in `.vcf`, including compressed suffixes
such as `.vcf.gz`.

Eager loading downloads, decompresses, and parses the whole file. For large
bgzip-compressed and tabix-indexed VCF files, use the lazy
[VCF data source](../lazy/vcf.md) to retrieve only the visible genomic region.

## FASTA

The type of _FASTA_ format is `"fasta"` as shown in the example below:

```json
{
  "data": {
    "url": "16SRNA_Deino_87seq_copy.aln",
    "format": {
      "type": "fasta"
    }
  },
  ...
}
```

The FASTA loader produces records with two fields: `identifier` and `sequence`.
With the [`"flattenSequence"`](../../transform/flatten-sequence.md) transform you
can split the sequences into individual bases (one row per base) for easier
visualization.
