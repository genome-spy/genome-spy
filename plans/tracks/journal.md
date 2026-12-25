# Tracks journal

## Adopting the Core grammar changes

Compared the generated views from `9f7dbafdd` with the revised generators
on Core `22ffc71b5`. Rendered the documentation examples in Chromium at a
920 px canvas width with the same data, domain and theme.

- Folding the two readings after the lookup halved the translation mark
  layers from four to two. Project only the fields needed downstream when
  expanding the rows. No runtime speedup was measured.
- The sequence example reproduced the original image exactly after moving
  the 65° arrowhead setting to the host style. Standalone translation now
  inherits the built-in notched arrow geometry. Toggling the six frames
  changed the canvas height from 172 to 60 px and back.
- Switching summits from rules to ticks initially halved their width.
  Changing the example style from `size` to `thickness` restored 2 px.
  Eight pixels differed at the ends of the two ticks. The SVG regression
  checks summit width, position and lane coverage across all layouts.
- Keep the inherited sequence input as raw chunks for now. The two views
  share a reader and expand bases independently. Requiring prepared rows
  would change the contract for hosts that insert just one of the views.

## Zoom thresholds

The proposed [span metric](https://github.com/genome-spy/genome-spy/issues/944)
would have duplicated a decision the BigBed layout already makes. Reuse
`showDetail` for both layers and transition only their opacity. In Chromium,
the cCRE example with a 30 kb limit showed detail at 30,000 bases and the
hint at 30,001 bases in both wide and narrow containers.

[PR #939](https://github.com/genome-spy/genome-spy/pull/939) fixed the
readiness wait that could hang during a fade. After rebasing onto that fix,
zooming from 17,001 to 61,001 bases resolved the first wait in about 320 ms
without another interaction. The later wait returned immediately.
