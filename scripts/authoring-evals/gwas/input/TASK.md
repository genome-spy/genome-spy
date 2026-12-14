# GWAS Manhattan plot

Create a GenomeSpy Core specification in `spec.json` for the supplied
`gwas.tsv`. Use a single point plot with one point per association. The table
uses GRCh38 (`hg38`) and one-based positions. Put genomic position on the x-axis
and a quantitative field containing `-log10(p)` on the y-axis. Make each point
searchable by its variant ID.

Use the supplied GenomeSpy docs and packages.

Create an `index.html` that loads `spec.json` using the browser bundle from the
installed Core package. Set `window.genomeSpy` to the resolved result of
`embed()` so the grader can inspect the live plot. The page should show all four
points and both axes when served locally.
