# Fold

The `"fold"` transform turns a list of columns into key-value pairs. For each
input row, it emits one row per column in the order you specify. Each row keeps
the original fields, including the columns you folded.

When a pattern determines which columns to gather, see
[`regexFold`](regex-fold.md). For arrays within a column, see
[`flatten`](flatten.md).

## Parameters

SCHEMA FoldParams

## Example

Each input row gives the amino acids for a codon on the two strands.

| codon | forward | reverse |
| ----- | ------- | ------- |
| ATG   | M       | H       |
| AAA   | K       | F       |
| GCT   | A       | S       |

The following transform puts the column name in `strand` and its value in
`aminoAcid`.

```json
{
  "type": "fold",
  "fields": ["forward", "reverse"],
  "as": ["strand", "aminoAcid"]
}
```

Each codon now has two rows, with the forward strand first.

| codon | forward | reverse | strand  | aminoAcid |
| ----- | ------- | ------- | ------- | --------- |
| ATG   | M       | H       | forward | M         |
| ATG   | M       | H       | reverse | H         |
| AAA   | K       | F       | forward | K         |
| AAA   | K       | F       | reverse | F         |
| GCT   | A       | S       | forward | A         |
| GCT   | A       | S       | reverse | S         |

A single text mark can now display both strands.

EXAMPLE examples/docs/grammar/transform/fold/strands.json height=160

For wide tables, a [project](project.md) transform immediately after `fold` can
avoid copying unused columns into the expanded rows. For example, the following
step keeps just the three fields used by the text mark.

```json
{ "type": "project", "fields": ["codon", "strand", "aminoAcid"] }
```

The
[six-frame translation example](../../examples/genomic-data/indexed-fasta-six-frame-translation.md)
folds the two strands before looking up the amino acids.
