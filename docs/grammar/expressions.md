# Expressions

Expressions allow for defining predicates or computing new variables based on
existing data. The expression language is based on JavaScript, but provides only
a limited set of features, guaranteeing secure execution.

Expressions can be used with the [`"filter"`](transform/filter.md) and
[`"formula"`](transform/formula.md) transforms, in
[encoding](./mark/index.md#expression), and in expression
references for dynamic properties in marks, transforms, and data
sources.

## Usage

All basic arithmetic operators are supported:

<!-- prettier-ignore -->
```javascript
(1 + 2) * 3 / 4
```

When using expressions within the data [transformation](./transform/index.md)
pipeline, the current row is available in the `datum` variable. Its
properties (fields) can be accessed by using the dot or bracket notation:

<!-- prettier-ignore -->
```javascript
datum.foo + 2
```

If the name of the property contains special characters such as "`.`", "`!`",
or "<code> </code>" (a space) the bracket notation must be used:

<!-- prettier-ignore -->
```javascript
datum['A very *special* name!'] > 100
```

Static top-level field references, such as `datum.foo` and `datum["foo"]`, are
checked against every row reaching an expression evaluator. An absent
field raises an error listing the available fields. A field whose value is
`undefined` or `null` is present and passes this check. This also applies to
fields inside guards such as `isDefined(datum.foo)` and conditional branches.
Nested properties and computed keys such as `datum[fieldName]` are not checked.

For optional values, include the field in the input rows. Use `isDefined` to test
for `undefined`, or `isValid` to also reject `null` and `NaN`.

## Conditional operators

[Ternary](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Conditional_Operator) operator:

<!-- prettier-ignore -->
```javascript
datum.foo < 5 ? 'small' : 'large'
```

And an equivalent `if` construct:

<!-- prettier-ignore -->
```javascript
if(datum.foo < 5, 'small', 'large')
```

<a name="coalesce" href="#coalesce">#</a>
<b>coalesce</b>(<i>...values</i>)<br/>
Returns the first value that passes `isValid`, or `undefined` if none does.
It skips `null`, `undefined` and `NaN` but keeps `0`, `false` and empty strings.
An array counts as one value.

Arguments are evaluated from left to right until a valid value is found.
Static top-level fields must still be present, even in unused fallbacks.

<!-- prettier-ignore -->
```javascript
coalesce(NaN, 0, 42) // 0
coalesce(datum.title, datum.name, 'Untitled')
```

## Provided constants and functions

Common mathematical functions are supported:

<!-- prettier-ignore -->
```javascript
(datum.u % 1e-8 > 5e-9 ? 1 : -1) *
  (sqrt(-log(max(1e-9, datum.u))) - 0.618) *
  1.618
```

<a id="constants-and-functions-from-vega"></a>

### Built-in constants and functions

GenomeSpy extends the constants and functions provided by
[vega-expression](https://github.com/vega/vega/tree/master/packages/vega-expression#provided-constants-and-functions)
with additional helpers.

#### Constants

[`NaN`](https://vega.github.io/vega/docs/expressions/#NaN),
[`E`](https://vega.github.io/vega/docs/expressions/#E),
[`LN2`](https://vega.github.io/vega/docs/expressions/#LN2),
[`LN10`](https://vega.github.io/vega/docs/expressions/#LN10),
[`LOG2E`](https://vega.github.io/vega/docs/expressions/#LOG2E),
[`LOG10E`](https://vega.github.io/vega/docs/expressions/#LOG10E),
[`PI`](https://vega.github.io/vega/docs/expressions/#PI),
[`SQRT1_2`](https://vega.github.io/vega/docs/expressions/#SQRT1_2),
[`SQRT2`](https://vega.github.io/vega/docs/expressions/#SQRT2),
[`MIN_VALUE`](https://vega.github.io/vega/docs/expressions/#MIN_VALUE),
[`MAX_VALUE`](https://vega.github.io/vega/docs/expressions/#MAX_VALUE)

#### Type Checking Functions

[`isArray`](https://vega.github.io/vega/docs/expressions/#isArray),
[`isBoolean`](https://vega.github.io/vega/docs/expressions/#isBoolean),
[`isNumber`](https://vega.github.io/vega/docs/expressions/#isNumber),
[`isObject`](https://vega.github.io/vega/docs/expressions/#isObject),
[`isRegExp`](https://vega.github.io/vega/docs/expressions/#isRegExp),
[`isString`](https://vega.github.io/vega/docs/expressions/#isString),
[`isDefined`](https://vega.github.io/vega/docs/expressions/#isDefined),
[`isValid`](https://vega.github.io/vega/docs/expressions/#isValid)

#### Math Functions

[`isNaN`](https://vega.github.io/vega/docs/expressions/#isNaN),
[`isFinite`](https://vega.github.io/vega/docs/expressions/#isFinite),
[`abs`](https://vega.github.io/vega/docs/expressions/#abs),
[`acos`](https://vega.github.io/vega/docs/expressions/#acos),
[`asin`](https://vega.github.io/vega/docs/expressions/#asin),
[`atan`](https://vega.github.io/vega/docs/expressions/#atan),
[`atan2`](https://vega.github.io/vega/docs/expressions/#atan2),
[`ceil`](https://vega.github.io/vega/docs/expressions/#ceil),
[`cos`](https://vega.github.io/vega/docs/expressions/#cos),
[`exp`](https://vega.github.io/vega/docs/expressions/#exp),
[`floor`](https://vega.github.io/vega/docs/expressions/#floor),
[`hypot`](https://vega.github.io/vega/docs/expressions/#hypot),
[`log`](https://vega.github.io/vega/docs/expressions/#log),
[`max`](https://vega.github.io/vega/docs/expressions/#max),
[`min`](https://vega.github.io/vega/docs/expressions/#min),
[`pow`](https://vega.github.io/vega/docs/expressions/#pow),
[`random`](https://vega.github.io/vega/docs/expressions/#random),
[`round`](https://vega.github.io/vega/docs/expressions/#round),
[`sin`](https://vega.github.io/vega/docs/expressions/#sin),
[`sqrt`](https://vega.github.io/vega/docs/expressions/#sqrt),
[`tan`](https://vega.github.io/vega/docs/expressions/#tan),
[`clamp`](https://vega.github.io/vega/docs/expressions/#clamp)

<a name="sign" href="#sign">#</a>
<b>sign</b>(<i>value</i>)<br/>
Returns `1` for positive values and `-1` for negative values. Like JavaScript's
`Math.sign`, it preserves `0`, `-0`, and `NaN`.

#### Sequence (Array or String) Functions

[`length`](https://vega.github.io/vega/docs/expressions/#length),
[`join`](https://vega.github.io/vega/docs/expressions/#join),
[`indexof`](https://vega.github.io/vega/docs/expressions/#indexof),
[`inrange`](https://vega.github.io/vega/docs/expressions/#inrange),
[`lastindexof`](https://vega.github.io/vega/docs/expressions/#lastindexof),
[`reverse`](https://vega.github.io/vega/docs/expressions/#reverse),
[`slice`](https://vega.github.io/vega/docs/expressions/#slice),
[`sort`](https://vega.github.io/vega/docs/expressions/#sort),
[`span`](https://vega.github.io/vega/docs/expressions/#span)

`reverse` also accepts strings. It returns a reversed string without modifying
the input and reverses by Unicode code point rather than UTF-16 code unit.

<a name="compact" href="#compact">#</a>
<b>compact</b>(<i>array</i>)<br/>
Returns a new array without `null`, `undefined`, `NaN` or empty strings.
It keeps `0` and `false` and preserves the order of the remaining values.
A typed array produces a typed array of the same kind.

Combine `compact` with `join` to skip missing label parts without leaving
extra separators.

```javascript
join(compact(['HBB', null, 0]), ' / ') // 'HBB / 0'
```

<a name="unique" href="#unique">#</a>
<b>unique</b>(<i>array</i>)<br/>
Returns a new array containing the first occurrence of each value in input
order. It uses JavaScript `Set` equality, so repeated `NaN` values count as one.
A typed array produces a typed array of the same kind.

`unique` keeps missing values. Apply `compact` first to omit them and empty
strings from a label.

<!-- prettier-ignore -->
```javascript
unique([1, null, 1, null]) // [1, null]
join(unique(compact(['HBB', null, 'HBB', 'RNA'])), ', ') // 'HBB, RNA'
```

#### String Functions

[`parseFloat`](https://vega.github.io/vega/docs/expressions/#parseFloat),
[`parseInt`](https://vega.github.io/vega/docs/expressions/#parseInt),
[`upper`](https://vega.github.io/vega/docs/expressions/#upper),
[`lower`](https://vega.github.io/vega/docs/expressions/#lower),
[`replace`](https://vega.github.io/vega/docs/expressions/#replace),
[`split`](https://vega.github.io/vega/docs/expressions/#split),
[`substring`](https://vega.github.io/vega/docs/expressions/#substring),
[`trim`](https://vega.github.io/vega/docs/expressions/#trim),
[`btoa`](https://vega.github.io/vega/docs/expressions/#btoa),
[`atob`](https://vega.github.io/vega/docs/expressions/#atob)

#### Formatting Functions

[`format`](https://vega.github.io/vega/docs/expressions/#format)

#### RegExp Functions

[`regexp`](https://vega.github.io/vega/docs/expressions/#regexp),
[`test`](https://vega.github.io/vega/docs/expressions/#test)

### Scale Functions

These helpers are analogous to Vega's scale helper functions, but GenomeSpy
resolves scales by channel instead of by named scale.

They are available in `formula` and `filter` transforms, in dynamic expression
properties, and in scale `ExprRef` properties. They are reactive: when a
referenced scale changes, dependent expressions update. This includes categorical
navigation: placement and bandwidth change while the full category domain stays
intact. See [categorical scale viewports](scale.md#categorical-scale-viewports).

When a helper is used in a scale `ExprRef`, it resolves from the view that owns
the scale resolution. For a shared scale, declare the expression in
`scales.<channel>` on the composed view that owns the resolution.

<a name="scale" href="#scale">#</a>
<b>scale</b>(<i>channel</i>, <i>value</i>)<br/>
Maps a value through the scale for the given channel, such as `"x"`, `"y"`,
`"color"`, or `"size"`. The channel is resolved against the current view's
scale resolution.

For band, index, and locus scales, this returns the start of the band. To match
the default placement of point marks on an unreversed x scale, add
`bandwidth('x') / 2`. The encoding's `band` property controls placement within
the band independently of the scale's `align` property.

<a name="invert" href="#invert">#</a>
<b>invert</b>(<i>channel</i>, <i>range</i>)<br/>
Maps a range value back through the scale for the given channel. The channel
is resolved against the current view's scale resolution.

For index and locus scales, inversion returns a continuous coordinate measured
from band starts. Without padding, `[invert('x', 0), invert('x', 1)]` equals
`domain('x')` for an unreversed x scale. Apply `floor` to identify the band at a
range position.

<a name="domain" href="#domain">#</a>
<b>domain</b>(<i>channel</i>)<br/>
Returns the current domain of the scale for the given channel. The channel is
resolved against the current view's scale resolution. For band and point scales,
this remains the complete ordered category list during zooming and panning.

<a name="range" href="#range">#</a>
<b>range</b>(<i>channel</i>)<br/>
Returns the current range of the scale for the given channel. The channel is
resolved against the current view's scale resolution.

<a name="bandwidth" href="#bandwidth">#</a>
<b>bandwidth</b>(<i>channel</i>)<br/>
Returns the size of an individual band on a band-like scale for the given
channel, excluding padding between bands. The value uses the same units as the
scale range. For positional scales, multiply the result by `width` or `height`
to convert it to pixels. See [`bandstep()`](#bandstep) for the spacing between
bands.

<a name="bandstep" href="#bandstep">#</a>
<b>bandstep</b>(<i>channel</i>, <i>extent?</i>)<br/>
Returns the signed regular spacing from one band's start to the next on a band,
point, index, or locus scale, in scale-range units. This includes padding between
bands; [`bandwidth()`](#bandwidth) measures only the band itself. For example,
8 px bands separated by 2 px of padding have an 8 px bandwidth and a 10 px step.
Extra grouping gaps are excluded from this regular spacing.

For positional scales, multiply by `width` or `height` to convert to pixels.
Pixel y offsets increase downward, so a relative row offset uses
`-height * bandstep('y', height)`.

Pass the actual pixel extent when the scale has grouping gaps: `bandstep('x', width)`
or `bandstep('y', height)`. This keeps fixed gap widths consistent during resize.
A zero extent returns zero while the view is being arranged.

<a name="unitsPerPixel" href="#unitsPerPixel">#</a>
<b>unitsPerPixel</b>(<i>channel</i>)<br/>
`unitsPerPixel('x')` is shorthand for `abs(span(domain('x'))) / max(width, 1)`.
For `'y'`, it uses the y domain and `height`. On nonlinear scales, the result
is an average across the plot.

<a name="zoomLevel" href="#zoomLevel">#</a>
<b>zoomLevel</b>()<br/>
Returns the geometric zoom level of the zoomable x and y scales that are
resolvable from the expression scope. A missing or non-zoomable axis contributes
`1`, so the result is `sqrt(xZoom * yZoom)` and is `1` when neither axis is
zoomable. The function discovers the resolvable x and y scales when the
expression is bound.

<a name="zoomLevel-channel" href="#zoomLevel-channel">#</a>
<b>zoomLevel</b>(<i>channel</i>)<br/>
Returns the zoom level of one scale, such as `zoomLevel("x")`. The channel must
be a literal string. The value is the reference-domain span divided by the
current displayed-domain span. For band and point scales, it is the category
count divided by the scale viewport's rank span. A non-zoomable scale returns
`1`.

Compose separate calls when a formula needs multiple explicit scales. For
example, `sqrt(zoomLevel("x") * zoomLevel("y"))` is the explicit equivalent of
the automatic two-dimensional metric. Other formulas can use `min`, `max`, or
ordinary arithmetic.

A scale domain (including its initial domain), zoom extent, or zoom
configuration cannot read that same scale's zoom level. Cross-scale dependency
cycles are also rejected. A scale range may read its own zoom level because
range changes do not determine magnification.

### Selection Functions

Selection functions take the selection parameter itself, for example
`selectionActive(picked)`. They follow ordinary expression scope and reactive
updates.

<a name="selectionActive" href="#selectionActive">#</a>
<b>selectionActive</b>(<i>selection</i>)<br/>
Returns whether a record point selection, category point selection, or interval
selection has stored membership. Empty selections return `false`. Selected
categories remain active while their values are absent from loaded data.

<a name="selectionValues" href="#selectionValues">#</a>
<b>selectionValues</b>(<i>selection</i>, <i>component</i>)<br/>
Returns a detached array of selected raw category values in selection order,
such as `selectionValues(activation_states, 'color')`. An empty category
selection returns `[]`. Record and interval selections do not support this
operation.

<a name="selectionContains" href="#selectionContains">#</a>
<b>selectionContains</b>(<i>selection</i>, <i>component</i>, <i>value</i>)<br/>
Tests raw category membership with type-sensitive equality. Empty selections and
unsupported values such as `null` return `false`. Record and interval selections
are not supported. Unlike `selectionValues`, this function allocates no array
and is suitable for per-row formula and filter expressions:

```json
{
  "type": "formula",
  "expr": "selectionContains(focus, 'color', datum.activation_state)",
  "as": "selected"
}
```

<a name="selectionBounds" href="#selectionBounds">#</a>
<b>selectionBounds</b>(<i>selection</i>, <i>component</i>)<br/>
Returns a detached numeric `[start, end]` pair for a declared interval component,
such as `selectionBounds(brush, 'x')`, or `null` when cleared. Locus bounds use
linearized genomic coordinates. Point selections do not support this operation.

These functions reject non-selection arguments. Component functions reject
undeclared components. They read stored values without scanning matching rows.

### Other functions

<a name="bedColor" href="#bedColor">#</a>
<b>bedColor</b>(<i>value</i>, <i>fallback?</i>)<br/>
Converts a [BED](data/eager/genomic-formats.md#bed) item color to a CSS hex color.
Pass three comma-separated integers from 0 to 255 or a packed RGB integer
from 0 to 16777215, as a number or decimal string. For example,
`bedColor('254,0,0')` and `bedColor(16646144)` both return `'#fe0000'`.
Zero means black. Malformed values raise an error.

If the value is `null` or `undefined`, the function returns the supplied CSS
fallback color or `null` if omitted. A null color renders as transparent.

<a name="formatUnit" href="#formatUnit">#</a>
<b>formatUnit</b>(<i>value</i>, <i>unit</i>, <i>digits?</i>)<br/>
Formats a value with a unit, choosing a prefix based on its magnitude. Pass the
value in the unprefixed unit and supply its symbol, such as `'m'` for meters or
`'bp'` for genomic distances.

```javascript
formatUnit(250, 'bp') // '250 bp'
formatUnit(20000, 'bp') // '20 kb'
formatUnit(1500, 'm') // '1.5 km'
formatUnit(0.0025, 'm') // '2.5 mm'
```

The optional `digits` argument controls the number of significant digits. It
defaults to six and is limited to 1–21. Trailing zeros are trimmed.

<a name="tickStep" href="#tickStep">#</a>
<b>tickStep</b>(<i>start</i>, <i>stop</i>, <i>count</i>)<br/>
Returns a nicely rounded step of `1`, `2`, or `5` times a power of ten for
approximately _count_ intervals between _start_ and _stop_. For example,
`tickStep(0, 12000000, 2)` returns `5000000`. Descending intervals produce a
negative step.
See [D3's tickStep documentation](https://d3js.org/d3-array/ticks#tickStep).

<a name="mapHasKey" href="#mapHasKey">#</a>
<b>mapHasKey</b>(<i>map</i>, <i>key</i>)<br/>
Returns true if the map contains the given key.

<a name="lerp" href="#lerp">#</a>
<b>lerp</b>(<i>array</i>, <i>fraction</i>)<br/>
Provides a linearly interpolated value from the first to the last element in the given _array_ based on the specified interpolation _fraction_, usually ranging from 0 to 1. For instance, lerp([0, 50], 0.5) yields 25.

<a name="linearstep" href="#linearstep">#</a>
<b>linearstep</b>(<i>edge0</i>, <i>edge1</i>, <i>x</i>)<br />
Calculates a linear interpolation between 0 and 1 for a value _x_ within the range defined by _edge0_ and _edge1_. It applies a clamp to ensure the result stays within the 0.0 to 1.0 range.

<a name="smoothstep" href="#smoothstep">#</a>
<b>smoothstep</b>(<i>edge0</i>, <i>edge1</i>, <i>x</i>)<br />
Performs [smooth Hermite interpolation](https://en.wikipedia.org/wiki/Smoothstep) between 0 and 1 for values of _x_ that lie between _edge0_ and _edge1_. This function is particularly useful for scenarios requiring a threshold function with a smooth transition, offering a gradual rather than an abrupt change between states.

<a name="center" href="#center">#</a>
<b>center</b>(<i>array</i>)<br/>
Returns the midpoint of an ordered extent, such as `[min, max]`. It uses the first and last elements and does not sort the array.
