# Minor ticks and grid lines

**Status.** The first implementation covers `index` and `locus` scales. Both
options default to off. Try the [zoomable example](../../examples/core/ruler/minor-ticks.json)
or see its [preview](../../examples/core/ruler/minor-ticks.png).

The goal is to make distances easier to read without increasing label density.
**The scale chooses positions, the axis and grid choose which marks to draw,
and label layout decides which labels fit.** A major tick stays major when
its label is hidden. This distinction matters during zoom and resize.

## Why the scale owns subdivisions

D3 once had `axis.tickSubdivide`. A plot with weekly ticks and daily
subdivisions lost its daily ticks when the viewport contained only one
weekly tick. The axis could no longer infer the interval. Extrapolating
neighbors also fails for irregular intervals such as months.
[D3 #1115](https://github.com/d3/d3/issues/1115) records the failure and
the design discussion.

[D3 #1350](https://github.com/d3/d3/pull/1350) proposed generating two
independent series through the scale, with major ticks winning ties.
[D3 #1351](https://github.com/d3/d3/pull/1351) removed subdivision instead.
The [later recommendation](https://github.com/d3/d3-axis/issues/26) was to
generate more ticks and style a subset after rendering. GenomeSpy needs
the classification before rendering so WebGL and exported graphics agree.

For example, with a major step of 10 and a visible interval from 7 to 13,
the ruler should still show minor ticks at 8 and 12 around the lone major
tick at 10. Generate from the step and origin across the entire visible
interval. Asking D3 for five times as many ticks can yield a different
rounded step. Interpolating between adjacent genomic ticks can even
bridge two chromosomes.

## What other systems teach us

| Precedent | Implication for GenomeSpy |
| --- | --- |
| [Vega #3174](https://github.com/vega/vega/issues/3174) requests intermediate grid lines without tick marks. [Vega #3325](https://github.com/vega/vega/issues/3325) asks to distinguish ticks with visible labels. | These are separate needs. Support independent minor grids now. Keep label visibility out of tick classification. |
| [Vega custom axis encodings](https://vega.github.io/vega/docs/axes/) and [Vega-Lite conditional axis properties](https://vega.github.io/vega-lite/docs/axis.html) can style existing positions. [Vega-Lite #2717](https://github.com/vega/vega-lite/issues/2717) discusses the styling gap. | Conditions can emphasize a zero line or a year boundary. They still need a source of intermediate positions. |
| ggplot2 separates [minor breaks](https://ggplot2.tidyverse.org/reference/scale_continuous.html), [tick marks](https://ggplot2.tidyverse.org/reference/guide_axis.html) and [grid styling](https://ggplot2.tidyverse.org/reference/theme.html). Its usual continuous default is one midpoint. | A lighter grid can be useful on its own. Let themes and named styles set each property independently. |
| [Matplotlib's AutoMinorLocator](https://matplotlib.org/stable/gallery/ticks/major_minor_demo.html) chooses four or five intervals for regular major steps. | Use convenient decimal spacing and enforce whole indices and base positions. |
| [Circos tick series](https://circos.ca/tutorials/tutorials/ticks_and_labels/basics/) can have several spacings, each with its own [grid](https://circos.ca/documentation/tutorials/ticks_and_labels/grids/). The coarsest matching series normally wins. | Adopt precedence at coincident positions. Two levels cover the current ruler use case. An array of series would also complicate theme overrides because [config merging](../../packages/core/src/config/mergeConfig.js) replaces arrays as a unit. |
| [Plotly](https://plotly.com/python/time-series/) can anchor weekly minors independently of monthly majors. [Highcharts](https://api.highcharts.com/highcharts/xAxis.minorTickInterval) suppresses overly dense minor ticks. | Calendar intervals may need independent origins. If arbitrary spacing is added, bound the number of generated ticks before allocation. |

## First milestone — integer rulers

Tentative commit `feat(core): add minor ticks and gridlines to index and locus axes`.
This is opt-in and requires no migration. See the [axis guide](../../docs/grammar/axis.md#ticks-and-labels)
and [axis grammar](../../packages/core/src/spec/axis.d.ts).

### Positions and precedence

[scaleIndex](../../packages/core/src/genome/scaleIndex.js) and
[scaleLocus](../../packages/core/src/genome/scaleLocus.js) keep the major
return value of `ticks(count)`. An optional output array collects subdivisions.
Use the displayed numbering offset, visible band centers and, for loci, the
actual major step after label-density adjustment. Restart at each chromosome
and preserve the existing clearance for major labels near chromosome ends.

| Major step | Minor step | Equal intervals |
| ---: | ---: | ---: |
| 1 | None | 1 |
| 2 | 1 | 2 |
| 5 | 1 | 5 |
| 10 | 2 | 5 |
| 20 | 5 | 4 |
| 50 | 10 | 5 |

The [step rule](../../packages/core/src/genome/minorTickStep.js) repeats
for larger powers of ten. The UCSC theme experiment needed a denser grid
without changing major labels. `minorTickDivisions` requests 2–100 equal
intervals per major step. Ten divisions give nine intervening positions.
Use the largest divisor at or below the request to keep positions integral.
The upper bound limits the number of positions generated per major step.

Explicit `values` and `tickEndpoints: "only"`
disable subdivision. Additional ticks and endpoints take priority without
changing the regular spacing. At a fractional viewport edge, an endpoint
of 2.2 occupies band 2. Preserve 2.2 and omit the minor tick at 2.

### Data, styling and rendering

- [AxisTickSource](../../packages/core/src/data/sources/lazy/axisTickSource.js)
  publishes one ordered dataset. When minor positions are enabled, rows
  carry `major` and minor labels are empty. Compare both position arrays
  during zoom. A step change from 2 to 1 can leave all positions unchanged
  while promoting every minor tick.
- Paired generated guides share by resolved axis object identity. A scale
  alone is insufficient because different plots can use different styles,
  tick counts or parameter scopes. Keep authored sources independent.
- [AxisView](../../packages/core/src/view/axisView.js) uses one tick rule
  layer and [AxisGridView](../../packages/core/src/view/axisGridView.js)
  uses one grid rule layer. [Tick encodings](../../packages/core/src/view/axisTickEncoding.js)
  select differing styles from `datum.major`. Use the resolved scale type
  for eligibility, including quantitative fields with an explicit index scale.
- `minorTicks` and `minorGrid` work independently. Flat properties follow
  the existing `chromTick*` and `chromGrid*` conventions. Colors and widths
  inherit from the corresponding major marks. Length and grid opacity
  default to half the major values. Numeric lengths allow layout to reserve
  space for the longest enabled tick before rendering.
- Keep [chromosome collision handling](../../packages/core/src/data/columnar/kernels/axisLabels.js)
  shared by major ticks and labels. Empty minor labels cannot collide.
  A grid toggle must leave the visible major ticks unchanged.

### Acceptance and regression checks

Zoom both example rulers through partial intervals down to single bases.
Pan across a chromosome boundary. Check the same positions in the axis and
grid, including a shared container grid. The first implementation was checked
in Chromium and headless SVG. The simplified implementation produced a
byte-identical WebGL preview.

- [Index](../../packages/core/src/genome/scaleIndex.test.js) and
  [locus](../../packages/core/src/genome/scaleLocus.test.js) tests cover
  numbering, partial intervals, unit spacing and chromosome origins.
- [Source tests](../../packages/core/src/data/sources/lazy/axisTickSource.test.js)
  cover fractional endpoints. [Axis extent tests](../../packages/core/src/view/axisExtent.test.js)
  cover chromosome collisions with minor grids enabled.
- [SVG grid tests](../../packages/core/src/rendering/svg/gridExtent.test.js)
  check sharing, theme styling, explicit tick priority and signed tick lengths.
  Pixel offsets increase downward on a bottom axis. An absolute length
  assertion missed an early regression that pointed ticks into the plot.

## When to revisit the scope

- **Linear scales.** Start with regular numeric steps and a known origin.
  Check fractional steps, reversed domains, roundoff at coincident positions
  and a viewport with only one major tick. Decide how `tickMinStep` applies.
- **Log scales.** [D3 log formatting](https://d3js.org/d3-scale/log) already
  suppresses some labels while retaining the ticks. Preserve existing
  behavior when disabled. For base 10, consider major powers and minor
  multiples 2–9. Decide what to show inside a single decade and how to
  limit crowding before choosing a rule for other bases.
- **More levels.** Wait for a concrete ruler requiring intermediate lengths
  before deciding how individual levels inherit styles.
- **Conditional styling.** Revisit for highlighting zero or explicit ticks.
  GenomeSpy's [conditional tests](../../packages/core/src/spec/channel.d.ts)
  use selection predicates. [Encoding expressions](../../packages/core/src/encoder/accessor.js)
  can read `datum`, while constant value expressions cannot. Color and
  opacity are easier starting points than arbitrary lengths or fonts,
  which affect measurement and layout.
