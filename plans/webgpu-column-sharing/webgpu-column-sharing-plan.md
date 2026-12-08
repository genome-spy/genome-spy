# Share interleaved point series

The yearbook’s expression and tissue marks use the same eight data columns in
the same row order. They assign the four coordinate columns to different roles.
The picking IDs, semantic scores, and brush category IDs also match. Share the
existing interleaved series buffer so render, picking, and compute compaction
use the same layout machinery as ordinary point marks.

- The renderer packs scalar arrays into one immutable storage buffer. A circle
  mark can use any subset of its columns by binding names to the existing
  interleaved offsets. A mark binds one group for its complete set of series.
  Keep scales and selections on the mark. Validate count, renderer ownership,
  formats, and device byte limits. Capture the arrays during upload and release
  them from the renderer when packing finishes.
- Core reuses prepared column arrays by immutable source, row order, and
  conversion. A compatible mark borrows an existing group containing all of its
  columns. Publications that change the series recreate the retained mark
  through its existing path. Adding or removing a borrower leaves the buffer
  fixed. Ordinary per-mark packing handles configurations outside this path.
- Keep categorical encodings, placement, and draw order in their existing
  owners. Use a shared WebGPU indexer for a projected selection field when its
  immutable dictionary column is shared. The same indexer encodes membership.
- Verify subset drawing and picking, compaction, category widths, view lifetime,
  and the yearbook brush. Compare runtime lines and GPU allocations with the
  mixed-buffer implementation below.

### Mixed-buffer baseline on master `711ae4bea`

Six interleaved Chrome 158 runs per build, with the HTTP cache disabled, loaded
all 3,936,337 rows. The median time from navigation to first GPU completion fell
from 2.08 s to 1.68 s. From the start of the first render, the corresponding
medians were 813 ms and 539 ms.

Point-series GPU buffers fell from 220,434,872 to 161,389,840 bytes. The branch
uploaded one 66,917,752-byte shared buffer for four coordinates and the packed
category column. The expression and tissue marks each used 47,236,044 bytes for
their private series.

Sampled row IDs and summary tables matched across builds. The same expression
brush selected 556,167 cells on both builds and produced identical summary
tables. Repeated canvas captures varied within each build.

### Interleaved result

Four interleaved Chrome 158 runs per build loaded all 3,936,337 yearbook rows.
The median first GPU completion fell from 1.683 s on the mixed-buffer branch to
1.606 s. From the start of the first render, the corresponding medians were 535
ms and 453 ms. Both builds selected 556,167 cells with the same brush and
produced identical summaries. The expression and tissue marks now use one
110,217,436-byte series buffer.

A synthetic Arrow dataset verified that inserting a mark that reads fewer
columns and removing the first borrower left the upload count at one. Both
remaining marks adopted the one new buffer when the dataset was republished.

### Generalization beyond the yearbook

An independent paired RNA/ATAC UMAP with 815,777 rows uses two 22,841,756-byte
buffers with sharing enabled or disabled. Its Arrow file has seven record
batches. Core's preparation cache handles single-block publications, so the
panels prepare distinct arrays even though the corresponding values match.
Rewriting the same data into one batch for a local control produced one
22,841,756-byte buffer with the same spec.

The draft is open for a scope decision. Decide whether the yearbook savings
justify the additional code, or whether the original multi-batch workload should
share a buffer before this proceeds. Core currently reuses an existing group
when it covers every required array, so views whose column sets overlap only in
part generally keep separate buffers.
