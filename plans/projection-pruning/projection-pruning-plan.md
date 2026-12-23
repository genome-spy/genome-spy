# Incremental projection pruning

Proposed for [#815](https://github.com/genome-spy/genome-spy/issues/815).
[Prototype findings and reproduction](prototype-findings.md) record the
evidence. Milestones 1–3 are implemented. The testing opt-in narrows eligible
worker replies. The default still sends full tables, and worker computations
retain the original columns under every policy.

## Delivery decision for PR #921

- [x] Deliver milestones 1–3. Existing embeds keep full records. Only test
  hosts opt into encoded records and terminal worker projection.
- [x] Address both reviews. Failed retention checks prevent publication,
  diagnostics preserve field names, and a valid replacement recovers. Cover
  empty paths, generic selection reads and cell versus tile field paths.
- [x] Compare the ONT example across Canvas, WebGL and WebGPU in Chromium.
  Main and worker runs kept 60,443 backbone rows. Coarse and detail zooms
  toggled mismatch visibility. The detail probes found 108,226 mismatch rows,
  resolved a base by picking ID and read the insertion sequence. Canvas SVG
  export produced a nonempty blob. These are behavioral checks, not pixel diffs.
- [x] Verify zoom and search on ClinVar and the Parquet matrix, adding search
  channels in the test host. The App expression example folded five samples
  into 30 rows, produced six means and restored the selected S1/TP53 record
  from a bookmark after undo. The test host supplied the key and selection.
- [x] Retain the bounded benchmark results in branch history. Measurements
  predate the final diagnostic metadata change. Discard exhaustive renderer
  comparisons, decoder counters and first-show timing from this delivery.
  The public default, graph execution and decoder requests remain unchanged.
- Discard milestones 4–11 from this PR. Each discarded item below remains a
  possible follow-up in #815. Reassess the cost of inference, widening and
  replay at each step. The v2 default and wildcard tooltips are separate
  release decisions.

## Goal and delivery order

Reduce worker reply size while preserving records, interactions and diagnostics
across local and worker execution. The first test of success is a soft-clipped
read. Export one base per row without also cloning the entire clip per row,
unless a consumer actually needs it.

**Recommended scope.** Commit to developing milestones 1–3 before v2.0. Pursue
4–5 where fixed pipelines demonstrably avoid work. Keep the remaining proposals
on the roadmap and decide on each from measurements. Requiring all eleven for
v2.0 would tie a public API change to solving replay, source invalidation and
new insertion semantics. The API can work with full internal tables anywhere
pruning is unsafe.

**Release constraint.** The proposed 1.x policy below removes fields that
existing callers can read. Under the [release rules](../../.changeset/README.md)
that requires a major release. Ship `retain` first. Until the compatibility
decision is made, preserve existing shipped records and only prune fields they
cannot expose. Test the proposed policies during development. The automatic clip
savings below assume a narrower contract. The current example already reuses the
field name. A 1.x spec using separate names can explicitly
[exclude](../../docs/grammar/transform/project.md#exclude-columns)
`_clippedSequence` with `project` after `flattenSequence`.

The [follow-up milestones](follow-up-milestones.md) cover steps 6–11.

| Milestones | Outcome                                                           | When to proceed                                                                   |
| ---------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1–3        | Retention, consistent public records and smaller terminal replies | First delivery. Verify the bounded clip and browser workload.                     |
| 4–5        | Closed CIGAR expansion and fixed reader requests                  | When copies or decoding still matter. These can ship with the current public API. |
| 6–7        | Widen existing exports, then consider more insertion points       | When a real first show or insertion forces an expensive full reply.               |
| 8–9        | Replay one expansion, then extend operator coverage               | When mutable branches prevent worthwhile copy savings.                            |
| 10         | Skip unused `regexFold` values                                    | Independently after 4 for closed branches. Require replay only for mutable ones.  |
| 11         | Reload sources with more fields on first use                      | When avoided decoding outweighs the latency and complexity of another load.       |

The [Node prototype](prototype-findings.md#start-with-the-worker-reply) reduced
median long-read receipt from 4.80 to 3.23 ms under the proposed 1.x policy, and
graph through receipt from 69.50 to 63.35 ms. The stricter policy reached 1.31
ms for receipt. The clearest gain was preventing quadratic string growth in the
[clip fixture](prototype-findings.md#a-bounded-regression-for-the-memory-failure).
Those results justify trying terminal pruning. They do not measure the cost of
production dependency analysis, replay or reloading a live source.

## Contracts to preserve across milestones

### Public records

A **public datum** is the record a particular unit view exposes. Compute its
fields from the effective encoding after inheritance. Two views using the same
table may expose different records. Keep three decisions separate.

| Decision                                   | Owner                                              | Example                                                 |
| ------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------- |
| Which fields exist?                        | Source schema and authored transforms              | `project` can rename or remove `seq`.                   |
| Which fields may a caller see?             | Unit view and public API boundaries                | `key` makes `id` public even without a visual channel.  |
| Which fields must be available to execute? | Bound readers, graph operators and worker requests | An insertion tooltip expression needs `seq` internally. |

- **Proposed 1.x policy** exposes all fields whose names do not start with an
  underscore, plus directly encoded and explicitly retained fields. Reading a
  private field in an expression alone leaves it private.
- **2.0** exposes direct field references in visual and metadata channels
  (`key`, `search`, explicit `tooltip` and `retain`) and normalized genomic
  positions. Expressions add execution requirements only. An unused sibling
  column, a wider source or an opaque expression must never enlarge this set.
- **Testing in 1.x** uses the proposed experimental embed option
  `experimentalEncodedPublicFields: true` to exercise the 2.0 record policy
  through the same binding and API paths. Keep it out of the specification,
  themes, public examples and persisted state. Remove it at the default switch.
- **`encoding.retain`** accepts a field definition, an array of them or `"*"`.
  It inherits like `key` and `search`. A child replaces the parent declaration.
  `null` cancels it. Validate field references through the normal diagnostic
  path, including known empty schemas. Preserve sparse records and normal nested
  access errors. `"*"` includes available underscore fields and stops at
  authored schema boundaries. Engine-only picking IDs stay private.
- Carry exact path segments as far as practical. For `SAMPLES.TUMOR.GT`,
  preserve the original structure and expose only the requested path under the
  strict policy where representable. Physical storage can keep a wider root.
  Preserve nulls, missing cells, lists, indexes and escaped literal dots. Avoid
  quietly exposing siblings because a reader decodes a whole root.
- A `project` defines a logical schema. It gives no extra public retention
  guarantee. Honor exclusions, alias order, missing-field checks and explicit
  `copyFields` limits, including after widening. No consumer can recover a field
  removed by the authored pipeline using `retain`.

For example, consider a view with the following encoding.

```json
{
  "encoding": {
    "x": { "field": "position", "type": "quantitative" },
    "key": { "field": "id" },
    "search": { "field": "gene" },
    "tooltip": [{ "expr": "datum._score * 100", "title": "Score" }],
    "retain": [{ "field": "_batch" }]
  }
}
```

Given those five input fields and an extra `note`, both policies expose
`position`, `id`, `gene` and `_batch`. Only the proposed 1.x policy also exposes
`note`. The tooltip can read `_score` in both modes. Its expression alone does
not expose that private field.

### Coordinates, tooltips and identity

- Preserve automatically linearized values as public encoded coordinates,
  including their underscore-prefixed columns. Consumers can depend on the
  normalized zero-based, half-open convention for intervals. Generated names are
  implementation details. Original chrom/position fields follow the ordinary
  retention policy. Authors can retain them explicitly. Treat a user-authored
  linearization like other authored transforms.
- In 1.x generate default rows from public fields with the existing underscore
  filter. Preserve formatted genomic rows, per-axis modes, assemblies, distinct
  endpoints and ribbon direction. Verify duplicate raw fields against the
  **public** record. If one input is absent there, keep the other visible even
  when the worker or a sibling retained both. Format genomic rows from mapping
  metadata and encoded values. Do not keep raw inputs solely for suppression.
- Always honor explicitly configured tooltip rows, including original genomic
  fields. Keep automatic genomic context unless disabled. Compute configured
  expressions and color swatches on the internal record, where selection
  predicates can still read the picking ID. Give custom handlers the public
  datum and keep helper access such as `flattenDatumRows()` consistent. A custom
  handler, including an override of the default, can request extra fields
  through `retain`. It never implicitly requests the whole table.
- Apply the same unit policy to picking and click payloads, point selection
  snapshots, search matches, custom handlers and `view.data.read()`.
  `view.data.transform()` works on those public records. Preserve detached copy
  semantics, facet and search metadata, stable keys, selection identity and
  stored bookmark meaning. Keep engine consumers on internal records until they
  finish all reads, including hit tests, scale domains and viewport tests.

## Architecture and constraints

[Core's dataflow](../../packages/core/docs/architecture/views-and-dataflow.md)
already owns relation identity, attachment, revisions, accepted inputs and
disposal.
[ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js) knows
view consumers, transform origins, source bindings and execution placement.
[Graph](../../packages/core/src/data/columnar/graph.js) owns an acyclic graph
built in dependency order. Use these owners and the existing operator
constructors. Do not build a second spec interpreter or graph.

For terminal exports, collect the fields needed by all direct readers of each
slot at binding time. Keep the table in the worker intact. This first step needs
no reverse graph walk. Starting in milestone 4, seed demand from live consumers
and walk relations in reverse dependency order for each binding batch. Join
contributions by relation handle, including side inputs. Keep each export's
request distinct from total demand on its producer.

- Represent finite paths and a conservative all-fields case. A request for no
  values can still require row count, order, partitioning and diagnostics.
  Resolve the ordinary-field policy against known schemas or actual blocks. Fall
  back to a wider physical input when names are unknown.
- For a pass-through transform, add mandatory reads to the demanded outputs that
  it does not replace. Map aliases back to inputs. A transform with a closed
  schema such as `coverage` can require few inputs even when all of its outputs
  are public. Keep reads of operations still scheduled to execute. Protect
  collisions, validation and fallbacks before treating any output as completely
  replacing an input.
- Keep available schema, requested fields and materialized columns separate.
  Discover dependencies using existing field parsing and the expression AST.
  Union conditional branches. Whole-datum and dynamic access such as
  `datum[selectedField]` require all values internally. Changing a parameter
  does not replan the request. An opaque operator needs all relevant inputs. A
  downstream schema observer may need names, order and presence even where it
  never reads the values. A snapshot such as a selected row can outlive the
  source window. Widening the current table cannot recover its missing fields.
- Reuse the host's analysis for local execution and serialized worker requests.
  Recompute on binding and attachment, outside per-row and render loops. Start
  with a simple pass over the bound graph and apply changes only on paths where
  requirements grew. Optimize the traversal only if measured.
- Until a boundary supports widening, include the union of potential
  requirements from declared hidden consumers where statically knowable. Leave
  the boundary wide when those consumers are unresolved or a future insertion
  could need arbitrary fields. Do not initialize a hidden subtree just to
  analyze it. Once safe widening works there, use active dependencies for
  initial demand, subject to the snapshot and replay constraints below.
- Respect the existing separation of
  [parameter scheduling](../../packages/core/docs/architecture/reactivity.md)
  and [rendering](../../packages/core/docs/architecture/rendering.md). Preserve
  file and facet metadata, selections, dictionary identity, ownership of buffers
  and operator ordering. Unknown internal readers, including App interval
  aggregation and raster cells, keep their input wide until accounted for. That
  fallback must leave public record shape unchanged.

[Polars projection pushdown](https://docs.pola.rs/user-guide/lazy/optimizations/)
and
[Arrow dataset projection](https://arrow.apache.org/docs/python/dataset.html)
support selecting columns at the scan. GenomeSpy also has consumers that attach
after the first result.
[Vega-Lite tooltips](https://vega.github.io/vega-lite/docs/tooltip.html)
illustrate separate encoding, data and explicit display choices. GenomeSpy
retains its own genomic formatting and public record contract. These are design
precedents only.

## Implementation milestones

### 1. Declare and validate retained fields

- [x] Add `retain` to
      [channel types](../../packages/core/src/spec/channel.d.ts), the
      [metadata helpers](../../packages/core/src/encoder/metadataChannels.js)
      and non-mark channel routing. Handle the wildcard before object-only
      normalization in [Mark](../../packages/core/src/marks/mark.js). Use
      existing encoding inheritance. Keep full records while authors migrate.
- [x] Validate against the logical schema at the view. Start with complete
      declarations where available.
      [Bin](../../packages/core/src/data/columnar/transforms/bin.js) adds fields
      to its input, while
      [project](../../packages/core/src/data/columnar/transforms/project.js)
      replaces it. Their `outputFields` lists alone cannot distinguish the two.
      Reject a provably missing field even on zero rows. For unknown shapes keep
      the usual runtime checks. Lack of a loaded column is never proof that a
      logical field is invalid. Reuse these distinctions in milestone 4.
- **Verify** schema acceptance and rejection, inherited override and `null`,
  valid sparse data and a declared empty input through `bin` and an aliased
  `project`. Accept the original field after `bin` and only its new name after
  projection. Reject a typo in either case. Check that `retain` contributes no
  scale, legend, grouping key or graphics attribute.
- **Document** field, array and wildcard forms with a migration example for an
  underscore field. Regenerate the schema through the repository workflow.
- **Commit** `feat(core): add encoding.retain for programmatic field access`

### 2. Make public records independent of storage

- [x] Resolve a public field policy per unit. Project at the outward boundary
      before copying. Keep
      [readback](../../packages/core/src/view/viewMutationApi.js),
      [search](../../packages/core/src/search.js),
      [selection snapshots](../../packages/core/src/paramRuntime/embedParamApi.js)
      and
      [interaction events](../../packages/core/src/genomeSpy/interactionController.js)
      consistent. Use the same path for the testing-only embed option. Keep
      physical tables full in this step.
- [x] [Point selections](../../packages/core/src/selection/selection.js) hold
      rows. Capture the originating unit's public policy for each entry when the
      [unit](../../packages/core/src/view/unitView.js) accepts the hit or the
      key resolves. Keep the internal row available for expressions. Avoid
      retaining a live view or serializing field policies into bookmarks. Cover
      programmatic set, toggle, clear, restoration and removal of the origin.
      Settle ambiguous shared origins before changing either public default.
- [x] Separate configured rows from default suppression in
      [dataTooltipHandler](../../packages/core/src/tooltip/dataTooltipHandler.js).
      Use [tooltipContext](../../packages/core/src/tooltip/tooltipContext.js)
      for normalized coordinates, public duplicate checks and internal swatch
      evaluation. Pass resolved swatches to the default renderer without
      exposing internal rows to custom handlers. Check
      [App selection restoration](../../packages/app/src/state/paramProvenanceBridge.js)
      and
      [feature summaries](../../packages/app/src/sampleView/selectionFeatureFieldValues.js)
      for consumers needing internal access or explicit fields.
- **Origin rule.** A hit belongs to the picked unit. Programmatic writes and
  bookmark restoration use the unit resolving the keys. A shared selection keeps
  that policy per member after the source unit is removed. Bookmarks still store
  keys alone. App feature summaries continue reading internal rows.
- **Verify** one shared source with different sibling policies, both execution
  modes and both candidate policies. Check the shipped default independently.
  Compare read, analysis, search, picked datum, shared selection set/get,
  restoration by key and custom tooltip results. Include nested siblings,
  explicit versus expression-only fields and matching row labels. With public
  `chrom` and private `_pos`, vary physical availability of `_pos`. Expect
  identical default rows and `chr1:101` in both cases. Check offsets, both
  originals retained and neither retained. A selection-dependent swatch must
  match the picked mark without leaking `__uniqueId`. Use a browser for event
  delivery and rendered tooltips.
- **Document** public records, selection and callback migrations, and the
  difference between retaining and displaying a field. Mark any release that
  removes previously exposed fields as breaking.
- **Commit** `feat(core): apply view field retention across public record APIs`

### 3. Narrow terminal worker replies

#### 3.1. Collect requirements for one bound unit

- [x] Gather internal reads alongside public requirements from bound encoder
      branches, metadata, expressions, selection predicates, scale and index
      requests, generated identity and genomic accessors. Extend the existing
      AST traversal in
      [expression.js](../../packages/core/src/utils/expression.js). An empty
      `accessor.fields` list cannot establish independence.
- [x] Treat expressions reading a selection as potential consumers of the
      **producing** row. Direct `datum` analysis misses `selected.datum._score`.
      Initially keep a point selection's producers wide internally wherever a
      current or future reader can inspect selected records. Include shared
      parameters, hidden branches and insertions. A narrower request needs proof
      that all readers are covered for the lifetime of the selection. Keep the
      public mask unchanged.

A headless probe of the
[field analysis](../../packages/core/src/data/worker/fieldRequirements.js) bound
the ONT example’s soft-clip cell and letter layers to a synthetic row with
distinct sequence and base fields. Under both narrower policies, both layers
needed `_clippedBase`. Only the layer explicitly retaining `_clippedSequence`
requested it.

#### 3.2. Determine which worker outputs can be narrowed

- [x] Add the resulting request to
      [OutputRequest](../../packages/core/src/data/worker/region.js) via
      [placement](../../packages/core/src/data/worker/placement.js). Union
      **all** readers of a slot even after its first index request. Limit this
      milestone to proven terminal exports. Leave named, attachable, indirect
      and unaccounted outputs wide. A generated transform alone proves nothing
      about exclusivity. Keep the selection-only fast path intact.

[Region planning](../../packages/core/src/data/columnar/deferredRegion.js)
counts collectors only on leaves without publications or external transform
readers. Placement excludes containers that can supply future children. A slot
gets a projection only when every collector contributes a finite unit request.
An absent projection means keep the full table. An empty field set in encoded
mode still needs row count and order.

Headless tests inspect the cloned recipe and reveal a hidden reader. A separate
graph probe verified the union of two units with a preexisting index, then
checked that a missing collector, an opaque reader or an external primary or
side dependency prevents narrowing. Step 3.3 checks the packed reply.

#### 3.3. Prune and verify packed replies

- [x] Select columns before
      [packing](../../packages/core/src/data/worker/packTable.js) and
      [lazy materialization](../../packages/core/src/data/worker/prepareTable.js),
      including small blocks. Reuse shared references across sorted runs.
      Associate summaries and indexes with the actual transmitted table and
      blocks. Transfer only newly owned buffers. Keep the source and retained
      worker tables unchanged.
- **Verify** the bounded soft-clip regression with distinct input and output
  names before serialization. Explicitly retain the temporary string in one
  layer and check that only its export regains the column. Assert a discarded
  lazy decoder is never called. Round-trip sorted, sparse and small blocks.
  Compare counts, order, values, domain summaries, range indexes and picking.
  Select a keyed point with `_score: 44`, replace its source window and reveal a
  sibling reading `selected.datum._score`. Check that the expression still sees
  44 for a surviving selection while the public snapshot omits the field. Rerun
  the ONT timing comparison separately for both policies.
- **Document** when worker replies shrink and why requesting a repeated long
  string can still be expensive. Record the measured change in the PR.
- **Commit**
  `perf(core): prune unused columns before packing terminal worker replies`

**First delivery checkpoint.** Both soft-clip layers dropped the whole sequence
in the bounded ONT replay. Explicitly requesting the original string in the
cells restored it only there. The 2,048-base reply fell from 4.40 MB to 121 KB
under the named policy and 64 KB under encoded-only, excluding transfers. See
[measurements and limitations](prototype-findings.md#milestone-3-worker-replies).

All 12 active ONT outputs qualified after the review of generated legends. A
decorative container excluded from selector resolution cannot receive authored
children. Its collectors and transform dependencies still count. Median Chromium
reply access fell from 3.20 ms to 1.80 ms under named and 0.80 ms under
encoded-only. Keep milestones 4 and 5 conditional on measurable expansion or
decoding costs.

### 4. Infer the first safe expansion copy list

- **Discarded from PR #921.** Start with a depth pipeline where the expansion, filter, sort and coverage
      run inside one view. Children can observe the coverage output only. In the
      [BAM example](../../examples/docs/examples/genomic-data/bam-read-alignments.json)
      the expansion sits on the mutable `cigar-summary` parent. Keep its
      explicit list or the full result until
      [milestone 8](follow-up-milestones.md#8-prove-replay-on-one-mutable-cigar-branch).
      Test both shapes.
- **Discarded from PR #921.** Implement the reverse pass in the columnar engine, seeded by the binding.
      Put rules for `filter`, `collect`, `project`, `coverage`, `aggregate` and
      `flattenCigar` beside their operators. Use parsed paths. Require all
      fields at open attachment points, unmodeled steps and unsupported side
      inputs. Run the pass before worker placement hides the internal steps.
      Send inferred copy lists with the fixed recipe.
- **Discarded from PR #921.** Use the pass to limit
      [CIGAR gathering](../../packages/core/src/data/columnar/transforms/flattenCigar.js).
      Read `start` and `cigar` to generate operations. Copy only `chrom` for
      depth when the filter, sort and coverage consume generated coordinates.
      Respect authored `copyFields` as an upper bound. Keep row production even
      if no inherited column survives. Avoid synthetic `project` nodes on every
      edge and unnecessary copying of immutable columns.
- **Verify** a self-contained depth pipeline with no hint, a sibling needing
  sequence and quality, aliases, grouping, zero-row output, an invalid explicit
  field and dynamic access. Compare main and worker output with the full-width
  path and inspect actual inherited columns. Measure the copied bytes avoided on
  eligible branches after removing manual hints in fixtures only.
- **Document** what the engine can infer in
  [flattenCigar](../../docs/grammar/transform/flatten-cigar.md) and which
  explicit schema restrictions still apply.
- **Commit**
  `perf(core): infer inherited CIGAR fields for closed dataflow branches`

### 5. Push static requirements into existing readers

- **Discarded from PR #921.** Feed inferred paths into the same capabilities as
      [leading project](../../docs/grammar/transform/project.md#source-pruning).
      Start with an unshared input followed by a `filter` and a field-list
      `project` before the first attachment point. The projection fixes what
      later children can read. Include the filter's reads as well as the
      projected fields. Preserve the full logical declaration for diagnostics
      and empty results. Record the request in the dataflow debug snapshot.
- **Discarded from PR #921.** [Binding](../../packages/core/src/data/columnarViewBinding.js) selects
      connections before all consumers are known. Leave the existing
      [URL identity](../../packages/core/src/data/sources/urlSource.js) based on
      authored projections and scope. Finalize inferred physical demand after
      binding and before the first load. Track it separately within the
      connection. Skip inference if loading already began, the connection can
      acquire unknown readers, or the identity cannot remain stable. Explicit
      leading projections continue to work independently.
- **Discarded from PR #921.** Let each loader choose its supported granularity.
      [BAM](../../packages/core/src/data/sources/lazy/bamWindow.js) can skip
      name, CIGAR, sequence, qualities, MD and configured tags.
      [Indexed VCF](../../packages/core/src/data/sources/lazy/tabixWindow.js)
      can skip `SAMPLES` as a group when safe.
      [Parquet](../../packages/core/src/data/formats/parquetColumns.js) can
      select top-level columns and use supported range reads. Preserve collision
      handling, missing-root diagnostics, URL fallback and metadata. Keep other
      sources conservative. No new sample-level or nested decoders.
- **Verify** compare inferred requests with explicit projections for BAM depth
  and a filter before a projection, site-only versus genotype VCF and Parquet
  with and without range support. Use instrumented decoder calls and range
  fixtures. Compare worker-resident and local sources. Ensure equivalent
  authored projections still share where supported and distinct ones cannot
  reuse incomplete data. Test a direct 1.x reader that still needs `SAMPLES`.
  Land each format only where an eligible real workload skips meaningful work.
- **Document** inferred versus authored projections in the data and project
  references. Distinguish reduced parsing from reduced network reads.
- **Commit**
  `perf(core): infer static projections for BAM, indexed VCF and Parquet`

**Decision before dynamic widening.** Measure which real projections remain wide
because another reader might attach. In the ONT probe this affected four of five
expansions. That count motivates a trial, but says little about time saved.
Compare the cost of retaining the extra columns with the first-show cost and the
number of readers disturbed by widening. Use the smallest applicable boundary. A
wider export of a retained table needs no transform replay. Replaying a retained
input needs no new source load.

## Verification and release gates

Each step should have a focused behavioral test close to the affected path. Use
the normal headless engine with real specs, and the worker fixture for
controlled dispatch order and structured cloning. Limit isolated tests to
algorithms, dependency analysis and race boundaries. Add browser coverage for
behavior requiring actual events, renderers and transfers. Revisit overlapping
tests when broadening a path.

Before enabling each broader optimization, compare against execution with full
internal columns **under the same public policy**. Compare values, order, row
counts, field presence, keys, selection membership, diagnostics, prepared
domains and indexes. Compare stable observations rather than exact allocator
numbers. Throw on invalid declared fields even when their values would have been
discarded. Include a shared table whose siblings need different public fields.
Validate zero-column rows and multiple blocks with different shapes.

For final integration, exercise the following in a browser with main and worker
placement where supported. No public example sets the experimental option.
Exercise the stricter policy from a test host only.

- [ONT pileup](../../examples/core/lazy-data/na12878-ont-pileup.json) — toggle
  clips and mismatches, zoom and pan during an outstanding request, change
  filters, pick bases and inspect the insertion expression. Compare visible
  marks, genomic labels and selections on WebGL, Canvas and the experimental
  WebGPU path where supported. Exercise one corresponding SVG export.
- [ClinVar](../../examples/docs/examples/genomic-data/clinvar-variants.json) and
  [the Parquet matrix](../../examples/docs/examples/genomic-data/bpreveal-pisa-matrix.json)
  — check search, genomic navigation and field availability. Use the small
  indexed VCF and range-response fixtures for deterministic decoder assertions.
- [App expression tracks](../../examples/app/expression-zscores.json) — check
  folded sample membership, feature aggregation, a selection, undo and bookmark
  restoration. Check a multi-view selection with different field policies.
  Retain the originating reader's requirements through replay and disposal.

Measure worker pack, post and receipt separately from graph time and source
decoding. Report cloned bytes apart from transferred buffers, avoided column
copies, decoder calls, cold first show and steady-state behavior. Use repeated
comparable windows and medians. Keep timing thresholds out of correctness tests.
Investigate regressions on small tables and full-width readers before widening
rollout. Recheck the bounded clip first, then the original browser workload.
Keep the example workaround until production verification is safe.

Run affected Vitest suites with `--reporter=agent`. At integration run
`npm test -- --reporter=agent`, `npm --workspaces run test:tsc --if-present`,
`npm run lint`, `npm run check:dependencies` and the applicable schema, browser,
documentation and release checks. Add or update a changeset for each
user-visible delivery. Review gates follow the public record contract, worker
protocol, graph replay, reader invalidation and final integration.

## Risks, decisions still needed and later work

- **Release compatibility.** If the first breaking release will be v2.0, go
  directly to its encoded-field default then. Keep the proposed intermediate
  policy as a development comparison. Avoid asking users to migrate twice or
  introducing another option. The compatible 1.x work includes `retain`, the
  testing-only embed option and internal optimizations that preserve all
  observable fields.
- **Nested shape and selection origin.** Settle the minimal representation for
  partially retained indexed arrays and for the originating unit of a persisted
  selection before enabling either narrower public policy for those cases.
  Preserve array indexing, absence and historical key behavior. Keep the
  physical path wide if accuracy is uncertain. Test that a wider backing cannot
  leak data from a sibling view.
- **Complexity limits.** A wider physical result is the safe fallback for
  unknown dependencies. Avoid a cost model, eliminating arbitrary computations,
  moving hover expressions, forcing dictionary encoding, changing worker
  placement, or adding per-frame planning. Each optional optimization should be
  removable by returning full requirements at its boundary without changing the
  public contract.
- **2.0 follow-up.** Switch the default to explicit encoded and retained fields
  and remove the testing option. Target visually encoded fields plus genomic
  context for default tooltips. Introduce `encoding.tooltip: "*"` for all public
  fields, including explicitly public underscore fields, independently of
  `retain: "*"`. Handle it before generic mark normalization. Keep generated
  coordinates formatted and engine identifiers private. Consider a separate
  semantic coordinate API later. Remove deprecated `copyFields` only with a
  separate migration decision.
- **Demand narrowing follows widening.** On hide, keep the current accepted
  window. On the next natural load, consider narrowing if no active reader needs
  those fields. Suspend and invalidate hidden readers missing required data
  until reactivation. Keep hidden producers with active dependents live. Defer
  per-sample VCF decoding, deeper Parquet projection and schema-only inputs to
  `regexFold` until their reader contracts justify them.
