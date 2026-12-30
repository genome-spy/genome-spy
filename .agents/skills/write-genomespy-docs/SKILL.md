---
name: write-genomespy-docs
description:
  Write and review GenomeSpy user-facing documentation, schema-derived
  specification docs, and documentation examples. Use for package READMEs,
  changes in `docs/`, JSDoc in `packages/core/src/spec/*.d.ts`, docs macros,
  Zensical configuration, or schema/docs generation.
---

# Write GenomeSpy documentation

## Choose whether and where to document

- Start with what readers need to understand, decide or do. Check existing
  explanations, examples and API references first. A code change may need
  only a revised sentence, a cross-reference or no documentation change.
- Explain shared behavior once. Keep individual options, types and defaults
  in the API reference. Where `SCHEMA` already covers them, avoid repeating
  them in prose. Improve property descriptions in the source JSDoc.
- Focus prose on relationships, trade-offs, constraints and representative
  examples. Include edge cases and implementation details only when they
  affect a concrete decision or correct usage.
- Keep package READMEs focused on purpose, getting started and essential usage.
  Release notes belong in Changesets. Keep test results, measurements and
  implementation progress in the PR or working plan.
- Read the page outline and surrounding sections before placing new material.
  Introduce prerequisites first. Keep a general explanation intact before
  discussing a specialized option or exception.

## Headings and prose

- Prefer descriptive headings in guides and references. Action-oriented
  headings suit tutorials and procedures. For example, “Axis placement”
  names a topic and “Move the axis above the plot” describes a step.
- Explain what a setting does and present choices as options. Reserve
  imperatives for procedural steps and required or strongly recommended
  actions. Avoid strings of sentences starting with “Use”, “Set” or “Choose”.
- Avoid repeating “GenomeSpy” when the subject is clear. Often the property,
  mark or view is the more informative subject.
- Prefer concise, direct language. Omit generic introductions, redundant
  summaries, analogies and qualifiers that add no useful information.
- Explain non-obvious UI workflows and constraints. Describe renderer
  differences only when they affect how readers author, configure or
  interpret a visualization.
- Apply the same guidance to user-facing specification JSDoc.

## Review in context

- Read the page headings together, then reread each affected section in full,
  including the transitions into and out of it. Check what the preceding
  paragraph leads readers to expect and whether the next paragraph still
  follows naturally after the change.
- Check terminology, claims and examples against the implementation. Account
  for what readers see in rendered examples and `SCHEMA` tables when assessing
  repetition.
- If an addition interrupts the explanation, consider moving it, folding it
  into an existing sentence, linking to the relevant reference or cutting it.
  Keep the simplest version that meets the reader's need.

## Specification and schema docs

- Types in `packages/core/src/spec/` compile into the JSON Schema.
- Put `__Default value:__` at the end of a JSDoc block when documenting a
  default.
- If a new or renamed type is absent from generated documentation, regenerate
  schema/docs artifacts, for example with
  `npm run build && npm run build:docs`.

## Documentation site

- User-facing sources live in `docs/` and use Zensical.
- Site structure is configured in `zensical.toml`.
- `SCHEMA <TypeName>` embeds schema-derived property documentation, for example
  `SCHEMA ExprRef`.
- `EXAMPLE examples/docs/...json` embeds a small, self-contained documentation
  specification.
- Macro implementation lives in
  `utils/markdown_extension/extension/extension.py`.

## Example data provenance

- Follow `examples/README.md` for shared example sources and
  `examples/data/README.md` for local fixtures.
- For external or adapted data, add a concise `!!! disclaimer ""` next to the
  rendered example on the consuming page.
- Include a detail only when it identifies the exact data, discloses a material
  change such as mirroring or preprocessing, satisfies attribution or licensing,
  or prevents misuse. Keep dataset background, method explanations, and other
  non-provenance material out of the disclaimer.
- Verify every provenance statement against the data and specification that the
  page actually renders. Update sample, region, subset, preprocessing, and use
  limitations when an adaptation changes them.
- Reuse concise canonical wording when another official GenomeSpy example uses
  the same data and processing. Do not weaken required attribution or substantive
  limitations while shortening it.
- For a composed example, link to the component example pages for source details
  and disclaimers instead of duplicating them.
- A concise `Data source: ...` entry in a specification description may orient
  readers, but it does not replace page-level provenance when attribution,
  licensing, processing, or use limitations need explanation.

Use the lightest build or targeted verification that proves the edited source
and any generated artifact remain synchronized.
