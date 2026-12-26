# FilterViewport

The `"filterViewport"` transform keeps points and intervals in one or two
fixed-size windows covering the visible index or locus domain. Panning or
zooming within those windows reuses the rows and mark geometry. The full input
stays available when the window moves.

## Example

Place the buffer after [pileup](pileup.md) so intervals stay in the same lanes
when you pan. Place both steps above the layers that draw the intervals and
their labels.

```json
{
  "transform": [
    { "type": "pileup", "start": "start", "end": "end" },
    {
      "type": "filterViewport",
      "chrom": "chrom",
      "start": "start",
      "end": "end",
      "windowSize": 1000000
    }
  ]
}
```

With a 1 Mb window size, a viewport from 1.9 to 2.1 Mb crosses a window
boundary. The transform keeps rows from 1 to 3 Mb, including intervals that
start before 1 Mb and extend into the window. Zooming in reuses those rows.
Zooming out beyond a visible span of 1 Mb clears the output.

## Parameters

SCHEMA FilterViewportParams

Set `windowSize` to a positive number or an expression such as
`{ "expr": "max(width, 1)" }` for one scale unit per pixel. Changing the size
realigns the windows. The transform emits no rows while the size is zero,
negative or nonfinite.

Use a literal domain on an index scale. A locus scale can also use its assembly
extent. If layers can be removed, declare the shared domain on a parent that
stays in the view hierarchy. The driving scale must remain independent of the
buffered rows. Domain expressions, linked domains and data-derived zoom extents
are unsupported. Positions must be finite numbers and intervals must have
positive length.

Downstream summaries and inferred scales see the filtered subset. Compute
whole-dataset summaries before buffering or on a separate branch. The transform
can also run in a worker after
[alignment mismatch expansion](alignment-mismatches.md) to reduce the number of
rows sent to the browser's main thread.
