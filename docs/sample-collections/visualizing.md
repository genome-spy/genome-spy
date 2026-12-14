---
title: Visualizing Genomic Sample Collections
---

# Visualizing Sample Collections

!!! note "Developer Documentation"

    This page is intended for users who develop tailored visualizations
    using the GenomeSpy app.

## Getting started

You can use the following HTML template to create a web page for your
visualization. The template loads the app from a content delivery network
and the visualization specification from a separate `spec.json` file placed
in the same directory. See the [getting started](../getting-started/index.md#local-web-server)
page for more information.

SNIPPET sample-collections/app-module-spec-file.html

For a complete example, check the
[website-examples](https://github.com/genome-spy/website-examples/blob/master/index.html)
repository on GitHub.

The App defaults to `embedMode: "standalone"`, which manages URL state and
bookmarks. When embedding in a host application that owns these, pass
`{ embedMode: "embedded" }` as the third argument to `embed`. Local interaction
controls remain available.

When developing sample-collection visualizations locally, use the
[Inspector](../api/inspector.md) from the three-dot menu in the App toolbar to
inspect the live view hierarchy, dataflow, params, and scale/axis/legend
resolutions.

### Schema-assisted editing

Follow the general
[schema-assisted editing instructions](../grammar/index.md#schema-assisted-editing)
and use the App schema at `https://genomespy.app/schema/app/v<major>.json`.
Use the CLI to check the entry spec and start an App preview.
[App CLI workflow](../using-genomespy-with-coding-agents.md#check-an-app-spec-from-the-terminal)

See
[TypeScript declarations](../using-genomespy-with-coding-agents.md#typescript-declarations)
for `AppRootSpec` and the App declaration directory.

## Specifying a Sample View

The GenomeSpy app extends the core library with a new view composition operator
that allows visualization of multiple samples. In this context, a _sample_ means
a set of records representing an organism, a piece of tissue, a cell line,
a single cell, etc. Each sample gets its own track in the visualization, and the
behavior resembles the Core [facet operator](../grammar/facet.md). Sample views
are optimized for rendering and interacting with very large datasets, and can
show [sample-specific metadata](metadata-sources.md) alongside the tracks.
For a simple repeated plot using only Core, see the
[genomic facet example](../grammar/facet.md#genomic-tracks).

A sample view is defined by the `samples` and `spec` properties. To assign a
track for a row, define a sample-identifier field using the `sample`
channel. More complex visualizations can be created using the
[`layer`](../grammar/composition/layer.md) operator. Unlike Core facets, sample
views can partition a different data source for each layer using its `sample`
channel. This enables concurrent visualization of multiple data types. For
instance, the bottom layer could display segmented copy-number data, while the
top layer might show single-nucleotide variants.

```json
{
  "samples": {
    // Optional sample identifiers and label settings
    ...
  },
  "metadata": {
    // Optional metadata sources and metadata matrix layout
    ...
  },
  "spec": {
    // A single or layer specification
    ...,
    "encoding": {
      ...,
      // The sample channel identifies the track
      "sample": {
        "field": "sampleId"
      }
    }
  }
}
```

!!! note "But we have Band scale?"

    Superficially similar results can be achieved by using the
    ["band"](../grammar/scale.md) scale on the `y` channel. However, you can not
    adjust the intra-band y-position, as the `y` channel is already reserved for
    assigning a band for a datum. On the other hand, with the band scale, the
    graphical marks can span multiple bands. You could, for example, draw lines
    between the bands.

### Implicit sample identifiers

By default, GenomeSpy extracts sample identifiers from the field encoded with
the `sample` channel, and each sample gets its own track.

#### Example

This example displays four segments for each of three samples. The required
`samples` object is empty, so GenomeSpy derives the samples and their order
from the `sample` field in the data.

EXAMPLE examples/app/samples.json runtime=app height=200

### Defining sample identity

Use `samples.identity` to define sample order, display names, or the complete
sample set independently from the visualized data. Identity can come from
explicit data or a configured metadata source.

APP_SCHEMA SampleIdentityDef

#### Identity from metadata

When a metadata source already defines the samples, reference its `id`:

```json
{
  "samples": {
    "identity": {
      "metadataSource": "fetal-tissues",
      "displayNameField": "rowLabel"
    }
  },
  "metadata": {
    "sources": [{ "import": { "url": "metadata-figwig.json" } }]
  }
}
```

The backend supplies canonical IDs in source order. Figwig uses track names;
Zarr uses matrix row IDs. Labels are optional and default to IDs. Table and
Figwig sources can read labels from raw attributes even when those columns are
excluded from displayed metadata. Zarr currently supports IDs as labels only.

With exactly one metadata source, the shorthand uses its IDs as labels:

```json
"samples": { "identity": "metadata" }
```

Multiple sources require an explicit `metadataSource`. Identity loads before
dependent signal queries and reuses the source's cached adapter for subsequent
metadata imports. `initialLoad: false` defers attributes, while IDs are still
read when the source is selected for identity. An empty source produces an empty
sample view. IDs must be nonempty and unique; identity-loading errors fail
initialization.

APP_SCHEMA MetadataSampleIdentityDef

#### Identity from explicit data

```json title="Explicit sample identity"
{
  "samples": {
    "identity": {
      "data": { "url": "samples.tsv" },
      "idField": "sample",
      "displayNameField": "displayName"
    }
  },
  ...
}
```

This configuration reads sample ids and display names from `samples.tsv`.
Sample metadata, like clinical attributes, has to be provided separately in a
[`metadata`](metadata-sources.md) source.

The following properties configure `samples.identity`:

APP_SCHEMA DataSampleIdentityDef

The example below defines three samples and their display names with inline identity
data.

EXAMPLE examples/app/samples-identity.json runtime=app height=200

### Showing sample y-axes

Sample views can show vertical axes for the repeated sample plots when the
child `spec` defines a y-axis. By default, the axis is repeated for every
visible sample whose row is tall enough. Dense views hide the axes automatically
to avoid clutter.

The sample view property that enables and disables this behavior is:

APP_SCHEMA SampleSpec sampleYAxis

When `sampleYAxis` is enabled, the following properties configure how sample
y-axes are shown:

APP_SCHEMA SampleYAxisDef mode minSampleHeight

### Adjusting sample labels

The `samples` object controls sample labels. For example, to increase the
sample label font size, use the following configuration:

```json title="Adjusting font sizes"
{
  "samples": {
    ...,
    "labelFontSize": 12
  },
  ...
}
```

The following properties allow for fine-grained control of the font styles:

APP_SCHEMA SampleDef labelFont labelFontSize labelFontWeight labelFontStyle labelAlign

In addition, the following sample label properties are supported:

APP_SCHEMA SampleDef labelTitle labelLength labelOverflow

Sample row and group layout can be adjusted with the `sampleLayout` property:

APP_SCHEMA SampleSpec sampleLayout

APP_SCHEMA SampleLayoutDef sampleHeight groupSpacing peekGroupSpacing sampleSpacingFactor

Metadata attribute label and matrix layout properties are documented in
[Configuring Metadata Sources](metadata-sources.md#metadata-configuration).

For runtime parameters that respond to the sample layout and current sample
set, see [Sample View Parameters](sample-view-parameters.md). For summary
tracks across samples or sample groups, see
[Aggregating Samples](aggregating-samples.md).

## Replacing sample collections

An App can start without a SampleView and attach one later through `api.views`.
Keep a persistent concat with a fixed assembly and an explicit shared locus scale.
Independent annotation siblings can stay in that concat while the SampleView is
removed and recreated. App supports one active SampleView.

```js
import { embed } from "@genome-spy/app";

const api = await embed(container, {
  name: "tracks",
  assembly: "hg38",
  scales: { x: { name: "locus", type: "locus", zoom: true } },
  resolve: { scale: { x: "shared" } },
  vconcat: [], // Independent annotation tracks can go here.
});
const tracks = api.views.get({ scope: [], view: "tracks" });
let cohort;

// The host supplies a SampleSpec compatible with the fixed assembly.
async function openCohort(nextSampleSpec, persistenceContext = null) {
  if (cohort) {
    await api.views.remove(cohort);
    cohort = undefined;
    // The host can now revoke blob URLs belonging to the removed cohort.
  }
  await api.setPersistenceContext(persistenceContext);
  cohort = await api.views.insert(tracks, nextSampleSpec);
}
```

Await each replacement before starting another. Removing a cohort clears its
metadata, grouping, filters, selections, and undo/redo history. The operation is
not undoable. Surviving annotations, their loaded data, and the current locus stay
in place. If the next insertion fails, its partial resources are released and the
App remains empty and ready for another insertion. Keep host-owned blob URLs valid
until awaited removal or failed-insertion cleanup finishes.

`setPersistenceContext` changes source-specific bookmark identity without
recreating App or changing cohort data. Pass `null` to disable source bookmarks,
or provide a context such as:

```js
await openCohort(nextSampleSpec, {
  specId: "dataset-b",
  baseUrl: "https://example.org/dataset-b/",
  remoteBookmarks: { url: "bookmarks.json" },
});
```

A remote bookmark URL must be absolute or have an explicit `baseUrl`. Relative
bookmark content resolves from the remote bookmark file's directory. Detachment
clears the previous source context; insertion does not configure persistence or
automatically restore a bookmark.
