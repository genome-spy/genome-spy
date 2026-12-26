# FilterViewport

The `"filterViewport"` transform passes points and intervals in a padded window
around the visible part of an index or locus scale. The extra rows let you pan
short distances without rerunning downstream transforms or rebuilding mark
geometry. The full input stays available when the window moves.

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
      "maxSpan": 1000000
    }
  ]
}
```

At a visible span of 100 kb the initial window includes an extra 100 kb on each
side. Intervals that start before the window and extend into it are included.
Small pans reuse the same rows. The window refreshes near its edges or after a
substantial zoom. In this example, zooming out beyond 1 Mb empties the output.

## Parameters

SCHEMA FilterViewportParams

Use a literal domain on an index scale. A locus scale can also use its assembly
extent. If layers can be removed, declare the shared domain on a parent that
stays in the view hierarchy. The driving scale must remain independent of the
buffered rows. Domain expressions, linked domains and data-derived zoom extents
are unsupported. Positions must be finite numbers and intervals must have
positive length.

Downstream summaries and inferred scales see the padded subset. Compute
whole-dataset summaries before buffering or on a separate branch. The transform
can also run in a worker after
[alignment mismatch expansion](alignment-mismatches.md) to reduce the number of
rows sent to the browser's main thread.
