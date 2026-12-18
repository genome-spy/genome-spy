# Data source documentation

All five milestones and the review follow-up are complete. The split kept
the eager and lazy overview URLs. The BAM page is now Read Alignments.
The loader implementations and public types are unchanged.

## Final review

- Corrected the documented BAM window and the source-specific debounce
  defaults. The GFF3 example and its browser test now set `debounce` because
  the legacy `debounceDomainChange` option has no effect.
- Clarified which readers attach template fields and when a failed download
  or file open can be skipped. A later range read can still fail a window.
- Replaced repeated example headings on grouped pages with descriptive
  headings so HTML and exported Markdown agree. Retained the grouped
  parameter IDs and redirected legacy bookmarks for moved sections.
- Verified all 60 original heading targets, including the 14 lazy parameter
  links, and all 16 Playground example references. The site build, focused
  tests and GFF3 browser tests passed.

The browser checks covered the indexed FASTA request threshold, filtering
the five BigWig tracks to a single sample, and the fields and transforms in
the BED, BigWig, ClinVar, HCC1954 and GENCODE examples. The earlier BAM
compatibility policy in `d3c29d4b9` still applies. The reader changes tracked
by #460 and #812 remain separate from this documentation work.

The references address two common starting points.

- **I have a file or a dataset.** Which declaration should I write, and what
  else do I need to serve alongside it?
- **I found a source through search or the schema.** What does one record
  represent, which fields can I encode, and what changes when I zoom?

This pass covers [Data Input](../../docs/grammar/data/index.md), the eager and
lazy references, and the [multiple-file guide](../../docs/grammar/data/multi-url.md).
It excludes loader changes, new datasets, new macros and a second navigation
redesign. Keep the existing public source set. The legend sources marked
`@internal` in [data.d.ts](../../packages/core/src/spec/data.d.ts) stay internal.

## Give each page one job

| Page | Reader's decision | Content it owns |
| --- | --- | --- |
| Data Input | Which source fits my data? | Rows and fields, inheritance, overrides, and a short chooser linking to the exact section |
| Eager overview | How do I supply the data? | `values`, `url`, `name`, `sequence`, one declaration per form, relative URL and named dataset scope |
| Loading and Parsing Files | How will this file turn into rows? | Format inference, headers, field types, compression, URL lists, manifests and progress |
| Genomic Formats and Arrow and Parquet | Which fields and constraints come with this format? | Format-specific decoding, coordinate conventions, supported encodings and examples |
| Lazy overview | What causes a request or a new result? | `data.lazy.type`, source directory, scale dependencies, window limits, prefetch, progress and published metadata |
| Lazy detail pages | How do I use this particular source? | Required inputs, returned data, source-specific behavior, parameters and a working example or configuration fragment |
| URL Templates and Multiple Files | How do I select and identify multiple inputs? | URL expansion, tagging, limits, index pairing, error handling and reactive selection |

### A short chooser

Start Data Input with a small `data` example and the inheritance rule. Then
route readers by the task, with linked source names. For example, these rows
solve cases where a filename alone gives an ambiguous answer.

| I have | I need | Start here |
| --- | --- | --- |
| A BED file | All intervals and their labels | [Eager BED](../../docs/grammar/data/eager/genomic-formats.md#bed) |
| A BigWig file | Signal values at the current zoom level | [BigWig](../../docs/grammar/data/lazy/bigwig.md) |
| A FASTA | One record per sequence | [Eager FASTA](../../docs/grammar/data/eager/genomic-formats.md#fasta) |
| A reference genome | Bases around the current locus | [Indexed FASTA or 2bit](../../docs/grammar/data/lazy/sequence.md) |

Also route inline or app-supplied rows, numeric sequences, tabular files,
intervals, signals, reads, annotations, matrices, generated guides and
per-sample files. Keep the full format and type lists in the two overviews.
Pair WIG with BigWig and BED with BigBed as different input formats requiring
different files. Avoid implying that changing a type converts the file.

Define eager and lazy by how the source selects data. Eager sources can reload
when a URL expression changes, and a sequence can regenerate. Parquet can read
selected columns. Lazy sources include scale-derived rows without a network
request. Explain these distinctions once, where readers first choose a source.

## A predictable reference layout

Follow the nearby [FlattenCigar](../../docs/grammar/transform/flatten-cigar.md)
pattern of a short introduction, output, parameters and example. Use the same
reading order for each source within a grouped page. Prefer a sentence for a
simple answer and a table when readers need to look up individual fields.

1. **Purpose and setup.** Lead with the exact discriminator and the unit of
   data. State the required file, index, assembly, server or scale. Show the
   smallest valid JSON fragment containing `data` early, especially when the
   full example hides its spec. Label fragments that require App state or
   declared parameters. Omit a second snippet when the existing one suffices.
2. **Returned data.** Describe one row before transforms. Give exact field
   names, important types, missing values and coordinate conventions. For
   variable schemas explain how names are obtained. For nested records show
   the path to one useful value. For tiles link to the raster tile contract.
3. **Behavior that changes interpretation.** Explain only relevant constraints,
   such as summary bins, zoom thresholds or projection. Use a descriptive
   subheading for substantial topics. Link to shared explanations.
4. **Parameters.** Keep `SCHEMA` immediately below its heading. Preserve
   existing explicit IDs on grouped pages. Defaults and option descriptions
   belong in the specification JSDoc. Eager formats can use a short explanation
   of `format` where no dedicated schema block exists.
5. **Example.** Say what to inspect or try and what to expect. Keep the
   `EXAMPLE` and its data attribution together. Link to a curated walkthrough
   for full visualization design. A focused static example is sufficient when
   an embed would need a new dataset or application context.

Use the established page titles and stable topic anchors. Keep `Parameters`
and `Example` at H2 for standalone lazy sources and H3 within a grouped
source. Use sentence case for new descriptive headings. Avoid empty headings,
repeated parameter tables, and a mandatory five-section template for short
entries. Keep parser links when they define the returned structure. Remove
incidental dependency version stamps after checking attribution obligations.
Preserve dataset credits, processing notes and use limitations.

### Pilot the layout on BED and BigWig

Use the [BED track](../../examples/docs/grammar/data/eager/bed.json) to show
how `chromStart` and `chromEnd` become interval endpoints and `name` labels
rows. A reader arriving directly at BigWig should see what a signal row
contains and how to request it.

```json
{
  "data": {
    "lazy": { "type": "bigwig", "url": "signal.bw" }
  }
}
```

Trace `chrom`, `start`, `end` and `score` through the
[GC content track](../../examples/docs/grammar/data/lazy/bigwig-gc-content.json).
Explain what a summary mean represents and invite readers to zoom in to see
finer detail. Keep the example and attribution together after the parameter
block. Use the FASTA pair to illustrate the choice between whole sequences
and indexed retrieval.

## Completed milestones

### 1. Make source selection reliable

Commit `docs: guide readers from their data to a source`.

- Rewrite the three entry pages around the chooser and linked directories.
  Remove repeated introductory lists. Distinguish numeric `sequence` from
  reference bases. Show complete JSON fragments without ellipses.
- In the lazy overview separate fixed windows, adaptive signal resolution,
  matrix tiles and scale-derived data. Distinguish visible and published
  intervals. Scope `loadedDomain` to sources that provide it. Point to the
  [minimal entry point](../../docs/api/embedding.md#minimal) once.
- Verify against [URL](../../packages/core/src/data/sources/urlSource.js) and
  [sequence](../../packages/core/src/data/sources/sequenceSource.js) reactivity,
  `LazyDataParams` and the registered sources. Trace the BED, BigWig and FASTA choices
  above, a named dataset update and a custom axis from Data Input to the
  correct reference. Preserve overview anchors used by incoming links.

### 2. Establish the format and field conventions

Commit `docs: clarify file parsing and genomic record fields`.

- Complete the BED and BigWig pilot. Order Loading and Parsing
  Files from one file and its field types through compression, lists,
  manifests and progress. Move inline text parsing caveats beside the shared
  parsing rules and link back. Keep the distinction between `baseUrl` and a
  manifest's own location.
- For WIG, BED, BEDPE and FASTA make actual output fields easy to find.
  Contrast `chromStart` with `start`, paired endpoints with single intervals,
  and sequence identifiers with locus chunks. Retain sentinel conversions
  and the BED color example. Separate Arrow and Parquet decoding constraints
  from optional preparation advice. Link to [source pruning](../../docs/grammar/transform/project.md#source-pruning).
- Verify with the format readers under `packages/core/src/data/formats/`,
  existing parser tests, the BED item colors example and BigWig GC
  content. Check that the example encodings use the documented output fields.

### 3. Standardize the remaining signal, sequence, alignment and guide references

Commit `docs: standardize lazy source setup and returned data`.

| Sources | Highest priority for the content pass |
| --- | --- |
| Indexed FASTA and 2bit | Compare a separate `.fai` with the embedded index. Explain when bases appear. Remove the fixed three-chunk promise. |
| BigWig and FigWig | Compare per-file signals with tracks in a file. Place the missing-base mean example before the FigWig schema. Separate Core configuration from App filtering. |
| BigBed | Explain AutoSQL and the BED fallback. Identify the fields used in the cCRE example. |
| Tabix TSV | Add a headerless TSV fragment with `columns` and `parse`. Describe the first column and chromosome prefixes. |
| Read Alignments | Keep the BAM field table, optional tags, projection and links to alignment transforms. |
| Juicer and HiGlass | Contrast a file with a tileset. Explain assembly, tile fields and resolution before the projection examples. Keep normalization constraints specific to Juicer. |
| Axis ticks, axis genome and scale groups | State which scale supplies the rows, what changes on zoom and how to keep an outline from expanding its own domain. |

Check the readers and focused tests under
[lazy sources](../../packages/core/src/data/sources/lazy/). In particular,
`intervalUrlSource.js` accepts spans **at most** `windowSize`. Reconcile
conflicting schema descriptions in `data.d.ts` for the affected readers.
Tabix TSV uses `parse ?? "auto"`, so its `null` behavior differs from eager
text parsing. Verify both paths before sharing advice. Check the sequence
track at the window boundary. Keep all existing grouped parameter and example
anchors.

### 4. Connect multiple-file workflows

Commit `docs: clarify URL templates and index pairing`.

- In the multiple-file guide compare a fixed list, `urlsFromFile` and a
  template. Explain which inputs allow multiple resolved files, which require
  a single URL, and where `indexUrl` belongs. Use the URL types in
  `data.d.ts` and [descriptor resolution](../../packages/core/src/data/sources/urlDescriptor.js).
- Keep the `tabix` index example focused on TSV files and their companion
  indexes. Keep App-only sample state explicitly scoped.
  Link here from relevant source pages instead of repeating template rules.
- Check the examples for a single index pair and a sample-dependent list.
  In the existing five-track App example, filter samples and confirm that
  the displayed rows retain the documented sample identity.

### 5. Document VCF and GFF3 compatibility

Commit `docs: explain VCF sample calls and nested GFF3 features in 1.x`.

Keep both formats discoverable in the source directories. Reserve examples
of their parser-specific structures for their own references. Keep visible
warnings near the start of each affected entry, including eager VCF. Explain
what can break in 2.0 without promising replacement fields or a migration API.

- **VCF.** Cover whole-file and indexed setup, `.tbi` pairing, `CHROM`,
  one-based `POS` and `offset: 1`. Show a named sample lookup and explain
  why the keyed `SAMPLES` object complicates genotype matrices. Check eager
  HCC1954 and indexed ClinVar against the shared parser and verify the effect
  of a leading `project` on indexed reads. Track [#812](https://github.com/genome-spy/genome-spy/issues/812).
- **GFF3.** Trace one gene through `child_features`, `flatten` and `project`
  in the GENCODE example. Explain coordinates and how to distinguish shared
  children from accidental duplicates when counting features. Check the
  transformed rows as overlapping marks can hide repeated data. The future
  hierarchy is undecided in [#460](https://github.com/genome-spy/genome-spy/issues/460).

## Decisions

- Keep related formats together so readers can compare them directly. A page
  per discriminator would separate close alternatives and lengthen navigation.
  A single exhaustive capability matrix would duplicate the specification.
- Keep the BAM compatibility guidance separate. The VCF and GFF3 proposals
  concern different records.
- If an example exposes a runtime defect, record it separately. Do not change
  loader behavior to fit the prose. Correct misleading generated descriptions
  at their source and rebuild affected artifacts.

## Completion checks

- A reader can choose a declaration, identify required inputs, name a usable
  output field and predict the result of zooming without opening Core code.
  Try both direct search entry and navigation from Data Input.
- Run `npm run build:docs` and the Markdown extension tests. If specification
  JSDoc changes, regenerate the schema before the docs build. Inspect changed
  generated files. [Type links](../../scripts/generate-doc-types.py) depend on
  exact eager headings and the heading immediately preceding each schema.
- Check incoming links, overview fragments, grouped anchors, Playground
  example targets, Markdown exports and `llms.txt`. Account for all 14 lazy
  schema blocks and 15 eager/lazy embeds plus the multiple-file App example.
  Check authoring snippets in context and preserve example provenance.
