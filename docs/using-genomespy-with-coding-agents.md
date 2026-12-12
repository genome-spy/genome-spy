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

For a project with a compatible Core release, install the matching CLI and run
the check from the project directory.

```sh
npm install --save-dev @genome-spy/cli
npm exec -- genomespy check spec.json --json
npm exec -- genomespy check spec.json --json --view observations
```

The report shows which checks passed or failed. The schema check covers the
entry JSON document. Core loads and checks imported views during initialization.
For example, if the report points to `/encoding/x/field`, compare that field
with the input headers and any fields added by transforms. Fix the mapping and
rerun the check. Use `--view` with the name of a unit view to confirm the
correction in a small sample of transformed rows. Keep local specs and
referenced files inside the working directory.

Use [terminal schema validation](grammar/index.md#validate-from-the-terminal)
for App specs or projects without the CLI. Use [headless testing](api/headless.md)
for custom Core assertions about rows and scale state. Use the
[HTML embed template](getting-started/index.md#load-the-spec-from-a-file)
to check visual output, interaction, and viewport-dependent data.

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

Create a GWAS Manhattan plot spec for ./data/gwas.tsv using GenomeSpy.
Use ./data/README.md for the assembly and coordinate convention.
Render the plot and verify one variant against the table.
```
