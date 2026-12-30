---
"@genome-spy/embed-examples": minor
---

<!-- category: feature -->

Try the experimental genome browser in the embedding examples.

Explore hg38 from chromosome bands down to individual bases. Compare CTCF
summits with signal, adjust gene and interval layouts, and toggle six-frame
translation independently of the reference sequence. Search a UCSC hub by name
or metadata and copy a track lookup. Use the refTSS, VISION footprints, MethBase
and ENCODE Integrative presets or add a hub to the picker with a custom
JavaScript title formatter. Side headings for hub tracks fit within 200 pixels.
Tracks + Figure shows additional details when the row is tall enough. Customize
both lines through the `hub-track-title` style and local `trackInfo` parameter.
Set `title` or `subtitle` on a track to override the theme, or pass an empty
string to clear that line. The picker flags different labels that refer to the
same file URL. The editor checks BigBed fields and warns about unsupported
filter defaults before adding a track. Inspect BED12 blocks, thick ranges and
item colors. Switch to Tracks + Grid for adjoining tracks with labeled signal
limits, or Tracks + Figure for aligned titles, subtitles and dashed dividers.
Tracks + Top titles places expanded headings above the plots in left-aligned 12
px text without dividers. Magenta caps fade in as scores exceed the fixed
display limits. The editor exports the selected layout and style defaults in a
`config` array that also works in Playground. Signals keep inherited heights and
colors until you customize them. Interval tracks preserve the shared genomic
axis.

The BigBed comparison shows regulatory elements, CTCF peak summits and connected
transcript blocks together at the α-globin locus. Switch between gene symbols,
transcript IDs and both together. The hub editor also respects BigBed label
fields and separators. Missing values leave no extra separators.

Gene strand arrows stay in place while you pan and zoom.
