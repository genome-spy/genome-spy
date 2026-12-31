# Canvas backgrounds in reusable themes

A theme author can set fills for individual plots, but a separate root property
is needed to color the margins and gaps. That makes a theme hard to share as a
single configuration. The same choice should carry through to exported images.

## Design

Follow the precedent of Vega-Lite's `config.background`. Accept the same color
or expression as the existing root `background`. A chart has one canvas, so only
the authored root can choose its color. A configuration used on a child or an
imported view can still use `view.fill` for that panel.

Keep the [canvas reader](../../packages/core/src/genomeSpy/canvasBackground.js)
responsible for both paint and export. Use the root's
[merged configuration](../../packages/core/src/config/resolveConfig.js) so embed
defaults, built-in themes, named configurations and arrays follow the ordinary
precedence rules. An explicit root `background` wins. Bind only the winning
expression, in the authored root's parameter scope, even when layout wraps the
root in another view.

This removes the separate lookup for built-in theme backgrounds. A new named
style or renderer option would duplicate the choice of color. The default theme
keeps its reactive palette fallback. A transparent canvas still exports on white
unless the export requests transparency.

## Implementation and verification

Completed in one Core milestone,
`feat(core): support canvas backgrounds in reusable themes`. The grammar guide
and schema describe precedence, scope and exports. Existing root backgrounds
need no migration.

- Headless tests covered root wrapping, nested views, ordered themes, named
  configurations, overrides and reactive updates. Overriding a theme expression
  that references an unavailable parameter succeeds.
- In Chromium, a named configuration overrode a built-in theme. Changing a root
  parameter updated the margins in WebGL and Canvas2D. PNG pixels and the SVG
  background matched both colors. Transparent and explicit SVG export overrides
  also worked.
- Review identified a contrast risk when a fixed light canvas appears on a dark
  page. A canvas color leaves foreground colors alone. The
  [guide](../../docs/grammar/config.md#canvas-and-view-backgrounds) explains how
  to set the embed container's color scheme.
