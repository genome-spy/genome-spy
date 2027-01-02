# Axis and Scale Data

These sources generate rows from the view's scales. They need no file or
index. Share a scale with the data track to keep a custom guide aligned.

## Axis ticks

The `"axisTicks"` source produces one row per tick. Position a mark with `value`
and use `label` for the formatted text. Tick positions and labels can change as
you zoom. On index and locus scales, enabling `minorTicks` or `minorGrid` in the
source's `axis` options adds a Boolean `major` field. Minor ticks have an empty
`label`.

```json
{ "data": { "lazy": { "type": "axisTicks", "channel": "x" } } }
```

### Parameters {#axis-ticks-parameters}

SCHEMA AxisTicksData

### Axis ticks example

The axis requests about three ticks. Zoom in to see how the tick spacing
changes with the domain.

EXAMPLE examples/docs/grammar/data/lazy/axis-ticks.json height=80 spechidden

## Axis genome

The `"axisGenome"` source produces one row per chromosome in the assembly
of a locus scale. The rows stay the same as you pan and zoom.

```json
{ "data": { "lazy": { "type": "axisGenome", "channel": "x" } } }
```

Each row includes `name`, `size` in base pairs, the one-based chromosome
`number` and the Boolean `odd`. The `continuousStart` and `continuousEnd`
fields give the chromosome's endpoints in assembly-wide coordinates.

### Parameters {#axis-genome-parameters}

SCHEMA AxisGenomeData

### Axis genome example

The rectangles use `odd` to shade alternate chromosomes. The labels use
`name` and span the same endpoints.

EXAMPLE examples/docs/grammar/data/lazy/axis-genome.json height=150 spechidden

## Scale groups

The `"scaleGroups"` source generates endpoints for outlines and guides around
[band, point, index, or locus scale groups](../../scale.md#grouping-gaps). Here the source
uses both positional scales.

```json
{ "data": { "lazy": { "type": "scaleGroups", "channels": ["x", "y"] } } }
```

One channel produces `xGroup`, `xStart`, and `xEnd` (or the corresponding `y`
fields). Two channels produce one row for each pair of groups. Group numbers
start at zero in domain order and can change when cuts change. With gaps
disabled, a nonempty axis contributes one group.

For band scales, Start and End identify the categories at the outer edges of
each group. Encode Start with `band: 0` and End with `band: 1` to cover the whole
group. Reversing the range swaps the endpoint categories while preserving group
numbering. Point groups span their first and last point centers; a group
containing only one point has no length.

Index and locus endpoints are nonnegative, half-open numeric coordinates.
Groups cover the full domain and remain unchanged during pan, zoom, and resize.
Locus groups span the full assembly, including chromosomes without loaded data.
Index groups use an authored domain when present, otherwise the extent of the
initial data. Later streaming data does not extend that inferred domain. An
authored domain can use an expression to update the full bounds; a domain linked
to a selection uses its full bounds independently of the selection.

An outline layer shares the data-bearing view's scales and sets view-level
`domainInert: true` so its generated endpoints do not enlarge those domains.

### Parameters {#scale-groups-parameters}

SCHEMA ScaleGroupsData

### Scale groups example

This index-scale heatmap has three column groups and three row groups. The
`scaleGroups` source generates their nine combinations, and the final layer
draws a gray rectangle around each group above the cells. The generated
`xStart`/`xEnd` and `yStart`/`yEnd` fields provide the rectangle's half-open
interval endpoints.

EXAMPLE examples/docs/grammar/data/lazy/scale-groups.json height=320

Mark-local [`clamp: true`](../../mark/index.md#clamping-positions) keeps outline
endpoints within the viewport, while `clip: false` keeps the full strokes
visible at its edges.
