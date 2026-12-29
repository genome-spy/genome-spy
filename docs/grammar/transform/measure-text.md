# Measure Text

The `"measureText"` transform measures the length of a string in pixels. The
measurement gives the width of the widest line for multiline text. It can be used in downstream layout computations with the
[filterScoredLabels](./filter-scored-labels.md) transform or as a variable
collision length for the [displace1d](./displace1d.md) transform. It can also
provide variable collision widths for the [displace2d](./displace2d.md)
transform.

Set `fontSize` directly or share a
[named style](../config.md#named-styles-and-resets) with a
[`text`](../mark/text.md) mark. With `style`, the transform resolves the same
font and `size` as a text mark in the transform's view. Explicit font properties
on the transform override the style. A size expression updates the measured
widths when its parameters change.

Define shared styles on a common ancestor of the transform and the mark. A child
mark's own properties and size encoding do not affect an upstream measurement.
Without `style`, the transform uses its own font settings.

Measurements use the active renderer's text geometry, keeping downstream
filtering and collision layout consistent with live text. A field containing
`null` or `undefined` has zero width. The field must still exist on each input
row.

For a usage example, check the
[Annotation Tracks](https://observablehq.com/@tuner/annotation-tracks?collection=@tuner/genomespy)
notebook.

## Parameters

SCHEMA StyledMeasureTextParams field as font fontStyle fontWeight description

### With a named style

SCHEMA StyledMeasureTextParams style fontSize

### With an explicit size only

SCHEMA SizedMeasureTextParams fontSize

## Example

The example below shows the source text in the left panel and the measured width
in pixels in the right panel. Change the `size` in `row-label` to update both
panels.

EXAMPLE examples/docs/grammar/transform/measure-text/measure-text-table.json
height=220
