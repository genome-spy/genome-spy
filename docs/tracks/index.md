# Genes, intervals and signals

The experimental `@genome-spy/tracks` workspace generates GenomeSpy views
from genomic files. Use `genes()` for transcripts, `intervals()` for other
BigBed features and `signal()` for BigWig scores. Each function returns an
ordinary specification synchronously. Supply the assembly when embedding
the views. GenomeSpy fetches data as you pan and zoom.

```js
import { embed } from "@genome-spy/core";
import { signal } from "@genome-spy/tracks";

const url = "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw";
await embed(container, { assembly: "hg38", ...signal({ url }) });
```

## Inspect gene annotations

Each row of the [BigBed](../grammar/data/lazy/bigbed.md) file describes one
transcript. At the beta-globin locus, several rows labeled **HBB** share exons.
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

### Choose a layout

The default `pack` layout [assigns lanes](../grammar/transform/pileup.md)
before splitting transcripts into exons. It reserves space to the right for
each label. As you zoom, the previous lanes stay in place until the zoom
pauses. Labels can briefly overlap or move off screen. To fit more isoforms,
use `genes({ ...gencode, layout: "squish" })`. This hides the labels and
shortens the lanes. Both layouts keep overlapping transcripts separate.

Drag vertically to scroll through dense regions. Zoom out past `windowSize`
to see the zoom hint. Inside that limit, a blank region can mean that the
file contains no overlapping transcripts.

SNIPPET tracks/genes-options.md.inc

Use [named styles](../grammar/config.md#named-styles-and-resets) to match the
track to your theme. For example, `config.style["gene-exon"] = { color: "#8171ac" }`
changes the color of both coding and untranslated blocks. The arrow, hint and
title use `arrow-transcript`, `zoom-hint` and `track-title`.

## Inspect regulatory elements

The only columns `intervals({ url })` needs are `chrom`, `chromStart` and
`chromEnd`. Each record draws one block. Set `strand: true` to draw arrows
when the file includes strand information.

Choose a layout based on how much the intervals overlap.

- `pack` (default) places overlapping intervals in separate lanes. Set
  `label` to reserve space beside each block for a field such as `name`.
- `squish` keeps overlaps separate in shorter lanes and hides the labels.
- `dense` draws a single row without labels. It works well for mostly
  disjoint intervals such as regulatory elements or chromatin states.
  Later blocks can cover earlier ones where intervals overlap.

The example below compares ENCODE candidate cis-regulatory elements (cCREs)
with the H3K27ac signal in blood. Look for red promoter-like signatures
(**PLS**) and orange or yellow enhancer-like signatures (**pELS** and
**dELS**). Hover over a block for the accession, class and score.

SNIPPET tracks/intervals.js

GENERATED_EXAMPLE examples/docs/tracks/intervals.json height=auto spechidden

GenomeSpy mirrors the [ENCODE BigBed file from UCSC](https://hgdownload.soe.ucsc.edu/gbdb/hg38/encode3/ccre/encodeCcreCombined.bb).
The nominal color scale maps `encodeLabel` to the five ENCODE colors.
An explicit domain keeps the [legend](../grammar/legend.md#track-like-legends)
stable even when only some classes appear in the visible region.

The color channel’s title identifies the legend when you
[collect legends](../grammar/legend.md#collected-legends) below several tracks.
To hide track legend titles, set `config.legendTrack.title` to `null`.

To use the file's RGB triples directly without a legend, set
`color: { expr: "bedColor(datum.reserved)", scale: null }`.

You can also pass a CSS color or map a field to color. For example, to
shade elements by their score on the BED scale from 0 to 1000, replace
the `color` option in the example above.

```js
intervals({
    ...ccres,
    color: {
        field: "score",
        title: "BED score",
        type: "quantitative",
        scale: { domain: [0, 1000], range: ["#deebf7", "#08519c"] },
    },
});
```

SNIPPET tracks/intervals-options.md.inc

## Compare signals at the same locus

The following example opens at the beta-globin locus. Drag to pan or zoom
in to inspect individual intervals. GC content uses a fixed percentage
scale. The other tracks rescale to the visible data. Orange bars mark
negative phyloP scores.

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
`domain`.

For live edits, `height`, `color` and `negativeColor` also accept
[expression references](../grammar/parameters.md). Assign each added view
its own [scope](../api/views.md#mutating-views) so two copies of a signal
can use the same parameter names.

## Try the editor

[Open the track editor](/docs/api/embed-examples/signalTracks/) to compare
dense, pack and squish layouts for the ENCODE track. Add a second copy,
reorder tracks and inspect the resulting specification.

The package is private to the repository while its API evolves. To experiment
locally, run the following from the GenomeSpy checkout with dependencies installed.

```sh
npm -w @genome-spy/embed-examples run dev
```

Open `/signalTracks/` on the printed development URL. Edit
the generators in `packages/tracks/src/` or the examples in
`examples/docs/tracks/`.
