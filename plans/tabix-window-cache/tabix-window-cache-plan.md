# Reuse decoded Tabix windows

Short pans and return visits can repeat parsing even when the underlying
file reader has cached the bytes. Keep complete windows on the Tabix source
so TSV, GFF3 and VCF share one policy. Avoid stitching partial results,
which risks duplicating records that straddle intervals.

## One milestone

Implement `feat(core): reuse overlapping windows in lazy Tabix sources`.
Make the cache opt-in. Match genome, resolution and ordered handles, preserve
published coverage during short pans and prefer keeping one window per
resolution. A replay carries the same identity for downstream consumers.
The source owns eviction and disposal. Transform reuse is separate.

Document the effect of extra records on aggregates. Verify backtracking,
empty windows, eviction, resolution changes, prefix changes and reordered
files. Existing specs keep fixed windows. Should a future limit account
for bytes as well as window count when records vary greatly in size?
