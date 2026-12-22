# Signal track proof of concept

The [tracks plan](tracks-plan.md) starts with a working example we can adjust
in a browser. A researcher should be able to go from a BigWig URL to an
aligned track, inspect why it looks the way it does and modify it in Playground.
Judge the visualization, the generated JSON and the authoring experience together.

## Draft status

The [generator](../../packages/tracks/src/signal.js), [interactive demo](../../packages/embed-examples/src/signalTracks/)
and [documentation](../../docs/tracks/index.md) are ready to try together.
The package is private. The API, visual defaults and generated JSON are
still open for discussion. In particular, try two copies of the same signal
and compare changing color or height in place with replacing a view to change
its scale. Decide whether this is a useful pattern before adding other tracks.

## 1. Generate a single signal view

Start with `signal({ url })` in a private `@genome-spy/tracks` workspace.
Use a synchronous, typed JS function returning one serializable view.
`url` selects a BigWig. Try `title`, `height`, `color`, `negativeColor`
and an optional fixed `domain` that includes zero. Let the host supply live
parameters through Core expression references where useful. Reconsider the name
if another signal format would require a substantially different API.

Keep x flexible for shared navigation and use [viewport autoscaling](../../docs/grammar/scale.md#viewport-autoscaling)
by default. Draw each interval from zero to its score, retain gaps, distinguish
signed values, keep titles clear of data and show the score and genomic interval
on hover. Use native guides and theme colors. Explain the baseline and the
possible use of summary means in the generated view. Defer min/max summaries,
new marks, file discovery and JSON generator imports.

Exercise representative scores offline through Core with a small deterministic
fixture. Check the fixed and inferred scales, zero baseline and sign colors,
including a JSON round trip. Type-check actual consumers.

## 2. Iterate in a running embed

Add a page to [embed examples](../../packages/embed-examples/README.md).
Offer hg38 GC content, H3K27ac and 470-way phyloP around one locus, plus custom
BigWig URLs. Use one host-owned locus scale and axis. Provide color, height,
scaling and theme controls and inspectable JSON. Use the existing
[view API](../../docs/api/views.md#mutating-views) with independent scopes.
Save ordered options for restoring a composition. Keep controls specific to
this demo. No browser framework, generic property editor or Core API changes.

Check adding two copies, live changes to one copy, reordering, hiding, removal
down to an empty container and restoration. Pan first and check the locus
survives. Inspect narrow and wide layouts, light and dark themes, real data,
a failing URL and the visible behavior at different zoom levels.

## 3. Teach the same example in Zensical

Share a runnable module with the demo. Execute it locally in
[asset preparation](../../scripts/prepare-docs-assets.mjs) without loading data.
Show the invocation, live output, generated JSON and Playground link using the
existing snippet and example machinery. Document the provisional API, local
setup, interpretation at different resolutions and data provenance. Check
the built page, linked JSON, schema and browser rendering. Keep the private
package outside the fixed release group.

## Local BigWig experiment

A one-off Playwright check used [pyBigWig's 12,966-byte test file](https://github.com/deeptools/pyBigWig/blob/master/pyBigWigTest/test.bw)
from disk in Chromium, Firefox and WebKit. With no `baseUrl`, all three
engines returned the requested eight bytes for a range request (HTTP 206).
The embed then read the file through the existing BigWig source.

To repeat, select the file with a file input, call `URL.createObjectURL(file)`
and insert two scoped copies of the JSON-round-tripped `signal({ url })` view.
Use contig names `1` and `10`. Both copies returned five records near the
start of contig `1`. After removing one copy and navigating to contig `10`,
the other returned score 2 for the interval [200, 300). After removing the
last copy and revoking the URL, a fresh fetch failed as expected.

One issue remains. With a nonempty `baseUrl`, [URL descriptor normalization](../../packages/core/src/data/sources/urlDescriptor.js)
uses [`concatUrl`](../../packages/core/src/utils/url.js), which prepends the
base directory to `blob:` URLs. The experiment confirmed this separately.
It did not measure large-file memory use or exercise separate index files.
