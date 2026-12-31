# Named styles for color scales in Core

**Proposed for Core.** A spec should be able to name the
visual role of a color scale and let a theme supply its whole range or color
scheme. The author still controls what the data means. This plan needs only
Core, its grammar reference and ordinary Core examples. It has no generator,
plugin, App or design token prerequisite. The relevant config and scale
sources match on local master `e766f28e1` and the planning branch at
`f9b655da6`.

## Scope and implementation order

Implement named color scale styles first. Resolve explicit selectors and
verify reactive mappings before adding subtree defaults. Use the existing
scale resolution and parameter lifecycle throughout.

[Issue #1133](https://github.com/genome-spy/genome-spy/issues/1133) tracks
a pre-existing bug where removing a layer can leave a shared scale using
the wrong interpolator. It also covers whether Core should restrict such
edits under the [shared ownership proposal](https://github.com/genome-spy/genome-spy/issues/800).
Leave scale recreation, mutation restrictions and the fresh-chart comparison
for that issue. This feature preserves the live edits Core accepts today.

## Author contract

A dashboard of assay heatmaps can share a color scale style. Changing
the second config entry updates the palette across the dashboard.

Scales share the `config.style` namespace with marks and guides. Recommend
a domain or library prefix and a `-scale` suffix for reusable styles.
For example, `assay-quality-scale` describes the colors for ordered quality
grades and leaves `assay-quality-label` available for text. These names
are conventions. Core reserves no scale style names and never infers a
consumer from a suffix.

```json
{
  "params": [{ "name": "palette", "value": "viridis" }],
  "config": [
    { "style": { "assay-intensity-scale": { "range": ["white", "navy"] } } },
    {
      "style": {
        "assay-intensity-scale": {
          "scheme": { "expr": "palette" }
        }
      }
    }
  ],
  "data": { "values": [{ "v": 0.25 }, { "v": 0.75 }] },
  "mark": "rect",
  "encoding": {
    "x": {
      "field": "v",
      "type": "ordinal",
      "scale": { "domain": [0.25, 0.75] }
    },
    "fill": {
      "field": "v",
      "type": "quantitative",
      "scale": { "domain": [0, 1], "style": "assay-intensity-scale" }
    }
  }
}
```

- Accept `style` as a name or ordered list of names on an encoding's
  `scale` or the corresponding view-level `scales` declaration. A theme can
  also select [default styles](#default-color-styles) for a whole subtree.
  Limit this first version to [color channels](../../packages/core/src/encoder/channels.js)
  (`color`, `fill`, `stroke`). Diagnose explicit selectors on other channels.
  Skip configured color styles on those channels. Keep `scale: null` direct
  and positional ranges locked.
- Look up ordinary `config.style` entries. Consume only `range` and `scheme`.
  Preserve the existing allowed forms, including named ranges, per-entry
  expressions, ordinal whole-array expressions and scheme name expressions.
  A string `range` still names a [configured range](../../packages/core/src/config/scaleConfig.js).
  Use `scheme` for names like `viridis`. To vary a scheme while fixing its
  extent, Core also accepts `scheme: { name: { expr: "palette" }, extent: [0.1, 0.9] }`.
  Keep existing restrictions by scale type and renderer. Styles cannot
  set the scale type, domain, sign boundary, reverse, interpolation, clamp,
  zoom or guide settings.
- A style supplies **one mapping**. An explicit range or scheme takes
  precedence over any style. A style selected on the scale takes precedence
  over configured defaults. An empty list, missing style or style without
  a mapping contributes nothing at that level. Existing explicit domains
  and user-specified guide overrides remain in force.
- Follow the [named style rules](../../docs/grammar/config.md#combining-styles).
  Resolve references in the consumer's scopes, parents before own properties
  and lists left to right. Preserve reference resets and cycle diagnostics.
  A new mapping replaces the old one in full. A later `scheme: {name: "magma"}`
  drops any earlier extent or count. A change to an unrelated property keeps
  the mapping. A later parent reference does not erase a direct mapping on
  the same name. Put swappable defaults on a referenced style.
- Reject a single **style definition** containing both properties, even if
  another layer later overwrites it. Identify the style and offending keys.
  Apply the same check to explicit mappings when the scale itself selects
  a style. A theme alone must not make previously valid inline declarations
  fail. A misspelled scheme, unknown named range or unbound parameter in
  the winning mapping remains an error. Never bind a
  losing expression. Keep ordinary ordinal cycling and threshold semantics.
  In particular, changing a quantize palette's length can change bin count.

The [Vega-Lite range parser](https://github.com/vega/vega-lite/blob/f0e76dfc7efa720817249f612f66599e2ca5ead4/src/compile/scale/range.ts#L69-L170)
treats range and scheme as competing specifications of a single output.
[Vega](https://github.com/vega/vega/blob/f606e6c7743973e03bbaa908983379fe2e125b53/packages/vega-parser/src/parsers/scale.js#L242-L274)
resolves configured range names and scheme objects. Reuse GenomeSpy's style
inheritance and mapping machinery. Adding arbitrary range names alone would
leave style composition and scope unresolved. Per-entry lookups would add
another grammar and still need a way to replace a complete scheme.
Document scale selectors as a GenomeSpy extension. Vega-Lite's named
styles cover marks and axes. Its `config.range` names remain a separate concept.

## Default color styles

A theme can replace the automatic color mapping even on charts whose
encodings omit `scale`. This example uses a general sequential scheme,
two categorical defaults and a reactive quantitative override.

```json
{
  "params": [{ "name": "palette", "value": "magma" }],
  "config": {
    "scale": {
      "style": "assay-default-scale",
      "nominal": { "style": "assay-group-scale" },
      "ordinal": { "style": "assay-quality-scale" },
      "quantitative": { "style": "assay-intensity-scale" }
    },
    "style": {
      "assay-default-scale": { "scheme": "viridis" },
      "assay-group-scale": { "scheme": "set2" },
      "assay-quality-scale": { "scheme": "blues" },
      "assay-intensity-scale": { "scheme": { "expr": "palette" } }
    }
  }
}
```

These are **encoding data types**. Nominal and ordinal data often use the
same ordinal scale implementation but select different defaults. A
quantitative threshold still selects `quantitative`. A scheme can supply
two colors for one threshold. Use an explicit role for a signed mapping
when the general quantitative palette would obscure the sign.

Choose the first applicable mapping in this order.

| Priority | Source |
| --- | --- |
| 1 | If the active declaration supplies a direct mapping, resolve it with the existing rules for direct properties |
| 2 | Mapping from that declaration's `style` |
| 3 | Applicable `config.scale` buckets, in the scope order below |
| 4 | Existing automatic selection from `config.range`, the three `*ColorScheme` settings and Core defaults |

**Compatibility at priority 1.** Keep the existing interaction between
direct properties. For example, a direct `config.scale.quantitative.range`
currently wins over an encoding's explicit `scheme` because
[Core keeps the range](../../packages/core/src/scales/scalePropsResolver.js#L199).
Adding an empty, missing or overridden style must leave that result intact.
A range supplied *only through a style* loses to the explicit scheme.
Changing the precedence of two direct properties would be a separate
compatibility decision.

Within priority 3, apply the general bucket then the matching data-type
bucket in each scope, from outermost to innermost. The last contribution
wins. A bucket's direct mapping takes priority over its style. Keep each
bucket's last style reference at the scope that supplied it. Replacing a
reference drops the old reference while retaining direct properties.
Resolve names against the scale owner's configuration.

- In one config array, `quantitative.style` beats the general style in
  either order. The array forms one scope. A child view's general style
  can override an inherited quantitative style because it starts a new scope.
- In the example, `config.scale.quantitative.style: []` in a child clears
  that preset and reveals `assay-default-scale`. Clearing both references with
  `[]` restores automatic selection if no direct mapping applies. An empty
  selector on an individual scale just skips priority 2. A child can also
  redefine `config.style["assay-intensity-scale"]` without changing the reference.
- A configured quantitative style deliberately overrides **all** automatic
  quantitative choices, including the built-in heatmap. Today `domainMid`
  selects `diverging`. Without it, scales used only by rectangles select
  `heatmap`, and the rest use `ramp`. A missing slot falls back to
  `quantitativeColorScheme`. Keep those rules at priority 4. To retain
  the heatmap palette explicitly, use `range: "heatmap"` on the
  scale or in its named style. To change only the heatmap default, set
  `config.range.heatmap` and leave the general quantitative mapping unset.

## 1. Compose mappings and resolve them once per scale

**Outcome.** An independent or shared scale gets the same effective props
as a hand-authored equivalent. Keep this work at configuration and scale
resolution boundaries, before scale construction.

1. Extend [Scale](../../packages/core/src/spec/scale.d.ts) and
   [StyleConfig](../../packages/core/src/spec/config.d.ts) with documented
   properties reusing the range and scheme types. Account for the inherited
   config fields described in milestone 2 in the same PR. Check
   generated schema, editor suggestions and inferred TypeScript declarations.
   The shared Scale type needs runtime channel validation.
2. Handle mapping replacement **before** config layers are flattened.
   [normalizeConfig and imported configs](../../packages/core/src/config/resolveConfig.js)
   currently lose override order. Give whole-config composition a targeted
   rule for each `config.style[name]` definition. Validate single objects as
   well as arrays, registered names, imported/site pairs and composed themes.
   Use the same rule for [merged view config](../../packages/core/src/view/view.js).
   Keep [generic deep merging](../../packages/core/src/config/mergeConfig.js)
   unchanged for unrelated records, including dictionaries with keys literally
   named `range`, `scheme` and `expr`. Preserve authored expression objects
   and never mutate a reusable input.
3. Reuse [style expansion](../../packages/core/src/config/styleUtils.js)
   across scopes and referenced names. Select the last layer that supplies
   a mapping, with the same replacement rule as step 2. A combined style may
   also set mark or guide properties. Keep scale-only expressions out of
   non-scale consumers so a mark using the same name cannot subscribe to
   the scale's parameters. Test a shared name with an unrelated mark color.
4. In [resolveScalePropsBase](../../packages/core/src/scales/scalePropsResolver.js),
   collect selectors and explicit mappings from the active declarations
   **before** calling `mergeObjects`. For an explicit selector, exclude
   `style`, `range` and `scheme` from that generic merge. After validating
   shared declarations, pass a direct mapping through the existing direct
   property resolution without introducing any style defaults. When a
   style wins, replace both mapping keys together, even across config
   buckets. Expand a winning named range before physical scale creation.
   Remove `style` from effective props passed to the
   [scale factory](../../packages/core/src/scale/scale.js). Keep the original
   spec intact for inspection and registration. The current final
   `delete props.scheme` alone cannot distinguish the two override orders.
5. For shared encoding declarations, normalize a single name to a list for
   comparison. Omission contributes no preference. Accept identical ordered
   lists once. Reject distinct nonempty lists with the channel and both
   references. Keep style resolution after member aggregation so repeated
   style references never become competing expression arrays. One explicit
   member mapping overrides the shared style for everyone. Any nonempty
   selector on a scale declaration opts the resolution into these rules,
   even if lookup finds no style. Compare repeated explicit mappings
   structurally before evaluating expressions. Reject contradictory
   mappings. Keep the general
   [object merger](../../packages/core/src/utils/mergeObjects.js), whose array
   comparison uses identity for objects, unchanged for other properties.
6. Honor [view-level ownership](../../packages/core/src/scales/scaleResolution.js#L1028).
   A view-level declaration and a member's `encoding.*.scale` on the same
   resolution still conflict, even if one supplies only a style. Preserve
   ancestor shadowing of whole view-level declarations and sibling errors.
   A generated legend must not introduce another style choice.

**Verification.** Extend [config normalization tests](../../packages/core/src/config/resolveConfig.test.js)
and [scale selection tests](../../packages/core/src/scales/scaleSchemeSelection.test.js).
Cover range → scheme and scheme → range, scheme → scheme with stale options,
a nested override, a registered config plus an import-site override, list
order, missing styles, cycles, resets and both keys in one definition.
Check an explicit mapping against a styled mapping of the opposite kind and
a styled scheme against a configured range. Exercise a named range. Preserve
unstyled behavior by checking default scheme selection with no selector.

Through the real headless engine compare an ordinal color scale, a threshold
stroke at and around zero and a continuous fill at interior values with
equivalent inline specs. Include two independent siblings with different
local config and a shared pair with one owner. Check equivalent references
after a JSON round trip, conflict diagnostics and disabled scales. Test
[view-level declarations](../../packages/core/src/scales/scaleResolution.viewLevelProps.test.js)
separately. Document syntax, precedence and examples in [config](../../docs/grammar/config.md)
and [scale](../../docs/grammar/scale.md). No migration for existing unstyled
specs. Add a Core feature changeset with the implementation.

Before adding defaults, run the reactive mapping and renderer checks
below with explicit selectors. Verify that only the winning expression
binds, including when a losing style references an unavailable parameter.

Tentative commit `feat(core): resolve named styles on color scales`.

## 2. Resolve default styles by scope and data type

**Outcome.** An author can change the default palette for a subtree without
editing its encodings. An ordinary parameter change can recolor its scales
and legends. No default style names are reserved or installed by Core.

**Feasibility check.** A read-only probe used the existing bucket and
style helpers to select a mapping, then passed its inline equivalent to
the headless engine. The example's quantitative fill responded to a
magma → viridis switch while its domain and the ordinal x range stayed
fixed. Clearing the typed reference exposed the general scheme. This
checks the component behavior. The full config path still needs implementation.

1. In [ScaleConfig](../../packages/core/src/spec/config.d.ts#L142), retain
   `style` inherited from `Partial<Scale>` on the general, nominal, ordinal
   and quantitative buckets. Exclude it from `index` and `locus`, which
   only support positional channels. Use the same name/list syntax as
   explicit selectors. Keep `[]` as the bucket reset. Leave guide-specific
   `null` semantics with guides.
2. Keep scope order visible in [scaleConfig.js](../../packages/core/src/config/scaleConfig.js).
   Share the existing general-then-typed traversal. Resolve the two active
   references separately before flattening properties. The merged
   `getConfiguredScaleConfig()` has already lost which bucket supplied
   `style`. Reuse [getBucketLayers and getStyleLayers](../../packages/core/src/config/styleUtils.js)
   or extract their small common operation on a sequence of buckets.
   Discard superseded references before expansion, including cycles.
   Select only the mapping keys using milestone 1's replacement rule.
   Keep the existing normalization of direct properties within each
   `config.scale` bucket. In particular a config array still forms one
   bucket per type, and pre-existing direct range/scheme ties retain
   their existing range priority. Never deep-merge one style's scheme
   options into a different style's scheme.
3. Strip the consumed `style` key in `getBaseScaleConfig` on **every**
   channel. Only expand configured selectors for an enabled color scale.
   Copying a style's scheme into the generic quantitative defaults would
   also send it to x, size and opacity. Skip lookup and binding entirely
   for disabled and non-color scales. Keep ordinary scale defaults like
   zoom, nice and clamp on their existing path.
4. Feed the chosen config mapping into the same precedence decision as
   milestone 1. Treat configuration as a default, never a member declaration.
   It neither participates in shared selector conflicts nor triggers
   stricter validation of existing explicit member mappings. Preserve
   today's unstyled behavior when no applicable selector supplies a mapping.
   Bind only the winner through the existing scale owner. No per-unit
   config injection, implicit styles by scale type or changes to
   `config.range` names.
5. Use the [resolution's current data type](../../packages/core/src/scales/scaleResolution.js#L1166)
   on each resolution pass. An [empty view-level ordinal scale](../../packages/core/src/scales/viewLevelScaleProps.js#L78)
   starts with nominal defaults. Its [first typed member](../../packages/core/src/scales/scaleResolution.js#L704)
   supplies the encoding data type. If the owner survives removal of the
   last member, the resolution retains that type until another first
   member supplies one. Follow this lifecycle without storing a separate
   style choice or inferring the bucket from the physical scale.

**Verification.** Extend [scale config defaults](../../packages/core/src/scales/scaleConfigDefaults.test.js)
and [hierarchical configuration](../../packages/core/src/config/hierarchicalConfigResolution.test.js).

- Compare the example's three typed defaults on `color`, `fill` and
  `stroke`. Use a nominal and an ordinal field with the same ordinal scale
  type. Check a quantitative rect, a diverging scale and a threshold.
  Verify a direct mapping beats a style on the same bucket, a local
  scale style beats a configured mapping, and an explicit scheme beats
  a configured style range. Preserve the existing dual-key named-range
  test even when the host installs a default style. Compare an explicit
  scheme plus a direct configured range with no selector, a missing name,
  an empty list and an overridden style. The direct range must win each time.
- Give an empty view-level `scales.fill` of type `ordinal` an explicit
  domain and distinct nominal and ordinal palettes. Check a category's
  color at startup (nominal), after inserting an ordinal member (ordinal),
  after removing it (still ordinal) and after inserting a nominal member
  (nominal). Keep the owner and ordinal scale implementation throughout.
- Test one-scope versus nested precedence, reference replacement, `[]`,
  late redefinition, missing names and a named range inside a style.
  Clearing both selectors must recover the configured heatmap, ramp or
  diverging choice, then the type fallback where the slot is absent.
- In a mixed view with a reactive default, change `palette`. Check actual
  color output, legend and unchanged position and size mappings. An
  unrelated non-color view must initialize without that parameter.
  Exercise a shared owner with a child-local override and independent
  siblings. Compare the [existing schemes example](../../examples/core/config/config-scale-schemes-by-type.json)
  before and after the change without adding selectors to it.

Document these examples and the scope rule under [scale defaults](../../docs/grammar/config.md#scale-defaults).
Include the new configuration surface in the same Core changeset. Keep
the current scheme settings supported and documented.

Tentative commit `feat(core): select default color scale styles by data type`.

## Shared verification for both milestones

Style names are static. Changing a parameter updates the mapping through
the ordinary [ScaleInstanceManager](../../packages/core/src/scales/scaleInstanceManager.js)
operation. No style-specific subscriptions, persisted state, shader logic,
data transforms or per-frame lookups.

- Use the existing [resolution config scopes](../../packages/core/src/scales/scaleResolution.js#L1166)
  and the [effective expression scope](../../packages/core/src/scales/scaleResolution.js#L313).
  Resolve names through the same configuration scopes as other scale defaults.
  Bind the resulting expressions exactly as if provided inline.
  [#471](https://github.com/genome-spy/genome-spy/issues/471)
  establishes shared ownership. [#599](https://github.com/genome-spy/genome-spy/issues/599)
  covers the open singleton exception. A lone member can currently bind
  child-local names even while config comes from the owner. Match inline
  expressions as membership changes. Use an owner parameter without
  shadowing for stable shared palettes. Keep the broader grammar decision
  separate. Test top-level specs with the implicit layout wrapper enabled.
- Preserve [registration preflight](../../packages/core/src/scales/scaleResolution.registration.test.js).
  [Live registration](../../packages/core/src/scales/scaleResolution.js#L832)
  compares complete declarations. Canonicalize only the selector on both
  sides for that comparison, just as at startup. Test `"assay-group-scale"`
  against `["assay-group-scale"]` and treat `[]` as omitted.
  Repeated declarations and members without scale props may join an
  existing scale. A new nonempty declaration on that live scale, even one
  compatible at startup, must fail without replacing live bindings.
  Exercise insertion, removal and disposal while the same mapping remains
  in force. Keep the styled member and add or remove a sibling without
  scale props. Compare a child shadowing an owner parameter with its
  inline equivalent in the [scope suite](../../packages/core/src/scales/scaleResolution.expressionScope.test.js).
  Also cover an owner-declared mapping without member scale props.
- In [mapping tests](../../packages/core/src/scales/scaleResolution.mapping.test.js),
  change a scheme name and a range entry after initialization. Check the
  displayed domain, zoom, invalid updates, binding cleanup and the existing
  ordinal-only rule for a whole reactive array. Compare SVG legend and mark
  colors. Adapt [the reactive scheme browser test](../../packages/core/tests/reactiveColorScheme.playwright.js)
  to cover a styled mapping and its gradient legend on WebGL and WebGPU.
  Keep coverage of direct schemes. Preserve headless and immediate output.

Document the scope caveat and the distinction between sharing a style and
sharing a scale. Include these checks and documentation with the milestone
that introduces each selector.

## Integration and exit criteria

Run focused Vitest suites with `--reporter=agent` and Core's `test:tsc`,
`build:schema` and targeted `test:browser` scripts. Check the grammar docs
and downstream schema generation in the monorepo. Use
[the threshold example](../../examples/core/scales/threshold_test.json)
as an unstyled control. In a standalone Core embed, switch the example above
between viridis and magma, inspect the gradient legend and export SVG.
In a second example use two vertically stacked panels with values [0, 5]
and [0, 5, 10], no fixed domains and the same default fill style. Set
`resolve.scale.fill` explicitly in both variants because GenomeSpy and
Vega-Lite have different concat defaults. Independent scales should have
domains [0, 5] and [0, 10]. The value 5 should get the endpoint color in
the first panel and the midpoint color in the second. With
`resolve.scale.fill: "shared"`, both should map 5 to the same midpoint
of [0, 10]. Include a light/dark host change using the existing
[theme colors](../../packages/core/src/config/defaultThemeColors.integration.test.js).
The feature is complete when explicit and default styles match their
inline equivalents in these checks and existing unstyled specs retain
their behavior. Removing style support should leave ordinary mapping,
rendering and parameter lifecycles intact.

## When opening the Core PR

- Comment on [#599](https://github.com/genome-spy/genome-spy/issues/599)
  with a link to the PR and a tested example of shared style lookup and
  lexical parameter binding. Report which configuration supplies the style
  and which parameter controls the mapping before and after insertion or
  removal. Compare an inline expression with a style-selected expression.
  Distinguish observed singleton behavior from the desired v2.0 rule.
  Leave the broader scope issue open.
- Open a new issue in the **v2.0** milestone to investigate retiring
  `nominalColorScheme`, `ordinalColorScheme` and `quantitativeColorScheme`.
  Link it and #599 from the PR. Assess migration for built-in themes,
  host overrides, saved specs, generated schemas and the grammar reference.
  In particular, replacing `quantitativeColorScheme` with
  `config.scale.quantitative.style` changes the priority of heatmap, ramp and diverging
  defaults. Require a compatibility example for each before deciding on
  deprecation or removal. Keep that decision out of this PR.
- Include the plan in the Core branch history. Link the reconciled revision
  by full commit SHA before retiring the temporary plan from the merge diff.
