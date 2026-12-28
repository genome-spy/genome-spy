# Remove Vega Loader and share built-in file readers in GenomeSpy 1.x

[Issue #783](https://github.com/genome-spy/genome-spy/issues/783) ·
[Evaluation and benchmark correction](journal.md) · Baseline `20cc873f9`

**Implemented on the feature branch for the next 1.x minor.** Core owns built-in
decoding for both execution contexts, App metadata and Playground. The
implementation combines the three milestones below in one commit so the reader
switch, removal of both loader versions and compatibility notes travel together.
The [journal](journal.md#implementation-and-review) records the decisions and
verification, including where they differ from this plan.

## Release boundary

GenomeSpy 1.4 already publishes a columnar engine. Its
[eager format documentation](https://github.com/genome-spy/genome-spy/blob/v1.4.0/docs/grammar/data/eager.md#L189-L205)
and
[embedding API](https://github.com/genome-spy/genome-spy/blob/v1.4.0/docs/api/index.md)
describe the supported behavior. Preserve those formats, optional imports, row
inputs, field conversions and readback. The worker instructions on master are
unreleased. Correct them before publishing.

There is a real compatibility cost. The 1.4
[CSV override test](https://github.com/genome-spy/genome-spy/blob/v1.4.0/packages/core/src/data/sources/urlSource.test.js#L310-L325)
deliberately honors replacements in a shared Vega module instance.
[OtherDataFormat](https://github.com/genome-spy/genome-spy/blob/v1.4.0/packages/core/src/spec/data.d.ts#L122-L139)
also permits arbitrary type names. I found no published GenomeSpy API for
registering such readers. Treat mutating Vega's registry as an undocumented
integration. Remove that dependency and incidental TopoJSON support. Explain
that embedders using either can decode their files and supply named rows or
columns. Leave custom lazy sources and their registration API alone.

The open release question is whether any supported integration relies on those
behaviors. Check downstream examples and published contracts before release. If
a supported contract would break, preserve it in 1.x or defer that removal to a
major release. Avoid publishing a new reader extension API as a workaround.

## Ownership and scope

- [Core formats](../../packages/core/src/data/formats/builtInReader.js) own
  decoding and registration of built-ins. Keep the existing side-effect imports
  and minimal bundle boundaries for Arrow, Parquet, BED, BEDPE, FASTA, VCF and
  WIG. The [worker](../../packages/core/src/data/worker/readerRunner.js) loads
  its own registrations. Verify availability on the requesting side so a worker
  cannot silently enable an omitted optional format. Removing a format should
  affect its registration, implementation, docs and tests without changing
  scheduling.
- [Delimited parsing](../../packages/core/src/data/formats/delimitedRead.js)
  already uses D3 to collect projected columns. Retain that tokenizer and
  numeric storage logic. Use the same conversion rules for CSV, TSV and DSV.
  Adapt JSON property selection and conversion of existing records without
  stringifying typed values. Reuse Vega utility and time-format primitives. Vega
  Loader's row-first fallback loses headers. Keeping it would retain two sets of
  conversion rules and the second parse of header-only files.
- [Sources](../../packages/core/src/data/sources/sourcePublication.js) own file
  identity, schemas, attached fields and publication. Keep the existing block
  and chunk alternatives. The binding already accepts blocks and packs chunks.
  Network requests, cancellation, stale-result checks and worker placement stay
  with the
  [existing owners](../../packages/core/docs/architecture/views-and-dataflow.md).
  No graph, renderer, expression or public data API redesign is needed.
- App owns remote bookmark retrieval and restoration. Reuse Core's
  [fetchJson](../../packages/core/src/utils/fetchUtils.js) for HTTP and JSON
  handling. Keep bookmark URL rules out of the table reader.
- Retain `vega-util` and `vega-format` where used. Leave broader Tabix window
  and metadata storage changes out.

## Implementation milestones

### 1. Fetch remote bookmarks without Vega Loader

[App](../../packages/app/src/app.js) imports the loader without declaring it.
Migrate `#loadRemoteBookmarks` before removing Core's dependency. Use
`fetchJson` and keep the existing promise shared by startup and hash
restoration. Keep embedded mode and missing remote configuration free of
requests. Preserve persistence context switching and the base URL for links
within bookmarks. The current caller supplies no abort signal. Keep cancellation
and stale-load handling with the existing lifecycle owners.

Check relative paths, including a leading slash under a configured base,
absolute URLs, protocol-relative URLs and data URLs against the current browser
behavior. Validate the resolved URL before fetching. The prototype restricted
schemes to HTTP, HTTPS and data. Confirm compatibility before adopting that
restriction and document any user-visible change. Keep request and JSON errors
visible to the caller with useful URL and status context.

Remove the loader mock from
[App lifecycle tests](../../packages/app/src/appLifecycle.test.js). Stub fetch
at the request boundary. Exercise startup restoration, a change of persistence
context, embedded mode, invalid schemes, a 404 and malformed JSON. Preserve the
documented bookmark workflow and record any compatibility impact in the App
release note.

Tentative commit `refactor(app): load remote bookmarks with fetchJson`

### 2. Replace Vega's built-in dispatch and remove the dependency

Use the existing Core reader map as the single lookup for response types,
extension inference and decoding. Keep optional binary column and range reads.
Preserve
[named binary input](../../packages/core/src/data/formats/readBinary.js)
ownership by copying only the addressed bytes of an ArrayBuffer view. Keep
registration internal to format modules. The package's wildcard exports allow
deep imports, so this is a support boundary. Keep the map private, reject
duplicate registrations and unknown formats, and expose no new registration API
on the public entry points. Remove override detection and routing in
[URL loading](../../packages/core/src/data/sources/urlFiles.js), Tabix and
worker dispatch. Retain source-only worker placement for raw Parquet inspector
snapshots and keep tile handling local where required.

Keep it possible to add a format module in a downstream build. Import its
registration in
[the common list](../../packages/core/src/data/formats/registerBuiltInFormats.js)
so the default runtime and worker both install it. An asynchronous reader can
request an ArrayBuffer, decode it to text, then call the same delimited block
reader with the original file batch and parse directives. The outer format
controls default inference. Once text is available, pass it directly to the
native delimited parser with the same projection and conversion settings. Choose
the block path by the reader's ability to apply the requested conversions. An
ArrayBuffer response, explicit parse mapping or attached sample field alone must
not force a round trip through rows. Apply conversions once after awaiting the
text. Preserve the existing restrictions for binary readers that cannot apply
those conversions. Keep this composition inside the reader module without adding
a public registry or format-specific branches to URL loading.

Use `format.columns` directly for headerless files. Retain field names on the
file batch during tokenization, including declared and parse-added fields. Keep
a known empty schema distinct from an empty named array with no schema. Preserve
JSON paths, missing cells, quoting, explicit and automatic parsing, dates, UTC
directives and disabled inference. Characterize ambiguous inputs against 1.4 and
master, including duplicate or empty names, per-field null and Vega-only options
such as `header`. Avoid silently changing documented behavior or adding
unrelated fixes.

Share Core's decoder with Tabix TSV, sample metadata adapters, the upload dialog
and Playground. Preserve chromosome strings, sample identifiers and metadata
type inference. Preserve JS objects and primitive arrays. Use
[materializeRows](../../packages/core/src/data/columnar/block.js) where
consumers of decoded columns still need records, including Playground previews
and named datasets. For source publications,
[stageResult and publishBlock](../../packages/core/src/data/sources/dataSource.js)
already convert blocks for row-only receivers such as App sample identity via
[readDataSourceRows](../../packages/core/src/data/flowInit.js). Route delimited
URL blocks through this path even when the receiver requests rows.

Read `urlsFromFile` on the host without type inference. Resolve each path
relative to the manifest. With an explicit format for the target file, verify
that a one-column CSV or TSV containing `url\n0012` and a JSON array `["0012"]`
both request the path `0012`, including for worker-backed loads.

Run differential comparisons against the baseline in a separate checkout.
Replace calls to Vega in
[delimited parser tests](../../packages/core/src/data/formats/delimitedRead.test.js)
with explicit expected values, including dates, missing cells and numeric
boundaries. Keep these tests runnable without installing the old loader. Run
focused Vitest suites for formats, URL loading, named binary data, Tabix, worker
placement, metadata and uploads. Compare actual values, order, dates, nulls and
file metadata on host and worker. Count tokenizer calls for header-only CSV, TSV
and DSV during the experiment. Keep permanent tests for field diagnostics, empty
Tabix windows and delayed validation of named `[]`
([#1051](https://github.com/genome-spy/genome-spy/pull/1051),
[#1052](https://github.com/genome-spy/genome-spy/pull/1052)). Replace
override-specific mocks while retaining coverage for aborts, ordering, reactive
format changes and failed loads.

Remove `vega-loader` from [Core](../../packages/core/package.json) and
[Playground](../../packages/playground/package.json) in the same commit as the
last imports. Remove the ambient declarations in `external-typings`, App and
Playground. Declare direct imports such as `vega-format` where used and
regenerate the root lockfile. Remove both loader versions and any dependencies
that become unused. Preserve source attributions and distributed licenses. For
adapted logic retain the BSD-3-Clause notice and cite the
[versioned Vega Loader 5.1.3 source](https://registry.npmjs.org/vega-loader/-/vega-loader-5.1.3.tgz)
near the code. Update the [worker guide](../../docs/api/worker-execution.md),
[view specification](../../packages/core/src/spec/view.d.ts),
[parsing docs](../../docs/grammar/data/eager/loading-and-parsing.md) and
[unreleased worker note](../../.changeset/core-table-worker.md). Record the
compatibility decision and migration in the implementation changeset.

Tentative commit `refactor(core): share built-in file decoding across GenomeSpy`

### 3. Keep delimited inputs columnar through publication

Have [InlineSource](../../packages/core/src/data/sources/inlineSource.js)
publish blocks for delimited strings through `publishBlock`. Keep synchronous
updates and row-only receivers working. In
[UrlSource](../../packages/core/src/data/sources/urlSource.js) allow delimited
blocks when descriptors attach fields. Preserve binary projection rules. Apply
[descriptor semantics](../../packages/core/src/data/sources/urlDescriptor.js)
per file after conversion. Supply new fields as columns. Accept equal existing
values, reject conflicts, and include attached names for header-only files.
Reuse the
[column conflict check](../../packages/core/src/data/sources/lazy/descriptorField.js)
for overlapping fields, moving it to shared source code if appropriate. Ensure
projection cannot hide a conflicting field. Start with full reads for attached
files unless the required collision checks survive projection.

Exercise a multi-file URL template with an attached sample, an empty file and a
downstream filter plus RegexFold. Verify the same fields, errors, row order and
facets with and without worker execution. Include a conflicting field unused by
the mark and a row-only sample identity load. Test inline CSV alongside object
arrays and dynamic updates. Confirm the direct path avoids materializing records
and packing them back into columns. Keep the existing grammar and document any
observable changes in the same release note.

Tentative commit
`perf(core): publish inline and annotated delimited files as columns`

## Integration and acceptance

- In a clean checkout run `npm ci`. Verify that `npm ls vega-loader --all`
  reports an empty tree and the lockfile contains no loader entries. Check all
  workspaces for imports, mocks, ambient declarations and dependency entries,
  including development dependencies. Keep license and provenance references.
  Build Core, App and Playground and run the affected tests from this clean
  install so a hoisted or stale copy cannot mask a dependency.
- Start the standalone App with a remote bookmark selected by URL hash. Verify
  restoration and switch persistence contexts. Check failure reporting with an
  unavailable bookmark list.
- Verify the default, full, minimal and worker entries. In the minimal build
  check that a missing optional reader fails on both host and worker, then
  import it and verify identical output. Check Parquet projection and inspector
  metadata, source reloads, disposal and error propagation. Run affected
  workspace type checks, lint, dependency checks, minimal bundle verification
  and release checks.
- Check the module boundary in a disposable build with an asynchronous binary
  reader delegating to TSV. Infer its type from a URL extension. Verify default
  strings such as `0012`, explicit number conversion, disabled parsing, attached
  fields and header-only input on the host and in a real worker. Compare the
  block and row results and preserve the original file metadata.
- Measure from decoded text to returned block against native TSV with identical
  input and parse settings. Include typed, annotated and projected tables.
  Verify equivalent values, storage types and retained columns before timing.
  Require one tokenization, no intermediate row objects and comparable parsing
  time. Report decoding and decompression costs separately if measured.
- In the browser, select and clear categories in the
  [legend example](../../examples/core/interaction/legend-categories.json),
  compare host and worker readback, and load a TSV identity table in the
  [sample example](../../examples/app/samples-identity.json). Import metadata,
  inspect a Playground preview and render the uploaded named dataset.
- Repeat the [journal workloads](journal.md) against the implementation base.
  Verify outputs before timing in separate processes. Report production line
  counts, gzip sizes and timing variability. Investigate repeatable regressions
  with matched inputs. Keep the short-row optimization question separate.
- Accept only if the duplicate parsing, schema recovery and override branches
  disappear, documented behavior holds and ownership is simpler. If the
  replacement recreates Vega beside a second column parser, simplify the design
  before shipping. Complete removal of `vega-loader` and simpler ingestion are
  both required. Bundle savings alone are insufficient.
