# BigWig signal tracks

The experimental `@genome-spy/tracks` workspace turns a BigWig URL into a
GenomeSpy view. Start with `signal({ url })` and supply the assembly when
embedding the view. The generator runs synchronously. GenomeSpy fetches
intervals as you pan and zoom.

```js
import { embed } from "@genome-spy/core";
import { signal } from "@genome-spy/tracks";

const url = "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw";
await embed(container, { assembly: "hg38", ...signal({ url }) });
```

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

Remote BigWig servers must allow cross-origin byte-range requests. For
[viewport autoscaling](../grammar/scale.md#viewport-autoscaling), omit
`domain`.

For live edits, `height`, `color` and `negativeColor` also accept
[expression references](../grammar/parameters.md). Assign each added view
its own [scope](../api/views.md#mutating-views) so two copies of a signal
can use the same parameter names.

## Try the editor

[Open the signal track demo](/docs/api/embed-examples/signalTracks/) to add
a BigWig, reorder tracks and inspect the resulting specification.

The package is private to the repository while its API evolves. To experiment
locally, run the following from the GenomeSpy checkout with dependencies installed.

```sh
npm -w @genome-spy/embed-examples run dev
```

Open `/signalTracks/` on the printed development URL. Edit
`packages/tracks/src/signal.js` to change the generator or
`examples/docs/tracks/signal.js` to adjust the example above.
