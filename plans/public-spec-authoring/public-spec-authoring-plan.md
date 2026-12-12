# Public GenomeSpy spec authoring

Give coding agents a plain-text route from the documentation site to an installable
skill and reusable JSON examples. Support standalone Core authoring and point
sample-collection work to the App. Keep package APIs and example sources intact.

- **Skill and diagnostics.** Put self-contained instructions under
  `skills/author-genomespy-spec/`. Share its diagnostic reference with the
  contributor browser skill. Keep development routes, workspace scripts and
  deep inspector tooling in the contributor skill. Verify the diagnostic
  examples against Core's `EmbedResult` and the public API docs.
- **Discovery.** Add a documentation entry point and enable Zensical's built-in
  `llmstxt` plugin. Reuse the example JSON staged by the docs build or already
  served by the website examples repository. Prefer explicit links that survive
  Markdown export to a second catalog or changes to the interactive component.
  These additions can be removed without touching Core, App, or their callers.
- **Downstream verification.** Build the site and follow the index under
  `/docs/`. Stage the new skill privately for project-local installer discovery
  before publication. In a separate browser project, use published Core to
  validate and render the synthetic Manhattan adaptation, check one-base
  precision and the transformed score, then verify broken-URL recovery.

The main integration risk is that generated Markdown can omit links owned by
interactive example embeds. The acceptance check follows links as raw text
through to JSON. Publication owns the final public skill and index URLs.

Tentative commit: `docs: add a public GenomeSpy spec-authoring skill`.

## Verification

- Added navigation, README and Getting Started links, Python guidance, a
  copyable prompt, and a static link to the Manhattan JSON. Zensical's export
  hook keeps cross-references to unlisted pages on their HTML URLs.
- The full docs build passed. Checked 116 HTTP destinations across 16 exported
  pages under `/docs/`, the skill links, generated API docs and post-build
  generated type docs. The build refreshed a pre-existing, unrelated Project
  type-index difference. It was excluded from the change.
- Skills CLI 1.10.1 selected the requested name and copied its reference using
  the documented GitHub subdirectory syntax against a local mirror. The live
  skill and index URLs can be checked after publication.
- Published Core 1.4.0 validated and rendered an adapted three-row hg38 TSV
  in Chromium. The named variant plotted at chr1:101 and 8.00. Datum search
  returned the zero-based interval [100, 101). Removing the offset shifted it
  one base. The loading snapshot identified a deliberate 404 after embedding,
  and restoring the URL restored the plot and hover.
- Markdown exports also link to existing screenshots immediately before the
  spec blocks. The docs build and 21 Markdown extension tests passed. Checked
  23 screenshot links under `/docs/`; the BED item colors example has no
  generated screenshot.

## Closeout

The authoring guide sits under Getting Started and links to versioned Core and
App declarations and the existing Playground catalog. The catalog links to
Markdown documentation where it is exported. The strict docs build and the
guide's example and declaration link checks passed.

The pre-merge verification uses the generated site. Checking the live skill
and index URLs belongs to the deployment that publishes them. The browser
authoring workflow is tracked in [#532](https://github.com/genome-spy/genome-spy/issues/532).
