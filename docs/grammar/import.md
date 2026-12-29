# Importing Views

GenomeSpy facilitates reusing views by allowing them to be imported from the
same specification by name or from external specification files by a URL. The
files can be placed flexibly – it may be practical to split large specifications
into multiple files and place them in the same directory. On the other hand, if
you have created, for example, an annotation track that you would like the share
with the research community, you can upload the specification file and the
associated data to a publicly accessible web server. The imported views, both
named and URLs, can be parameterized to allow for customization.

## Properties

SCHEMA ImportSpec

### UrlImport

SCHEMA UrlImport

### TemplateImport

SCHEMA TemplateImport

## Importing from a URL

Views can be imported from relative and absolute URLs. Relative URLs are
imported with respect to the current
[`baseUrl`](./index.md#unit-view-reference).

The imported specification may contain a single, concatenated, or layered view.
The `baseUrl` of the imported specification is updated to match the directory of
the imported specification. Thus, you can publish a view (or a track as known in
genome browsers) by placing its specification and data available in the same
directory on a web server.

The URL import supports parameters, which are described below within the
[named templates](#repeating-with-named-templates).

```json title="Example"
{
  ...,
  "vconcat": [
    ...,
    { "import": { "url": "includes/annotations.json" } },
    { "import": { "url": "https://example.site/tracks/annotations.json" } }
  ]
}
```

## Repeating with named templates

Instead of importing from external files, views can offer named `templates` for
reuse by their descendants. In the example below, the provided specification
features a template called "myTrack," which is applied twice, each instance with
a unique set of parameters. The imported view can access the parameters using
[expressions](./expressions.md). This approach enables the modification of
visual elements through parameter changes, streamlining the creation of varied
visualizations from a single template without the need to duplicate the base
specification fragment.

Naming an import instance (`name` on the import spec) overrides the imported
view's own name and creates a _scope_ for addressing descendant views. This is
used in the [App](../sample-collections/visualizing.md) for
[bookmarkable](../sample-collections/analyzing.md#bookmarking-and-sharing) state
like view visibility. When repeating templates, give each import instance a
unique `name` so that descendants with the same internal names remain
unambiguous.

Import specs can also override the imported view's default visibility using
`visible`. This is useful when importing the same template multiple times with
different parameters and choosing which instance is shown by default.

EXAMPLE examples/docs/grammar/import/named-template-repeat.json height=250

## Vertical tracks

Set `"transpose": true` inside `import` to reuse a horizontal track vertically.
This [surround](./composition/surround.md) imports the same cytoband and
RefSeq gene tracks twice. The top tracks follow the x scale. The transposed
tracks on the left follow the y scale.

Both axes initially show 0.5–11.5 Mb on chromosome 17 in hg38. The diagonal
connects matching coordinates. Zoom over the top or left tracks to change
one axis at a time.

EXAMPLE examples/docs/grammar/import/vertical-tracks.json height=540 spechidden

!!! disclaimer ""

    See the [cytoband](../examples/genomic-data/cytobands.md) and
    [RefSeq gene annotation](../examples/genomic-data/refseq-genes.md)
    examples for data sources and applicable disclaimers.

For a named template, use
`"import": { "template": "genes", "transpose": true }`. The turn is always 90
degrees counterclockwise, even on the right side. The track's height becomes its
width, including any lane step. Histogram bars grow leftward by default.
In `surround.right`, the track's quantitative y scale reverses by default so
bars grow to the right. Set `reverse: false` on that scale in the source track
to keep the leftward direction. Text and point symbols turn with the track.
Axes turn with the track.

Keep the track's original x dimension flexible when using it in a side region.
Its y scale for lanes or counts must stay local to the track. The host sets the
direction of the shared genomic scale. Reversing that scale changes position
order but leaves glyph rotation unchanged.

Inside the track, use the original horizontal channels for expressions,
transforms, rulers and selections. For example, `width` gives the length of
the vertical track and `domain('x')` follows the host's y domain. New rulers
and selections declared at the import site use the displayed channels. Use
`"encodings": ["y"]` there to brush a vertical interval. Overrides of existing
parameters retain their original scope. If two brushes accept the same drag,
a local brush gets the gesture before an import-site brush. Container brushes
capture first unless a nearer declaration shadows the parameter.

Use a Cartesian unit or layered view in its own plot. Leave the track's width
flexible and omit viewport sizes. Declare the shared scale on the host's y
channel. Nested turns and triangle projections are unsupported.

## Import-site config

Set `config` alongside `import` to customize one instance of a template or
URL import. When the imported root and the import site set the same
property, the import site wins. Other properties keep their defaults.

For example, the `myTrack` template below defines a style called `series`
with blue points of size 120. The first import changes the size to 40 and
keeps the blue color. The second changes the color to red and keeps the
size at 120. Each import also sets its own grid and border colors.

EXAMPLE examples/docs/grammar/import/named-template-repeat-config.json height=250

To let callers customize a track, put its defaults in the root `config`.
Properties set directly on a mark, such as `mark.color`, still take
precedence over [configuration defaults](./config.md#resolution-order).
