# Field requirements in the columnar dataflow

## Goal

Use field requirements from bound operators to avoid source work and provide
inputs to field validation. Start with the explicit Project boundary in issue
[#787](https://github.com/genome-spy/genome-spy/issues/787), then use the same
requirements for BAM read details and VCF samples. Retire the BAM-specific spec
scanner in the prototype.

## Contract

The graph owns upstream field requirements. An endpoint starts by requesting the
entire output row, including default tooltips and public readback. A Project
declares the exact input paths it binds, including paths needed to check its
output contract. Preserve nested segments and authored locations. Only the
loader reduces paths to the granularity it supports. Missing operator metadata
means the operator may inspect the entire input row. Union requirements across
branches. Parameter producers and side inputs retain the whole-row default until
they declare their own requirements.

Keep the data source's available schema separate from the columns it loads. A
complete Parquet footer can confirm a missing root even for a zero-row file. VCF
metadata can enumerate sample names and declared INFO/FORMAT IDs. Row-dependent
validation stays with the accessor, including sparse values, optional inputs,
computed accesses, and nested indices. A Project continues to own aliasing and
output validation.

The prototype only prunes at a proven projection boundary. General inference
would add reads and passthrough to bound operators, actual accessors, tooltip
handlers, and the expression compiler. It would also need explicit semantics for
whether callback/default-tooltip rows comprise the full logical schema or only
published fields. Avoid a second parser or opt-in list by source.

For example, a Filter before Project must request both the fields the filter
evaluates and the fields the Project copies. A Project that renames
`SAMPLES.tumor.GT` to `genotype` knows which input path to report and which name
is present in its output. An expression such as `datum[key]` needs an opaque
demand until the compiler and parameter lifecycle can introduce a specific key
safely. Read dependence and output field identity are separate from the
dictionary encoding hints.

## Validation and inspection

- Record declared schemas per publication or physical file because shared
  loaders can combine files with different schemas. A definitive schema can
  reject a missing field even when a file contains no records. A partial schema
  or a field absent from a preview row cannot establish that error.
- Use the same located field paths for reading and diagnostics. Validate at the
  consuming operator or accessor with its authored location. For a shared
  source, request the intersection of demanded and available fields from the
  decoder so a missing field in one branch does not stop valid siblings.
  Preserve the existing treatment of optional accesses and inherited object
  properties.
- Give the inspector separate views of available schema, demanded fields, and
  loaded columns. A Project can describe aliases before it emits a row. Keep
  per-row checks for sparse fields, computed names, and nested indices.
  Inspecting metadata should neither fetch optional chunks nor trigger
  materialization of deferred values.

## Prototype

1. Propagate Project requirements through the existing graph for inspection.
   Limit BAM read-detail and VCF sample pruning to a Project that starts the
   declaring view's transforms. Later consumers inherit that projection.
   Shared inputs used by separate branch projections keep full rows, so
   adding a consumer can reuse an accepted window.
2. Push a source-owning view's leading Project into the eager Parquet reader
   for [#787](https://github.com/genome-spy/genome-spy/issues/787). Bind Project
   once, before choosing a source identity. The URL loader includes the sorted
   set of requested roots in its decoded source identity, so equivalent
   projections share and different projections can attach independently.
   A shared input with projections on separate child views loads full rows.
   Keep the footer schema for inspection and leave aliasing and missing-value
   diagnostics with Project. Read selected chunks by range where supported and
   use the existing full download for other hosts and whole-file compression.
   Keep range negotiation in the lazy-loaded Parquet reader. The URL loader
   supplies the resolved file, projection, abort signal, and full-download path.
   Verify projected and unprojected readbacks, same-URL sharing, empty files,
   and range and full-response compatibility through the eager URL loader.
3. Expose field metadata through Core's serializable dataflow debug snapshot and
   display it in the Inspector. Attach source declarations to physical file
   batches using schema information the loaders already have. Report a Project's
   bound output names separately from its input paths. Distinguish available
   fields, loaded columns, and requested paths. Mark an inventory incomplete
   when some of its data has no authoritative declaration. Support metadata-only
   snapshots for callers that do not need First Datum.

Further source adapters can retain nested requirements at whichever level their
readers support. The VCF prototype skips the whole `SAMPLES` object. GMOD's
`processFormatFields` offers selective FORMAT reads; keeping current types,
optional values and shape requires a dedicated adapter. Its scan still walks
sample columns. BigBed can use AutoSQL to separate skipping conversion from
decoding the fields its parser uses for layout and grouping.

## Evidence from the prototype

- Shared Project branches asked for two of 66 fields in a synthetic 100,000-row
  Parquet file. The full loopback scan transferred 26.57 MB in 16 GETs and the
  projected scan transferred 0.96 MB in six GETs. When the server ignored Range,
  the library fetched the entire 26.08 MB file and decoded the two selected
  columns. Both projections returned the same selected data as the full scan.
- The eager GenomeSpy loader requested 0.96 MB in seven requests for the same
  two columns, using a simulated HTTP range server. Its normal or range-ignored
  path downloaded 26.08 MB in one request. Each path returned 100,000 rows.
- A zero-row Parquet footer advertised `x` and `y`. The prototype checked the
  request for `typo` at that Project's field location while accepting a sibling
  request for `x`. This was a format-adapter experiment. Core's normal accessor
  validation still needs schema plumbing.
- A warm Node parser replay on 256 synthetic VCF variants with 1,000 samples
  measured about 0.1 ms for fixed fields and about 89 ms when also materializing
  `SAMPLES`. This excludes transport, decompression, Core packing and rendering.

Removing pruning would remove the binding's source hook and the two readers'
conditional extraction. The Inspector can use the graph traversal and file
schemas independently.

Tentative commit message for a production version
`perf(core): push proven field requirements into source reads`.

## Projection exclusions

Extend Project with a mutually exclusive `exclude` form for literal top-level
column names. The operator drops column references while retaining block and
facet structure. The positive form keeps its field access and alias rules. Vega
ignores the new property, so the docs identify it as a GenomeSpy extension.

The view binding still sets the source projection before choosing a source
identity. It can skip leading exclusions when the first explicit field list
reads only surviving columns. Keep the full read for exclusion alone, for a
conflict, and when another transform intervenes. The graph's inspection pass
applies the same rule to known paths and preserves whole-row demand on other
branches.

The Parquet integration test verifies the published columns and the reported
source request. The BAM test verifies selective read-detail extraction, and the
Parquet test covers a downstream request for an excluded column. Removing this
mode would remove one Project variant and the exclusion handling in the binding
and graph.

Tentative commit message `feat(core): support project exclusions`.
