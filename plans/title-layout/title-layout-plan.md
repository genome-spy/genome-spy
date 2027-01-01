# Inline subtitles and rotated title blocks

[Issue #1146](https://github.com/genome-spy/genome-spy/issues/1146) asks for
compact track labels and a theme that works on every plot edge. A theme should
be able to put **Signal** and _Read depth_ on one baseline without changing
either string or losing their separate styles. A row facet should accept the
same background as a column facet.

## Evidence and scope

On `cb7d24c78`, removing just the row title's `background: null` in the SVG
facet inheritance test reproduced “Title backgrounds require zero rotation.” The
exception comes from `TitleView` during `FacetView.initializeChildren`. After
restoring the fixture, all 49 tests in `margins.test.js` and
`titleConfigPrecedence.test.js` passed. The latter explicitly expects the
current rotation restrictions.

Keep the [Vega title](https://vega.github.io/vega/docs/title/) vocabulary for
anchors, orientation and subtitle styles. GenomeSpy needs its own fitting rule
because tracks can shrink independently and share margins across rows. Keep this
in Core. Exclude axis titles, arbitrary rotations for fitted text, new facet
header frames and general rich text.

Paths below are relative to `packages/core/src` unless stated otherwise.

## Public behavior

- Add `subtitleLayout?: "stacked" | "inline"` to `spec/title.d.ts`. Default to
  stacked in `config/defaults/titleDefaults.js`. `TitleConfig` and named styles
  derive from `Title` in `spec/config.d.ts`. Use existing style precedence.
- Fit every inline title, including one without a background or subtitle. This
  keeps layout consistent when an expression clears either run. After expression
  evaluation, join the lines returned by `textLines` with a space per break,
  including CRLF as one break. Leave source values intact. Stacked text retains
  multiline spacing and independent truncation.
- Give the heading the whole available text width first. If it fits, offer the
  subtitle the remaining width less `subtitlePadding`. Use `truncateText` with
  each run's own font. Keep an ellipsis if it fits. Drop an empty result and its
  gap. If the heading itself needs shortening, show only its fitted result, even
  if that is empty. A missing or cleared heading gives the subtitle the full
  budget. Apply `limit` once to the pair including the gap, excluding padding
  and border. No visible text means no box.
- Fit margin, background and inline blocks at literal 0°, −90° or +90°. Reject
  other angles and angle expressions for these blocks at resolution. Preserve
  arbitrary angles and expressions for ordinary stacked titles. Keep the
  existing side defaults of −90° left and +90° right, the 0° margin default,
  explicit styles such as horizontal `side-title`, and all margin constraints on
  reservation, offset and limit.
- `anchor` positions the whole block along the screen edge. Start means bottom
  on the left and top on the right, independent of angle. In local reading order
  the heading precedes the inline subtitle. For stacked text the subtitle
  follows in local positive y, toward the plot at both default side angles.
  Reversing the angle rotates the entire contents. `align` aligns stacked lines
  inside their common width. Inline runs use a shared alphabetic baseline and
  their own start positions regardless of mark alignment or baseline defaults.

## Geometry and ownership

Keep frame selection in `getTitleCoords`, grid margin allocation in
`view/gridView/`, and expression activation, child marks and publication in
`view/titleView.js`. Facet dimension titles use the same `TitleView`. Batched
category labels in `view/facetHeaderView.js` share resolution and overhang
helpers but draw a single mark. Keep them on their existing path, including
under global inline defaults. Set `subtitleLayout: "stacked"` beside
`background: null` in the category label placeholder so fitted validation does
not apply.

1. Extract a pure fitted layout calculation local to titles. Use it for both
   `getTitleOverhang` and `#fitTitle`. Return local run origins and dimensions
   plus the block size. Keep ordinary stacked offsets unchanged. Avoid a second
   measurement algorithm or renderer-specific title layout.
2. For reservation, measure nonempty source runs with the explicit limit,
   independent of current frame clipping. Project the block onto the axis
   perpendicular to the edge, add screen-side insets and the existing offset,
   and round once. Preserve zero overhang for overlays. For example, a −90° left
   stack reserves both line heights plus the gap and horizontal insets. A
   horizontal left inline title reserves the combined text width. Hiding a
   taller subtitle on resize must leave the reserved depth stable.
3. For placement, derive screen width and height from the edge span and
   available margin depth (unbounded outside a non-margin frame). Deduct
   translation loss along the edge and screen-side padding and stroke once. Swap
   the remaining dimensions for either quarter turn. Fit locally and preserve
   whole-block height checks for stacked subtitles. For a short horizontal
   inline row, try the heading alone if the pair is too tall.
4. Map local points in a W by H block to screen offsets. In y-down pixels use
   `(y, W - x)` at −90° and `(H - y, x)` at +90°. Rotate each mark about its
   mapped text origin. Use nonzero placement rectangles and account for the
   mark's normalized anchor. Rotating only the bounding rectangle would put the
   baseline on the wrong edge. Keep existing unrotated stacked placement,
   including margin alignment.
5. Anchor the padded box against the selected frame or outer margin edge. Apply
   decorated `dx` and `dy` once in screen space, clearing mark offsets. Preserve
   existing mark-local translations for undecorated stacked text. Use block
   translations for new inline layouts. Expand only a full band's rectangle
   along the frame edge. Retain the half-stroke inset and `skipPixelOffset` from
   the pixel alignment fix. Keep `placementBounds` accurate for grid footprints,
   including when a previously visible block disappears. Refit from original
   reactive text on every size change.

### Baseline measurements

Two middle-aligned marks drift at different sizes. WebGL's
`rendering/webgl/gl/dataToVertices.js` uses cap height for middle alignment. SVG
applies a size-dependent offset in `rendering/nativeText.js`. Both already
accept alphabetic origins. Position those origins at the same local y. The line
needs the largest above-baseline extent plus the largest descent, which may come
from different runs.

`fonts/textMetrics.js` currently exposes only total height and width. Add one
descent measurement to the internal font measurement contract and derive the
upper extent from existing height. Use the same units, samples and font
readiness as each height provider. WebGL has bitmap descent, native metrics
already measure Mg, WebGPU outlines have a signed descender and provisional
provider. Running `bmFontMetrics.js` on the bundled `Lato-Regular.json` gave cap
height 30 and descent 7.622 at base 41.454, matching the headless total of
37.622. Use that split in `fonts/headlessTextMetrics.js` without importing WebGL
code. Preserve existing heights and check typed test doubles. Keep these metrics
independent of title options. Removing inline layout should leave rotated
stacks, mark implementations and grid allocation intact.

## Delivery and acceptance

### 1. Rotate fitted stacks

`feat(core): support quarter turns for title backgrounds and margins`

Share geometry and validate fitted angles. Replace obsolete rejection cases with
unsupported angles and retain the other margin errors. Extend
`rendering/svg/margins.test.js` to cover the inherited row background beside a
column, category labels without boxes, mirrored anchors, multiline stacked order
and outer alignment across unequal axes. Keep a separate assertion for clearing
an inherited background. Check asymmetric padding and a full band with
translated text. Update frame, angle and background JSDoc and the placement,
margins and backgrounds sections of `docs/grammar/title.md`. Existing specs need
no migration.

### 2. Fit inline subtitles

`feat(core): fit inline view subtitles on a shared baseline`

Add the grammar, measurements and inline placement. Verify config and named
style overrides, including a plain inline title. Combine global inline defaults
with a row dimension title at −90° and a category label at −45°. Check a
centered mixed-size pair by its transformed SVG origins and combined width.
Resize a left track through subtitle truncation, omission, heading truncation
and recovery. Include a taller subtitle, cleared reactive heading, explicit
breaks and a combined limit. Check unchanged reservation and no stale gap or
background. Exercise provider measurements and fallback readiness. Use a focused
layout test with two synthetic measurements where one run has the greater upper
extent and the other the greater descent. Headless SVG uses a single font ratio
and cannot expose that error. Document examples, break handling, fitting
priority and angle restrictions in the title page and schema descriptions.
Update `baseline`, `align`, `dx` and `dy` JSDoc to explain inline origins and
screen translations. Add one Core minor changeset covering both milestones.

### Integration checks and remaining risk

Run the focused title, SVG and affected font tests, workspace type checks, lint,
schema and docs checks, and release checks. In the browser, adapt
`examples/docs/grammar/title/backgrounds.json` and `margin-titles.json` to
compare a bordered overlay and a full vertical band with SVG export. Resize and
change a text parameter. Inspect descenders, border sharpness, alignment and
restoration at both side angles. Headless metrics cannot establish actual font
ink bounds or GPU pixel alignment. Check Canvas and available WebGPU rendering
where their font providers change.

Compare geometry within each backend since font advances may differ. The open
verification question is whether mixed fonts need extra padding for ink beyond
the usual cap and descent samples. Check this visually before considering any
change to the existing line box convention.
