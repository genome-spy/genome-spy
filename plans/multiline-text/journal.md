# Multiline text implementation

## Marks and titles

- The layout result traversal is shared by live, headless and export rendering.
  Bound retries there so a fixed canvas can still detect oscillating title
  expressions. A headless regression exercises the threshold crossing.
- The WebGL scalar and paired width bindings worked across same-capacity data
  changes. Browser tests pick both lines on WebGL, WebGPU and Canvas. The
  renderers differ on whitespace hits, so tests target the visible lines.
- WebGPU retains its natural single-line fitting height. The renderer accepts
  block alignment and proportional advance during outline preparation.

## Guides

- Generated symbol legends pass their displayed label field to the existing
  packing transform. This optional field keeps custom width-only callers and
  the public measurement result unchanged.
- Centered facet headers needed half the projected advance added to their
  offset as well as overhang. Verified placement in headless SVG and clicks on
  the last line of a symbol legend in WebGL and WebGPU.
