# Margin layout implementation

## Title blocks

Kept the existing combined guide and title sizing. The grid passes available
edges into placement and reserves local group decorations. The actual text
block contributes to layout footprints. A short row drops its subtitle while
retaining its explicit height. Truncation affects only generated text rows.

The two title previews rendered in WebGL. SVG checks cover nested left and
right titles, top and bottom alignment, facet placement, expression updates
and truncation after resizing. Legacy layout snapshots passed unchanged.

## Separators

Aligned separators extend only along the rule. SVG assertions cover both
orientations, visibility changes, adjacent panels, reserved group titles,
title-free groups and both boolean modes. The nested WebGL previews now show
common endpoints in the vertical and horizontal examples.

## Review and integration

Switched from inherited absolute bounds to surplus space around actual slots.
Shared axes sit next to plots and shared legends stay outside. Relative
translations preserve live scrolling. Size expressions inherit the plot's
dimensions. A heading that cannot fit is hidden. Intrinsic side width still
accounts for both lines so that changing row height cannot shift other plots.

Canvas caught an unbound font measurement method. After binding it, Canvas
and WebGL rendered the three new and three comparison examples. WebGPU
needed Chromium's unsafe WebGPU flag to expose an adapter in headless mode.
WebGL and WebGPU rendered all three new examples at 400 and 1100 px viewport
widths. The generated schema accepted all three examples. Dynamic insertion,
removal, visibility, shared axes and scroll translation have regression tests.

## Simplification

Reused the existing orientation metadata to anchor the block. Shared the
unit-spec construction for both title paths and folded vertical fitting into
measurement. The three regenerated WebGL PNGs were byte-identical after
the trim. The 591 focused tests, Core type check and changed-file lint passed.

## Second simplification

Unified line styles, measurement, offsets and overhang calculations across
ordinary and margin titles. Margin text and font sizes now use Core's expression
property activation. The marks still handle paint changes independently.
The SVG suite retains all 13 cases and uses the standard Core theme resolver.
The 591 tests, TypeScript and lint passed. WebGL reproduced the three PNGs
byte for byte and Canvas rendered five title examples.

## Documentation and delivery

The live title example combines unequal axis widths and nested separators
using simulated chromatin data. The anchor diagram follows the surround
illustrations. Zensical built without issues and Chromium loaded the chart
and local CSV from the staged site. Release checks confirmed the minor
Core changeset. No changes were needed in the tracks package.
