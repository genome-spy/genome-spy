# Inline subtitles and rotated title blocks

[Issue #1146](https://github.com/genome-spy/genome-spy/issues/1146) lets a theme
put **Signal** and _Read depth_ on one line and decorate side titles. On
`cb7d24c78`, removing the row's `background: null` in the SVG facet test
reproduced “Title backgrounds require zero rotation.” After restoring it, all 49
tests in `margins.test.js` and `titleConfigPrecedence.test.js` passed.

Keep [Vega's title vocabulary](https://vega.github.io/vega/docs/title/) and fit
the runs together in Core. **No new measurement APIs.** Leave font providers,
renderers, grid allocation, axis titles and facet header frames unchanged.
Source paths below are relative to `packages/core/src`.

## Behavior

- Add `subtitleLayout?: "stacked" | "inline"` to `spec/title.d.ts`. Default to
  stacked in `config/defaults/titleDefaults.js`. Config and named styles already
  derive from `Title`. Preserve ordinary stacked angles and multiline behavior.
- Fit inline titles even without a background. After evaluating reactive text,
  join explicit lines with one space per break using `textLines`. Preserve the
  source. Anchor the pair as one unit, heading first in reading order.
- Apply `limit` to the combined text and gap. Give the heading first use of the
  available width. If it fits, use `truncateText` on the subtitle with the
  remaining width less `subtitlePadding`. Drop an empty result and its gap. If
  the heading needs truncation, show only its fitted result. Either run alone
  gets the full budget. Hide the box when neither fits.
- Accept literal 0° and ±90° for inline, background and margin titles. Reject
  other angles and angle expressions for these blocks. Preserve side defaults of
  −90° left and +90° right, horizontal styles, the 0° margin default and
  existing margin reservation, offset and limit constraints.

## Layout

Share one local layout calculation between `getTitleOverhang` and `#fitTitle` in
`view/titleView.js`. Keep the existing marks and reactive label updates. Facet
dimension titles follow this path. Keep batched category labels in
`view/facetHeaderView.js` stacked alongside their existing background opt-out.

1. Use existing widths and heights. For inline text use the taller measured line
   and place both alphabetic origins at the same local y, initially 80% down
   that line. This approximates the bundled Lato cap-height fraction (30 /
   37.622). The baseline is shared exactly. Total height alone cannot guarantee
   that every font's ink stays inside an unpadded box.
2. Reserve from source text with the explicit limit before frame clipping.
   Project the block perpendicular to the edge, add insets and offset once, and
   preserve zero reservation for overlays. Hiding a tall subtitle during resize
   must leave the reserved depth stable.
3. For placement, deduct translation loss, screen-side padding and stroke before
   swapping available dimensions for quarter turns. Fit locally. If a pair is
   too tall, try just the heading. Keep stacked multiline blocks intact and
   align them within their common width.
4. Map local origins in a W by H block to `(y, W - x)` at −90° or `(H - y, x)`
   at +90° in y-down pixels. Rotate marks about those origins. At default side
   angles the stacked subtitle faces the plot. Start stays at the bottom on the
   left and the top on the right.
5. Anchor the padded box against the frame or outer margin. Translate inline and
   decorated blocks once in screen space. Preserve undecorated stacked offsets.
   Extend only the full band's rectangle along the frame. Retain half-stroke
   placement, `skipPixelOffset` and accurate grid footprints.

## Delivery and verification

### 1. Rotate fitted stacks

`feat(core): support quarter turns for title backgrounds and margins`

Update angle validation tests and extend `rendering/svg/margins.test.js`. Check
inherited row and column backgrounds, explicit clearing, mirrored anchors,
multiline order, unequal axes and a translated full band with asymmetric
padding. Update frame, angle and background JSDoc and the matching sections of
`docs/grammar/title.md`. No migration is needed.

### 2. Fit inline subtitles

`feat(core): fit inline view subtitles on a shared baseline`

Test config and style overrides, a −45° category label under global inline
defaults, and a centered mixed-size pair using transformed SVG origins. Resize a
side track through subtitle shortening, omission, heading truncation and
recovery. Cover a taller subtitle, cleared reactive heading, explicit breaks,
combined limit and stable reservation. Document these rules and alignment,
baseline and translation semantics in the schema and title page. Add one Core
minor changeset for both milestones.

Run focused title and SVG tests, type, lint, schema, docs and release checks.
Adapt `examples/docs/grammar/title/backgrounds.json` and `margin-titles.json` to
compare a bordered overlay and full side band in WebGL and SVG. Resize and
change a text parameter. Check crisp borders and mixed-font descenders with zero
and normal padding. If the approximation needs adjustment, keep it local to
title placement.

## Outcome

Both milestones are complete. Review caught a quoted angle that passed
validation but skipped rotation during placement. Fitted titles now check
literal numeric angles. The final implementation places each run along one axis
of the content rectangle and preserves the existing font contract.

All 54 focused tests passed, along with workspace type checks, lint, schema,
documentation and release checks. In Chromium, WebGL and exported SVG showed the
same reading order and aligned mixed-size text after resizing and changing a
parameter. The combined screenshot was identical before and after the
simplification. Zero padding leaves little clearance for descenders. Use padding
when the border needs to clear the ink across fonts.
