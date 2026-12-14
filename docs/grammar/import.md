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

Use the same horizontal track above and to the left of a matrix. In this
[`surround`](./composition/surround.md) fragment, the top track follows the
matrix's x scale and the left track follows its y scale.

```json
{
  "surround": {
    "top": [{ "name": "columns", "import": { "url": "tracks/genes.json" } }],
    "left": [
      {
        "name": "rows",
        "import": { "url": "tracks/genes.json", "transpose": true }
      }
    ]
  }
}
```

For a named template, use
`"import": { "template": "genes", "transpose": true }`. The turn is always 90
degrees counterclockwise, even on the right side. The track's height becomes its
width, including any lane step. Histogram bars grow leftward by default.
In `surround.right`, the track's quantitative y scale reverses by default so
bars grow to the right. Set `reverse: false` on that scale in the source track
to keep the leftward direction. Text and point symbols turn with the track.
Generated axes use their new channel's layout.

Keep the track's original x dimension flexible when using it in a side region.
Its y scale for lanes or counts must stay local to the track. The host sets the
direction of the shared genomic scale. Reversing that scale changes position
order but leaves glyph rotation unchanged.

Declare rulers and selections on the host or in the import's `params`, using the
displayed channels. For example, use `"encodings": ["y"]` for a vertical genomic
interval. Data fields and references to an outer brush retain their original
meanings. Import-site [configuration](#import-site-config) also uses the
displayed channels.

### Supported tracks

Use Cartesian unit or layered views with `rect`, `rule`, `text`, and `point`
marks. Single-axis lazy data, genomic coordinate conversion, scored labels and
zoom-dependent opacity follow the transposed channel. Direct pixel offsets can
use expressions such as `datum.labelWidth / 2`. Specify a second endpoint for
rules with both x and y positions.

GenomeSpy rejects unsupported declarations during import. These include nested
imports, concatenation, facets, projections, track-owned interaction controls,
scaled offsets, custom perpendicular scale ranges, and expressions that read
`width`, `height` or scale helpers such as `domain('x')`. A field such as
`datum.width` is fine. For tracks that need screen-dependent logic or link
marks, author the vertical view directly.

## Import-site config

Import specs can also provide `config`. Import-site config is merged before the
imported spec's own root `config`, so imported tracks remain self-contained and
can still override host-level defaults when needed.

Track authors should expose customization hooks via `config.style` and `config`
buckets. Host specs can then customize imported tracks through import-site
`config`/`style` overrides and explicit properties.

See also [Config, Themes, and Styles](./config.md).

EXAMPLE examples/docs/grammar/import/named-template-repeat-config.json height=250
