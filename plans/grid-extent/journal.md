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
