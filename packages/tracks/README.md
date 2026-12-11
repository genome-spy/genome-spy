# GenomeSpy Tracks

`@genome-spy/tracks` provides a catalogue of public hg38 tracks and reusable
GenomeSpy views for signal, intervals, peaks and variants. GenomeSpy reads the
data from each provider. Catalogue entries link to the source and its terms.

## Use the catalogue

```js
import catalogue from "@genome-spy/tracks" with { type: "json" };
```

Entries point to views under `templates/`. To see the catalogue in GenomeSpy,
serve [`src/`](src/) as static files and put your embedding page beside
[`example.mjs`](src/example.mjs). Pass `exampleSpec` to Core's `embed` function.

```js
import { exampleSpec } from "./example.mjs";

await embed(document.querySelector("#chart"), exampleSpec);
```

The example passes each data URL and any VCF index URL to its template.

See [What the tracks show](TRACKS.md) for units, colors and hover fields, and
[Architecture](ARCHITECTURE.md) for the package boundaries.
