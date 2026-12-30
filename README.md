# GenomeSpy

[![GenomeSpy examples including genome tracks, heatmaps, and sequence logos](./docs/img/genomespy-gallery.avif)](https://genomespy.app/docs/examples/)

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

## Getting started

Try GenomeSpy in the [Playground](https://genomespy.app/playground/), use it
from [Python](https://genomespy.app/genome-spy-python/), or embed it in a web
application with `npm install @genome-spy/core`.

```js
import { embed } from "@genome-spy/core";

const api = await embed("#container", "spec.json");
```

The [documentation](https://genomespy.app/docs/) includes tutorials, examples,
and the [JavaScript API reference](https://genomespy.app/docs/api/).

For agent-assisted authoring, see
[Using GenomeSpy with coding agents](https://genomespy.app/docs/using-genomespy-with-coding-agents/)
and the [plain-text documentation index](https://genomespy.app/docs/llms.txt).

## Packages

GenomeSpy is organized into [npm workspaces](./packages/).

| Package                                        | Description                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| [Core](./packages/core/)                       | Visualization grammar, columnar dataflow engine, renderers, and JavaScript API. |
| [Cohort App](./packages/app/)                  | Interactive application for analyzing sample collections, built on Core.        |
| [React Component](./packages/react-component/) | React wrapper for embedding GenomeSpy visualizations.                           |
| [CLI](./packages/cli/)                         | Command-line tools for validating, inspecting, and previewing specifications.   |
| [Playground](./packages/playground/)           | Browser-based JSON editor with live preview.                                    |
| [Inspector](./packages/inspector/)             | Developer tools for inspecting views, dataflow, scales, parameters, and marks.  |
| [Embed Examples](./packages/embed-examples/)   | Examples of integrating GenomeSpy into web applications.                        |
| [WebGPU Renderer](./packages/webgpu-renderer/) | Experimental rendering engine built on WebGPU.                                  |

## Contributing

The [architecture overview](./ARCHITECTURE.md) explains how the packages fit
together. The [contributing guide](./CONTRIBUTING.md) covers editor setup,
debugging, testing, documentation builds, and pull requests.

### Bootstrapping and running

Use Node.js 24 and npm 10.9 or newer.

```sh
git clone https://github.com/genome-spy/genome-spy.git
cd genome-spy
npm ci
npm run build:schemas
```

The last command generates JSON Schemas for the Playground and code editors.

### Local development servers

`npm start` launches the Cohort App. To run a specific workspace, use the
command below from the repository root and open the URL printed in the terminal.

| Workspace       | Command                                      | Page to open                                       |
| --------------- | -------------------------------------------- | -------------------------------------------------- |
| Cohort App      | `npm -w @genome-spy/app run dev`             | `/` to browse examples                             |
| Core            | `npm -w @genome-spy/core run dev`            | `/?spec=examples/core/first.json`                  |
| Playground      | `npm -w @genome-spy/playground run dev`      | `/`                                                |
| Embed Examples  | `npm -w @genome-spy/embed-examples run dev`  | `/` to browse examples                             |
| WebGPU Renderer | `npm -w @genome-spy/webgpu-renderer run dev` | `/examples/basic.html` in a WebGPU-capable browser |

## Citing GenomeSpy

If you use GenomeSpy in your research, please cite the following paper.

Kari Lavikka, Jaana Oikkonen, Yilin Li, Taru Muranen, Giulia Micoli, Giovanni
Marchi, Alexandra Lahtinen, Kaisa Huhtinen, Rainer Lehtonen, Sakari Hietanen,
Johanna Hynninen, Anni Virtanen, Sampsa Hautaniemi (2024).
**[Deciphering cancer genomes with GenomeSpy: a grammar-based visualization toolkit](https://doi.org/10.1093/gigascience/giae040)**.
_GigaScience_, 13, giae040.

## Use in clinical settings

GenomeSpy is intended for research and general data-visualization purposes and
has not been validated or approved for clinical diagnostic use.

## Use of AI assistance

Since the beginning of 2026, most of the code in this repository has been
written with the assistance of AI tools, mostly OpenAI's Codex. The architecture
of the code and the overall design of the system are the result of careful human
decisions. All non-trivial code has been reviewed by a human developer.

## About

Kari Lavikka created GenomeSpy while studying for his MSc at the
[University of Helsinki](https://www.helsinki.fi/en). Development continued in
the
[Systems Biology of Drug Resistance in Cancer](https://www.helsinki.fi/en/researchgroups/systems-biology-of-drug-resistance-in-cancer)
group.

Development of GenomeSpy has been supported by funding from the European Union's
Horizon 2020 research and innovation programme under grant agreement No. 965193
([DECIDER](https://www.deciderproject.eu/)) and No. 847912
([RESCUER](https://www.rescuer.uio.no/)), as well as from the Biomedicum
Helsinki Foundation, the Sigrid Jusélius Foundation, the Cancer Foundation
Finland, and Orion Research Foundation.

## License

GenomeSpy is distributed under the [MIT License](./LICENSE).

Copyright (c) 2018-2026 Kari Lavikka and contributors.

GenomeSpy includes code copied or adapted from the following projects.

- Vega and Vega-Lite
  ([LICENSE](https://github.com/vega/vega-lite/blob/master/LICENSE))
- TWGL ([LICENSE](https://github.com/greggman/twgl.js/blob/master/LICENSE.md))

GenomeSpy relies on packages from the [GMOD project](https://github.com/GMOD) to
read genomic data formats including BAM, BigBed, BigWig, and VCF.
