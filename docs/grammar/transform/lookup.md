# Lookup

The `"lookup"` transform performs a keyed, one-to-one left outer join: it
retains every input row and adds values from a matching lookup-table row.

The table can use an eager [`data`](../data/eager.md) descriptor, such as inline
values, a URL, or named data. It can also use the chromosome table from
[`axisGenome`](../data/lazy.md#axis-genome). `{ "source": "input" }` uses the
current input data as the lookup table.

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

When the key fields have the same names in both data sets, omit `fields`. When
`values` is omitted, lookup copies every non-key field from the table. Use
explicit `values` and `as` to select or rename copied fields. Copied fields must
not have the same names as primary-data fields. Implicit values require
top-level lookup key fields.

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

Self-input lookup reads every row in the batch before emitting results in the
original input order. This allows a row to match another row that appears later
in the batch.

The transform indexes each facet independently, including rows from all files
in that facet. For unfaceted data, it indexes each file batch separately. Keys
in different batches neither match nor conflict.

With lazy or incrementally loaded genomic data, a self-input lookup can only
match rows loaded together. For example, a structural-variant mate outside the
loaded genomic window is unavailable and receives `default`.

When `values` is omitted for a self-input lookup, all non-key fields from the
matching row replace the corresponding fields in the cloned input row. Use
explicit `values` and `as` to retain the original fields and add renamed mate
fields.

## Color points by chromosome

This Manhattan plot shows 5,000 synthetic associations across the first six
chromosomes of hg38. The lookup matches each point's `chrom` to the chromosome
table's `name` and copies `odd` for alternating colors in assembly order.

`axisGenome` reads the assembly of the `x` locus scale and supplies the full
chromosome table at every zoom level. Lookup keys match exactly, so use the
assembly's chromosome names, such as `chr1` for hg38.

EXAMPLE examples/docs/grammar/transform/lookup/gwas-manhattan.json height=245

[Download the Manhattan plot JSON](../../example-specs/docs/grammar/transform/lookup/gwas-manhattan.json).
