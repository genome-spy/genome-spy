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

Each codon has two amino acid values, one for each strand. Folding the two
columns lets a single text mark display both strands. For `ATG`, the first row
pairs `forward` with `M` and the second pairs `reverse` with `H`.

EXAMPLE examples/docs/grammar/transform/fold/strands.json height=160

For wide tables, a [project](project.md) transform immediately after `fold` can
avoid copying unused columns into the expanded rows. For example, the following
step keeps just the three fields used by the text mark.

```json
{ "type": "project", "fields": ["codon", "strand", "aminoAcid"] }
```
