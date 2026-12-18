# Tabix TSV

The `"tabix"` source enables the retrieval of tab-separated records stored in
a bgzip-compressed, tabix-indexed file. It returns plain objects using the
field names from `columns`, from a commented header line in the tabix file
header, or from the first row of a plain TSV header. Field types are inferred
automatically unless you provide `parse` (see [eager data sources](../eager/loading-and-parsing.md#tabular-formats)
for the supported syntax). If the file uses bare chromosome names, set
`addChrPrefix` to `true` to align them with GenomeSpy's UCSC-style genomes.

Advanced multi-file Tabix views can use a URL template together with an
`indexUrl` template. See [URL templates and multiple files](../multi-url.md).

When switching between files at different resolutions, use the same
parameter in the `url` and `windowSize` expressions. Set `debounce` to
zero to request each resolution during continuous zoom.

## Parameters

SCHEMA TabixTsvData

Indexed retrieval is based on [GMOD](http://gmod.org/)'s
[tabix-js 3.2.2](https://github.com/GMOD/tabix-js/tree/v3.2.2) library.
