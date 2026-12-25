# Fold an ordered list of columns

[Issue #946](https://github.com/genome-spy/genome-spy/issues/946) proposes
gathering known columns without a regular expression. Follow
[Vega's fold design](https://vega.github.io/vega/docs/transforms/fold/) for row
order, defaults and retention. Use GenomeSpy's columnar primitives.

```json
{
  "type": "fold",
  "fields": ["forward", "reverse"],
  "as": ["strand", "aminoAcid"]
}
```

For each triplet, emit the forward row followed by the reverse row, even if the
source lists reverse first. Both rows keep the coordinates, codon and both
original strand values. A later formula can compare the selected amino acid with
either original value.

## Proposed contract

- Require a nonempty ordered list of distinct literal top-level column names.
  Dots, brackets and regex characters have no special meaning. Vega supports
  field paths. Literal names here keep the label identical to the column.
- Default `as` to `["key", "value"]`. Require exactly two distinct output names.
  Require nonempty strings, reject the reserved `__uniqueId` and avoid
  `__proto__` assignment through the shared helper by rejecting that output
  name. Write over existing columns after reading the original inputs, even when
  an output is itself a folded field.
- Emit one row per requested name for each input row, in input order within each
  facet. Keep nulls and emit undefined for absent cells or columns. Empty input
  yields no rows. This preserves cardinality across sparse blocks.
- Preserve all other input fields logically, subject to normal public record
  rules. A complete row consumer can still incur the full expansion cost. Do not
  add a copy list or change the retention semantics of `regexFold`.

## One implementation milestone

Deliver the grammar, operator, execution paths and user documentation together.
Tentative commit — `feat(core): add a fold transform for explicit columns`.
Paths below are relative to `packages/core/src/` unless indicated.

1. Add `FoldParams` to the transform union in `spec/transform.d.ts`. Check the
   generated schema and validate malformed lists and aliases at binding.
   Register the factory in `data/columnar/index.js` and
   `data/columnarOperators.js`. Accept the same spec in
   `data/worker/placement.js` and reconstruct it in
   `data/worker/tableRunner.js`.
2. In `data/columnar/transforms/fold.js`, follow `flattenSequence.js`. Bind
   `bindCellReader(getColumn(block, name))` once per field per block. Use
   `expandBlock` to emit each name and value and gather inherited columns.
   Declare `generatedFields` directly on the operator so a downstream `project`
   prunes the expansion under the default policy, as with `flatten`. Use
   `collectorProjection` for upstream pruning in encoded mode, with
   `expansionFields(generatedFields, [])` and `preserveFields: new Set(fields)`.
   These reads are optional. Preserve available inputs even when overwritten,
   without treating sparse cells as missing required fields that force upstream
   expansions to stay wide. Both generated columns are still produced. Do not
   promise narrower source decoding. Keep optional reads off the top-level
   `inputFields` path since interval sources consult that path without
   `preserveFields`. Follow `bin.js` for `outputFields` and `fieldOrigin`. The
   two aliases are outputs and every other field is inherited, so the binding
   can check `encoding.retain` even with no rows.
3. Keep the existing graph, worker protocol and renderers unchanged. Reusing the
   expansion helper keeps removal local to the operator, registrations and
   public grammar. Leave the bounded `ViewHandle.data.transform()` subset
   unchanged. Sharing the specialized `regexFold` loop would couple this feature
   to schema discovery, multi-measure grouping and dictionary coding. Revisit
   only with evidence of a bottleneck.
4. Add a runnable example in `docs/grammar/transform/fold.md`, link from
   `regex-fold.md`, register in `zensical.toml` and add a Core minor changeset.
   Explain when to use fold, regexFold or flatten. No migration is required.

### When pruning applies

The default `named` policy keeps ordinary fields such as forward and reverse.
Selecting only strand and aminoAcid in mark encodings is insufficient to prune
them. An explicit downstream `project` can narrow demand even under this
default. Test `fold → project` without enabling any experimental flags. With
`experimentalEncodedPublicFields`, unit collectors can request just the
necessary roots unless another consumer needs more. See
`data/columnarViewBinding.js` and `data/worker/region.js`. Keep the same logical
schema under both policies.

## Acceptance and integration checks

- Exercise a real spec through the headless binding and collector. Use two
  triplets with reordered columns, verify row order and aliases, and consume an
  original folded field in a downstream formula. Check default names, literal
  punctuation, null and absent cells, and overlapping input and output names
  with focused cases. Reject invalid declarations even on empty input. On an
  empty input with a known schema, verify that `encoding.retain` accepts the
  aliases and reports a misspelled inherited field.
- Extend `data/expansionProjection.test.js`. Verify ordinary columns survive
  under default demand. With encoded demand or downstream project, check
  expanded blocks omit unused inherited fields while folded values survive. Add
  a sibling requesting an original field and verify the result widens. Include
  an upstream expansion in encoded mode with sparse folded input and an
  unrelated wide column to check optional reads. Exercise worker placement and
  execution with a filtered selection and compare rows with the main thread.
- Run focused Vitest suites with the agent reporter, Core type checking, schema
  and documentation checks, lint and changeset validation. No renderer changes
  are expected because both backends consume the same collector.

## Six-frame documentation example

The
[indexed FASTA example](../../examples/docs/examples/genomic-data/indexed-fasta-six-frame-translation.json)
now folds the two codons before the genetic code lookup. Both strands share one
arrow layer and one text layer. An explicit project limits the expanded block to
chrom, pos, end, strand and codon under both public field policies. The separate
[track prototype](https://github.com/genome-spy/genome-spy/blob/9f7dbafdd911ae7a539d193c79d8092abd33c7f2/packages/tracks/src/sequence.js#L86-L174)
remains unchanged.

A local headless comparison replaced FASTA loading with the same synthetic
sequence windows shifted by 47 bases per update. It alternated the original
template and folded versions, discarding six warmups before timing 26 updates
per size. Coordinates, lanes, codons, amino acids, color categories, arrow
directions and text matched at the end of each run. The permanent example test
also checks a window crossing a chromosome boundary.

| Bases  | Typical update, templates | Typical update, fold |
| ------ | ------------------------: | -------------------: |
| 1,000  |                   0.75 ms |              0.89 ms |
| 7,000  |                   3.68 ms |              5.05 ms |
| 21,000 |                  11.01 ms |             15.41 ms |

At 7,000 bases the default policy retained about 217,000 column entries across
distinct column objects in the graph for the template version and 287,000 for
fold. These counts describe logical storage, not heap bytes. Encoded mode gave
similar timings and about 280,000 entries for fold. The example accepts the
extra dataflow cost to show how one strand field drives both marks. The
comparison excludes network access and browser rendering, so it leaves
end-to-end panning performance open.
