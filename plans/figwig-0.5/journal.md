# FigWig migration decisions

Both milestones are complete. The [plan](figwig-0.5-plan.md) records numerical
comparisons and integration checks. The final review simplified reader setup and
removed a benchmark field that repeated the initial publication timestamp for
later actions. The initial timings in the plan are historical.

## Index selection

Use the explicit index only when configured. FigWig JS 0.6 implements
[fixed-width aggregation](https://github.com/genome-spy/figwig-js/issues/13), so
Core can keep its existing block grid between native levels. The index omits
missing bases and rounds sums. Embedded summaries count missing values as zero.
Comparing these paths measures the cost of different semantics.

On the same 256-track mm10 chr1 file, a cold 1 Mb query centered at 163,280,000
read 33.02 MB without the index and 1.49 MB with it. At 100 kb both read about
8.39 MB of raw data. At chromosome scale the index reduced bytes but increased
reads from 37 to 63. These are FigWig JS 0.6 comparisons with and without the
sidecar, using getBinsMulti on padded 32-bin blocks for a 1,024 px axis. Local
timings used three trials with new readers and HTTP caching disabled.

## Keep the existing scheduler

The indexed Chromium run on Apple M5 with a 1,175 px axis reused cached bins on
a return to 1 Mb. The reader took 5 ms, while the default debounce waited about
200 ms. Reducing the delay to 50 ms started five foreground reads during a
two-second zoom with roughly 105 ms between updates, compared with one at the
default. The runs ended at slightly different spans. We discarded the shorter
default and a separate cache-only scheduling path to keep cancellation and
worker behavior simple. Eight 400 kb pans at a 2 Mb span reused prefetched
coverage without a foreground read.

Envelope fields and separate accounting of temporary extrema arrays were
excluded from this migration. GenomeSpy consumes and caches only means. The
experiments do not establish peak reader memory usage.
