# A standard library of genomic tracks for GenomeSpy

## What we want to make easy

A researcher with a BigWig URL should be able to put a useful signal track
beside gene annotations in a few lines of JavaScript. They should be able to
inspect the result, change how a layer works in Playground, and combine it with
a visualization we never anticipated. Today even conventional tracks require
familiarity with lazy sources, genomic coordinates, layout and semantic zoom.

Build `@genome-spy/tracks` as an optional library of typed functions that return
ordinary GenomeSpy views. The same functions should serve a standalone embed,
the GenomeSpy App and eventually an opinionated, embeddable genome browser. The
first public demonstration should show a real locus, aligned tracks and the code
that produced them.

Start from master. Keep the
[earlier catalogue experiment](https://github.com/genome-spy/genome-spy/tree/95f6e96ec39701d22b2608f4aeee838f6e9a9eae/packages/tracks)
as a source of examples, field interpretations, units and provenance. Recheck
those assumptions against the files we use. Aim to support an unfamiliar hub
before investing in a collection of hand-tuned presets for individual URLs.

## Prototype the typed JavaScript API first

The prototype exports `signal` and `genes`. The simplest signal call,
`signal({ url })`, should produce a useful track. The same view should work in
an initial `vconcat` or in a running embed. This proposed example assumes the
host already has a concat named `tracks`.

```js
import { signal } from "@genome-spy/tracks";

const tracks = api.views.get({ scope: [], view: "tracks" });
const gc = signal({
  url: "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw",
  title: "GC content (%)",
  domain: [0, 100],
});
const handle = await api.views.insert(tracks, gc, { scope: "gc-content" });
```

- **Keep track types out of Core.** Each generator is a pure, synchronous
  function taking one typed options object and returning one ordinary
  [Core view](../../packages/core/src/spec/view.d.ts). Both input and output
  must survive a JSON round trip. No callbacks, DOM, network access or
  registration are needed to generate a view. Document options in JSDoc and
  reuse Core types so editors can suggest options and catch mistakes.
- **Keep customization legible.** Try options for meaningful parts such as
  labels, exons or strand arrows. Omit disabled parts entirely. Borrow the idea
  of expanding a shorthand into ordinary layers from
  [Vega-Lite composite marks](https://github.com/vega/vega-lite/tree/v6.4.3/src/compositemark).
  Share calculations when useful and keep the resulting view easy to follow.
- **Name styles by role across track types.** When a track has a title, emit
  `title: { text: title, style: "track-title" }`. Leave typography, placement
  and spacing to GenomeSpy's [themes and configuration](../../docs/grammar/config.md).
  The built-in style reserves space to the left. Hosts can override
  `config.style["track-title"]` once to overlay titles on the plots or choose
  another layout for the whole stack. Reuse the same style name wherever
  generators share a visual role.
- **Separate file format from presentation.** A BigBed may describe intervals,
  peaks or transcripts. Offer convenient defaults for common formats and let
  callers select the appropriate interpretation. Take inspiration from
  [igv.js track options](https://igv.org/doc/igvjs/tracks/Tracks/). Require
  explicit knowledge of the schema before assigning biological meaning or units.
- **Keep hub support optional.** A separate UCSC adapter handles asynchronous
  discovery, resolves URLs and translates supported settings into generator
  options. Preserve grouping and provenance for hosts, following the example of
  [JBrowse hub connections](https://jbrowse.org/jb2/docs/config/ucsctrackhubconnection/).
  Removing this adapter should leave every generator and Core unchanged. Browser
  controls, session storage and a curated catalogue are separate projects.

## When to specialize a track

1. **Discover the source when necessary.** A hub declaration or explicit options
   may already identify the schema. If a BigBed file's AutoSQL fields determine
   whether to draw exon blocks, an optional asynchronous inspection step can
   supply that information before generation. Keep the resolved options
   serializable. Avoid guessing the schema from the first visible records, which
   may be sparse or absent.
2. **Choose structure once.** The generator chooses data definitions,
   transforms, layers and tooltip fields from those options. A structural change
   can produce a new view. An explicit configuration should work offline through
   generation and require no preliminary requests.
3. **Adapt the existing view as data changes.** Use Core parameters, expression
   references, transforms and scales for live controls, label placement,
   semantic zoom and
   [viewport autoscaling](../../docs/grammar/scale.md#viewport-autoscaling). Use
   [source metadata](../../docs/grammar/data/lazy/index.md#loaded-window) to
   distinguish unloaded regions from empty results or limit expensive BAM
   detail. The last published window can include prefetch or lag the viewport.
   Panning and new data should leave the view hierarchy intact.

## Dynamic tracks are a primary use case

The host owns the assembly, initial locus, track order and shared axis. Give the
mutable `vconcat` an explicitly typed shared locus scale so navigation survives
removal of the last track. A track joins that scale without changing its
settings and keeps its vertical scale local.

Use the existing [view mutation API](../../docs/api/views.md#mutating-views).
Even a coverage plot and read pileup together should insert, move and disappear
as one subtree. Give repeated instances distinct scopes and use the returned
handles for controls. Hide a track to retain its state. Remove it to let
[Core dispose the subtree](../../packages/core/docs/architecture/views-and-dataflow.md#dynamic-view-lifecycle).
Hosts can persist ordered options, instance identities and user choices, then
rebuild with fresh handles. Keep this policy outside the generators.

## Opening local files

The eventual genome browser should let users browse local files without
uploading them. Keep the generator input serializable. The host can turn a
selected `File` into a temporary [object URL](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/blob)
and pass it to the same `signal({ url })` function used for remote data.
Core handles random access as the user navigates.

- The host owns the URL. Keep it alive while any track needs it, including
  hidden tracks and duplicates. Revoke it after the last use or on teardown.
- A saved session should identify the files to reconnect. On restore, ask the
  user to reselect missing files and create fresh URLs. A JSON export with
  `blob:` URLs alone cannot reopen the files in another session.
- For BAM, Tabix and indexed FASTA, let the user select the companion index
  and pass its own `indexUrl`. Appending a filename suffix to an object URL
  cannot locate another file.

The [local BigWig experiment](signal-track-poc.md#local-bigwig-experiment)
supports keeping the current API. Defer the file picker and session UI until
the browser work. Revisit direct file handles if large-file tests reveal a
limitation of object URLs.

## The quality bar for each track

Hand-author the ideal specification first. Review the rendered track, exported
JSON and generator source together before adding more options.

- Check dense and sparse regions, narrow and wide layouts, light and dark
  themes, and zooming from an overview to individual features. Make missing
  data, unloaded detail and zero values distinguishable. Use compact labels with
  legible units and put repeated axes and legends under host control. In a
  stack, a reader must be able to tell the ENCODE registry from a K562 track
  even where the marks look identical.
- Give layers meaningful names. Share encodings at their natural parent and omit
  unused branches. Use comments in JavaScript and native `description` fields in
  the exported spec to explain decisions such as assigning lanes before
  expanding exons. A reader should be able to edit a layer without tracing the
  generator.
- Keep each example in one runnable module. Use it directly in a local Vite
  gallery and execute it during
  [docs asset preparation](../../scripts/prepare-docs-assets.mjs). Show its
  source beside the live [Zensical embed](../../packages/doc-embed/README.md).
  Let readers reveal the generated JSON and open that exact spec in Playground.
  Generate option documentation from the types. Playground needs no JS runtime
  for generators.
- Follow the [shared example conventions](../../examples/README.md). Reuse
  existing mirrors, use small local fixtures for regression tests and allow
  direct range reads from suitable public UCSC files for interactive demos.
  Check provider terms, credit sources, load on demand and mirror permitted data
  when reproducibility or traffic warrants it. Keep remote hub discovery out of
  the documentation build.

## A path to JSON-only authoring

The prototype lets JSON authors copy the expanded specification. Once several
generators have established useful option types, evaluate a compact form for
authors who want to invoke the same functions in JSON. The syntax below is a
proposal. The JavaScript prototype requires no grammar changes.

```json
{
  "name": "gc-content",
  "import": { "generator": "tracks.signal" },
  "args": {
    "url": "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw",
    "title": "GC content (%)",
    "domain": [0, 100]
  }
}
```

- A host could register trusted functions per embed and ship compatible
  generator versions with its runtime. JSON would select a known name, never
  load executable code. This avoids coordinating independently hosted template
  URLs with Core releases.
- Explore resolving generators alongside
  [existing imports](../../packages/core/src/view/viewFactory.js) for both
  startup and live insertion. Use `args` for construction and preserve
  [import semantics](../../docs/grammar/import.md) for scopes, `params`,
  visibility, configuration and eligible transpositions.
- Derive each distribution's schema and autocomplete from the same registered
  names and option types. Make unknown generators and invalid arguments easy to
  diagnose. Keep the compact form for editing and offer expansion to ordinary
  JSON for Playground, sharing and archival without a generator dependency.
  Check that expansion preserves instance identity and scope.

## Proposed milestones

### 1. Prototype BigWig from JavaScript through Playground

See the [signal track PoC](signal-track-poc.md) for the first implementation.

Add the workspace, a BigWig generator, a runnable gallery entry and the first
Tracks page in Zensical. Start with GC content and a second signal with a
different scale. Demonstrate a fixed domain and viewport autoscaling. Verify
editor suggestions, rejection of invalid options, and equivalent rendering after
a JSON round trip. Open the generated spec in Playground and edit it.

Adapt the
[view mutation example](../../packages/embed-examples/src/viewMutationApi/index.js)
into a small track picker. Start empty, add two instances, pan, change one
instance's parameter, reorder, hide, show and remove tracks. Confirm the other
instance stays independent, the last removal preserves the locus and a removed
handle becomes stale. Restore the composition from saved options. Use this demo
to evaluate the API before expanding the library.

Tentative commit
`feat(tracks): generate BigWig signal views and demonstrate them in the docs`

### 2. Make annotations and genes work together

Design packed BigBed intervals, narrow peaks with summits, and BED12 or
bigGenePred transcripts with strand arrows, exons, coding regions and labels.
Start with `pileup`, multi-field `flatten`, `arrow`, `rect` and `text`. Current
Core returned numeric block arrays for the UCSC bigGenePred and adult-heart
transcript examples. Verify exon coordinates and lane membership with fixtures.

Fix [BigBed decoding](../../packages/core/src/data/sources/lazy/bigBedWindow.js)
separately before promising provider colors. The fast parser interpreted
`255,0,0` as `2545960` in the ENCODE registry. Check strand handling across
parser paths against
[#459](https://github.com/genome-spy/genome-spy/issues/459). Show a composed
gene, peak and signal example with one axis and inspect label collisions while
panning and zooming.

Tentative commits `fix(core): preserve BigBed item colors` and
`feat(tracks): compose intervals, peaks and transcript models`

### 3. Decide how JSON authors invoke generators

Compare the BigWig and annotation APIs before committing to shared options.
Prototype the import proposal separately if it fits both. Require the JS and
JSON forms to produce equivalent views at startup and after insertion, including
two scoped copies with independent parameters. Test a host without the
generator, document compatibility and demonstrate exporting a generator-free
spec. Keep hub work independent of this decision.

Tentative commit if adopted
`feat(core): resolve registered view generators at import sites`

### 4. Load an unfamiliar UCSC hub

Evaluate [@gmod/ucsc-hub](https://github.com/GMOD/ucsc-hub-js) for parsing.
Handle assembly selection, includes, relative data and index URLs, inherited
settings, labels, visibility, colors and signal limits. Preserve composite and
supertrack membership. Document the supported
[trackDb settings](https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html)
and report unsupported types or settings without silently misrepresenting them.

Test a small local hub with inherited settings and nested paths. Demonstrate
selecting and rendering supported tracks from an independent public hub with no
per-URL code. Compare the same file loaded directly and through the hub.

Tentative commit `feat(tracks): import common UCSC hub tracks`

### 5. Extend coverage where real examples justify it

Prioritize reference sequence and cytobands, VCF sites, BAM reads and coverage,
then interactions and triangular Hi-C maps. Deliver each family with its own
example and documented limits. Compare a composed browser view with the
[existing example](../../docs/examples/genomic-data/genome-browser.md),
including a custom authored view alongside the generated tracks. Verify
alignment, hover targets and zoom transitions in a browser and inspect
representative SVG output for marks shared across renderers.

Before adding BAM or Tabix tracks, verify local range reads on a large file
and check explicit data and index URLs under a nonempty `baseUrl`. Cover
the URL resolution issue from the BigWig experiment in Core and test that
relative remote paths still resolve correctly.

Tentative first commit `feat(tracks): add reference sequence and cytoband views`

## Decisions to revisit

- Do explicit options and hub declarations cover our first examples? Add a
  header inspection API only for a demonstrated need. Check the cost of
  duplicate header reads before deciding where to cache metadata.
- For broad views, evaluate exposing
  [BigWig summary extrema](../../packages/core/src/data/sources/lazy/signalWindow.js)
  and reading BigBed density summaries. A mean can hide peaks. Downloading all
  intervals to compute an overview can cost too much. Use an honest zoom hint
  where no suitable summary exists.
- Treat stacked signals with unequal boundaries
  ([#821](https://github.com/genome-spy/genome-spy/issues/821)), genotype
  matrices ([#812](https://github.com/genome-spy/genome-spy/issues/812)), CRAM
  and further display modes as follow-ups. Propose independent Core work when a
  concrete track exposes a generally useful missing capability.

## Transcript prototype (first part of milestone 2)

Add a synchronous `genes()` generator to the private tracks package. Keep
each BED12 or bigGenePred record as one transcript, including noncoding
isoforms. Start with UCSC-style pack and squish. Defer synthetic gene unions,
representative transcript selection, broad-scale landmarks and additional
formats. Use a real hg38 BigBed with an explicit label field in the example.

- Sort linearized genomic starts and break ties deterministically. In pack,
  measure labels once and reserve space at the right of each transcript,
  following the projected-label pileup example. Debounce projection changes
  while zooming, keeping the previous lanes during motion. Squish omits text.
  Avoid viewport-clamped labels that require repacking on each pan.
- Assign lanes before flattening paired exon offsets and sizes. Draw directed
  introns and split each exon into disjoint thin untranslated and thick coding
  segments. This avoids double painting when narrow blocks are translucent.
  Keep transcript identity and strand available on hover. Use track-title,
  bounded vertical scrolling and the host's shared locus axis.
- Use Core's existing multiscale stages to show the BigBed window limit when
  zoomed out. Check exact threshold behavior, empty data, scrolling and
  inactive layout work. Record limitations here. Keep changes to Core
  separate and defer zoom quantization and animated lane changes.
- Verify JSON round trips and decoded fixtures in a headless view, including
  opposite strands, overlapping isoforms, partial coding blocks and empty
  coding ranges. Exercise an hg38 signal and transcripts together in the
  embed example, including dynamic insertion, layout replacement, removal,
  sparse and dense loci, zoom and pan. Publish the runnable source and
  expanded spec in Zensical. No migration or Core API changes.

Tentative commit `feat(tracks): add packed and compact BigBed transcripts`.

### Findings from the prototype

The [generator](../../packages/tracks/src/genes.js) uses the file's decoded
numeric strand and paired block arrays. The [GENCODE v49 example](../../examples/docs/tracks/genes.js)
uses `geneName` for the symbol. In that file `name2` is a UCSC identifier.
Pack measures labels once per load and reprojects them after 120 ms of zoom
inactivity. Both modes use a viewport-derived index domain for the y scale.
Sizing by the full loaded window added a scrollbar at the beta-globin locus
even when every visible transcript fit. The viewport domain fixes that while
leaving the pileup independent of pan.

[Multiscale](../../packages/core/src/view/multiscale.js) works for the hint,
with three limitations worth revisiting in Core if they recur.

- Stops use units per pixel. The BigBed limit is a span in bases, inclusive,
  whereas a transitioned detail stage uses a strict comparison. The generator
  converts units and adjusts the stop on the detail side of the boundary.
  A span metric with explicit boundary semantics would simplify the spec.
- Stages share layout. The generator must collapse content and viewport
  height together above the limit, or the hint can be outside the scrolled
  viewport. Check whether other uses need independent stage sizing.
- Stage opacity does not suspend dataflow. The source enforces its own
  window limit and the generator caps the projected bases per pixel to avoid
  repeated repacking when zooming farther out. Consider a general activity
  signal if profiles show expensive work in inactive stages.

## BigBed intervals (second part of milestone 2)

### Preserve BED item colors in Core

The mirrored ENCODE cCRE file declares the ninth column as `uint reserved`
but contains both BED-style comma-separated RGB triples and potentially
numeric values. The fast [window reader](../../packages/core/src/data/sources/lazy/bigBedWindow.js)
must preserve triples as strings and keep integers numeric, like the existing
GMOD schema parser. Keep row and native block reads equivalent, including the
next AutoSQL field. Scope the special case to the ninth BED field with a
conventional item color name. Keep the existing strand types until #459 is
settled. Check a representative decoded window and document how to use
`bedColor()`. No new grammar, operator or renderer changes.

Tentative commit `fix(core): preserve RGB triples in BigBed item color fields`.

### Display intervals with genes and signals

Add typed synchronous `intervals({ url })` for standard BigBed coordinates.
BED3 needs no optional fields. Opt in to a label field, strand arrows,
and colors or tooltips from additional columns. Use ordinary Core color and
tooltip definitions for score scales and provider RGB via `bedColor()`.
Accept the current string and numeric strand representations without changing
other consumers. Keep BED12 transcript structure in `genes()` and leave
narrowPeak summits for the next iteration.

Reuse the tested BigBed window, multiscale hint, viewport sizing, lane
packing and label measurements from `genes()` inside the tracks package.
Keep the shared code specific to these two generators. Sorting must work
without a name column. Pack reserves label space only when requested.
Squish draws shorter lanes without labels. Use the existing track-title role.
Keep both generators independently usable and their output readable.

Use the mirrored ENCODE registry at the beta-globin locus. Show its accession,
classification, score and original colors. Add a live documentation example
with generated JSON and demonstrate changing layouts, removing, restoring
and exporting intervals alongside GENCODE and BigWig in the existing editor.
Verify offline BED3, labeled and stranded BED records, score colors and
overlaps via headless rendering. Check both gene layouts after extraction,
the editor and docs in a browser, and generated JSON against Core's schema.

Tentative commit `feat(tracks): add packed BigBed intervals and an ENCODE example`.
