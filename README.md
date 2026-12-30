# GenomeSpy

![Teaser](https://raw.githubusercontent.com/genome-spy/genome-spy/master/docs/img/teaser.png)

![npm version](https://img.shields.io/npm/v/@genome-spy/core)
[![DOI](https://zenodo.org/badge/153765756.svg)](https://zenodo.org/doi/10.5281/zenodo.7852281)

GenomeSpy is a toolkit for creating interactive visualizations of genomic and
other data in the web browser. It combines a declarative visualization grammar,
a high-performance columnar dataflow engine, and GPU-accelerated rendering.

Visualizations range from simple statistical graphics to custom genome browsers
and interactive explorers for large cancer cohorts.

- **Visualization grammar.** Inspired by
  [Vega-Lite](https://vega.github.io/vega-lite/), GenomeSpy's JSON-based grammar
  describes data sources, transformations, visual encodings, and interactions.
  Genomic coordinates, semantic zooming, and composable views make it
  particularly suited to genomic visualization.
- **Columnar dataflow.** A reactive, column-oriented dataflow engine handles
  filtering, aggregation, and other data transformations directly in the
  browser. Dependency tracking avoids unnecessary recomputation during
  interaction.
- **GPU-accelerated rendering.** GenomeSpy dynamically generates WebGL shaders
  that evaluate scales, conditional encodings, and selections directly on the
  GPU. This keeps zooming, panning, brushing, and highlighting responsive even
  with millions of data points.
- **Data formats.** GenomeSpy reads CSV, TSV, JSON, Apache Arrow, and Parquet
  files, as well as genomic formats such as BED and BEDPE. For wide Parquet
  tables, column projection can reduce both the amount of data downloaded and
  the work required to decode it.
- **On-demand data loading.** As you navigate the genome, GenomeSpy retrieves
  data for the visible region from BigWig, BigBed, BAM, indexed FASTA, 2bit,
  Tabix-indexed TSV, VCF, and GFF3 files, as well as Hi-C contact matrices.
- **Cohort analysis.** The GenomeSpy App brings genomic measurements and sample
  metadata together in a single interactive visualization. Thousands of samples
  can be sorted, filtered, and grouped, with a history of analysis steps and
  shareable bookmarks.
- **JavaScript API.** Applications embedding GenomeSpy have programmatic access
  to the view hierarchy, transformed data, scales, parameters, and selections.
  Tracks can be added, removed, and rearranged at runtime, and visualizations
  exported as SVG or raster images.

GenomeSpy specifications can also be authored in
[Python](https://genomespy.app/genome-spy-python/) or interactively in the
[Playground](https://genomespy.app/playground/).

**[Documentation and examples](https://genomespy.app/)** |
[Playground](https://genomespy.app/playground/) |
[JavaScript API](https://genomespy.app/docs/api/)

For agent-assisted authoring, see
[Using GenomeSpy with coding agents](https://genomespy.app/docs/using-genomespy-with-coding-agents/)
and the [plain-text documentation index](https://genomespy.app/docs/llms.txt).

## Monorepo

GenomeSpy is organized into [npm workspaces](./packages/).

### Core

The [core](./packages/core/) library provides the visualization grammar,
columnar dataflow engine, and WebGL renderer.

### Cohort App

The [app](./packages/app/) builds upon the core, extending the visualization
grammar with support for faceting multiple (up to thousands of) patient samples.
It provides a user interface for interactive analysis of the samples, which can
be filtered, sorted, and grouped flexibly. The app includes session handling
with provenance, URL hashes, and bookmarks.

### Playground

The [playground](./packages/playground/) is a browser-based editor for GenomeSpy
Core specifications. Start from an example, edit the JSON, and preview your
changes in the [hosted Playground](https://genomespy.app/playground/).

### Embed Examples

The [embed-examples](./packages/embed-examples/) package contains examples of
how to embed GenomeSpy in web applications and use the
[API](https://genomespy.app/docs/api/) for advanced use cases.

### WebGPU Renderer

The experimental [webgpu-renderer](./packages/webgpu-renderer/) package will
become the main renderer in GenomeSpy v2.0. It is designed to work independently
of GenomeSpy and may move to a separate repository once it stabilizes.

## Contributing

### Bootstrapping and running

#### Bootstrap the checkout

Use Node.js 24 and npm 10.9 or newer. Clone the repository, install workspace
dependencies, and generate the JSON Schemas used by the Playground and by
editors for specification completion and validation.

```sh
git clone https://github.com/genome-spy/genome-spy.git
cd genome-spy
npm ci
npm run build:schemas
```

VSCode users should open `genome-spy.code-workspace` to enable the shared JSON
Schema associations and schema-generation task without changing personal
`.vscode/` settings.

#### Local development servers

Run the command for your workspace from the repository root and open the URL
printed in the terminal.

| Workspace       | Command                                      | Page to open                                       |
| --------------- | -------------------------------------------- | -------------------------------------------------- |
| Cohort App      | `npm -w @genome-spy/app run dev`             | `/` to browse examples                             |
| Core            | `npm -w @genome-spy/core run dev`            | `/?spec=examples/core/first.json`                  |
| Playground      | `npm -w @genome-spy/playground run dev`      | `/`                                                |
| Embed Examples  | `npm -w @genome-spy/embed-examples run dev`  | `/` to browse examples                             |
| WebGPU Renderer | `npm -w @genome-spy/webgpu-renderer run dev` | `/examples/basic.html` in a WebGPU-capable browser |

`npm start` also launches the Cohort App. App and Core both default to port
`8080`. To run them together, set a different port on one command, for example
`PORT=8081 npm -w @genome-spy/core run dev`.

App and Core serve the shared `examples/` directory. Try
[the first Core example](http://localhost:8080/?spec=examples/core/first.json).
Keep local experiments in the repository-root `private/` directory and open them
with a URL such as `http://localhost:8080/?spec=private/foo.json`.

- Open the Inspector from the Playground toolbar or the Cohort App menu.
- Preview the React Component at `/reactComponent/` on the Embed Examples
  server.
- Preview the Documentation Embed component on the [docs site](#building-docs).
- List the command-line dataflow benchmark scripts with
  `npm -w @genome-spy/dataflow-bench run`.

### Building Docs

The docs toolchain uses [Zensical](https://zensical.org/) in a repo-local Python
virtual environment managed by [`uv`](https://docs.astral.sh/uv/). After
bootstrapping the checkout and installing `uv`, run these commands from the
repository root to install the docs dependencies and start a local preview.

```sh
npm run docs:install
npm run docs:serve
```

Use `npm run build:docs` for a full build. It clears Zensical's Markdown cache
in `.cache`.

### Contributing guidelines

Please see the [CONTRIBUTING.md](./CONTRIBUTING.md) file for more information.

## Citing

If you use GenomeSpy in your research, please cite the following paper:  
Kari Lavikka, Jaana Oikkonen, Yilin Li, Taru Muranen, Giulia Micoli, Giovanni
Marchi, Alexandra Lahtinen, Kaisa Huhtinen, Rainer Lehtonen, Sakari Hietanen,
Johanna Hynninen, Anni Virtanen, Sampsa Hautaniemi, Deciphering cancer genomes
with GenomeSpy: a grammar-based visualization toolkit, _GigaScience_, Volume 13,
2024, giae040, https://doi.org/10.1093/gigascience/giae040

## Use in clinical settings

GenomeSpy is intended for research and general data-visualization purposes and
has not been validated or approved for clinical diagnostic use.

## Use of AI assistance

Since the beginning of 2026, most of the code in this repository has been
written with the assistance of AI tools, mostly OpenAI's Codex. The architecture
of the code and the overall design of the system are the result of careful human
decisions. All non-trivial code has been reviewed by a human developer.

## About

Copyright (c) 2018-2026 Kari Lavikka and contributors. See [LICENSE](LICENSE)
for details.

GenomeSpy was created by Kari Lavikka as an MSc student at the
[University of Helsinki](https://www.helsinki.fi/en) and was subsequently
developed further in the
[Systems Biology of Drug Resistance in Cancer](https://www.helsinki.fi/en/researchgroups/systems-biology-of-drug-resistance-in-cancer)
group.

Development of GenomeSpy has been supported by funding from the European Union's
Horizon 2020 research and innovation programme under grant agreement No. 965193
([DECIDER](https://www.deciderproject.eu/)) and No. 847912
([RESCUER](https://www.rescuer.uio.no/)), as well as from the Biomedicum
Helsinki Foundation, the Sigrid Jusélius Foundation, the Cancer Foundation
Finland, and Orion Research Foundation.

Contains some code copied and adapted from the following projects:

- Vega and Vega-Lite
  ([LICENSE](https://github.com/vega/vega-lite/blob/master/LICENSE))
- TWGL ([LICENSE](https://github.com/greggman/twgl.js/blob/master/LICENSE.md))
