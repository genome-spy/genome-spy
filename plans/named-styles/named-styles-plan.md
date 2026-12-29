# Compose named styles in GenomeSpy 1.x

[Issue #1087](https://github.com/genome-spy/genome-spy/issues/1087) ·
[Tracks prototype #909](https://github.com/genome-spy/genome-spy/pull/909)

The two Core changes can ship independently of the tracks prototype. The
first lets authors combine named and inline themes and share plot dimensions.
The second resolves references between named styles in the consuming view.
The tracks package and its theme redesign stay on the prototype branch.

A theme author should be able to put endpoint labels on every signal axis
without changing other quantitative plots or the six ordinal reading frames. The
generator already names the axis. Give the theme control over what that name
means. The same mechanism should let a host replace a title layout or change
typography for a single subtree, including views inserted later.

## Authoring contract

This JSON fragment combines the base theme with a compact axis and an optional
title override. Switching the signal preset drops the standard grid and tick
count together. A local configuration can still override one property without
replacing the preset.

```json
{
  "theme": [
    {
      "style": {
        "standard-signal-axis": { "grid": true, "tickCount": 3 },
        "signal-axis": { "style": "standard-signal-axis" }
      }
    },
    {
      "style": {
        "signal-axis": { "style": "igv-axis" },
        "track-title": { "style": "overlay-title", "fontSize": 12 }
      }
    }
  ],
  "config": { "style": { "signal-axis": { "tickSize": 5 } } }
}
```

1. **Merge definitions by name.** Keep the existing order of built-ins, host
   options, theme entries, root and nested config. Preserve import-site then
   imported-root precedence. A new string or list replaces the old reference
   list. Omission retains it. Inside a named definition, `style: null` or
   `style: []` removes the references and keeps ordinary properties.
2. **Look up names where the style is used.** Resolve the resulting references
   recursively against the consuming view's visible definitions. A child can
   customize `typography` for an inherited `track-label` without changing
   siblings. A shared guide uses its existing guide owner's scope. Missing names
   contribute nothing, allowing unthemed specs and optional hooks.
3. **Apply styles left to right.** Each name contributes its referenced defaults
   followed by its own merged properties. A later name wins a conflict even when
   defined farther out. Extracting an inline list into a fresh named style must
   preserve the result. Explicit properties on the consumer win last. Keep
   ordinary deep merge semantics and expression identity. Never pass a nested
   `style` selector through as a visual property.
4. **Detect cycles along the active path.** Report the reference chain, e.g.
   `caption → emphasis → caption`, when a used style recurses. Repeated names,
   shared dependencies and an unused cycle shadowed by a local replacement must
   work. Resolve after overrides so a discarded preset cannot leak properties or
   trigger a cycle.

| Case                                                                                     | Expected result                                                                          |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Base `signal-axis` sets `grid: true` directly, later theme adds only `style: "igv-axis"` | Grid stays on. Set `grid: false` explicitly or use the replaceable preset above.         |
| Child sets `base.color` to teal, outer `special.color` is lavender                       | Both `["base", "special"]` and a wrapper around it give lavender.                        |
| A later theme replaces a preset with one lacking `tickCount`                             | Only ordinary defaults and explicit settings can supply the missing count.               |
| A guide sets `style: null`                                                               | Clear inherited style contributions while retaining ordinary guide properties, as today. |

## Architecture and compatibility

[Core config](../../packages/core/src/config/) owns resolution. The existing
[style type](../../packages/core/src/spec/config.d.ts) already admits
references. Keep ordinary merging of **named definitions** across
[themes](../../packages/core/src/config/themes.js) and
[imports](../../packages/core/src/config/resolveConfig.js). Expanding references
before merging would freeze dependencies and leave stale values after a preset
switch. Retaining declaration history to make a later reference erase earlier
concrete properties would add a second merge model.

Follow
[Vega-Lite's ordered mark styles](https://github.com/vega/vega-lite/blob/main/src/mark.ts#L554-L558)
and GenomeSpy's [documented order](../../packages/core/src/spec/mark.d.ts).
GenomeSpy also needs scoped lookup and reusable references. Keep one resolver in
[styleUtils.js](../../packages/core/src/config/styleUtils.js), invoked during
configuration. Consumers retain their own defaults and bucket order. No
selectors, specificity, alias shorthand, global registry, runtime theme
switching or renderer logic. Removing composition should leave ordinary ordered
lookup and independent config buckets intact.

Expand references into an ordered sequence of contributions. Apply them directly
to the consumer's defaults using
[mergeConfigScopes](../../packages/core/src/config/mergeConfig.js). A wrapper
must preserve intermediate resets. For example, start with a mark tooltip with
`params`, then apply two names setting `tooltip: null` and
`tooltip: { handler: "other" }`. Both the inline list and its wrapper must drop
the old parameters. Premerging the list into a single object would resurrect
them. Include this case alongside the scalar color example.

**Keep bucket fallbacks separate.**
[resolveCoreBaseConfig](../../packages/core/src/config/resolveConfig.js)
combines internal defaults with the default GenomeSpy theme. It passes the host
theme and selected themes to views as separate scopes. Both embed and headless
paths use this order. Consumers that need the merged configuration still get it
from the view. Within each bucket a style supplies defaults before that scope's
explicit properties. A theme with `point.style: "small"` can supply `size: 7`
without being masked by Core's `point.size: 100`. Explicitly setting `size: 100`
in the theme still wins.

Each theme now participates in axis resolution in order. A later theme's
general axis settings can override a more specific bucket in an earlier theme.
Within one scope the type-specific bucket still comes last. The Vega-Lite
family explicitly retains the genomic tick interval on locus axes.

**Fix list ordering in 1.x.** The old scope-first traversal could let an earlier
name win. Of 287 JSON files under `examples/{app,core,docs}` at `v1.4.0`, seven
define named styles and only the
[showcase](../../examples/core/config/config-crazy-theme-style-showcase.json)
uses arrays. This says little about external usage. It also misses generated
lists. The
[gradient brush](../../packages/core/src/view/legend/gradientLegendBinding.js)
uses `["selection-brush", "gradient-selection-brush"]`. A shared
`strokeOpacity: 0.35` currently overrides the gradient default of 1. After the
fix, set it on `gradient-selection-brush` to retain that appearance. Document
the correction, including implicit styles, without a compatibility switch or
brush exception.

## Implementation and verification

1. **Theme selection and dimensions.** The prerequisite adds named host themes
   to embed and headless rendering. Only built-ins choose canvas backgrounds.
   Explicit plot sizes win over dimensions from named view styles. The implicit
   cell style affects backgrounds only. Focused tests cover registered, built-in
   and inline combinations, missing names and reactive height changes.
2. **Named style composition.** Marks, guides, titles, view backgrounds and
   dimensions share ordered lookup. Mark and title configuration can reference
   named styles. The built-in `track-title` references `side-title`, so changing
   the preset to `overlay-title` replaces its placement. Core keeps the margin
   title constraints introduced in #1109. The text measurement test follows a
   reactive size through a composed style to label packing and rendering.
3. **Mixed axes.** The [SVG regression](../../packages/core/src/rendering/svg/standaloneAxes.test.js)
   uses plain Core views. It checks the signal limits, grid removal, explicit
   title suppression, intermediate labels and titles on unrelated quantitative
   axes, and all six ordinal labels. That covers the issue without a dependency
   on unpublished generators.

Independent implementation review caught two regressions. The Vega-Lite
themes now preserve genomic tick spacing, and implicit cell presets apply
at their declaration even when an outer cell sets an unrelated property.
The [guide](../../docs/grammar/config.md) shows a preset switch and a local
override side by side.

The stack passed the full local test suite, including release fixtures, lint,
Core and App type checks, schema generation, release checks and the docs build.
Each PR carries a Core minor changeset.

## Remaining v2.0 follow-ups

- Decide whether implicit mark names and `cell` should coexist with ordinary
  mark and view buckets. Evaluate unifying bucket precedence and reset rules
  across guides, marks, backgrounds, titles and facet headers. Keep list
  ordering settled in 1.x.
- Consider stricter diagnostics for inappropriate style properties and
  misspelled references while retaining intentional optional names. Assess
  existing specs before narrowing the schema.
- Retire the deprecated `track-bottom` alias under
  [#893](https://github.com/genome-spy/genome-spy/issues/893). Audit the legacy
  `overlay` alias separately and document replacements before removal. Include
  any other breaking changes in the
  [migration guide](https://github.com/genome-spy/genome-spy/issues/892).
