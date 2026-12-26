# Simplify BigBed parsing and speed up numeric windows

Implemented in `87aa8a4a1` against `13876e5df`. See the
[final benchmarks and profiles](journal.md#implementation-results). The two
steps landed together. The private FUSE spec now selects the integer-declared
file.

The signed scanner serves both numeric declarations. A shared dense writer
handles matching layouts. For incompatible windows, scalar inputs fill sparse
arrays directly because the ordinary row loop regressed. Only complex schemas
and field collisions need individual rows. There is no generated parser left.
The 1.x strand decision below stands. The independent implementation review
found no blocking issue and prompted an additional scalar mismatch test. The
remaining sections record the reviewed plan.

## Goals

- Make the integer-declared 61-sample matrix the primary performance case. Aim
  for an advantage over the float declaration on identical records. Improve
  actual floats, text and mixed records where possible. Do not slow a float path
  to create a difference.
- Remove unnecessary parser selection and generated code. Prefer ordinary loops
  with one independently removable numeric specialization. Keep exact numeric
  values, including negative zero and NaN.
- Preserve the observable 1.x contracts. Decide strand compatibility separately
  from storage. No schema overrides, new spec settings, data conversion,
  renderer changes, or graph-wide optimization.

## Architecture and evidence

[BigBedSource](../../packages/core/src/data/sources/lazy/bigBedSource.js) plans
regions and publishes the accepted window. The
[window reader](../../packages/core/src/data/sources/lazy/bigBedWindow.js) owns
handles, schema interpretation and block construction in either execution mode.
[DataSource.publishBlock](../../packages/core/src/data/sources/dataSource.js)
already materializes rows for a row-only receiver. Today one file with a scalar
schema writes columns but still compiles the row parser. Multiple files and
descriptor collisions use rows even with a scalar schema. Array schemas and
absent AutoSQL need
[the BED adapter](../../packages/core/src/data/formats/bedFields.js). The
installed BBI reader gives BigBed numeric coordinates and tab-delimited text.
Its typed BigWig API does not provide that text.

[BigWig](../../packages/core/src/data/sources/lazy/bigWigWindow.js) demonstrates
direct block construction and descriptor checks. Keep BigBed's existing
region-major, descriptor-minor order, sparse fields, metadata, cancellation,
worker transfer, retained results, and chromosome dictionaries. Use the same
field helpers and existing block types. No changes to BBI or shared graph code.
The installed GMOD BED parser's numeric conversion also recognizes simple digits
and defers other tokens to Number. Calling its whole row parser for scalar
records changes strand, chromosome escapes and field presence.

## 1. Make scalar decoding independent of the receiver

Tentative commit
`perf(core): simplify BigBed scalar decoding and accelerate numeric windows`.

1. Remove the BigBed-only request flag in the source and reader. Return the
   native block for every eligible single file. Preserve the existing
   publication adapter. Leave other sources alone.
2. Select scalar fields once per open handle. Use explicit eligibility checks
   instead of a broad exception handler. Keep an ordinary generic decoder for
   numeric, text, strand and item color tokens. Preserve existing row semantics
   for heterogeneous files and collision cases. Use the existing descriptor
   attacher, which accepts equal overlaps and rejects conflicts. Keep the BED
   adapter for complex schemas, including BED12 without AutoSQL. Do not route
   all fallback records through GMOD or create a block just to turn it into rows
   and pack it again.
3. For all-numeric tails, write straight into Float64 columns with local string
   and cursor variables. Validate up to 15 digits in one pass, including support
   for a leading minus and preservation of -0. Use the full token and Number for
   other forms, including +12, decimals, exponents and long integers. Map empty,
   omitted trailing and dot fields to NaN. Guard against a cursor past the end.
   Avoid a second delimiter search for ordinary integers. Apply the same numeric
   rules to the mixed and scalar row paths so that changing the files in a
   window cannot change the value of +12. Start with the signed loop for both
   declarations. Test an integer-specific variant against that same loop. Keep
   it only for a repeatable advantage. Do not infer integer storage, round
   decimals or assume values fit a byte.
4. Keep coordinates numeric and preserve widening, dense markers, explicit
   nulls, missing fields, and dictionary codes. Exclude numeric column 9 from
   the all-numeric path when it can contain RGB. Preserve the recent
   [custom text fix](https://github.com/genome-spy/genome-spy/pull/1019).
5. Use the measured ordinary mixed loop with guarded digit conversion. Delete
   generated column writers. Keep the existing row code isolated until step 2
   covers compatible files. Measure whole-reader size against 424 lines and
   update the
   [ChromHMM benchmark hook](../../packages/core/scripts/runChromHmmDictionaryBenchmark.mjs)
   if the parser factory changes.

## 2. Use the same block writer for compatible files

Tentative commit `perf(core): write compatible BigBed files into one block`.

The two-file trial showed a significant regression from naive row assignment.
Use the same column allocation and writer for one or more files whose ordered
field names and scalar conversions agree. Int and float declarations may share a
layout when their token conversion and storage are identical. Require the same
ordered, nonoverlapping descriptor keys, allowing different values. Compare
layouts once per window outside the feature loop. No cross-window schema cache.

- Use the existing ordered chunks. Size the block from their feature counts,
  assign chromosome codes by region and fill descriptor values over each file's
  row range. Handle empty chunks, repeated regions and multiple files without
  duplicate chromosome labels or reordered rows.
- Keep the sparse row path for incompatible layouts, arrays and collisions.
  Check descriptor conflicts only for emitted records. Avoid union schema
  inference. Unsupported scalar names, duplicates and inherited property names
  must retain current behavior.
- Replace the generated row setters and template with ordinary scalar reads,
  reusing conversions from step 1. Remove chunking and obsolete comments.
  Measure heterogeneous row packing before accepting that deletion. If it
  materially regresses, retain the current row writer lazily for those inputs
  and record the cost. Do not introduce a second compiler.
- Update the
  [dataflow architecture note](../../packages/core/docs/architecture/views-and-dataflow.md)
  about which multi-file windows still need rows. Keep this local to BigBed.
  Removing the compatible-file check must only affect speed.

### Verification and release for both steps

- Extend
  [the source suite](../../packages/core/src/data/sources/lazy/bigBedSource.test.js)
  for equivalent numeric schemas, mixed colors, sparse multi-file scalar and
  array data, matching and conflicting descriptors. Include dot, empty final
  field, a short record, -1, -0, +12, exponent, fraction and a long integer.
  Compare fast and ordinary paths using real outputs. Keep one adapter test.
  Replace duplicated receiver-flag cases that no longer exercise distinct
  decoders.
- Add a compatible two-file, two-region test with different descriptor values,
  an empty first chunk and distinguishable rows in the other chunks. Check the
  row order, chromosome labels and descriptor ranges. Keep the heterogeneous
  test for the fallback.
- Run main and worker cases, including a cross-chromosome window, replacement,
  metadata, retained aggregation and an empty result. Check sample order, fold
  and filter results. Confirm both typed buffers and logical values.
- Re-run the journal workloads against the branch base with the complete
  implementation. Compare setup separately from warm parsing, verify all cells,
  and measure mixed and multi-file packing as well as a numeric window through
  the real transforms. Rotate both declarations over the same decoded rows,
  include negative-heavy and decimal controls, batch short timings and report
  medians and quartiles per engine. Separate parser timing from interaction
  latency.
- Run focused Vitest with the agent reporter, Core type checks, lint and
  relevant release checks. Record the signed-integer correction in a Core
  changeset. No public parser option or spec migration is needed.

## Strand decision for 1.x

[Issue 459](https://github.com/genome-spy/genome-spy/issues/459#issuecomment-5434853209)
defers the cross-format migration to
[draft PR 480](https://github.com/genome-spy/genome-spy/pull/480). The 1.x
scalar BigBed reader exposes literal strings, including dot and empty string.
The GMOD fallback and eager BED use numeric values. Changing the scalar reader
to numbers would break filters, nominal domains and tooltips, followed by
another change in v2. Recommend preserving those public values in the
performance work.

Use existing
[dictionary nominations](../../packages/core/src/data/sources/sourcePublication.js)
and [worker encoding](../../packages/core/src/data/worker/packTable.js). Both
produced dictionaries on the real track. Direct byte writes showed little
additional benefit. Keep small or unrequested values eligible for plain storage.
Test logical labels through the readout, with strand nominated as a category and
both execution modes. Preserve unknown tokens, dot, empty, absence, and sparse
rows. Check a single direction does not expand the domain. Avoid classifying
unrelated numeric fields or descriptor metadata as strand.

If numeric parity is explicitly chosen for 1.x, make it a separate compatibility
change. Map positive, negative and unknown to dictionary labels 1, -1 and 0,
respectively. Normalize before checking descriptor equality. Use the same
logical values in the scalar row fallback, preserve absence and avoid
normalizing already numeric GMOD results again. Document string comparisons that
need migration, review release impact, test nominal domains and expressions, and
coordinate the later switch to plus, minus and null with PR 480. Avoid an
interim option or renderer logic.

## Acceptance

Require a repeatable reduction in the median parse time of the dense integer
window against production on all three engines. Aim for at least 20% in Chromium
and WebKit and check the other three windows for regressions. Check that
compatible multi-file parsing beats production row packing. Check float-declared
integers, genuine decimals and mixed schemas independently. Report ties or
regressions, including the cost of row packing. Prefer a shared fast
implementation if both numeric declarations reach the same speed. Require
equivalent decoded output except for the documented integer correction. Keep
heterogeneous column unions, changes to RegexFold and the broader v2 migration
out of scope.
