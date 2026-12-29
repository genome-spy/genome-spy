---
"@genome-spy/core": minor
---

<!-- category: feature -->

Compose named styles by referencing other styles in `config.style`.

Mark and title config buckets now honor their own style references. Nested
configurations can customize shared defaults for a subtree. Style lists now
consistently apply later names last, even across scopes. To keep an override,
set it on the later style or directly on the object. For example, set gradient
brush opacity on `gradient-selection-brush` when it differs from
`selection-brush`.

Axis defaults now apply one theme at a time. A later theme's `axis.labelColor`
can override an earlier theme's `axisX.labelColor`. To keep a channel-specific
override, put it in the last theme or in `config.axisX`.
