# Parameters

Parameters enable various dynamic behaviors in GenomeSpy visualizations, such as
interactive selections, [conditional encoding](./conditional-encoding.md), and
data filtering with [expressions](./expressions.md). They also enable
parameterization when
[importing](./import.md) specification fragments from external files or named
templates. Parameters in GenomeSpy are heavily inspired by the
[parameters](https://vega.github.io/vega-lite/docs/parameter.html) concept of
Vega-Lite.

The [`"values"`](./transform/values.md) transform can also declare a read-only
array parameter from data. Its output is available to scale and visual
expressions without a separate `params` entry.

## Using Input Bindings

Parameters can be bound to input elements, such as sliders, dropdowns, and
checkboxes. The GenomeSpy Core library shows the input elements below the
visualization. In the GenomeSpy App, the input elements are shown in the [_View
visibility_ menu](../sample-collections/analyzing.md), allowing the
visualization author to provide configuration options to the end
user.

Parameters with input bindings should have a unique `name` within the [import
scope](./import.md#repeating-with-named-templates). While not enforced in core,
this is necessary for bookmarkable state in the GenomeSpy App.

By default, selection parameters and parameters with input bindings are
persisted in the GenomeSpy App's bookmarks and provenance history. Use
`persist: false` to opt out of persistence for ephemeral params (such as hover
selections) or when `encoding.key` is not defined for record point selections.

For record point selections, `encoding.key` should uniquely identify rows.
You can use either a single field or a composite key (an array of field
definitions). When using a composite key, keep the field order stable across
bookmark creation and restore.

The following example shows how to bind parameters to input elements and use
them to control the size, angle, and text of a text mark.

EXAMPLE examples/docs/grammar/parameters/input-bindings.json height=250

## Expressions

Parameters can be based on [expressions](./expressions.md), which can depend on
other parameters. They are automatically re-evaluated when the dependent
parameters change.

A parameter expression looks for each name in the current view first, then
in its ancestors. You can list parameters in any order. Here, `labelColor`
uses the local blue `accent` even if a parent view defines a red `accent`.

```json
{
  "params": [
    { "name": "labelColor", "expr": "accent" },
    { "name": "accent", "value": "blue" }
  ]
}
```

A parameter cannot depend on itself, even indirectly. To derive a local `accent`
from a parent parameter, give the parent a distinct name such as `baseAccent`
and use that name in the expression.

EXAMPLE examples/docs/grammar/parameters/expressions.json height=150

### Debounced Expressions

Expression parameters can delay updates until their dependencies have remained
unchanged for a specified number of milliseconds. The initial value is
available immediately. Later changes use a trailing-edge debounce and publish
only the latest value after the quiet period:

```json
{
  "name": "settledPixelsPerBase",
  "expr": "width * abs(scale('x', 1) - scale('x', 0))",
  "debounce": 150
}
```

Parameter debouncing is useful when every consumer should retain the previous
value until the dependencies settle. To keep values current while delaying only
expensive dataflow replay, use `debounce` on a reactive
[`formula`](./transform/formula.md) or [`filter`](./transform/filter.md)
transform instead.

Debounce timers represent future work. The runtime propagation barrier waits
for updates that have already been published, but it does not wait for a
pending debounce timer. `debounce` cannot be combined with `transition`.

## Pushing Parameters to an Outer Scope

A child view can update a parameter owned by an ancestor. Declare the writable
parameter on the ancestor, then declare a same-named child parameter with
`"push": "outer"`. The child parameter acts as an alias: interactions and
input bindings in the child write to the ancestor value.

This pattern is useful when a child interaction controls shared state, such as
a [reactive shared scale](./scale.md#parameter-scope). The ancestor must declare
the target parameter before a child can push to it.

Omit `expr` from an alias. GenomeSpy checks its syntax but ignores it when
determining the value. To derive a value from the shared parameter, declare a
separate expression parameter with a different name.

### Transform Outputs

A child transform can publish a read-only array to an ancestor by using
`"param": { "name": "categories", "push": "outer" }`. Declare the target
on the ancestor with `{ "name": "categories" }` in `params`.
This lets sibling plots share a data-derived scale domain without duplicating
the producer.

The target declaration accepts only `name` and an optional `description`.
The transform makes it read-only and excludes it from bookmarks and provenance.
Each output has one producer and cannot also receive interaction updates.
See [values](./transform/values.md#output-parameters) for initialization and
lifecycle details.

## Numeric Transitions

Numeric value and expression parameters can use `transition` to smooth how the
exposed runtime value follows a target value. Use `"lerp"` to continuously
interpolate toward the latest target.

Transitions apply to finite numeric scalar values only. A transitioned value
parameter requires a numeric `value`, and a transitioned expression parameter
must evaluate to a finite number. They can be used with input-bound parameters:

```json
{
  "name": "laneHeight",
  "value": 12,
  "bind": { "input": "range", "min": 2, "max": 30, "step": 1 },
  "transition": { "type": "lerp", "halfLife": 60, "epsilon": 0.02 }
}
```

The input binding writes discrete target values. Expressions and visual
encodings read the current transitioned value, which can be fractional while
the value settles.

Transitions can also be used with expression parameters:

```json
{
  "name": "zoomMessageOpacity",
  "expr": "abs(span(domain('x'))) > windowSize ? 1 : 0",
  "transition": { "type": "lerp", "halfLife": 80, "epsilon": 0.01 }
}
```

This keeps the state decision crisp while smoothing only the visual value.
For bound value parameters, bookmarks, provenance, and input controls use the
target value.

Use transitions for visual presentation such as layout, opacity, and visual
thresholds. They can also drive data loading, filtering, and other data-flow
operations, but these receive intermediate values while the transition settles.
Use transitions carefully when those operations are expensive or stateful.

Transitions cannot be used with selection parameters, ruler parameters, or
`push: "outer"` parameters.

### Transition Properties

SCHEMA ParamTransition

## Selection Parameters

Parameters allow for defining interactive selections, which can be used in
[conditional encodings](./conditional-encoding.md) and
[`"filter"`](./transform/filter.md) transforms. GenomeSpy compiles the
conditional encoding rules into efficient GPU shader code, enabling fast
interactions in very large data sets.

### Point Selection

Ordinary `select: "point"` selects individual records. The following example has
been adapted from Vega-Lite's [example
gallery](https://vega.github.io/vega-lite/examples/interactive_bar_select_highlight.html)
with slight modifications (GenomeSpy provides no `"bar"` mark). The
specification below is fully compatible with Vega-Lite. You can select multiple
bars by holding down the `Shift` key.

EXAMPLE examples/docs/grammar/parameters/point-selection.json height=250

#### Categorical Point Selection

`select: {"type": "point", "encodings": ["color"]}` selects all records with
matching raw values in the color field. This is a subset of
[Vega-Lite's selection projections](https://vega.github.io/vega-lite/docs/selection.html#project):
GenomeSpy supports one nominal or ordinal field with a discrete scale, using
`x`, `y`, `color`, `fill`, `stroke`, or `shape`. Categorical positions use band
or point scales. The field can be part of a conditional encoding. Direct
`fields` projection and multi-channel projections are not supported.

Category selections can link plots with different scales, for example a
categorical x axis and a shape encoding. Map the selected component to the other
plot's input with [`project`](conditional-encoding.md#matching-categories-across-views).

Add [`bind: "legend"`](legend.md#interactive-legends) to select categories
through a symbol legend. The same channel can use that selection in a
conditional encoding, for example to color selected categories and draw excluded
categories in gray. Plot input requires an explicit `select.on`.

Initial values use channel-keyed objects such as `value: [{"color": "activated"}]`.
See the [selection API](../api/runtime-state.md#setting-categorical-point-selections)
for value rules and programmatic updates, and
[selection functions](expressions.md#selection-functions) for expression access.

EXAMPLE examples/docs/grammar/parameters/categorical-point-selection.json height=300

!!! disclaimer ""

    Coordinates, cell types, and activation states are synthetic.

#### Selection and Semantic Zoom

Active record selections and positional brushes referenced by appearance
conditions preserve their matching rows during semantic-zoom sampling,
independently of enclosing `and`, `or`, or `not` operators. Category selections,
empty selections, and conditions used only for drawing order preserve no extra
rows.

With the object form of [point semantic zoom](mark/point.md#semantic-zoom),
the selected cutoff applies to points that match the full appearance
condition and a positive, active record or positional selection within it.

### Interval Selection

Interval selections allow for selecting a range of rows along one or two
continuous axes. Band and point scales support
[viewport navigation](scale.md#categorical-scale-viewports), but do not support
interval brushing.
They also support [brushing numeric gradient legends](legend.md#numeric-ranges)
through a single color, fill, or stroke component with `bind: "legend"`.
The selected range includes its start and excludes its end. For example, an
index brush spanning `[6, 11)` selects positions 6 through 10.

With a mouse, the default brush gesture depends on which channels are zoomable.

- if any brushed channel is zoomable, start brushing with `Shift` + drag
- otherwise, start brushing with plain drag

You can override this behavior with `select.on`, for example `"on": "mousedown"`
to always start brushing on plain drag. The selection can be cleared by clicking
outside the selected area.

On touchscreens, the default drag draws or moves a brush on plots without
zoomable axes when `select.on` has no event filter. On zoomable plots, drag to
pan and pinch to zoom. Enable `select.touchDrag` to brush there.

Active interval selections can also be resized with the mouse wheel when the
pointer is over the selection rectangle. This is controlled by `select.zoom`.
On positional interval selections, dragging a visible brush edge resizes only
that side while keeping the opposite edge fixed.
By default, `select.zoom` is:

- `false` when any brushed channel uses a zoomable scale (to avoid wheel-gesture conflicts)
- `true` otherwise

You can override the behavior with `select.zoom: true/false` or an explicit
wheel event definition such as `"zoom": "wheel[event.altKey]"`.

In concatenated views, `select.extent` controls where the selection rectangle is
drawn. The default `"auto"` draws one rectangle across the concat container when
the selected channel uses aligned projections in the child views. Otherwise, it
draws a rectangle in each participating view. `"container"` requires the
spanning rectangle, and `"view"` always draws per-view rectangles.

The brush outline follows `defaultThemeColors.foreground` in the default theme. Override
its appearance with `select.mark`, using rect properties such as fill, stroke,
opacity, rounded corners, hatching, and shadow. Numeric and color properties can
be expressions. Use `config.style["selection-brush"]` to set shared brush defaults.

EXAMPLE examples/docs/grammar/parameters/interval-selection.json height=240

Selections can also drive ["filter"](./transform/filter.md) transforms, allowing for
aggregating or otherwise transforming only the selected rows. The example
below shows how to aggregate only the brushed penguins from the [Palmer
Penguins](https://allisonhorst.github.io/palmerpenguins/) dataset.

EXAMPLE examples/docs/grammar/parameters/penguins.json height=380 spechidden

#### Linking Scale Domains Across Views

An interval selection can drive [scale](./scale.md#domain-from-selection-parameters)
domains in sibling views. To make this
work with GenomeSpy's hierarchical parameter scopes:

1. Define an empty parameter in a common ancestor.
2. Define the brushing selection in a child view with the same `name`.
3. Add `"push": "outer"` so selection updates are written to the ancestor
   parameter.
4. Reference the parameter in a linked scale domain, for example:
   `{ "param": "brush" }`. The domain can be placed in
   `encoding.<channel>.scale.domain` or, for composed views, in a view-level
   `scales.<channel>.domain`.

If the linked scale is zoomable, GenomeSpy automatically keeps the domain and
selection synchronized in both directions. For non-zoomable linked scales, the
selection only drives the domain.

Use `initial` on the linked domain object to provide the configured starting
domain while the selection is empty. `initial` is only supported on zoomable
linked scales:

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

`initial` participates in the configured domain of the linked scale. If the
linked interval selection is later cleared, the scale returns to its
normal default or data-derived domain instead of restoring `initial`.

!!! note "GenomeSpy App persistence"

    In the GenomeSpy App, selection parameters are persisted in bookmarks,
    URL hash state, and provenance history by default. In overview+detail
    setups, this means the linked domain is restored through the selection
    state. Use `persist: false` when the brush is only auxiliary UI and should
    not affect saved state.

    For app-specific state sharing and persistence, see
    [Visualizing Sample Collections](../sample-collections/visualizing.md).

##### Zoomable Linking Example

EXAMPLE examples/docs/grammar/parameters/two-way-linking.json height=250

##### Overview+detail Example

The example below shows an overview+detail view of a genome. The top view shows
the whole genome, while the bottom view shows a zoomed-in region. The linked
domain is configured at the root using `scales.x.domain`, and its `initial`
value sets the detail view's starting domain. The overview template uses
`resolve.scale.x: "excluded"` so its own x scales are not affected by the
detail domain. A [`"link"`](./mark/link.md) mark with a `"diagonal"` shape
visually connects the selected region in the overview to the detail view.

EXAMPLE examples/docs/grammar/parameters/genome-overview-detail.json height=150 spechidden

## Ruler Parameters

Ruler parameters track one domain coordinate per configured positional channel
and display it as a guide in compatible views. They are useful for cursor
readouts, genome-browser-style center coordinates, and sibling views that
compute from a shared cursor coordinate.

Rulers are not selections. They store a tagged parameter value such as:

```js
{
    type: "ruler",
    values: {
        x: 12.5
    }
}
```

For mouse input, `ruler.on` controls when a pointer-driven ruler updates.

- `"mousemove"` follows the pointer and clears on mouse leave by default.
- `"mousedown"` updates on press and continues while dragging. Use an event
  filter such as `"mousedown[event.shiftKey]"` when plain drag is used for zoom
  or pan gestures.

On touchscreens, tap to place a ruler by default when `ruler.on` has no event
filter. A ruler set to plain `"mousedown"` follows your finger from contact on
plots without zoomable axes. `ruler.touchDrag` overrides this drag behavior.

Viewport-driven rulers use `"source": "viewport"` and track the center of the
current scale viewport. A viewport ruler must not define `on` and does not clear
on mouse leave.

### Ruler Guides in Descendant Views

Rulers can be shown separately in each view with a compatible scale or drawn
across a container (`hconcat` or `vconcat`) when the participating views share
the relevant scale and layout alignment.

The example below shows a pointer-driven ruler drawn inside two views with
independent x scales.

EXAMPLE examples/docs/grammar/parameters/ruler.json height=240

### Pushing Ruler Values to Ancestor Scopes

Like selection parameters, ruler parameters can use `push: "outer"` to update a
parameter declared in an ancestor scope. This allows one view to provide the
coordinate while a sibling view reads the same parameter in expressions,
transforms, or encodings.

EXAMPLE examples/docs/grammar/parameters/ruler-push-outer.json height=240

### Expression Scope

[Expressions](expressions.md) in `ruler.mark` and `ruler.disabled` resolve
parameter names in the scope where the ruler is declared. Same-named parameters
in descendant views do not affect these expressions. Using `push: "outer"`
changes where the coordinate is stored, but not where these expressions resolve.

### Properties

`ruler` supports the following properties:

SCHEMA RulerConfig

## Implicit Parameters

GenomeSpy provides implicit parameters for values determined at runtime. An
explicitly configured parameter with the same name takes precedence.

### View Size

The implicit `width` and `height` parameters contain the current view's inner
content dimensions in logical pixels. They update when the view is laid out and
can be used in expressions without being declared in `params`.

For unit and layer views, these dimensions match the plot area used to render
marks. Layer children inherit the layer's dimensions. For concatenated views,
they describe the inner grid span. This span includes spacing and internal
guides between child plots, but excludes external overhang from axes, legends,
and titles. At the root, it also excludes root padding.

These parameters are distinct from the authored `width` and `height` sizing
properties, which control layout. Declaring a parameter named `width` or
`height` overrides the corresponding implicit parameter in its scope.
