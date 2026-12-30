# A standard library of genomic tracks for GenomeSpy

## What we want to make easy

A researcher with a BigWig URL should be able to put a useful signal track
beside gene annotations in a few lines of JavaScript. They should also be able
to inspect the result, edit a layer in Playground and combine the track with a
view we never anticipated.

Keep `@genome-spy/tracks` an optional library of typed functions that return
ordinary GenomeSpy views. The same functions should serve a standalone embed,
the GenomeSpy App and eventually an opinionated, embeddable genome browser.
The browser can choose defaults, manage sessions and offer a track picker
while still accepting hand-authored GenomeSpy views.

## Where the prototype stands

The [private workspace](../../packages/tracks/package.json) exports
[`signal()`](../../packages/tracks/src/signal.js),
[`genes()`](../../packages/tracks/src/genes.js),
[`bedIntervals()`](../../packages/tracks/src/bedIntervals.js),
[`inspectBigBed()`](../../packages/tracks/src/inspectBigBed.js), and
[`sequence()` and `translation()`](../../packages/tracks/src/sequence.js). The API and visual
defaults are still experimental. The status below describes the tracks branch.

| Milestone | Status | What remains |
| --- | --- | --- |
| 1. BigWig and the authoring workflow | Working | Keep the editor and docs usable as the library grows. |
| 2. Genes, intervals and peaks | Working for selected schemas | [Resolve BED fields, colors and blocks](intervals-bigbed-plan.md) across the three presentations. |
| 3. JSON authoring | Expanded JSON works | Decide whether to support compact generator imports. |
| 4. UCSC hubs | Working prototype | Translate more BigBed settings and report differences that affect interpretation. |
| 5. More track families | Reference tracks in the editor | Try interaction arcs and shared signal displays after the interval work. |

To try it, run `npm -w @genome-spy/embed-examples run dev` and open
`/signalTracks/`. At the hg38 beta-globin locus, switch ENCODE to **Pack**,
change **Label size**, add a second GENCODE track and inspect **Generated JSON**.
The [Tracks page](../../docs/tracks/index.md) pairs each runnable example with
its generated view and a Playground link.

## Proposed first release

Ship a useful set of typed generators, runnable examples and editable JSON.
Keep the hub adapter experimental and document its supported subset. The
milestones below describe areas of work that can ship independently.

- Keep the existing five generators usable from a direct URL, in the mixed
  editor and after JSON export. Verify that editing, inserting and removing
  one track preserves its siblings and locus.
- Prioritize the [first two interval milestones](intervals-bigbed-plan.md#delivery)
  for reliable field selection, item colors and discontinuous features.
  Require the supported cases to agree with the documented examples. If a
  hub setting would change which records appear or hide a real gap, surface
  the limitation before insertion.
- Publish a small compatibility table with the examples. Distinguish exact
  mappings, approximations and unsupported cases. Recheck the public API,
  dependency boundaries and packaging before publishing the private workspace.

The [hg38 survey](journal.md#public-hg38-hub-survey) found just 37 entries
outside the four currently recognized types, yet 29 hubs requested per-item
colors. Improving BigBed displays helps more of this sample than adding
another file type. Private files and other assemblies will have a different mix.

Full UCSC compatibility is a longer-term goal. Compact JSON imports, a GSB
product, local file management, density summaries and additional track families
can ship independently. The selector stays in the embed example. It exercises
the headless API and does not commit GSB to a UI or a persistence format.

## Prototype the typed JavaScript API first

Typed JavaScript gives editors completion and static checks for each generator's
options. It also lets a generator omit a whole transform or layer when a feature
is disabled. Keep GenomeSpy parameters for values that change in the running
view. Reconsider templates if the same conditional structure becomes easy to
express and validate in the grammar.

A call such as `signal({ url })` works in an initial `vconcat` or in a running
embed. This example assumes the host has a concat named `tracks`.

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
- **Separate file format from presentation.** A BigBed may describe intervals,
  peaks or transcripts. Offer convenient defaults for common formats and let
  callers select the appropriate interpretation. Take inspiration from
  [igv.js track options](https://igv.org/doc/igvjs/tracks/Tracks/). Require
  explicit knowledge of the schema before assigning biological meaning or units.
- **Keep hub support optional.** The [UCSC adapter](../../packages/tracks/src/ucsc.js) discovers tracks
  asynchronously, resolves URLs and translates supported settings into generator
  options. Preserve grouping and provenance for hosts, following the example of
  [JBrowse hub connections](https://jbrowse.org/jb2/docs/config/ucsctrackhubconnection/).
  Direct URLs must work without the adapter. Keep browser controls, session
  storage and a curated catalogue outside the generators.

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

The [editor](../../packages/embed-examples/src/signalTracks/index.js) starts
with an empty `vconcat`. The host owns the assembly, initial locus, explicitly
typed shared locus scale and shared axis. Removing the last track leaves the
coordinate system in place. Each track keeps its own vertical scale. Independent
color scales let the cCRE legend coexist with signed signals.

Use the [view mutation API](../../docs/api/views.md#mutating-views) at the
granularity of one generated subtree. Give each copy its own scope. The editor
demonstrates three kinds of change.

- **Edit a value in place.** Change a signal's height or colors through its
  handle. Change a root parameter to restyle all gene models or resize all
  packed labels, including those on tracks inserted later.
- **Replace a subtree when its structure changes.** Changing annotation layout
  adds or removes layers and transforms. The editor removes and reinserts that
  track at the same index and scope in one transaction. Switching between
  automatic and fixed signal limits currently also requires replacement.
- **Manage the stack in the host.** Move or hide an instance to keep its state.
  Removal lets [Core dispose the subtree](../../packages/core/docs/architecture/views-and-dataflow.md#dynamic-view-lifecycle).
  Save ordered settings, visibility and shared style values for the session.
  Restore with fresh handles. The JSON export includes the current locus and
  concrete control values so the visualization works outside the editor.

Keep this boundary when a track grows to include several coordinated views,
such as coverage and a read pileup. They should move and disappear together.

## Shared styles and reactive layout

Use [named styles](../../docs/tracks/index.md#style-a-stack-of-tracks) in the
host's root `config.style`. The [composable themes prototype](#composable-themes-prototype)
supplies shared defaults through `tracksTheme`. A host can change one role
across the stack. Explicit encodings and options remain authoritative.

- `track-title` uses Core's reserved space on the left. Hosts can change the
  placement for the entire stack. `zoom-hint`, `track-signal` and
  `track-interval` cover shared hints, signal bars and interval features.
- `gene-feature` colors a whole model. Later styles refine the transcript
  backbone, exons, coding segments or UTRs. The
  [gene example](../../examples/docs/tracks/genes.js) changes the model color
  and lightens the UTRs without duplicating exon geometry.
- Both [`measureText`](../../docs/grammar/transform/measure-text.md) and the
  label mark use `style: "track-label"`. Core resolves the style in the
  transform's scope ([#923](https://github.com/genome-spy/genome-spy/pull/923)).
  Put shared typography above both consumers. A child-only override can make
  the rendered text disagree with the width reserved by the parent.

The editor binds `track-label.size` to `{ expr: "labelSize" }`. Changing the
parameter remeasures text and repacks features. Font family, weight and style
remain static. Horizontal packing responds to the new widths, but packed lanes
stay 18 px apart. The editor limits the slider to 9–16 px. Check larger fonts
and line spacing before promising arbitrary label sizes.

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
confirmed range reads and two scoped copies of a small file in Chromium,
Firefox and WebKit with no `baseUrl`. A nonempty `baseUrl` exposes a bug in
[`concatUrl`](../../packages/core/src/utils/url.js), which prefixes the
`blob:` URL with the base directory. Address this in Core before relying on
local files in a browser. Defer the picker and session UI. Large files and
separate indexes still need testing.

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
- Keep each example in one [runnable module](../../examples/docs/tracks/).
  The editor imports its presets. [Docs preparation](../../scripts/prepare-track-docs.mjs)
  executes the generators, stages the source and expanded JSON, and derives
  option tables from JSDoc. Zensical embeds and Playground use that same JSON.
  Playground can load the result without the tracks package.
- Follow the [shared example conventions](../../examples/README.md). Reuse
  existing mirrors, use small local fixtures for regression tests and allow
  direct range reads from suitable public UCSC files for interactive demos.
  Check provider terms, credit sources, load on demand and mirror permitted data
  when reproducibility or traffic warrants it. Keep remote hub discovery out of
  the documentation build.

## A path to JSON-only authoring

The editor and docs already give JSON authors the expanded specification.
The open question is how to invoke a generator directly in JSON. The syntax
below is a proposal. It is not part of the current grammar.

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

## Milestones and findings

### 1. Prototype BigWig from JavaScript through Playground

The [signal proof of concept](signal-track-poc.md) established the workflow
from a typed call to a running embed and editable JSON. The
[example](../../examples/docs/tracks/signal.js) combines GC content with a
fixed percentage scale, H3K27ac with viewport autoscaling and signed phyloP
scores. Each bar spans the original interval and meets the zero baseline.
Gaps stay empty. A fixed domain must include zero.

The editor can switch scale modes by replacing the view. This recreates the
source and the preset limits can cause a jump. The proposed
[Core domain override](https://github.com/genome-spy/genome-spy/issues/910)
would let a user freeze the current range in place for comparison across loci.

### 2. Make annotations and genes work together

#### Transcripts

Keep each BED12 or bigGenePred record on its own lane when
it overlaps another isoform. Assign lanes before flattening paired exon offsets
and sizes. Draw directed introns and split each exon into disjoint coding and
untranslated segments. Painting a full thin exon under its coding part darkened
subpixel features. Noncoding exons stay whole. Gene unions and representative
transcript selection would require explicit biological choices.

Defaults matter even within a file family. BED12 uses `blockStarts` by
default. The GENCODE v49 example sets `offsets: "chromStarts"` and
`label: "geneName"`. Its `name` field identifies the transcript and `name2`
is a UCSC identifier. The options keep this knowledge out of the generator.

#### Intervals

The [intervals and BigBed plan](intervals-bigbed-plan.md) covers the next
iteration and the UCSC compatibility target. This section records today's
behavior.

BED3 coordinates suffice. Labels, strand arrows, color and
tooltips are opt-in. The [ENCODE example](../../examples/docs/tracks/bedIntervals.js)
uses ordinary `bedIntervals()` with a nominal scale on `encodeLabel`. The
explicit domain keeps all five classes visible in the legend while panning.
Keep the channel title so collected legends identify their tracks. This
example needs no cCRE-specific generator.

The [blocks example](../../examples/docs/tracks/blocks.js) combines
`blocks` for BED12 with `thick` for BED8 and wider. Both options are
independent. Each record occupies one lane across gaps. An empty thick
range keeps generic features at full height and leaves noncoding exons
thin. Both generators pair offsets and sizes with `flatten` and compute
the block boundaries with ordinary formulas.

A file with only provider RGB values can use `bedColor(datum.reserved)`
and `scale: null`. RGB alone cannot tell a reader what the colors mean.
[The proposed `scale.labelRange`](https://github.com/genome-spy/genome-spy/issues/912)
would let an author supply display labels for legends and tooltips. Until then,
use a known category field when the legend needs meaningful names.

#### Shared layout and zoom

The [BigBed helpers](../../packages/tracks/src/bigBed.js)
keep windowing, packing, scrolling and label placement together. The
[interval generator](../../packages/tracks/src/bedIntervals.js) builds
blocks, connectors and summits. The [gene preset](../../packages/tracks/src/genes.js)
supplies transcript names, styles, sorting, tooltip and noncoding behavior.
Generic intervals can opt into a line or strand arrows between blocks.

| Layout | When to use it | Work performed |
| --- | --- | --- |
| Pack | Overlaps and optional labels | Sort and assign lanes, reserving trailing space only for nonempty labels. |
| Squish | Many overlapping features | Assign shorter lanes without text measurement or labels. |
| Dense | Mostly disjoint intervals such as cCREs | Draw a single row directly from BED coordinates. Later features can cover earlier ones. |

Pack anchors labels at feature ends. Sort by genomic coordinates with a stable
tie breaker when available. Project the measured width and both gaps into bases
only after sorting. A pan at constant scale needs no new projection for the
same data. During zoom, keep the old lanes until the scale settles for 120 ms.
Labels can overlap briefly. This works without lane animations. Revisit
quantization only if profiling or interaction tests justify it.

The viewport-derived y domain keeps offscreen records from adding a scrollbar
when the visible lanes fit. The scrolling viewport caps at 180 px. Beyond
the BigBed window, a zoom hint distinguishes unavailable detail from a
loaded region with no records.

The BigBed tracks use two ordinary [layers](../../docs/grammar/composition/layer.md).
The inclusive `showDetail` condition matches the reader's loading limit and
controls the layout. A [transitioned parameter](../../docs/grammar/parameters.md#numeric-transitions)
cross-fades the hint and features. Both content and viewport height collapse
immediately above the limit so the hint stays in view even after scrolling.

Opacity alone does not suspend dataflow. Keep the source window limit and cap
the projected bases per pixel to avoid repeated repacking when zooming farther
out. Reserve [multiscale](../../docs/grammar/composition/multiscale.md) for
resolution-dependent views such as sequence letters.

#### Core fixes already on master

A null label measures zero pixels
([#916](https://github.com/genome-spy/genome-spy/pull/916)). The
[BigBed reader](../../packages/core/src/data/sources/lazy/bigBedWindow.js)
preserves RGB triples in BED item color fields even when AutoSQL declares an
integer. Missing strings and numeric values can be represented as `null` and
`NaN` respectively, keeping numeric columns in typed arrays
([#917](https://github.com/genome-spy/genome-spy/pull/917)). Packing skips
both gaps for a zero-width label. The interval generator still handles
both symbolic and numeric strands pending
[consistent strand representation](https://github.com/genome-spy/genome-spy/issues/459).

#### Verification so far

[Headless SVG tests](../../packages/tracks/src/bigBedTracks.test.js)
cover exon boundaries, lane reuse, missing labels, the inclusive zoom limit,
strand arrows, item colors and the dense legend. A pair of intervals fits in
one lane at 9 px and needs two at 16 px. The [signal tests](../../packages/tracks/src/signal.test.js)
cover signed bars, scale limits and theme inheritance. In the live editor,
shared settings survived insertion, save and restore. The five documentation
examples and an exported six-track stack validated against Core's schema.

#### Peak summits

The [K562 CTCF example](../../examples/docs/tracks/peaks.js) aligns indexed
narrowPeak calls with their fold-change signal and GENCODE annotations.
`bedIntervals({ url, summitOffset: "peak" })` adds a marker layer. The example
supplies field-specific tooltips. A dedicated generator would duplicate the
existing window, layout and color options.

Filter invalid offsets on the marker layer only. A peak with no summit still
occupies its lane. The summit is at the center of the base at
`chromStart + peak`, even when the displayed BigWig signal uses summaries.
SVG tests exercise both ends of a peak in all three layouts.

An explicitly vertical [tick](../../docs/grammar/mark/tick.md) inherits the
packed lane or spans the dense row. One marker layer covers all three layouts.

### 3. Decide how JSON authors invoke generators

Compare the five generators before committing to shared options. Prototype
the [import proposal](#a-path-to-json-only-authoring) separately if it fits
them. Require equivalent JS and JSON output at startup
and after insertion, including two scoped copies with independent parameters.
Test a host without the generator, document compatibility and demonstrate
exporting a generator-free spec. Keep hub work independent of this decision.

Tentative commit if adopted
`feat(core): resolve registered view generators at import sites`

### 4. Load an unfamiliar UCSC hub

Expose an optional `@genome-spy/tracks/ucsc` entry point. The host supplies
a hub URL and assembly, and receives a serializable catalogue with provenance,
group paths, subgroups and either typed generator options or a reason a track
cannot be added. Preserve the [earlier catalogue experiment](https://github.com/genome-spy/genome-spy/tree/95f6e96ec39701d22b2608f4aeee838f6e9a9eae/packages/tracks)'s
distinction between source metadata and display. Avoid URL-specific profiles.
No Core changes, implicit track activation or hub dependencies in generators.

Use the MIT-licensed [@gmod/ucsc-hub](https://github.com/GMOD/ucsc-hub-js)
parser for hub, genome and track stanzas. Resolve includes before the parser
discards them. Resolve relative URLs against the declaring response, retain
only HTTP(S) resources and bound recursive includes. Keep inheritance across
files, including composite, view and supertrack ancestry. Report missing
assemblies and invalid hierarchies. Show unsupported leaf types alongside
supported ones. Remote metadata is untrusted text, never an expression or HTML.

Start with bigWig, bigBed, bigGenePred and bigNarrowPeak. Map a documented
subset of [trackDb settings](https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html)
including labels, visibility, colors and compatible signal limits. Report
lossy settings. The existing hg38 editor owns filtering, track choice and
insertion into the shared scale. Export expanded views so the result can run
without the hub reader. Document CORS requirements and unsupported settings.

Keep the catalogue plain data. Resolve a track by its exact UCSC identifier
within one hub and assembly, even when labels repeat. Preserve the raw subgroup
assignments and resolve display labels from each composite's definitions. The
[example picker](../../packages/embed-examples/src/signalTracks/hubPicker.js)
tries [JBrowse-style metadata filters](https://github.com/GMOD/jbrowse-components/blob/main/website/docs/user_guides/basic_usage.md#filtering-tracks)
and offers copyable JavaScript for a selected entry. A future browser owns
selection UI and search behavior. The optional reader stays headless.

On Add, inspect the selected BigBed file and [resolve the preset](intervals-bigbed-plan.md#resolve-fields-before-generation)
against its header. The picker keeps the result for repeated insertions.
Export and restore use only the resolved options.

The [offline tests](../../packages/tracks/src/ucsc.test.js) cover nested
includes, inheritance and exact lookup after serialization. The editor loads
refTSS, VISION footprints and MethBase through the same reader. See the
[journal](journal.md#ucsc-track-hubs) for the direct comparison, ENCODE
observations and remaining limits.

Tentative commit `feat(tracks): import common UCSC hub tracks`

### 5. Extend coverage where real examples justify it

After item colors and BED blocks, use this order for experiments. Revisit
it as private datasets and other assemblies expose different needs. Each
experiment should end in a runnable example and documented limits.

| Order | Experiment | Reuse and decision |
| --- | --- | --- |
| 1 | [bigInteract](https://genome.ucsc.edu/goldenPath/help/interact.html) | Try two anchors and a Core link mark with GeneHancer or RefSeqFE. Verify offscreen endpoints, interchromosomal records and picking. |
| 2 | [multiWig](https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html#multiWig) | Compose signal layers with one y domain. Compare observed and expected VISION signals. Preserve individual leaves and investigate stacking separately. |
| 3 | VCF sites | Use the [indexed VCF source](../../docs/grammar/data/lazy/vcf.md). Check one-based positions, indels, multiallelic records and explicit indexes before tackling sample matrices. |
| 4 | BAM reads and coverage | Start from the [alignment example](../../examples/docs/examples/genomic-data/bam-read-alignments.json). Test CIGAR gaps and bound work at high depth. |
| 5 | Hi-C | Adapt the [triangle example](../../examples/docs/grammar/data/lazy/hic-triangle-track.json). Check shared navigation, resolution and normalization. |
| 6 | [bigBarChart](https://genome.ucsc.edu/goldenPath/help/barChart.html) | Pair score arrays with category metadata. Compare grouped bars and a heatmap with a consistent category order. |

Keep VCF and BAM on the roadmap for local research data even though the
survey found no VCF tracks and only ten BAM entries. Pursue bigLolly,
bigRmsk and comparative alignments as separate displays when an example
justifies the work. Share the BigBed reader where the file format allows it.

Compare a composed browser view with the
[existing example](../../docs/examples/genomic-data/genome-browser.md),
including a custom authored view alongside the generated tracks. Verify
alignment, hover targets and zoom transitions in a browser and inspect
representative SVG output for marks shared across renderers.

Before adding BAM or Tabix tracks, verify local range reads on a large file
and check explicit data and index URLs under a nonempty `baseUrl`. Cover
the URL resolution issue from the BigWig experiment in Core and test that
relative remote paths still resolve correctly.

#### Exercise the mixed stack in the embed editor

Keep the existing editor as the host. Add the paired K562 signal and peak
calls, the two reference tracks and hand-authored scale bar and cytoband views. Use
chromosome, gene, peak and base shortcuts on the same hg38 scale. Reuse
the docs examples and the existing view mutation API. Keep the picker,
bookmarks and settings local to this example.

The editor shares a single FASTA reader across independent reference tracks.
Moving, hiding and removing one preserves the other. The exported JSON
recreates hidden and repeated tracks at the current locus without the editor.
The live reader can still fetch bases after both views are removed. See the
[browser checks](journal.md#mixed-genome-browser-stack) for the tradeoff.

Tentative commit `feat(embed-examples): explore a mixed genome browser stack`

#### Reference sequence and translation

Generate `sequence()` and `translation()` as separate sibling views. Hosts can
omit translation altogether or toggle it without rebuilding the bases.
Use the same indexed FASTA or twoBit source options for standalone views.
When composed, let both views inherit one lazy source on the parent. Keep
assembly, domain, view names and visibility controls in the host.

Both views use `flattenSequence.start` to emit chromosome positions. The
translation uses `unitsPerPixel('x')` for height, outlines and label opacity.
The translation window groups bases by chromosome and checks the distance
to the third base. A single lookup gives both readings. Folding them into
`strand` and `aminoAcid` lets one arrow and one label layer draw all six lanes.
See the [generator comparison](journal.md) for the visual checks.

The [runnable example](../../examples/docs/tracks/sequence.js) controls
translation with a checkbox. An embedder using visibility overrides must omit
the expression on `visible`. The two mechanisms are mutually exclusive.
The [headless test](../../packages/tracks/src/sequence.test.js) covers both
strands, gaps, adjacent chunks and a chromosome boundary. In Chromium, hiding
and restoring translation reclaimed the space without another FASTA request.

## Decisions to revisit

- The [BigBed inspector](../../packages/tracks/src/inspectBigBed.js) uses
  the public BBI reader. Revisit [buffering the first range](journal.md#bigbed-schema-discovery)
  if repeated reads delay insertion on high-latency hosts.
- For broad views, evaluate exposing
  [BigWig summary extrema](../../packages/core/src/data/sources/lazy/bigWigWindow.js)
  and reading BigBed density summaries. A mean can hide peaks. Downloading all
  intervals to compute an overview can cost too much. Use an honest zoom hint
  where no suitable summary exists.
- Treat stacked signals with unequal boundaries, weighted categorical coverage
  ([#821](https://github.com/genome-spy/genome-spy/issues/821)), genotype
  matrices ([#812](https://github.com/genome-spy/genome-spy/issues/812)), CRAM
  and further display modes as follow-ups. Propose independent Core work when a
  concrete track exposes a generally useful missing capability.

## Figure theme and style revisions

1. Keep the existing generators and Core grammar. Separate grid layout from
   the signal axis preset, rename the bar style to `signal-bar` and allow
   subtitles. Let authors adjust lane dimensions and categorical ranges in
   the generators, which own packing and the meaning of each color.
2. Match the margin titles example in a scoped `figureTracksTheme`. Use the
   same generated views for each preset. Keep user overrides last and keep
   unedited signal defaults out of the editor's exported views.
3. Check title and axis layout, separator spans and style inheritance with
   headless views and a browser. Verify the docs examples and JSON export
   against the Core schema. Document the style rename and theme combinations.

## Composable themes prototype

The stack sets shared defaults once. An author can then select a built-in
theme at the root and override individual styles. Core remains independent
of the tracks package.

1. **Combine defaults in Core** ([#1111](https://github.com/genome-spy/genome-spy/pull/1111)).
   Accept `config` arrays at roots, nested views and import sites. Each array
   merges left to right into one scope. Keep existing built-in names and
   host theme options. The experiment with a registry and inline root
   themes was dropped because ordinary config objects work on any subtree.
2. **Size plots with named styles** (`feat(core): size views from named styles`).
   Like Vega-Lite's `src/config.ts`, Core already distinguishes continuous
   and discrete view defaults. Let explicitly referenced view styles supply
   width and height before those generic defaults. Reuse View's dimension
   and expression machinery. Explicit sizes still win. Keep style resolution
   out of renderers. Verify a composed view, local overrides and reactive
   sizing without changing unstyled views or chrome.
3. **Apply the tracks theme** (`feat(tracks): share track defaults through a theme`).
   Export a sparse plain config. Move fixed heights out of generated specs.
   Let unthemed plots use normal Core sizing. Keep calculations involving
   scroll limits and lane counts in generators if moving them would couple
   a theme to internal parameters. Avoid fixed foreground colors that defeat
   dark themes. Export the same config array used in the editor, with
   current values for editable settings. Verify the docs examples,
   label packing, signal resizing, and adding tracks after embedding.

Generator registration and URL-based theme loading are outside this prototype.

### Compact grid layout

Stack `gridTracksTheme` over `tracksTheme` to remove gaps, draw solid dividers
and reuse Core's `igv-axis` for signal limits. Move signal grid defaults to
a named axis style so the theme can hide grids without changing the domain.
Keep the locus axis and translation frames readable. Verify the signal
example and dynamically inserted tracks in the editor.

Follow Vega-Lite's `config.concat.spacing` convention. Core's `GridView`
already owns spacing and separator geometry. Read scoped concat defaults
there, preserve explicit properties including `separator: false`, and leave
surround layout alone. Test zero spacing and separator overrides with SVG.
Document the config and add the theme to the tracks guide. The shared
configuration has no dependency on the track generators.

### Custom hub headings

Expose the existing catalogue labelling step in `@genome-spy/tracks/ucsc`
with an optional per-catalogue callback. Offer reusable conventions separately
in `@genome-spy/tracks/hubs`. Each picker selects its own list of named URL
and formatter pairs.
Avoid global registration so two editors can label the same hub differently.
Keep the original catalogue, BigBed resolution and Core unchanged. The callback
returns data for the existing track generator, including an optional expanded
heading. Check generic fallback, copied metadata, shared files and the three
existing examples. Document the callback in the tracks guide.

Promote refTSS, VISION and legacy MethBase and add ENCODE Integrative.
Read file identifiers from the linked file, preserving combinations of
inputs for derived regions. Verify the four formatters on hg38 catalogues
and exercise picker selection with custom and built-in descriptors. Compare
the DNA and RNA metadata across browsing paths before adding more presets.

### Theme-selected heading text

1. **Core** (`feat(core): resolve title text from styles and config`). Make
   `Title.text` optional. Reuse the existing style order in `titleView.js`
   for both display and `View.getTitleText()`. Require an explicit title
   declaration. Collapse empty headings and subtitles independently for
   literal and computed text, as merged in #1117. Bind
   expressions in the consuming view as subtitles already do. Test ordinary
   titles, scoped siblings, omitted declarations, reactive fitting, facets,
   schema and docs. Keep this commit independent of Tracks.
2. **Tracks** (`feat(tracks): let themes choose compact or full hub headings`).
   Preserve standalone compact text via a generated fallback and select
   `trackInfo.fullTitle` above the plot. Keep catalogue labels in
   `trackInfo` and reserve generator `title` and `subtitle` for explicit
   overrides. Keep generic tracks free of hub expressions. Test promoted and custom
   formatters, dense intervals and signal titles. Replay the 16-track
   stack at two widths with all four themes and inspect the results.
   Document the behavior and any limits in the guide.

Reuse normal styles and the existing per-track parameter. Avoid a special
fallback property or a new expression scope. The key risks are losing a
standalone title, masking overrides, or leaking another track's metadata.
Leave hub resolution conveniences and browser UI out of this change.
