# Tick

A tick is shorthand for a [rule](./rule.md). A vertical tick spans the band on
`y`, and a horizontal tick spans the band on `x`. If that channel is omitted,
the tick spans the full view in that direction.

Set `orient` explicitly to span an `index` or `locus` band. For example, a
vertical tick at a peak summit spans only its lane when it inherits an `index`
encoding on `y`.

EXAMPLE examples/docs/grammar/mark/tick/tick-mark.json height=180

## Channels

Tick mark supports the primary [position](./index.md#channels) channels and the
`color` and `opacity` channels.

Unlike [`rule`](./rule.md), tick does not expose `x2`, `y2`, or `size` as part
of its public API. GenomeSpy derives the endpoints internally and uses the
`thickness` property instead of `size`.

## Properties

SCHEMA TickProps
