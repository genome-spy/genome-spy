# Asynchronous subgraphs in GenomeSpy

High-level proposal for
[#782](https://github.com/genome-spy/genome-spy/issues/782). The next step is a
detailed design for one end-to-end experiment.

**Can we keep panning and zooming smooth while a worker loads a BAM window and
runs the entire dataflow that turns it into a pileup?** Use the same
[NA12878 long-read example](../../examples/core/lazy-data/na12878-ont-pileup.json)
with and without worker placement. The issue reports a median of 125 ms of
processing across 12 pans. Reproduce the baseline on the test machine. Judge
success by how promptly the display follows input, including the frame that
presents new data.

## First experiment

Place one connected part of the columnar graph in one persistent worker. It
spans several views and has multiple outputs. Loading each track separately
would duplicate the shared input and lose reuse across branches.

```text
Main     gestures, live scales, ticks, labels, layout, zoom message
            ↓ requested interval, assembly, scoped input changes
Worker   indexed BAM reads → decode and pack columns → shared read filters
            ├─ CIGAR expansion → depth and insertion support
            ├─ mismatches → base-quality filter → stacked support
            └─ lane assignment → read blocks, indels, soft clips, mismatches
            ↓ output tables and their window coverage
Main     accept together → update domains and geometry → draw and pick
```

Install the graph once. Keep file handles, intermediate columns and operator
caches in the worker. Start by returning final tables to main-thread collectors
and their [readouts](../../packages/core/src/data/columnarReadout.js) so
existing consumers can read accepted data synchronously. Measure the remaining
cost of preparing geometry and uploading it.

Keep [`Graph.settle()`](../../packages/core/src/data/columnar/graph.js)
synchronous in each context. The graph owns dependency readiness and acceptance.
The host owns dispatch, cancellation, transport and worker lifetime. While a
replacement is pending, draw the last accepted geometry against the current
scales where coverage permits. Expose pending status to downstream computations.
Axes and labels must follow the gesture in the same frame.

## Questions for the detailed plan

1. **How do we describe the partition?** Trace
   [ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
   from the resolved data-parent tree to collectors. Identify the smallest
   serializable description that can instantiate the existing operators in
   either context. Include generated locus conversions, identifiers and sorts,
   side relations and scoped parameter identities. The soft-clip lookup needs
   chromosome sizes from
   [axisGenome](../../packages/core/src/data/sources/lazy/axisGenomeSource.js).
   The independent `zoom-message` and generated guides stay local.
   [VegaFusion](https://vegafusion.io/about/how_it_works.html) is a precedent
   for listing the data and signals crossing a partition.
2. **Where does the source split?** Separate live scale observation and
   [window scheduling](../../packages/core/src/data/sources/lazy/intervalUrlSource.js)
   from
   [BAM access and packing](../../packages/core/src/data/sources/lazy/bamSource.js).
   Trace field pruning, progress, abort, coverage and handle disposal. Check
   what happens to the existing
   [BGZF pool](../../packages/core/src/data/sources/lazy/bgzfRead.js) inside a
   worker. Offloading decompression alone leaves the expensive transforms on the
   main thread.
3. **Which changes require work?** Trace one pan, one zoom threshold and one
   filter change through
   [reactive scheduling](../../packages/core/docs/architecture/reactivity.md).
   Send `minIndelLength` only when its value changes. Changing base quality
   should reuse extracted mismatches. Animating lane height should stay local.
   Decide how to coalesce rapid requests while the worker is busy.
4. **Which results can the host accept?** Apply input changes before checking
   results and errors against the current instance, invocation and dependency
   revisions. `Graph.settle()` reports changes since the worker's previous
   settlement. If the host discarded that result, how can the next reply supply
   all changes since the host's last accepted publication? Compare sending
   complete outputs with tracking accepted revisions per output.
5. **What stays visible while work is pending?** A pending readout loses its
   snapshot and picking access. Investigate how to retain the displayed revision
   for drawing and picking while
   [readiness](../../packages/core/src/view/dataReadiness.js) reflects the
   outstanding work. Swap related outputs, lane extent, geometry and picking IDs
   together at a frame boundary. Check how to keep IDs distinct across contexts
   given the
   [allocator's module-local counter](../../packages/core/src/data/columnar/kernels/identifierAllocator.js).
6. **What crosses the boundary?** Measure bytes and copying for real output
   columns, especially repeated read sequences.
   [Lazy strings](../../packages/core/src/data/columnar/lazyStringColumn.js) can
   carry decoder functions. Compare materializing required fields with
   transferring owned buffers and reconstructing readers. Preserve logical row
   order, missing fields, facets and file metadata. Never detach retained
   storage.
7. **How does a host opt in?** Try an embedding override selecting a pipeline
   and a host-supplied worker factory. Keep the synchronous import free of the
   worker entry. Investigate separate registrations, unavailable operators and
   startup errors.
   [JBrowse's embedding experience](https://github.com/GMOD/jbrowse-components/blob/v5.0.0-rc.2/packages/product-core/src/pluginInput.ts#L40-L62)
   motivates testing packed consumers in development and production alongside
   [#827](https://github.com/genome-spy/genome-spy/issues/827).

## Proposed milestones

1. **Prove publication semantics.** Exercise the graph and binding with a
   controllable runner sharing input with a synchronous branch. Cover late
   results and errors, simultaneous and unrelated updates, debounce admission,
   disposal and recovery to an empty result. Supersede a completed window before
   the host accepts it by changing only base quality. Verify that the next
   publication includes the new window's depth and lanes alongside the updated
   mismatches. Record the
   [publication rules](https://github.com/genome-spy/genome-spy/blob/b9334ffdd5ae2fafa619c566c2398cf63d4cbbd6/plans/columnar-restart/engine-design.md#future-asynchronous-subgraphs)
   in Core's dataflow notes. Tentative commit
   `feat(core): accept asynchronous subgraph publications`.
2. **Run the pileup in a real worker.** Connect the host, BAM source and
   multi-view graph to the existing renderers. Verify that the same tables drive
   WebGL and WebGPU without renderer-specific logic in the graph. Document how
   to select each placement and reproduce the comparison below. No spec
   migration is required. Tentative commit
   `feat(core): run the BAM pileup dataflow in a worker`.

## How we decide whether it works

- **Prove placement.** Capture a browser trace showing BAM access, decoding,
  column packing and both summary and read pipelines executing off the main
  thread. Check for accidental synchronous fallback and duplicate work.
- **Prove correctness.** Compare settled outputs, domains, lanes and tooltip
  values with the synchronous run. Pan rapidly, reverse direction, zoom through
  the default 5, 20 and 100 kb windows and beyond the loading limit, change
  filters and toggle soft clips. Check that a deletion connector disappears in
  the same frame that the backbone bridges it. Repeat panning and quality
  filtering with the fixed-window
  [HG002 example](../../examples/docs/examples/genomic-data/bam-read-alignments.json).
- **Check pending frames.** Delay a result in both WebGL and WebGPU. Pan within
  existing coverage and hover a read. Verify that ticks and labels track the
  gesture, the tooltip matches the displayed read, and downstream computations
  wait for fresh data. Check again when the new frame appears.
- **Prove responsiveness.** Replay identical interactions on the same device and
  renderer. Test the default 200 ms BAM debounce and repeat at zero. Cross a
  loading boundary and continue panning inside the requested window. Require a
  trace showing that gestures overlap processing and publication. Separate cold
  loads from cached pans. Compare frame intervals (p95 and worst), missed
  frames, main-thread long tasks, memory and time to the first usable
  replacement frame. Include transfer, buffer filling and upload. Set the frame
  budget from the display refresh rate and compare against a pan over already
  loaded data. Success requires fewer stalls during interaction and coherent
  frames through publication. A faster worker with the same dropped frames would
  fail this test.

If receiving tables still stalls interaction, investigate worker-resident
collectors, renderer-provided buffer builders and revision-aware asynchronous
picking next. Defer public placement syntax, multiple workers, a stable
interchange format and grouped FUSE until the BAM experiment informs them.
