# @genome-spy/tracks

Build genome browser tracks with typed JavaScript functions. Each generator
returns an ordinary [GenomeSpy](https://genomespy.app/) view specification.
Stack tracks on a shared genomic axis, mix them with your own views, or save the
resulting specification as JSON.

**Experimental.** This package is currently available in the GenomeSpy
workspace. It hasn't been published to npm yet.

## Compare transcripts and GC content

This example opens the human β-globin locus. Pan or zoom to explore the same
region in both tracks. Add `<div id="browser"></div>` to your page and run the
following in a JavaScript module with the workspace packages available.

```js
import { embed } from "@genome-spy/core";
import { genes, signal, tracksTheme } from "@genome-spy/tracks";

await embed("#browser", {
  assembly: "hg38",
  config: tracksTheme,
  scales: {
    x: {
      type: "locus",
      domain: [
        { chrom: "chr11", pos: 5222000 },
        { chrom: "chr11", pos: 5239000 },
      ],
    },
  },
  resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
  vconcat: [
    genes({
      title: "GENCODE v49",
      url: "https://hgdownload.soe.ucsc.edu/gbdb/hg38/gencode/gencodeV49.bb",
      label: "geneName",
      offsets: "chromStarts",
    }),
    signal({
      title: "GC content (%)",
      url: "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw",
      domain: [0, 100],
    }),
  ],
});
```

Set `config: tracksTheme` once for the stack to give tracks their default heights
and label sizes. You can select a built-in theme such as `theme: "dark"` at
the root independently.

For aligned titles and dashed dividers, use `config: [tracksTheme, figureTracksTheme]`.
Pass `subtitle` alongside `title` for a second line. For adjoining tracks with
solid dividers and labels at the signal limits, use `config: [tracksTheme, gridTracksTheme]`.
Append your own defaults to override individual properties, for example
`config: [tracksTheme, gridTracksTheme, { style: { "signal-track": { height: 60 } } }]`.
Apply the array to just the track stack to leave neighboring charts unchanged.
Use `signal-track` for the plot and `signal-bar` for the bars. The latter
replaces the experimental `track-signal` name.

The generators run synchronously. GenomeSpy fetches data as you navigate. In the
[GENCODE file hosted by UCSC](https://hgdownload.soe.ucsc.edu/gbdb/hg38/gencode/),
`geneName` holds the gene symbol and `chromStarts` holds the relative exon
starts. For an unfamiliar BigBed file, `await inspectBigBed(url)` returns the
column counts and any embedded AutoSQL field definitions.

## Choose a track

| Generator        | Input                          | Display                                                                    |
| ---------------- | ------------------------------ | -------------------------------------------------------------------------- |
| `signal()`       | BigWig                         | Quantitative signal with fixed or automatic limits                         |
| `genes()`        | BED12 or bigGenePred in BigBed | Transcript isoforms, exons, coding regions and strand arrows               |
| `bedIntervals()` | BigBed                         | Packed, squished or dense intervals, with optional blocks and peak summits |
| `sequence()`     | Indexed FASTA or 2bit          | Reference bases                                                            |
| `translation()`  | Indexed FASTA or 2bit          | Amino acids in all six reading frames                                      |

The optional `@genome-spy/tracks/ucsc` entry point lets you browse a UCSC track
hub programmatically and resolve supported tracks into generator options. Check
the returned warnings for settings such as unapplied filters.
Import [hub presets](../../docs/tracks/index.md#customize-hub-track-titles)
from `@genome-spy/tracks/hubs` for ready-to-use URLs and title formatters.

## Run the examples

From the repository root with dependencies installed, run

```sh
npm -w @genome-spy/embed-examples run dev
```

Open `/signalTracks/` on the printed URL to add and remove tracks, browse a hub
and inspect the generated JSON. Open `/bedIntervals/` to compare regulatory
elements, peak summits and transcript blocks at one locus.

See the [tracks guide](../../docs/tracks/index.md) and
[runnable examples](../../examples/docs/tracks/) for more combinations.
