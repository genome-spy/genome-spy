# Grid extent notes

A headless nested vconcat with a 66 px left y axis exposed stale geometry
in the ruler underlay. On first layout its width was 1500 versus 1434 for
the shared x axis. After resizing to 800 the ruler still measured 1434
for one pass while the axis measured 734. GridView queues underlays before
nested plots update their coordinates. Use current axis layout inputs here.
The separate ruler issue remains out of scope.

## Implementation review

A declared shared axis remains valid even when no visible plot encodes its
position. Reusing the annotation geometry check wrongly required an encoded
scale member. Check axis and scale ownership during guide setup instead.
Walking the authored descendants also catches independent axes inside
layers, which a traversal of nested grids alone missed.

[Issue 599](https://github.com/genome-spy/genome-spy/issues/599) motivated
the shadowing test. SVG grid rules keep the shared axis host's color with
one, two and then one track. Scale parameter binding stays unchanged.

## Simplification

Shared axis styles and local grids now use one defaults lookup. A nested
edit refreshes the shared axis when it spans the stack. Only a change of
grid ownership calls for rebuilding existing child guides.

With two 100 px wide plots and aspect ratios of 1 and 2, the shared y
scale projected onto heights of 100 and 50 px. The shared scale alone
cannot guarantee equal screen ranges. Grid and annotation checks now
use the same half-pixel tolerance, and a nested hconcat test covers the
mismatched heights. The grid still uses current axis bounds for placement
before the plots draw.

## Broader review

A layer insertion can change the enclosing stack's shared axis just as
a concat insertion can. Use the same ancestor refresh for both and check
the grid bounds after insertion and removal. Local grids should use their
axis's resolved orientation and style. A second free-slot lookup selected
the opposite side. Centralize the aligned channel of a stack while keeping
axis sharing separate from ruler and brush policy.

The separate overlay investigation also found that automatic extent can
leave shared tracks without a ruler or brush when one sibling excludes
the scale. Parent and child eligibility checks disagree. Leave that and
the ruler underlay projection for follow-up work.
