# Lookup

The `"lookup"` transform performs a keyed, one-to-one left outer join: it
retains every input row and adds values from a matching lookup-table row.

The table can use an eager [`data`](../data/eager/index.md) descriptor, such as
inline values, a URL, or named data. It can also use the chromosome table from
[`axisGenome`](../data/lazy/axis-and-scale.md#axis-genome).
`{ "source": "input" }` uses the current input data as the lookup table.

## Parameters

SCHEMA LookupParams

## Example

The following input data contains codon observations from a sequencing read:

| position | codon | readCount |
| -------- | ----- | --------- |
| 1        | ATG   | 42        |
| 4        | TGG   | 17        |
| 7        | TAA   | 6         |
| 10       | NNN   | 1         |

The separately ordered lookup table maps codons to amino acids:

| codon | aminoAcid |
| ----- | --------- |
| TGG   | W         |
| ATG   | M         |
| TAA   | Stop      |

This transform copies `aminoAcid` from the matching table row. The unmatched
`NNN` codon receives the default value `"?"`.

```json
{
  "type": "lookup",
  "from": {
    "values": [
      { "codon": "ATG", "aminoAcid": "M" },
      { "codon": "TGG", "aminoAcid": "W" },
      { "codon": "TAA", "aminoAcid": "Stop" }
    ]
  },
  "key": "codon",
  "default": "?"
}
```

The resulting data is:

| position | codon | readCount | aminoAcid |
| -------- | ----- | --------- | --------- |
| 1        | ATG   | 42        | M         |
| 4        | TGG   | 17        | W         |
| 7        | TAA   | 6         | Stop      |
| 10       | NNN   | 1         | ?         |

Use matching `fields` and `key` arrays for a composite key, for example
`fields: ["sample", "codon"]` and `key: ["sample", "codon"]`.

Omit `fields` when the key fields have the same names in both data sets. Without
`values`, lookup takes the non-key field names from the first row of the lookup
table. This requires top-level key fields. With a separate lookup table, copied
fields must have distinct names from the primary fields. Use `values` and `as`
to select and rename them.

For an example that maps nucleotide complements and codons, see
[Indexed FASTA Six-Frame Translation](../../examples/genomic-data/indexed-fasta-six-frame-translation.md).

## Lookup from the input

Use `{ "source": "input" }` to match rows against other rows in the input data.
For example, these rows refer to each other through `relatedId`:

| id  | relatedId | label |
| --- | --------- | ----- |
| A   | B         | Alpha |
| B   | A         | Beta  |
| C   | X         | Gamma |

```json
{
  "type": "lookup",
  "from": { "source": "input" },
  "fields": "relatedId",
  "key": "id",
  "values": ["label"],
  "as": ["relatedLabel"]
}
```

The result is:

| id  | relatedId | label | relatedLabel |
| --- | --------- | ----- | ------------ |
| A   | B         | Alpha | Beta         |
| B   | A         | Beta  | Alpha        |
| C   | X         | Gamma | null         |

Lookup indexes all loaded rows in a facet before returning them in input order.
A row can match a later row, even in another file. Unfaceted data forms one
table. Duplicate keys within a facet cause an error.

With lazy or incrementally loaded genomic data, a self-input lookup can only
match rows loaded together. For example, a structural-variant mate outside the
loaded genomic window is unavailable and receives `default`.

With self-input lookup, omitting `values` replaces the non-key fields inferred
from the first row in the facet. To keep the original fields, specify `values`
and give the copied fields new names with `as`. If files have different columns,
select fields they share.

### Match breakends within each sample

Independent VCF files can reuse variant IDs. A missing mate could also match an
unrelated record in another sample. Include the sample in both `key` and
`fields` to keep matches within each sample.

This example uses a URL template to add the sample name to each row. Each VCF
contains breakends whose `INFO.MATE_ID` refers to the other breakend's ID.

```json
{
  "data": {
    "url": {
      "template": "{sample}.vcf",
      "values": ["first", "second"],
      "field": "sample"
    },
    "format": { "type": "vcf" }
  },
  "transform": [
    {
      "type": "lookup",
      "from": { "source": "input" },
      "key": ["sample", "ID[0]"],
      "fields": ["sample", "INFO.MATE_ID[0]"],
      "values": ["CHROM", "POS"],
      "as": ["mateChrom", "matePos"]
    }
  ]
}
```

If several call sets for the same sample reuse IDs, include a call-set
identifier as well.

## Color points by chromosome

This Manhattan plot shows 5,000 synthetic associations across the first six
chromosomes of hg38. The lookup matches each point's `chrom` to the chromosome
table's `name` and copies `odd` for alternating colors in assembly order.

`axisGenome` reads the assembly of the `x` locus scale and supplies the full
chromosome table at every zoom level. Lookup keys match exactly, so use the
assembly's chromosome names, such as `chr1` for hg38.

EXAMPLE examples/docs/grammar/transform/lookup/gwas-manhattan.json height=245
