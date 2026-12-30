# Named configurations

JSON authors can call a registered generator but still have to copy a
library's configuration into each specification. Let the host supply
`configs: { tracks: tracksTheme, "tracks.figure": figureTracksTheme }`
alongside `generators` on embed() and createHeadless(). Authors can write
`config: ["tracks", "tracks.figure", { ... }]` or a single name.

## Design

- Keep the built-in root theme selector, canvas background and host theme
  defaults unchanged. Like [Vega Themes](https://github.com/vega/vega-themes),
  libraries can export ordinary config objects. Core resolves only explicitly
  registered names. No package dependency, global registry, aliases between
  configs, callbacks or automatic defaults. A registered value is one
  GenomeSpyConfig. A portable spec can substitute its inline equivalent.
- Widen ConfigSpec. Make an instance-local snapshot of own entries in the
  view context. Resolve strings during [normalization](../../packages/core/src/config/resolveConfig.js)
  before existing merges, with authored locations for unknown names.
  [View](../../packages/core/src/view/view.js) and
  [ViewFactory](../../packages/core/src/view/viewFactory.js) must agree.
  Preserve the ordered single scope and normalize the two sides of an
  import separately before merging, including transposed imports.
  Keep expression references reactive in the receiving scope. Leave
  styles, renderers, dataflow and persistence unchanged.
- Names have no effect without an explicit config. Existing inline specs
  and themes keep their behavior. A registry must be supplied again when
  reopening a compact spec. Validate bad host definitions at the boundary.
  Avoid eager traversal of templates, arbitrary data or generator arguments.

## Delivery and verification

1. `feat(core): resolve named configurations in view scopes`. Add browser
   and headless options, grammar, normalization and focused tests. Cover a
   mixed array, inherited defaults and sibling isolation, generator/template
   imports and live insertion, missing names and diagnostic paths. Compare
   reactive references in two instances. Verify schemas and type checks.
2. `docs(core): show how to register reusable configurations`. Update
   configuration and import docs, generated links and API reference.
   Exercise a generic example and verify in Chromium. Add a minor changeset.
3. In the separate local integration branch, register Tracks configs alongside
   generators. Move the choice into the JSON stack. Compare inline and named
   output in Chromium at broad and base-level zoom. Confirm per-view overrides
   and dynamic insertion. Keep Tracks out of the Core PR. Record review
   findings and any limitations before retiring these records.

## Plan review

Resolve both sides before rotation, on the imported root. Use source
locations directly because config resolution precedes the view parameter
runtime. Include the array index for missing names, check empty names and
keep the built-in theme namespace separate. Include the embed options guide.

## Outcome and verification

All milestones are complete. Names resolve in the same normalization path
as objects. The instance owns the name table. The registered configuration
objects remain ordinary objects, so authors should treat them as immutable.
Removing the feature would affect config normalization, the two options
interfaces and context plumbing, with no lifecycle or renderer changes.

Implementation review found a missing location when the root was copied.
Confirmed the failing headless case, preserved the authored origin through
both headless startup and multiscale normalization, and added a regression.
The full Core suite passed (5,282 tests). Type checks, lint on changed code,
Core and App schema generation, API documentation generation and release
checks passed. The changeset requests a minor release.

In Chromium, the production range plot example matched the original
screenshot after moving both mark defaults into a registered palette.
The local Tracks integration branch loaded its JSON directly, selecting
the base and figure configurations. Compared against the previous inline
screenshots at hg38 chr11 positions 5222000–5239000, 5226990–5227050 and
5286000–5294000. All three PNGs matched byte for byte. Inserted a second
signal with a named config and inline height override, changed its color
independently, then removed it without moving the locus. Both versions
logged a ResizeObserver notification during rapid layout changes.

All 57 Tracks tests and three local integration checks passed. The latter
covered the mixed stack, an inherited base URL and a transposed signal
with a named import-site config. Its local height resolved to 86 pixels,
its x scale followed the host y scale and SVG output was rotated. Tracks
changes stay on the local integration branch.
