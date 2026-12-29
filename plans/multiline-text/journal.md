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
