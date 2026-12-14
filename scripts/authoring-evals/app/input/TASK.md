# Explore sample segments by cohort

Build a GenomeSpy App visualization for the supplied `segments.tsv` and
`samples.tsv`. Show one track per sample, color the segments by state, and
display the cohort metadata so users can group the tracks by cohort.

The sample ID is in the `sample` column of both tables. Segment coordinates are
zero-based, half-open intervals on a shared axis. Keep the two data files
unchanged and give the user a way to open the result.
