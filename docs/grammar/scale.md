---
title: Scales for Genomic Data Visualization
---

# Scales

Scales are
[functions](https://observablehq.com/@mkfreeman/animated-scale-diagram) that map
abstract data values (e.g., a type of a point mutation) to visual values (e.g.,
colors that indicate the type).

By default, GenomeSpy configures scales automatically based on the data type
(e.g., `"ordinal"`), the visual channel, and the data domain. As the defaults
may not always be optimal, the scales can be configured explicitly.

Scale defaults can also be configured globally using `config.scale` and
`config.range`. For example, color defaults by data type can be set with
`nominalColorScheme`, `ordinalColorScheme`, and `quantitativeColorScheme`. See
[Config, Themes, and Styles](./config.md).

```json title="Specifying a scale for a channel"
{
  "encoding": {
    "y": {
      "field": "impact",
      "type": "quantitative",
      "scale": {
        "type": "linear",
        "domain": [0, 1]
      }
    }
  },
  ...
}

```

In composed views, shared scales can also be configured at the view level. See
[Shared scales in composed views](#shared-scales-in-composed-views).

## Vega-Lite scales

GenomeSpy implements most of the [scale types of
Vega-Lite](https://vega.github.io/vega-lite/docs/scale.html). The aim is to
replicate their behavior identically (unless stated otherwise) in GenomeSpy.
Although that has yet to fully materialize, Vega-Lite's scale documentation
generally applies to GenomeSpy as well.

The supported scales are: `"identity"`, `"linear"`, `"pow"`, `"sqrt"`,
`"symlog"`, `"log"`, `"ordinal"`, `"band"`, `"point"`, `"quantize"`,
`"threshold"`, and `"sequential"`. The `"sequential"` type is retained for
backwards compatibility.

Set `scale` to `null` to use data values directly on numeric and color channels.
You can omit `type` on these encodings. For example, an `xOffset` definition of
`{"field": "jitterPx", "scale": null}` uses the field in pixels. A disabled
scale applies to its own encoding, leaving sibling scales in a composed view
available.

A field or expression on a secondary endpoint uses its primary channel's
scale when enabled. With `scale: null` on `x`, `x2` uses fractions of the view
width. With `scale: null` on `xOffset`, `x2Offset` uses pixel offsets.

On `color`, `fill`, and `stroke`, a disabled scale uses the color strings in the
field directly. GenomeSpy accepts colors supported by
[`d3-color`](https://d3js.org/d3-color), including named colors, hex codes, and
`rgba()` values. A null color is transparent.

Currently, the following scales are **not** supported: `"time"`, `"utc"`,
`"quantile"`, `"bin-linear"`, `"bin-ordinal"`.

!!! note "Relation to Vega scales"

    In fact, GenomeSpy uses [Vega
    scales](https://vega.github.io/vega/docs/scales/), which are based on
    [d3-scale](https://github.com/d3/d3-scale). However, GenomeSpy has GPU-based
    implementations for the actual scale transformations, ensuring high
    rendering performance.

### Color schemes

GenomeSpy provides two color schemes for Hi-C contact maps alongside the
[Vega schemes](https://vega.github.io/vega/docs/schemes/).

- `higlassfall` goes from white through orange and red to black.
  [HiGlass heatmap palette](https://docs.higlass.io/track_types.html#heatmap)
- `juiceboxred` goes from white to red.
  [Juicebox observed color scale](https://github.com/aidenlab/Juicebox/blob/e2beb10f9cca36a83bb723fe5995d57e479db180/src/juicebox/mapcolorui/ColorScaleHandler.java#L107-L120)

### Named color scale styles

Several plots can use the same palette while keeping independent domains.
Define a [named style](./config.md#named-styles-and-resets) for the role of
the palette and select it on a `color`, `fill` or `stroke` scale.

Scales share `config.style` with marks, guides and views. In reusable
themes, a domain prefix and a `-scale` suffix can help avoid name
collisions. Both are optional.

```json
{
  "config": { "style": { "assay-intensity-scale": { "scheme": "viridis" } } },
  "data": { "values": [{ "score": 0.6 }] },
  "mark": "rect",
  "encoding": {
    "fill": {
      "field": "score",
      "type": "quantitative",
      "scale": { "style": "assay-intensity-scale", "domain": [0, 1] }
    }
  }
}
```

This GenomeSpy extension also works on view-level `scales.fill`,
`scales.stroke` and `scales.color`. A list of names applies left to right.
The last style supplying a range or scheme wins. A direct mapping on the
scale overrides the styles. Keep the domain, interpolation and other scale
settings on the scale itself.

For a [shared scale](#shared-scales-in-composed-views), select the style
on the owning view or agree on one ordered list across encodings. Members
can omit the selector. A direct mapping on one member applies to all of
them. The owner supplies the style definitions, and expressions follow
the same [parameter scope](#parameter-scope) as inline mappings.

When any member selects a style, GenomeSpy checks the whole scale for
conflicts. It rejects a declaration with both `range` and `scheme` and
members that supply different direct mappings. This check
applies even if the style name is missing from the theme. An empty list
or a [theme default](./config.md#default-palettes-for-a-subtree) alone
keeps the existing rules for direct properties.

## GenomeSpy-specific scales

GenomeSpy provides two additional scales that are designed for molecular
sequence data. When you supply an index or an already linearized locus through
`field`, the scale assumes the positions are valid.
[Filter](transform/filter.md) out missing or non-finite positions before
encoding them. These fields bypass
[genomic linearization](genomic-coordinates.md#encoding-genomic-coordinates).

### Index scale

The `"index"` scale allows mapping index-based values such as nucleotide or
amino-acid locations to positional visual channels. It has traits from both the
continuous `"linear"` and the discrete `"band"` scale. It is linear and zoomable
but maps indices to the range like the band scale does – each index has its own
band. Properties such as `padding` work just as in the band scale.

Indices can be zero-based or one-based. Configure the scale domain to match the
index values in the data. The numbering of axis labels can also be
[adjusted](#adjusting-the-indexing-of-axis-labels) without transforming the
data values. Fractional input values are floored before scaling, so `3.9` is
placed at index 3. Scale domains may still have fractional bounds during smooth
zooming and panning.

The index scale is used by default when the _field_ type is `"index"`.

User-facing two-point domains on index scales are inclusive. For example,
`"domain": [2, 4]` covers the indices 2, 3, and 4. Domains inferred from
observed data also include the last observed index.

#### Point indices

When only the primary positional channel is defined, marks such as `"rect"` fill
the whole band.

EXAMPLE examples/docs/grammar/scale/point-indices-bands.json height=100 spechidden

Marks such as `"point"` that do not support the secondary positional channel are
centered.

EXAMPLE examples/docs/grammar/scale/point-indices-centers.json height=100 spechidden

#### Segment indices

When the index scale is used with segments, e.g., a `"rect"` mark that has both
the `x` and `x2` channels defined, the ranges must be [half
open](http://genome.ucsc.edu/blog/the-ucsc-genome-browser-coordinate-counting-systems/).
For example, if a segment should cover the indices 2, 3, and 4, a half-open
range would be defined as: x = 2 (inclusive), x2 = 5 (exclusive).

Thus, `scale.domain` uses inclusive bounds, whereas ranged mark encodings such
as `x`/`x2` use half-open interval edges directly.

EXAMPLE examples/docs/grammar/scale/range-indices.json height=100 spechidden

#### Adjusting the indexing of axis labels

When data values are zero-based but axis labels should use one-based numbering,
set `numberingOffset` to `1`. The offset does not transform the data values, but
tick generation takes it into account so labels fall on nice round values.
Consequently, it may change which data indices receive ticks.

EXAMPLE examples/docs/grammar/scale/numbering-offset.json height=100 spechidden

#### Including the first index as a tick

Use `axis.extraValues` to add specified values while retaining automatically
generated ticks. Extra values outside the visible domain are omitted. This is
useful for one-based protein residue positions, where automatic tick generation
may start at a round value such as 100; adding 1 identifies the first residue.
`extraValues` applies only to continuous scales and is ignored on discrete
scales.

EXAMPLE examples/docs/grammar/scale/extra-axis-values.json height=100 spechidden

### Locus scale

The `"locus"` scale is similar to the `"index"` scale, but provides a
genome-aware axis with concatenated chromosomes. See
[genomic coordinates](genomic-coordinates.md) for assembly and
coordinate-system details. Locus scales resolve their assembly from
`scale.assembly` or, if omitted, from the root `assembly`. If root `assembly`
is omitted and root `genomes` has exactly one entry, that entry is used as the
default assembly.

The locus scale is used by default when the field type is `"locus"`.
Like index inputs, fractional linearized locus values are floored before
scaling.

!!! note

    The locus scale does not map the discrete chromosomes onto the concatenated
    axis. It's done by the
    [linearizeGenomicCoordinate](transform/linearize-genomic-coordinate.md)
    transform.

#### Specifying the domain

A locus scale shows the whole genome by default. When writing a spec by hand,
you can paste a genome-browser range into `domain`,
[`zoom.extent`](#zoom-extent), or a
[selection-linked domain's `initial`](#domain-from-selection-parameters).
Positions in the string are **one-based and inclusive**. Thousands separators
are optional.

```json
{ "domain": "chr3:450,001-950,001" }
```

A chromosome name such as `"chr3"` covers the whole chromosome. A single
position such as `"chr3:1"` covers exactly one base. A range such as
`"chr3:450,001-chr5:20,000"` includes all of chromosome 4 when the assembly
orders chromosomes 3, 4 and 5 consecutively.

The string shorthand is for spec authors only. **For programmatic use, supply an
array of endpoint objects.** Each `pos` is **zero-based and inclusive**. The
following domain covers the same bases as the first example.

```json
{
  "domain": [
    { "chrom": "chr3", "pos": 450000 },
    { "chrom": "chr3", "pos": 950000 }
  ]
}
```

Omit `pos` on the first endpoint to start at the beginning of a chromosome, or
on the last endpoint to include its final base. For example,
`[{ "chrom": "chr3" }, { "chrom": "chr5" }]` spans chromosomes 3 through 5. A
single object in the array, `[{ "chrom": "chr3" }]`, selects chromosome 3.

You can also supply two inclusive linearized positions, such as
`[1000000, 2000000]`, measured from the start of the genome. An expression that
defines the domain must return an array. Coordinate strings must appear
literally in the spec.

#### Example

EXAMPLE examples/docs/grammar/scale/locus-scale-domain.json height=80

#### Different assemblies

Different positional channels can use locus scales with different assemblies.
For example, a synteny view can use the `x` axis for human `hg38` coordinates
and the `y` axis for mouse `mm39` coordinates by setting `scale.assembly` on
each channel.

EXAMPLE examples/docs/grammar/mark/rule/synteny-hg38-mm39.json height=460

!!! disclaimer ""

    The 366 blocks on GRCh38 and GRCm39 reference chromosomes come from
    [Ensembl Compara release 116](https://ftp.ensembl.org/pub/release-116/mysql/ensembl_compara_116/)
    ([Dyer et al., 2025](https://doi.org/10.1093/nar/gkae1071)). The
    [dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/tree/826d32eac6ccb06e4978d54cf70bd65aedb90c63/recipes/ensembl-human-mouse-synteny/)
    excluded one mouse scaffold and used zero-based, half-open coordinates.

## Zooming and panning

To enable zooming and panning on a positional scale, set
the `zoom` scale property to `true`. Example:

```json
{
  "x": {
    "field": "foo",
    "type": "quantitative",
    "scale": {
      "zoom": true
    }
  }
}
```

Both `"index"` and `"locus"` scales are zoomable by default.

### Categorical scale viewports

Band and point scales keep their full category domain while zooming and panning
change a **scale viewport** in category-rank coordinates. For a domain of
`["A", "B", "C", "D"]`, `viewport: [1, 3]` shows B and C. Bounds are half-open
and may be fractional, so `[1.5, 3.5]` pans by half a category. Numeric categories
remain category values; viewport bounds always refer to ranks in domain order.
Intervals narrower than one category expand around their midpoint to span one
category.

Omitting `viewport`, or setting it to `null`, fits all categories and follows
later domain changes. An explicit interval sets the initial and reset window.
Navigation preserves rank positions when categories are reordered or added;
shrinking the domain moves the window back inside its bounds. Step-based sizes
continue to use the full domain and base step.

Categorical zooming is opt-in with `zoom: true`. Its bounds are always the full
domain; `zoom.extent` options do not apply. Navigation does not support
`round: true` or interval brushing. A scale viewport differs from a
[scrollable layout viewport](composition/concat.md#scrollable-viewports), which
moves over content that is already laid out.

This example zooms across 78 categorical columns in three alphabetic groups,
separated by fixed-pixel gaps:

EXAMPLE examples/docs/grammar/scale/categorical-zoom.json height=100

For point placement, change the x scale to `"point"`, use a point mark, and
remove `labelSqueeze`. Point scales share the rank viewport behavior but have
zero bandwidth. The [scale API](../api/runtime-state.md#categorical-scale-viewports)
can read, restore, link, and animate categorical rank intervals.

### Zoom extent

Continuous scales can constrain navigation with the following options:

SCHEMA ZoomParams

For `"index"` and `"locus"` scales, two-point zoom extents are inclusive.

For example, this locus scale starts with a close-up of a variant and limits
navigation to the surrounding region.

```json
{
  "domain": "chr22:43,720,851-43,720,961",
  "zoom": { "extent": "chr22:43,719,873-43,721,986" }
}
```

In `zoom.extent`, `"data"` and `"unbounded"` are reserved keywords. To select a
chromosome named `data`, use `"extent": [{ "chrom": "data" }]`.

The following scale starts at `[10, 20]` and allows zooming out to the full
data extent:

```json
{
  ...,
  "scale": {
    "domain": [10, 20],
    "zoom": {
      "extent": "data"
    }
  }
}
```

## Grouping gaps

Grouping gaps separate selected rows or columns in heatmaps and other grouped
plots. They are available on positional band, point, index, and locus scales.
`gapWidth` specifies the extra spacing in CSS pixels and stays fixed when the
view resizes. Ordinary scale padding continues to apply.

Gaps can be configured in an encoding's `scale` or a view's `scales` declaration,
including shared scales. Axis domain lines split into groups automatically. The
[`scaleGroups` data source](data/lazy/axis-and-scale.md#scale-groups) provides matching endpoints
for custom guides and outlines.

### Band and point scales

On a band or point scale, `gapPositions` lists categories before which gaps
appear. For example, `gapPositions: ["C"]` inserts a gap between B and C in the
domain `["A", "B", "C", "D"]`. Numeric categories are values, not ranks:
`gapPositions: [20]` cuts before category 20 in the domain `[10, 20, 30]`.

This heatmap separates named rows and columns independently:

EXAMPLE examples/docs/grammar/scale/band-grouping-gaps.json height=200

With band scales, `paddingInner` controls proportional spacing between every
pair of cells, while grouping gaps add pixels at selected boundaries. On point
scales, gaps increase the spacing between point centers; large symbols may
extend into that spacing.

The domain determines category order. Duplicate positions, absent categories,
and the first category add no extra gap. Filtering out a boundary category
removes its gap; restoring the category restores the gap.

Band and point gaps do not support `round: true`. Nested categorical offsets
under a gapped band require an [explicit offset range](#nested-offset-scales).
Adding gaps does not enable zooming; enable it separately with `zoom: true`.

### Index and locus scales

For index and locus scales, `gapPositions` uses numeric boundary coordinates.
For example, `gapPositions: [5, 12]` inserts gaps before indices 5 and 12.
Their pixel widths stay fixed during zooming and panning.

EXAMPLE examples/docs/grammar/scale/grouping-gaps.json height=280

For chromosome boundaries, set `gapPositions: "chromosomes"` on a locus scale.
The boundaries come from that scale's assembly, so the same configuration works
on linear genomic tracks and scales bound to different assemblies.

This example uses hg38 chromosome intervals from the
[`axisGenome` source](data/lazy/axis-and-scale.md#axis-genome), with a 5 px gap between chromosomes:

EXAMPLE examples/docs/grammar/scale/chromosome-gaps.json height=150

Half-open ranges ending at a cut stop before the gap, while ranges starting
there begin after it. A range crossing an internal cut spans the gap normally.
Inverting a pointer anywhere in a gap returns its boundary coordinate. A brush
entirely within one gap is an active, zero-span selection that matches no data;
linked scales keep their last valid domain until the brush has a nonzero span.

### Sizing and expressions

With a fixed view width or height, gaps reserve space by reducing cell widths
or point spacing. With [step-based sizing](composition/concat.md#step-sizing),
gaps increase the plot size while preserving the base step. If gaps consume
the whole axis extent, affected marks are hidden until space is available again.

`gapWidth` and `gapPositions` accept expressions. Constant zero/null width or
constant empty/null positions disable grouping gaps. On a step-sized axis,
gap expressions must be independent of the resulting plot width or height;
external parameters can control the gaps.

## Nested offset scales

A discrete field, datum, or expression on the `xOffset` or `yOffset`
[channel](mark/index.md#offset-channels) creates a nested band scale when the
matching primary position uses a band scale. The offset range is measured in
logical pixels and spans the primary band. Point-like marks use subgroup
centers, while rectangles cover subgroup band extents.

The primary scale's `paddingInner` and `paddingOuter` control spacing between
groups and default to `0.2` when a nested offset scale is present. The offset
scale's padding controls spacing between marks within each group. Explicit
padding values override the defaults.

```json title="Nested bands for grouped bars"
{
  "width": { "step": 12 },
  "mark": "rect",
  "encoding": {
    "x": { "field": "category", "type": "nominal" },
    "xOffset": {
      "field": "group",
      "type": "nominal",
      "scale": { "paddingInner": 0.15 }
    }
  }
}
```

As described in [Step sizing](composition/concat.md#step-sizing), a step-based
width or height normally describes a positional scale step. When a discrete
offset scale is present, it describes each offset step by default. Use
`{ "step": 12, "for": "position" }` to make the step describe each primary
category instead. An explicit offset-scale `range` remains a pixel range and is
not replaced by nested-band inference. For a primary band with grouping gaps,
an explicit offset range is required.

See the [grouped bar example](mark/rect.md#grouped-bars).

## Viewport autoscaling

Enable autoscaling by setting `domain` to `{ "source": "viewport" }`. GenomeSpy
then derives the quantitative scale domain from data in the current positional
viewport. This is useful for autoscaling a genomic signal's y-axis or a scatter
plot's size or color while zooming and panning.

For dendrogram heights, `domain: { "source": "viewport", "mode": "contain" }`
fits the scale to links whose positional endpoints are both inside the viewport.
Boundary-crossing branches then no longer determine the height domain. Clip
the link mark on both axes to keep those branches inside the panel. See the
[clustered heatmap](../examples/generic/clustered-heatmap.md).

SCHEMA ViewportDomainRef

Configured viewport domains on a shared scale must use the same mode. Members
without a configured domain inherit that mode.

GenomeSpy calculates the domain shortly after navigation pauses and applies the
normal smooth domain transition. Existing scale options such as `padding`,
`zero`, `nice`, `domainMin`, and `domainMax` still apply. If a ready viewport has
no values, the scale retains its last nonempty domain.

GenomeSpy uses at least one continuous x or y scale to determine which data are
inside the viewport. The domain of that positional scale must not depend on the
autoscaled scale. A positional scale cannot be both zoomable and
viewport-derived.

EXAMPLE examples/docs/grammar/scale/viewport-autoscale.json

## Shared scales in composed views

The channel-level `scale` property follows the Vega-Lite style: scale settings
are placed inside an encoding channel. This works well for local scale settings
in simple unit views. However, in composed GenomeSpy views, especially
genome-browser-like multi-track views, a shared positional scale often represents
the viewport of the whole subtree. Placing that viewport domain in one child
encoding makes it harder to see which domain controls the composed view.

For example, the channel-level form places the domain inside a child encoding.
This is valid, but it makes a subtree-level setting look local to one
participant:

```json title="Channel-level scale configuration"
{
  "layer": [
    {
      "mark": "rect",
      "encoding": {
        "x": {
          "chrom": "chrom",
          "pos": "start",
          "type": "locus",
          "scale": {
            "domain": [
              { "chrom": "chr15", "pos": 92925000 },
              { "chrom": "chr15", "pos": 92949000 }
            ]
          }
        },
        "x2": {
          "chrom": "chrom",
          "pos": "end"
        }
      }
    },
    {
      "mark": "point",
      "encoding": {
        "x": {
          "chrom": "chrom",
          "pos": "pos",
          "type": "locus"
        }
      }
    }
  ]
}
```

Use view-level `scales` to define properties for a shared scale at the subtree
that owns it:

```json title="View-level scale properties"
{
  "scales": {
    "x": {
      "domain": [
        { "chrom": "chr15", "pos": 92925000 },
        { "chrom": "chr15", "pos": 92949000 }
      ]
    }
  },
  "layer": [
    {
      "mark": "rect",
      "encoding": {
        "x": {
          "chrom": "chrom",
          "pos": "start",
          "type": "locus"
        },
        "x2": {
          "chrom": "chrom",
          "pos": "end"
        }
      }
    },
    {
      "mark": "point",
      "encoding": {
        "x": {
          "chrom": "chrom",
          "pos": "pos",
          "type": "locus"
        }
      }
    }
  ]
}
```

Use [`resolve.scale`](./composition/index.md#scale-axis-and-legend-resolution) to
choose how scales are shared. A view-level `scales.<channel>` entry owns the
shared scale properties for that view subtree. If the subtree has multiple
independent scales for the same channel, place `scales.<channel>` closer to the
intended subtree or make the sharing explicit with `resolve.scale`.

A declaration with an explicit `type` creates a scale even when no encoding
uses it. This allows a container to start without tracks. With
`resolve.scale.x: "shared"`, added tracks share the scale, and removing them
preserves its zoom state.

A view-level scale declaration is exclusive. When nested declarations target
the same scale resolution, the ancestor declaration shadows the whole
descendant declaration; their properties are not merged. Declarations in
separate sibling subtrees remain ambiguous and cause an error. This keeps the
shared scale under a single, predictable owner. Its effective properties do not
depend on which descendant views are present, and imported subtrees can retain
declarations that make them useful on their own.

Do not mix view-level `scales.<channel>` with participating
`encoding.<channel>.scale` objects for the same shared scale. Keep
`encoding.<channel>.type` on member encodings; it describes the encoded data and
drives default scale type inference.

To connect plots with independent scales, a positional encoding can
[read an adjacent plot's scale](composition/concat.md#connecting-adjacent-plots)
with `scale.neighbor`. Configure the scale on the plot that owns it.

## Reactive scale properties

Scale `domain` and `range` properties can contain expression references that
depend on parameters. When a parameter changes, the scale and visualization
update automatically. A scale domain can also be linked directly to an interval
selection parameter.

### Expression-driven domains and ranges

Use an expression reference where a scale property accepts a dynamic value. For
example, the upper end of this size range follows the `maxSize` parameter:

```json
{
  "params": [{ "name": "maxSize", "value": 800 }],
  "mark": "point",
  "encoding": {
    "size": {
      "field": "value",
      "type": "quantitative",
      "scale": { "range": [20, { "expr": "maxSize" }] }
    }
  }
}
```

For an ordinal scale, `"range": { "expr": "stateColors" }` takes the whole
palette from an array-valued expression. Replacing the palette updates the marks
and their legend together.

For a color scale, `"scheme": { "expr": "colorScheme" }` selects the scheme
named by the expression. Changing the name recolors the marks and legend while
preserving the scale domain. To set options such as `extent`, use the scheme
object with an expression in its `name` property.

### Domain transitions

By default, domain updates are applied with a smooth transition when that is
possible. Set `domainTransition` to `false` to apply the new domain
immediately. ExprRef-driven domains default to `domainTransition: false`
unless overridden.

### Parameter scope

An independent scale resolves parameter names from its unit view or an ancestor.
A shared scale resolves them from the composed view that owns the scale
resolution or an ancestor of that view. Parameters declared only in a child are
not visible to the scale.

Declare reactive shared-scale properties and their controlling parameters on
the owning view. If an interaction or input in a child needs to update the
parameter, declare a same-named child parameter with `"push": "outer"`:

EXAMPLE examples/docs/grammar/scale/shared-scale-expression.json height=230

!!! note "Compatibility behavior"

    A composed scale resolution used by only one plot unit and with no
    view-level `scales.<channel>` declaration currently uses that unit's
    parameter scope. Do not rely on this fallback in new specifications. Make
    the scale independent or declare the parameter on the resolution owner. The
    fallback is planned for removal in GenomeSpy 2.0.

### Domain from Selection Parameters

A scale domain can link directly to an interval selection parameter. The named
selection must be visible from the scale owner according to the scope rule
above:

```json
{
  "scale": {
    "zoom": true,
    "domain": {
      "param": "brush",
      "initial": [10, 20]
    }
  }
}
```

For a locus scale, you can write
`"domain": { "param": "brush", "initial": "chr3:450,001-950,001" }`.

Clearing the linked interval selection returns the scale to its normal default
or data-derived domain instead of restoring `initial`.

Zoomable linked scales automatically synchronize the domain back to the
selection. Non-zoomable linked scales only read the selection. This affects
`"index"` and `"locus"` scales as they are zoomable by default.

An interval selection cannot drive the same shared positional scale on which
it is defined because that would create a feedback loop. Make the linked scale
independent from the selection view's scale.

For detailed brushing-and-linking guidance and interactive examples, see
[Parameters: Interval selection](./parameters.md#interval-selection).

#### Properties

SCHEMA SelectionDomainRef

## Scale-dependent expressions

Expressions can read current scale state using functions such as `domain`,
`range`, `bandwidth`, and `zoomLevel`. These expressions are reactive: they are
reevaluated when the referenced scale changes. See [Scale
Functions](expressions.md#scale-functions) for the available functions.

An expression parameter can expose the result to mark properties or to
properties of another scale.

### Responsive genomic scale bars

A scale bar is a practical use of a scale-dependent expression. The example
reads the visible span of a shared locus scale, uses `tickStep` to choose a
rounded distance, and labels the arrow with
[`formatUnit(distance, 'bp')`](expressions.md#formatUnit). Zoom the scale to see
the bar update while remaining centered at roughly half the viewport width.

EXAMPLE examples/docs/grammar/scale/scale-bar.json height=100

### Derived scale domains and ranges

A scale-dependent parameter can drive the domain or range of another scale.
This is useful when two measurements have a known conversion. Declare the
parameter where the source scale can be resolved, and ensure that the dependent
scale can see the parameter according to the [parameter scope](#parameter-scope)
rules above.

The dependent value follows the source scale's effective state, including
transition frames. An expression-driven domain does not start a separate
transition by default. Set `zero` and `nice` to `false` when an exact converted
domain must be preserved. Scale and parameter dependencies must be acyclic; a
scale cannot directly or indirectly depend on itself.

## Named scales

By giving the scale a name, it can be accessed through the
[API](../api/runtime-state.md#named-scales).

```json
{
  ...,
  "scale": {
    "name": "myScale"
  }
}
```

## Axes

Positional encodings create axes automatically. A view-level scale declaration
does not create an axis by itself; declare `axes.<channel>` when an axis is
needed without a positional encoding. See [Axis](./axis.md) for axis
configuration, resolution, styling, inside placement, and genome axes for locus
scales.
