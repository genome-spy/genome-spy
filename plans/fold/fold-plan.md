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

## Final status

The implementation milestone and acceptance checks are complete. The plan and
implementation received independent reviews. The headless tests exercise the
collector, worker execution, filtered rows, projection and sparse inputs. Core
type checking, schema and documentation builds, lint and release checks passed.
The existing Core minor changeset covers the new transform.

The six-frame example and the storage improvements below are included. Browser
panning and network performance were outside the data update measurements. No
implementation tasks remain.

## Contract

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
Feature commit — `feat(core): add a fold transform for explicit columns`. Paths
below are relative to `packages/core/src/` unless indicated.

1. Add `FoldParams` to the transform union in `spec/transform.d.ts`. Check the
   generated schema and validate malformed lists and aliases at binding.
   Register the factory in `data/columnar/index.js` and
   `data/columnarOperators.js`. Accept the same spec in
   `data/worker/placement.js` and reconstruct it in
   `data/worker/tableRunner.js`.
2. In `data/columnar/transforms/fold.js`, bind
   `bindCellReader(getColumn(block, name))` once per field per block. Write
   keys, values and parent indices directly in field order. Gather inherited
   columns with `gatherFields` and `completeProjection`. Declare
   `generatedFields` directly on the operator so a downstream `project` prunes
   the expansion under the default policy, as with `flatten`. Use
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
   projection and gather helpers keeps removal local to the operator,
   registrations and public grammar. Leave the bounded
   `ViewHandle.data.transform()` subset unchanged. Share dictionary allocation
   with `regexFold`. Keep separate loops for a single typed output and a
   variable number of measures.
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
| 1,000  |                   0.64 ms |              0.63 ms |
| 7,000  |                   3.15 ms |              3.55 ms |
| 21,000 |                   9.35 ms |             10.11 ms |

At 7,000 bases the default policy retained about 217,000 column entries across
distinct column objects in the graph for the template version and 287,000 for
fold. These counts describe logical storage, not heap bytes. Encoded mode gave
similar timings and about 280,000 entries for fold. The example accepts the
extra dataflow cost to show how one strand field drives both marks. The
comparison excludes network access and browser rendering, so it leaves
end-to-end panning performance open.

## Expansion performance follow-up

When gathering ordinary arrays, the existing presence check now records whether
every destination slot was written. This avoids scanning the same columns again
in project and downstream readers. A hole still prevents certification, while an
explicit undefined is present. Fold also sizes its output arrays and parent
indices from the selected input count and number of fields. Variable-length
expansions keep growing their arrays in a single pass.

For the 100,000-base profile, the headless engine received successive windows of
seeded synthetic DNA as named data on the main thread (Node 26.8.1, arm64). Each
run alternated the folded spec and the template spec. Total times are medians
over 24 updates per spec after eight warmups. Operator times are medians from a
separate 30-update pass with timers around operator calls.

| Implementation     | Folded example | Fold operator | Project operator | Template example |
| ------------------ | -------------: | ------------: | ---------------: | ---------------: |
| Before (b8f82e1bc) |       70.48 ms |      11.93 ms |          8.83 ms |         55.15 ms |
| Preserve density   |       56.06 ms |       8.96 ms |         0.006 ms |         48.71 ms |
| Also preallocate   |       51.90 ms |       6.09 ms |         0.005 ms |         48.23 ms |

Density tracking also benefits the reference sequence and the template version.
Across the three runs the final 199,996 folded rows had identical checksums over
chromosome, coordinates, strand, lane, codon, amino acid and color category. The
regression test covers repeated selections, holes and explicit undefined values.
The Core data suite covers the other expansions and worker execution. These
local measurements exclude rendering and I/O.

## Fold storage

The value column reuses the native allocator from `combineColumns` when all
inputs have the same typed constructor and cover the block. The loop knows the
source index, so it avoids materializing a separate slot array. Short, missing
or mixed inputs use an ordinary value array. Fold and regexFold now share the
decision to encode keys for at least 128 output rows with at least eight uses
per key. The ordered field list supplies a single dictionary across blocks.

Changing just the parent buffer in the shared emitter slowed the numeric fold
from 17.1 to 26.7 ms. The fixed-size loop now lives in fold, where it writes the
parent index and both outputs together. Other expansions keep their
variable-size emitter. The dedicated loop with Uint32 parents took 10.0 ms. This
measures the loop and storage change together.

Each row below includes the preceding changes. The numeric case folds 25,000
rows of 32 Float32 columns into 800,000 rows, retaining a Uint32 row ID, then
sums the values by key. Each measurement is the median of 30 runs after eight
warmups. The combined time is measured directly. The translation case uses the
100,000-base protocol above, with the original template as a control.

| Stage                         | Numeric fold | Grouped sum | Combined | Translation fold | Translation update |
| ----------------------------- | -----------: | ----------: | -------: | ---------------: | -----------------: |
| Baseline (aee17992e)          |     17.07 ms |    23.30 ms | 39.59 ms |          6.02 ms |           52.50 ms |
| Fixed loop and Uint32 parents |     10.03 ms |    23.31 ms | 32.60 ms |          4.63 ms |           52.48 ms |
| Typed values                  |      5.65 ms |    19.35 ms | 24.74 ms |          4.50 ms |           52.92 ms |
| Dictionary keys               |      5.27 ms |    12.44 ms | 17.73 ms |          4.34 ms |           50.65 ms |

All numeric rows and grouped sums matched the inputs. The translation checksum
matched across stages. The template control ranged from 47.4 to 49.3 ms, so the
change in full translation time is comparable to run-to-run variation. The
numeric result used Float32 values and Uint8 key codes. A worker check also
verified all 10,000 rows after folding and projecting two columns.

## Consolidation

Both folds allocate repeated keys through the same helper. Fold and expandBlock
can add outputs directly to its freshly gathered columns. Fold preserves holes
in inherited fields. RegexFold shares the fixed file shape gatherer with other
expansions, filling gaps with explicit undefined values. It now allocates a
temporary Uint32 parent index per output row only when it inherits fields. This
replaces separate copying paths for scalar and nested data.

Compared with 715f2f40d, regexFold took 8.82 ms versus 15.88 ms for one measure
and 12.77 ms versus 24.30 ms for two. Each case used 25,000 rows, 32 samples,
Float32 measures and two inherited columns (a Uint32 ID and a string label).
These are medians of 28 runs after eight warmups. All 800,000 rows matched.

The numeric fold and sum took 17.63 ms versus 18.86 ms. The translation update
took 49.38 ms versus 50.39 ms with an identical checksum. The template control
also fell from 49.24 ms to 47.81 ms, so the translation difference is within
run-to-run variation.
