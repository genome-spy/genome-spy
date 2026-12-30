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
