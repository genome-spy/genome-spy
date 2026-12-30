# Embedding Examples

This package contains examples on using the public GenomeSpy API to adjust
scales, dynamically update data, etc.

Each example lives in its own directory under `src/`. The directory contains
an `index.html`, its entry module (`index.js` or `index.jsx`), and any
example-specific styles. Open the package root in development to browse the
examples by topic.

Open `/bedIntervals/` to compare three BigBed files at the α-globin locus.
The [shared example](../../examples/docs/tracks/compareBed.js) uses
`bedIntervals()` for ENCODE regulatory elements, K562 CTCF peak summits
and GENCODE transcript blocks.

Open `/signalTracks/` to try the experimental `@genome-spy/tracks` workspace.
The browser combines hand-authored scale bar and cytoband views with presets from
`examples/docs/tracks/`. Edit the generators in `packages/tracks/src/` while
the dev server runs. The demo reads remote hg38 data and keeps saved tracks
in memory. Choose **HBB bases** to try adding and removing two independent
views of the same indexed FASTA source. Expand **UCSC track hub** to browse
refTSS, VISION footprints, MethBase, ENCODE Integrative or another public
hg38 hub. Try searching MethBase for `K562` and filtering by data type.
Hub discovery starts when you request the catalogue.

To choose the buttons in [the example picker](src/signalTracks/hubPicker.js),
pass an array of hub descriptors as the third argument to `hubPicker`.
Each button uses its own formatter. A pasted URL uses the first matching
descriptor or the generic formatter if there is no match.

```js
import { encodeIntegrative, refTss } from "@genome-spy/tracks/hubs";

hubPicker(assembly, add, [
    refTss,
    encodeIntegrative,
    {
        name: "Lab tracks",
        url: "https://example.org/hub.txt",
        format(track, defaults) {
            const tissue = track.subgroups.tissue?.label;
            if (tissue) return { ...defaults, title: tissue + " " + track.title };
        },
    },
]);
```

In **Tracks + Figure**, hub tracks show a subtitle when the row is tall enough.
The other themes show the heading alone. Choose **Tracks + Top titles** to
give long headings the full plot width above each track.

The generated JSON keeps the original hub
labels and subgroup information in each track's `trackInfo` parameter. To show a
different subtitle, append an override to the exported `config` array. For
example, the following style uses the original short label.

```json
{
  "style": {
    "hub-track-title": { "subtitle": { "expr": "trackInfo.shortLabel" } }
  }
}
```

The `cooperativeWheel/` example demonstrates page scrolling, scrollable Core
viewports, and App overview/closeup behavior with inline data. Its host page
provides the Ctrl-zoom instructions and enables `wheelBehavior: "cooperative"`
for each embed.

You can launch the examples from the project root using the command:

```sh
% npm -w @genome-spy/embed-examples run dev
```

Run the cooperative demo's native-wheel checks with installed Chrome:

```sh
npm -w @genome-spy/embed-examples run test:cooperative-wheel
```

The check starts its own local server. An optional server URL can be passed after
`--` to use an already running embed-examples server.

The examples use the public Core and App ESM embedding APIs, which can be adapted for the bundled NPM/CDN packages as shown on the [Getting Started](https://genomespy.app/docs/getting-started/) page.
