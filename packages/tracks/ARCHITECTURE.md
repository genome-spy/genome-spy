# Tracks architecture

This package owns track metadata and versioned GenomeSpy views. It can be served
as static files. Core reads data from the original providers and renders the
views. Apps own discovery, selection, track order and saved track instances.

| File                                                                                                                            | Responsibility                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [Catalogue](src/catalogue.json)                                                                                                 | Track IDs, assembly, format, data and index URLs, source and terms links, and relative template paths.       |
| [Templates](src/templates/)                                                                                                     | Marks, colors, labels, tooltips and zoom limits.                                                             |
| [Signal profiles](src/signal-profiles.json), [interval sources](src/interval-sources.json), [VCF sources](src/vcf-sources.json) | Reviewed metadata and exact source matches for specialized display.                                          |
| [Interval profiles](src/interval-profiles.json) and [interval view](src/intervalView.mjs)                                       | Map reviewed BigBed fields and URLs to a native child view. An unmatched source returns no specialized view. |
| [Tooltip helper](src/tooltip.mjs)                                                                                               | Display the complete fields already resolved by Core.                                                        |
| [Example](src/example.mjs)                                                                                                      | Bind catalogue URLs to their templates without app code.                                                     |

Keep track IDs, source and index URLs, and template paths stable for consumers.
Check the source schema before adding fields or assigning units. Titles belong
inside each track. The y axis is for ticks and tick labels.

The initial catalogue and JSON views came from the GenomeSpy Apps Track Hub
snapshot at `3aa4c8a7e2a045fffaa3c157049df37941a3fa29`. The checked-in JSON is
the source for this package. The package's tests use those files directly,
independent of the original Python authoring code.

The assembly-first list and source links draw on
[JBrowse 2 genome hubs](https://github.com/GMOD/jb2hubs). Run the package checks
with `npm test -w @genome-spy/tracks`.

## Genome sources

Import `@genome-spy/tracks/assemblies/hg38.json` for the ordered nuclear
chromosomes, indexed FASTA, UCSC cytobands and NCBI RefSeq release 232.
The index hash checks the file layout. It cannot verify the bases.
See [the example](src/example.mjs) for binding URLs and chromosome names
to the independent views in `annotations/`. The gene views include search.

The annotation views and hg38 definition come from GenomeSpy Sequence
Designer (7189348), including the GenomeSpy cytoband and gene examples.
The motif view consumes scored matches and logo rows supplied by the app.
`sources/jaspar-vertebrates.json` identifies the original JASPAR CORE
frequency matrices and their licence. UCSC and ENCODE endpoints are separate
imports. Applications decide when to fetch, scan or save data.
