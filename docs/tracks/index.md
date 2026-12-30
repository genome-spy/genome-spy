# Genomic tracks

The experimental `@genome-spy/tracks` workspace generates GenomeSpy views
from genomic files. Use `genes()` for transcripts, `bedIntervals()` for other
BigBed features and `signal()` for BigWig scores. Inspect reference bases with
`sequence()` and all six reading frames with `translation()`. Each function
returns an ordinary specification synchronously. Supply the assembly when embedding
the views. GenomeSpy fetches data as you pan and zoom.

```js
import { embed } from "@genome-spy/core";
import { signal, tracksTheme } from "@genome-spy/tracks";

const url = "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw";
await embed(container, {
    assembly: "hg38",
    config: tracksTheme,
    ...signal({ url }),
});
```

## Inspect gene annotations

The `genes()` preset draws one transcript per
[BigBed](../grammar/data/lazy/bigbed.md) record. At the beta-globin locus, several rows labeled **HBB** share exons.
Hover over a block to see the transcript ID and strand. Thick blocks show
coding sequence. Thin blocks show untranslated sequence, including the full
exons of noncoding transcripts. Arrows in the gaps show strand direction.

SNIPPET tracks/genes.js

GENERATED_EXAMPLE examples/docs/tracks/genes.json height=auto spechidden

The [GENCODE v49 annotations](https://hgdownload.soe.ucsc.edu/gbdb/hg38/gencode/)
load directly from UCSC. This file uses `geneName` for the label and `name`
for the Ensembl transcript ID. By default, `genes()` reads relative exon
starts from `blockStarts`, the field GenomeSpy uses for BED12 files without
an AutoSQL schema. GENCODE calls this field `chromStarts`, so the example
sets `offsets` explicitly.

To distinguish transcripts that share a symbol, combine both fields in a
label expression. [`compact()`](../grammar/expressions.md#compact) skips
missing values so the separator appears only when both fields have a value.
Both `genes()` and `bedIntervals()` accept a field name
or an expression that returns text. Set `label: null` to hide the labels
without changing lane height.

```js
genes({
    ...gencode,
    label: { expr: "join(compact([datum.geneName, datum.name]), ' / ')" },
});
```

### Choose a layout

The default `pack` layout [assigns lanes](../grammar/transform/pileup.md)
before splitting transcripts into exons. It reserves space to the right for
each label. As you zoom, the previous lanes stay in place until the zoom
pauses. Labels can briefly overlap or move off screen. To fit more isoforms,
use `genes({ ...gencode, layout: "squish" })`. This hides the labels and
shortens the lanes. Both layouts keep overlapping transcripts separate.
For genes and intervals, `laneHeight` sets the distance between row centers
and `maxHeight` caps the visible height before scrolling starts. Both are in
pixels. For example, `laneHeight: 24, maxHeight: 120` shows up to five lanes.

Drag vertically to scroll through dense regions. Zoom out past `windowSize`
to see the zoom hint. Inside that limit, a blank region can mean that the
file contains no overlapping transcripts.

SNIPPET tracks/genes-options.md.inc

## Inspect regulatory elements

`bedIntervals({ url })` reads a BigBed file. It requires only the three BED
coordinate fields `chrom`, `chromStart` and `chromEnd`. By default, each
record draws one continuous interval. Set `strand: true` to draw arrows
when the file includes strand information.

Choose a layout based on how much the intervals overlap.

- `pack` (default) places overlapping intervals in separate lanes. Set
  `label` to reserve space beside each interval for a field such as `name`.
- `squish` keeps overlaps separate in shorter lanes and hides the labels.
- `dense` draws a single row without labels. It works well for mostly
  disjoint intervals such as regulatory elements or chromatin states.
  Later blocks can cover earlier ones where intervals overlap.

The example below compares ENCODE candidate cis-regulatory elements (cCREs)
with the H3K27ac signal in blood. Look for red promoter-like signatures
(**PLS**) and orange or yellow enhancer-like signatures (**pELS** and
**dELS**). Hover over a block for the accession, class and score.

SNIPPET tracks/bedIntervals.js

GENERATED_EXAMPLE examples/docs/tracks/bedIntervals.json height=auto spechidden

GenomeSpy mirrors the [ENCODE BigBed file from UCSC](https://hgdownload.soe.ucsc.edu/gbdb/hg38/encode3/ccre/encodeCcreCombined.bb).
The nominal color scale maps `encodeLabel` to the five ENCODE colors.
An explicit domain keeps the [legend](../grammar/legend.md#track-like-legends)
stable even when only some classes appear in the visible region.

The color channel’s title identifies the legend when you
[collect legends](../grammar/legend.md#collected-legends) below several tracks.
To hide track legend titles, set `config.legendTrack.title` to `null`.

To use the file's RGB triples directly without a legend, set
`color: { expr: "bedColor(datum.reserved)", scale: null }`.

Both `bedIntervals()` and `signal()` accept a CSS color or a reactive value
such as `color: { expr: "trackColor" }` for a parameter named `trackColor`.
For a per-record expression, give `bedIntervals()` a color encoding with a
data type or use `scale: null` for direct colors.

To shade elements by their BED score from 0 to 1000, replace the `color`
option in the example above.

```js
bedIntervals({
    ...ccres,
    color: {
        field: "score",
        title: "BED score",
        type: "quantitative",
        scale: { domain: [0, 1000], range: ["#deebf7", "#08519c"] },
    },
});
```

### Show blocks and emphasized ranges

Set `thick: true` to draw the part from `thickStart` up to but excluding
`thickEnd` at full height, with thin flanks. This works from BED8 onward.
Set `blocks: true` to draw BED12 blocks from `blockStarts` and `blockSizes`.
If the file calls the offsets `chromStarts`, use `blocks: "chromStarts"`.
You can use either option on its own.

By default, gaps between blocks stay empty. Set `connector: "line"` to
join a record’s blocks with a thin line or `connector: "arrow"` to show
strand direction along the line. The separate `strand: true` option shapes
the blocks themselves into arrows.

The two synthetic tracks below cover the same region. Compare the thick
part of the BED8 interval with **Blocks**. The gaps stay empty even where
the thick range crosses them. Hover over any block to inspect its parent
record. Packing, labels and summit positions use the whole record.

SNIPPET tracks/blocks.js

GENERATED_EXAMPLE examples/docs/tracks/blocks.json height=auto spechidden

**Peak** has an empty thick range, so all three blocks stay at full height.
Use `genes()` for transcripts when an empty coding range means the exons
should be thin and you want strand arrows across introns. Both generators
expect one relative start and one size per block.

SNIPPET tracks/bedIntervals-options.md.inc

## Compare peak calls with signal

Set `summitOffset: "peak"` to show the called summit in a
[bigNarrowPeak](https://genome.ucsc.edu/goldenPath/help/bigNarrowPeak.html)
file. This example uses the indexed BigBed form of narrowPeak. The `peak`
field counts bases from the start of the interval. Zero marks the first base.
A value of `-1` means that no summit was called, so only the interval appears.

The dark line marks the center of the summit base. Zoom in to compare it with
the signal above. GenomeSpy reads the summit from the peak file, so the line
stays at the called position even when BigWig summaries smooth the signal.
Hover over a peak for enrichment and significance. A dash means the file
does not report that statistic.

SNIPPET tracks/peaks.js

GENERATED_EXAMPLE examples/docs/tracks/peaks.json height=auto spechidden

!!! disclaimer ""

    The [CTCF peaks](https://www.encodeproject.org/files/ENCFF651WYF/) and
    [fold change over control](https://www.encodeproject.org/files/ENCFF682MFJ/)
    come from [ENCODE K562 ChIP-seq experiment ENCSR000EGM](https://www.encodeproject.org/experiments/ENCSR000EGM/).
    See [gene annotations](#inspect-gene-annotations) for the GENCODE source.

## Compare BigBed files at one locus

[Open the interactive comparison](/docs/api/embed-examples/bedIntervals/)
to zoom between **CTCF summits** and **HBA1 blocks** at the human
α-globin locus. In the opening view, compare the two green peaks with the
red and orange elements above them. All three tracks use `bedIntervals()`
with the same x scale. The first uses a class field for color, the second
adds a summit tick and the third connects each transcript’s blocks with a
plain line.

Set **GENCODE labels** to **Both** to see each gene symbol alongside its
transcript ID. The expression reads a parameter, so changing the selection
remeasures the text and repacks the lanes using the records already in view.

SNIPPET tracks/compareBed.js

GENERATED_EXAMPLE examples/docs/tracks/compareBed.json height=auto spechidden

!!! disclaimer ""

    This example reuses the [ENCODE cCREs](#inspect-regulatory-elements),
    [K562 CTCF peaks](#compare-peak-calls-with-signal) and
    [GENCODE v49 annotations](#inspect-gene-annotations) above.

## Inspect bases and reading frames

Turn off **Show six-frame translation** to keep just the reference bases.
Lowercase letters preserve soft masking. Each arrow spans three bases and
points in the reading direction. The sign identifies the strand. The number
is the zero-based position of the leftmost base modulo three, so the lanes
stay fixed as you pan.

The translation uses the standard genetic code. Green marks ATG (`M`), red
marks a stop (`*`) and `?` indicates an ambiguous triplet. These are all
possible reading frames, independent of annotated transcripts and splicing.

SNIPPET tracks/sequence.js

GENERATED_EXAMPLE examples/docs/tracks/sequence.json height=auto spechidden

!!! disclaimer ""

    Both tracks read the same [indexed hg38 FASTA](../grammar/data/lazy/sequence.md#indexed-fasta-example)
    mirrored from UCSC.

With no URL, both generators inherit [sequence chunks](../grammar/data/lazy/sequence.md)
from their parent. This gives them one reader. Codons can span adjacent chunks
on the same chromosome. A gap or a chromosome boundary breaks the sequence.

The color scales identify bases and codon classes. To change one color and
keep the others, pass `sequence({ baseColors: { G: "#ffca62" } })` or
`translation({ codonColors: { "*": "#ff8080" } })` for stop codons.

To show either track alone, pass the file directly with `sequence({ url })` or
`translation({ url, format: "twobit" })`. Start with a narrow locus to see
individual bases. At less than one pixel per base, each track shows a zoom hint.

SNIPPET tracks/sequence-options.md.inc

For a browser with its own controls, omit the checkbox parameter and the
`visible` expression. Keep the name on the translation view and use its
visibility handle after embedding.

```js
const frames = api.views.get({ scope: [], view: "frames" });
await frames.visibility.setOverride(false);
```

## Compare signals at the same locus

The following example opens at the beta-globin locus. Drag to pan or zoom
in to inspect individual intervals. H3K27ac rescales to the visible data.
GC content and phyloP use fixed limits. Dark red bars mark negative phyloP
scores. Magenta caps mark scores outside the displayed range. They fade
in over 1% of the displayed score span beyond each limit. A GC window
at exactly 100% has no cap.

SNIPPET tracks/signal.js

GENERATED_EXAMPLE examples/docs/tracks/signal.json height=auto spechidden

Expand the generated specification to see how each view works, or open
the JSON in Playground to edit it. Each rectangle spans one interval and
runs from zero to its score. Gaps between intervals remain empty. At broader
zoom levels a [BigWig](../grammar/data/lazy/bigwig.md) score can be a mean
over bases with data, so narrow peaks may disappear.

!!! disclaimer ""

    GC content comes from UCSC's [hg38 five-base windows](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/hg38.gc5Base.bw),
    mirrored at data.genomespy.app. The other tracks load directly from UCSC's
    [ENCODE H3K27ac organ averages](https://hgdownload.soe.ucsc.edu/gbdb/hg38/encode4/regulation/organAve/)
    and [470-way phyloP](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/phyloP470way/).

## Customize a signal

Pass these options to `signal()`. Only `url` is required.

SNIPPET tracks/signal-options.md.inc

Remote BigWig and BigBed servers must allow cross-origin byte-range requests. For
[viewport autoscaling](../grammar/scale.md#viewport-autoscaling), omit
`domain`. Set `overflow: false` to hide the caps on a fixed scale. To restyle
them, set `color` and `size` in `config.style["signal-overflow"]`. The plot
clips half of each rule, so a size of 6 leaves 3 pixels visible.

For live edits, `height`, `color` and `negativeColor` also accept
[expression references](../grammar/parameters.md). Assign each added view
its own [scope](../api/views.md#mutating-views) so two copies of a signal
can use the same parameter names.

## Style a stack of tracks

Set `config: tracksTheme` on the view that contains the tracks. This gives
them default dimensions and label styles, including tracks inserted later.
When a chart sits alongside a track stack, put `config` on the stack to
keep the chart's defaults independent.

Track themes are ordinary configuration objects from `@genome-spy/tracks`.
Combine them in a [config array](../grammar/config.md#combine-configurations)
and put your overrides last. The root `theme` still selects a built-in palette.
This example gives each signal plot a height of 60 px and colors the bars
teal wherever the track leaves its color unspecified.

```js
await embed(container, {
    ...example,
    theme: "dark",
    config: [
        tracksTheme,
        {
            style: {
                "signal-track": { height: 60 },
                "signal-bar": { color: "#38afa2" },
            },
        },
    ],
});
```

An explicit `signal({ url, height: 90 })` overrides the styled height for
that plot. Without `tracksTheme`, plots with no explicit size use Core's
[view size defaults](../grammar/config.md#view-size-defaults). Packed and
squished tracks calculate their own height from the visible lanes.

### Align titles in the margin

The [CTCF example](#compare-peak-calls-with-signal) uses `figureTracksTheme`
on a light background. Titles align at the left edge, even when the score
axes have different widths. Dashed dividers span the title column and the
plots. Use `subtitle` for a unit or sample name.

```js
import { figureTracksTheme, signal, tracksTheme } from "@genome-spy/tracks";

const stack = {
    config: [tracksTheme, figureTracksTheme],
    vconcat: [
        signal({ url: atacUrl, title: "ATAC-seq", subtitle: "Read count" }),
        signal({
            url: chipUrl,
            title: "H3K27ac",
            subtitle: "Fold enrichment",
            color: "#416dc1",
        }),
    ],
};
```

The first signal inherits teal bars. The second explicitly selects blue.
To adjust all [dividers](../grammar/composition/concat.md#separators),
override `config.style.separator`.

For narrow plots or long titles, use `config: [tracksTheme, topTitleTracksTheme]`.
Each title starts at the left edge of the plot and uses the full plot width
above the track. The theme uses regular 12 px text and leaves space between
tracks without drawing dividers.

### Combine layout and axis presets

The [signal example](#compare-signals-at-the-same-locus) uses
`config: [tracksTheme, gridTracksTheme]`. You can also apply the two parts
of `gridTracksTheme` independently.

| Add after `tracksTheme` | Effect |
| --- | --- |
| `gridTrackLayout` | Join adjacent plots with a solid divider and matching borders. |
| `compactSignalAxes` | Label only the score limits using the [`igv-axis` style](../grammar/axis.md#styling). |
| `gridTracksTheme` | Apply both settings. |

For example, `config: [tracksTheme, figureTracksTheme, compactSignalAxes]`
keeps the aligned titles and dashed dividers while simplifying the signal
axes. Other quantitative plots, the genomic axis and the six reading frames
keep their usual labels.

### Style names

| Style | Applies to |
| --- | --- |
| `track` | All track plots. The default width fills the container. |
| `signal-track` | Signal plot height (76 px by default, 86 px in Figure) |
| `signal-axis` | Signal axis preset |
| `standard-signal-axis` | Grid lines and tick count for the default signal axis |
| `dense-track` | Single-row interval height (16 px by default, 18 px in Figure) |
| `sequence-track` | Reference sequence height (20 px) |
| `translation-track` | Six reading frames (102 px) or their zoom hint (20 px) |
| `track-title` | Track titles |
| `hub-track-title` | [Hub headings and subtitles](#customize-hub-track-titles) that can read the track's local metadata |
| `track-label` | Labels beside packed genes and intervals |
| `zoom-hint` | Messages shown when zoomed out |
| `signal-bar` | Signal bars |
| `signal-overflow` | Caps on bars outside the displayed range |
| `track-interval` | Interval blocks, connectors and strand arrows |
| `track-summit` | Summit ticks within intervals. Use `thickness` for the width in pixels. |
| `gene-feature` | Transcript backbones and exon blocks |
| `gene-transcript` | Transcript backbones and direction arrows |
| `gene-exon` | All exon blocks |
| `gene-cds` | Coding portions of exons |
| `gene-utr` | Untranslated portions and noncoding exons |
| `sequence-base` | Background rectangles behind the bases |
| `sequence-label` | Nucleotide letters |
| `translation-codon` | Arrows spanning each codon |
| `translation-label` | Amino acid letters |

The tracks theme lets `gene-transcript` and `gene-exon` inherit from
`gene-feature`. Both `gene-cds` and `gene-utr` inherit from `gene-exon`.
The [gene example](#inspect-gene-annotations) sets `gene-feature` to purple
and gives `gene-utr` a lighter color. Set `gene-exon` to change the blocks
without affecting the backbone.

An explicit color or color encoding takes precedence over a style. In the
[signal example](#compare-signals-at-the-same-locus), only GC content uses
`signal-bar` for its color. The [sequence example](#inspect-bases-and-reading-frames)
sets `translation-codon.headAngle` to shorten the arrowheads. The color
encodings still distinguish the four bases and highlight starts and stops.

### Resize packed labels

Packed genes and intervals use `track-label` for both the text mark and
[`measureText`](../grammar/transform/measure-text.md). Define a size parameter
at the root to change both tracks while the browser is running. This snippet
uses the locus and shared axis from the gene example and the `ccres` settings
from the regulatory elements example.

```js
const api = await embed(container, {
    ...example,
    params: [{ name: "labelSize", value: 12 }],
    config: [
        ...example.config,
        { style: { "track-label": { size: { expr: "labelSize" } } } },
    ],
    vconcat: [
        genes(gencode),
        bedIntervals({ ...ccres, layout: "pack", label: "encodeLabel" }),
    ],
});

api.params.get("labelSize").setValue(16);
```

When the size changes, GenomeSpy measures the labels again and repacks the
features. Packed lanes stay 18 px apart. The editor uses 9–16 px text to leave
room between rows.

## Try the editor

[Open the genome browser example](/docs/api/embed-examples/signalTracks/).
The [scale bar](../grammar/scale.md#responsive-genomic-scale-bars) and
[cytobands](../examples/genomic-data/cytobands.md) are hand-authored views.
They share the same locus scale as the generated tracks, so the bar shows
the genomic distance at the current zoom level.

- Use **Theme** to compare **Tracks**, **Tracks + Grid**,
  [**Tracks + Figure**](/docs/api/embed-examples/signalTracks/?theme=figure)
  and [**Tracks + Top titles**](/docs/api/embed-examples/signalTracks/?theme=top).
  Switching reloads the example and resets the editor.
- Choose **CTCF peaks** to compare the summit ticks with the K562 signal.
- Choose **HBB bases** to see how the start codon on the reverse strand
  lines up with the coding region. Hide **Six frames** to keep only the
  reference bases above the transcripts.
- Return to **β-globin** and choose **Pack** for ENCODE cCREs. Drag
  **Label size** to resize labels on both annotation tracks. Add a second GENCODE
  track to see it inherit the current size and colors.

**Save stack** and **Restore stack** keep your track settings for the session.
**Generated JSON** includes the current locus, track order, visibility and
styles. Signals inherit height and color until you override them in the editor
or supply a color in a preset. Paste the JSON into Playground to edit the layers directly. The data files
are still loaded from their original URLs.

### Add tracks from a UCSC hub

Open **UCSC track hub** in the editor and choose **Load hg38 tracks** to
browse the [refTSS hub](https://hgdownload.soe.ucsc.edu/hubs/reftss/hub.txt).
Add **refTSS4.1** at the β-globin locus to see transcription start sites
colored by strand. Or choose [VISION footprints](https://hgdownload.soe.ucsc.edu/hubs/vision/VISION_stamTracks/hub.txt),
search for `K562` and select a threshold to narrow the results. The editor
adds only the tracks you choose, even when a hub marks others as visible.

Several tracks can share a label. Expand **Source & JavaScript** to copy
a lookup using the exact UCSC track ID for that hub and assembly.

Browsing the catalogue reads only hub metadata. The editor checks the
BigBed header when you add a track. A hub might declare BED12 even when
the file has only nine standard fields. The editor reports the difference
and uses the fields in the file.

To perform the same check in JavaScript, pass the selected entry and its
schema to `resolveBigBed()`. Apply any display overrides to the resulting
preset.

```js
import { bedIntervals, inspectBigBed } from "@genome-spy/tracks";
import { loadHub, getTrack, resolveBigBed } from "@genome-spy/tracks/ucsc";

const url = "https://hgdownload.soe.ucsc.edu/hubs/reftss/hub.txt";
const hub = await loadHub(url, "hg38");
const track = getTrack(hub, "refTSS4.1");
if ("bed" in track) {
    const schema = await inspectBigBed(track.url);
    const result = resolveBigBed(track, schema);
    if ("reason" in result) throw new Error(result.reason);
    if (result.unfiltered) throw new Error(result.warnings.join(", "));
    if (result.preset.kind === "bedIntervals") {
        const view = bedIntervals({ ...result.preset, layout: "pack" });
    }
}
```

You can also call `inspectBigBed(url, { signal })` on a standalone file.
It returns the standard BED column count (`definedFieldCount`) and total
column count (`fieldCount`). The `fields` array lists the AutoSQL columns in
order. Without AutoSQL, `fields` is `null`. Inspection reads the header and
chromosome index independently of the visible locus. Skip this step if you already
know the fields. The provisional `track.preset` uses only the declaration.
Resolve against the header to enable automatic item colors, blocks and thick
ranges. If the file declares BED12 but its AutoSQL schema is missing or
lacks paired block arrays, the resolver returns a reason. You can still
call `bedIntervals()` directly when you know the fields.

The reader supports multi-file hubs and `useOneFile on`. It selects the
requested assembly, follows nested `trackDb` includes, and resolves paths
relative to the file that declares them. Use `hub.tracks` to browse the catalogue.
Each entry keeps its source, ancestor groups, subgroup assignments and
visibility. For example, `track.subgroups.cell` in a hub with a `cell`
subgroup gives the raw `value`, its display `label` and the subgroup `title`.
`getTrack(hub, id)` throws for an unknown ID. A known but unsupported
track has a `reason` instead of a preset.

| UCSC type | Generator | Display |
| --- | --- | --- |
| `bigWig` | `signal()` | RGB `color` and `altColor`. Fixed `viewLimits` must include zero. Automatic limits apply to each track separately. |
| `bigBed` | `bedIntervals()` | Dense, pack or squish. BED4 or wider can show `name` labels in pack mode. BED6 or wider can use `colorByStrand`. BED8 or wider can emphasize a range. BED12 shows disjoint blocks. |
| `bigNarrowPeak` | `bedIntervals()` | Inspection requires a numeric `peak` offset in column ten. |
| `bigGenePred` | `genes()` | Inspection checks the transcript fields and selects `chromStarts` or `blockStarts`. Dense maps to squish. |

For packed tracks with [UCSC label settings](https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html#labelFields),
`labelFields` lists the available fields in display order. `defaultLabelFields`
selects which ones to show. The resolver uses the first available field if
the selection is absent and hides labels for `none`. It warns about missing
columns and arrays. When combining fields, it skips missing values, keeps
zero and joins the parts with `labelSeparator` (default `/`).

For ordinary BigBed intervals, the resolver checks for at least nine
standard BED columns and a scalar AutoSQL field named `reserved` or
`itemRgb` in column nine. With that field, [UCSC item colors](https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html#itemRgb)
work as follows.

- `itemRgb on` uses the file's colors, even with a fixed `color`. Missing
  colors use the fixed color or black. Zero means black.
- `itemRgb off` disables file colors. A strand or fixed color still applies.
- Without `itemRgb`, a strand or fixed color takes precedence. Otherwise
  the resolver uses the file's colors.

The editor packs tracks with `full` visibility and lists display differences
in `warnings`. It does not apply UCSC record filters. When the reader detects
a filter default such as `filter.score 400`, it sets `unfiltered: true` and
the editor offers **Add unfiltered**. A list of available choices such as
`filterValues.class` alone leaves **Add** unchanged. Check the original hub
for other restrictions.

Hub metadata and track files must allow cross-origin requests from the embedding site.
An entry can be listed even if its data server blocks range requests.

### Customize hub track titles

Use a preset from `@genome-spy/tracks/hubs` to pair a hub URL with a
formatter for its naming conventions. Choose `refTss`, `vision` (VISION
footprints), `methBase` (legacy MethBase) or `encodeIntegrative`.

```js
import { signal } from "@genome-spy/tracks";
import { vision } from "@genome-spy/tracks/hubs";
import { labelTracks, loadHub } from "@genome-spy/tracks/ucsc";

const hub = await loadHub(vision.url, "hg38");
const rows = labelTracks(hub, vision.format);
const { track, trackInfo } = rows.find(
    ({ track }) => track.id === "CD19+-DS17186_DNaseI_per_nt_Observed"
);
const view = signal({ ...track.preset, trackInfo });
```

Each row contains the original `track`, its formatted `trackInfo` and a
`shared` flag that warns when different labels refer to the same file.
For BigBed tracks, pass `trackInfo` after inspecting the file, as in
`bedIntervals({ ...result.preset, trackInfo })`.

The theme chooses the heading from the track's local `trackInfo` parameter.
Tracks and Grid show **CD19+ DNase I observed**. Figure adds **StamLab,
DS17186** when the row is tall enough. With Top titles, **B cells CD19+
DNase I per nt (observed)** appears above the plot. Without a theme,
the view keeps the compact heading.

To pin the compact heading in every theme, pass `title: trackInfo.compactTitle`
to the generator. Explicit `title` and `subtitle` options always win. Set
either to `""` to clear just that part. A tall signal track can also
accommodate [line breaks](../grammar/title.md#margin-titles) in a long
heading, for example `title: "Methylation, Mouse\nFront Cortex Non Neuron\nFemale12Mo"`.

To choose different content, append a style override to the stack's
`config` array. This one keeps the compact heading and shows the original
hub label underneath it.

```json
{
  "style": {
    "hub-track-title": {
      "text": { "expr": "trackInfo.compactTitle" },
      "subtitle": { "expr": "trackInfo.shortLabel" }
    }
  }
}
```

The parameter also keeps the original labels, groups and subgroups.
Check the file identifiers when several tracks have the same heading.
For example, the ENCODE Integrative formatter reads the accession from
the signal file name and keeps all input accessions for derived cCRE regions.

#### Write a formatter

For a hub that reuses short labels such as “Reads” for several tissues,
pass your own formatter to `labelTracks()`. This example uses a `tissue`
subgroup and returns `undefined` to keep the generic heading when the
subgroup is missing.

```js
function formatTrack(track, defaults) {
    const tissue = track.subgroups.tissue?.label;
    if (!tissue) return;
    return {
        ...defaults,
        title: tissue + " " + track.title,
        fullTitle: tissue + " " + (track.description || track.title),
        subtitle: track.id,
    };
}

const customRows = labelTracks(await loadHub(myHubUrl, "hg38"), formatTrack);
```

The formatter's `title` becomes `trackInfo.compactTitle`. If you omit
`fullTitle`, the compact heading works in both layouts.

### Run locally

The package is private to the repository while its API evolves. To experiment
locally, run the following from the GenomeSpy checkout with dependencies installed.

```sh
npm -w @genome-spy/embed-examples run dev
```

Open `/signalTracks/` on the printed development URL. Edit
the generators in `packages/tracks/src/` or the examples in
`examples/docs/tracks/`.
