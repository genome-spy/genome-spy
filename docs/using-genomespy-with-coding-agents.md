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

| Task                        | Example                                                                               | Raw specification                                                                                 | What to adapt                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| GWAS Manhattan plot         | [Synthetic GWAS associations](grammar/transform/lookup.md#color-points-by-chromosome) | [JSON](example-specs/docs/grammar/transform/lookup/gwas-manhattan.json)                           | Assembly, chromosome and position fields, coordinate offset, p-value transform, and chromosome domain |
| Aligned genome tracks       | [Composing a genome browser](examples/genomic-data/genome-browser.md)                 | [JSON](example-specs/docs/examples/genomic-data/genome-browser.json)                              | Track imports, data URLs, shared assembly, and initial genomic region                                 |
| Compare a sample collection | [Multiple Cell Lines](https://genomespy.app/examples/?spec=PARPiCL/parpicl.json)      | [JSON](https://raw.githubusercontent.com/genome-spy/website-examples/master/PARPiCL/parpicl.json) | Sample IDs, metadata, and track data URLs                                                             |
| Clustered heatmap           | [Clustered Heatmap with Dendrograms](examples/generic/clustered-heatmap.md)           | [JSON](example-specs/docs/examples/generic/clustered-heatmap.json)                                | Row and column identifiers, values, and clustering inputs                                             |

Browse the [example gallery](examples/index.md) for other starting points. For a
complete index of the documentation examples, open the
[Playground example catalog](https://genomespy.app/playground/example-catalog.json)
and filter for entries whose `sourceGroup` is `docs`. Each entry includes a
title, a description, and a `specUrl` relative to the site root. Follow
`documentation[].markdownUrl` for the Markdown version when available.

To check transformed data and scale state in Node, use
[headless testing](api/headless.md). To open an interactive preview, use the
[HTML embed template](getting-started.md#load-the-spec-from-a-file).

## Example prompt

```text
Read the GenomeSpy skill at
https://raw.githubusercontent.com/genome-spy/genome-spy/master/skills/author-genomespy-spec/SKILL.md

Create a GWAS Manhattan plot spec for ./data/gwas.tsv using GenomeSpy.
Use ./data/README.md for the assembly and coordinate convention.
Render the plot and verify one variant against the table.
```
