# Grid extent notes

A headless nested vconcat with a 66 px left y axis exposed stale geometry
in the ruler underlay. On first layout its width was 1500 versus 1434 for
the shared x axis. After resizing to 800 the ruler still measured 1434
for one pass while the axis measured 734. GridView queues underlays before
nested plots update their coordinates. Use current axis layout inputs here.
The separate ruler issue remains out of scope.
