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

## Implementation review

- Measure stacked legend titles along the stack. This corrects two existing
  single-line expectations that used the perpendicular dimension. For custom
  baselines, anchor multiline labels at their packed row edge and leave the
  symbol centered.
- Activate layout expressions on facet headers as on titles. Shift reserved
  anchors by the inward projection of the additional lines, including centered
  headers. Leave unreserved overlays alone.
- A temporary comparison of 100,000 four-character labels showed a slowdown
  from splitting checks and typed-array fills in WebGL geometry emission.
  Detect breaks while counting characters and reuse the per-line writer.
  Single-line geometry retained the original 48 MB across three attributes.

## Trimming and verification

- Both milestones are complete. Shared the two legend dimension calculations,
  removed unused mark offsets, simplified shader rotation and removed a stale
  margin label cache. Browser startup could reload the original blank row after
  an early arrangement. Compare the fitted value with the completed readout.
- Verified resize, scroll, visibility changes and SVG export in the nested
  genomic example using the example CSV and an added subtitle line. The
  horizontal example runs in the SVG suite. Browser tests pick rotated ranged
  text on all three interactive renderers and verify startup export.
- A temporary WebGL browser check with 100,000 four-character ranged labels
  uploaded 76.8 MB of vertex attributes, or 86.4 MB with breaks in 1% of rows.
  Eight immediate zoom changes uploaded no additional vertex attributes in
  either case. The isolated writer comparison after tuning took roughly
  4.7 ms originally, 6.1 ms for single lines and 8.4 ms mixed. These are local
  samples excluding counting and uploads. They do not establish frame rates.
- Kept the optional label field on the packing transform to supply the measured
  span to generated legend labels. Removing multiline support would also
  remove that field and the optional WebGPU layout settings. No changes were
  needed to scalar storage or selection identity. The follow-up added
  adjustable spacing and a wrapping transform. Automatic guide wrapping
  and rich text remain outside the scope of this PR.

## Second simplification pass

- Combined the layout retry and measurement cache lifetimes. Direct size
  queries reuse the active cache and each traversal owns its retry state.
- Text marks already request their font during construction. Removed eager
  duplicate registration and the forwarding helper. Canvas drawing, picking
  and SVG export now resolve the destination font once per visit.
- Shared the positioning steps for logos and ordinary text in Canvas and SVG.
  WebGL uses the same formatter to count characters and write geometry.
  Verified rotated picking with plain strings and D3 character formatting.

## Configurable baseline spacing

The Lorem ipsum example uses a single wrapped string. The line height slider
sets a unitless multiplier on the text mark and in the visible-line count.
Titles, subtitles and facet headers use the same value for measurement and
drawing. Generated axes and legends retain their default 1.2 advance.

Plan review identified two WebGPU requirements. Encoded property changes now
advance the shared configuration revision, replacing a separate WebGL check.
The outline program key includes the multiline layout because positions are
baked into the glyphs. A browser regression changes spacing alone and picks
both displaced lines on WebGL, WebGPU and Canvas. Headless checks cover the
updated SVG geometry and reserved space.
