# Using GenomeSpy with coding agents

Give your agent the
[GenomeSpy spec-authoring skill](https://raw.githubusercontent.com/genome-spy/genome-spy/master/skills/author-genomespy-spec/SKILL.md)
and the path to your data. The skill guides it through adapting and checking a
GenomeSpy JSON specification in your project.

For repeated use, install the skill from your project directory with the
[Skills CLI](https://github.com/vercel-labs/skills). This example targets Codex.

```sh
npx skills add https://github.com/genome-spy/genome-spy/tree/master/skills/author-genomespy-spec --skill author-genomespy-spec --agent codex
```

If you author charts in Python, use the
[GenomeSpy for Python agent guide](https://genomespy.app/genome-spy-python/agents/quickstart.md)
and its [`llms.txt`](https://genomespy.app/genome-spy-python/llms.txt).

## Find a starting example

| Task                           | Example                                                                                  | Raw specification                                                                   | What to adapt                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| GWAS Manhattan plot            | [Synthetic GWAS associations](grammar/transform/lookup.md#color-points-by-chromosome)    | [JSON](example-specs/docs/grammar/transform/lookup/gwas-manhattan.json)             | Assembly, chromosome and position fields, coordinate offset, p-value transform, and x domain (chr1–chr6 in this example) |
| Aligned genome tracks          | [BAM reads and coverage](grammar/data/lazy.md#bam)                                       | [JSON](example-specs/docs/grammar/data/lazy/bam-read-alignments.json)               | BAM source, assembly, initial locus, and track encodings                                                                 |
| Compare genomic samples in App | [Five H3K27ac BigWigs](grammar/data/multi-url.md#app-example)                            | [JSON](example-specs/app/multi-url-bigwig.json)                                     | Sample IDs and labels, BigWig URL template, assembly, and initial locus                                                  |
| Clustered heatmap              | [Categorical clustered heatmap](grammar/transform/dendrogram.md#categorical-band-scales) | [JSON](example-specs/docs/grammar/transform/dendrogram/clustered-heatmap-band.json) | Sample and gene fields, values, and the trees that order the band scales                                                 |

Browse the
[Playground example catalog](https://genomespy.app/playground/example-catalog.json)
for other starting points across Core and App. Entries in the `docs` group are
curated for the documentation. Each entry includes a title, a description, and a
`specUrl` relative to the site root. Follow `documentation[].markdownUrl` for
the Markdown version when available, or browse the
[example gallery](examples/index.md) for worked examples.

## Check a Core spec from the terminal

Run the check from the project directory. Install the CLI at the exact version
of Core reported by `npm ls @genome-spy/core`. The example uses the version
covered by this guide.

SNIPPET grammar/check-core-spec.md.inc

The report shows which checks passed or failed. The schema check covers the
entry JSON document. Core loads and checks imported views during initialization.
For example, if the report points to `/encoding/x/field`, compare that field
with the input headers and any fields added by transforms. Fix the mapping and
rerun the check. Use `--view` with the name of a unit view to confirm the
correction in a small sample of transformed rows. Keep local specs and
referenced files inside the working directory.

Use `--schema-only` to validate a Core spec without running it. For projects
without the CLI, use terminal schema validation. For Core, headless tests can
confirm transformed values and scale state. For genomic data, verify at least
one encoded locus against the input coordinate convention at base-level
precision. [Terminal schema validation](grammar/index.md#schema-only-validation)
· [Core headless testing](api/headless.md)

## Check an App spec from the terminal

Install the matching `@genome-spy/app` release and select the App target.

```sh
npm exec -- genomespy check spec.json --target app --json
```

The check uses the installed App schema for the entry document and skips runtime
checks. Use the App preview to confirm that the sample data load and that cohort
interactions work.

## Preview and hand off a visualization

For a standalone Core plot, reuse an existing preview or run the installed CLI
from the project directory and open the printed URL.

```sh
npm exec -- genomespy dev spec.json
```

For a standalone App sample collection, use the App target. The preview uses the
installed App browser bundle and stylesheet.

```sh
npm exec -- genomespy dev spec.json --target app
```

If `npm exec` tries to contact the registry with the CLI already installed, run
`./node_modules/.bin/genomespy dev spec.json` directly on Unix.

Run from the common project directory when the spec imports siblings, such as
`foo/spec.json` importing `../includes/cytobands.json`. The preview serves local
imports and data referenced by literal URLs. Add repeatable `--allow PATH`
options for specific files or directories selected at runtime. Grant the
smallest scope that contains the required data.

The command uses the installed browser bundle and reloads the preview when you
save the entry spec, an import, or a loaded local file. Set `--port N` to choose
the port. Stop the server with Ctrl+C.

In the dev preview's browser tab, use `window.__genomeSpy.api` to inspect the
live visualization. Read it again after a reload.
[Inspector snapshot example](api/inspector.md#debug-scope)

A small HTML page can also embed the authored spec. Point it at the spec file
and preserve any relative paths to data. With `index.html` at the serving root,
run `python3 -m http.server --bind 127.0.0.1 8000` from that directory and open
`http://127.0.0.1:8000/`.
[HTML embed template](getting-started/index.md#load-the-spec-from-a-file)

For an embedded plot, use the host app's usual dev workflow when feasible. Open
the route with representative data and any required selection, such as a
particular cohort. Include that route and state in the handoff so the user can
reach the same view.

Use the browser or preview tools already available. Check that the expected
marks appear and axes are readable, and look for unintended clipping. Try the
interaction affected by the change, such as switching a dataset. If the browser
or host app is unavailable, run the applicable spec, type, or existing
integration checks and report what remains unverified. An isolated preview can
help verify the spec when the host app depends on unavailable services.

Share the preview URL when available. For a local preview, include the exact
launch command and working directory so the user can reopen it after the session
ends.

## TypeScript declarations

Look up the type name shown in a schema block in the declaration files for the
GenomeSpy version you use. Start with `RootSpec` or `AppRootSpec` and follow
their imports when you need more detail.

SNIPPET grammar/spec-declarations.md.inc

The source links use the release versions in this documentation. For a different
package version, use its matching `v<version>` Git tag. Validate the finished
JSON against that version's schema.

## Example prompt

```text
Read the GenomeSpy skill at
https://raw.githubusercontent.com/genome-spy/genome-spy/master/skills/author-genomespy-spec/SKILL.md

Create a GWAS Manhattan plot for ./data/gwas.tsv using GenomeSpy.
Use ./data/README.md for the assembly and coordinate convention.
```
