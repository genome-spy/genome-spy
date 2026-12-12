---
name: author-genomespy-spec
description: >
  Create, adapt, embed, or troubleshoot GenomeSpy JSON specifications for
  charts, genomic tracks, composed views, and sample collections.
---

# Author a GenomeSpy specification

1. **Identify the deliverable and runtime.** Check the installed package or CDN
   version. For a new project, choose and pin a version. Use
   [GenomeSpy Core](https://genomespy.app/docs/getting-started/index.md) for
   standalone charts, tracks, and JavaScript embeds. Use the
   [GenomeSpy App documentation](https://genomespy.app/docs/sample-collections/visualizing/index.md)
   for sample collections that need App analysis features. A temporary local
   embed can verify a JSON-only deliverable.
2. **Read the closest official example's JSON.** Browse
   [examples by task](https://genomespy.app/docs/using-genomespy-with-coding-agents/index.md#find-a-starting-example)
   or search titles and descriptions in the
   [Playground example catalog](https://genomespy.app/playground/example-catalog.json).
   Identify the example's data URLs, field mappings, transforms, assembly, and
   scale domains before adapting them. Verify unfamiliar properties against the
   [Core schema](https://genomespy.app/docs/grammar/index.md#schema-assisted-editing)
   or
   [App schema](https://genomespy.app/docs/sample-collections/visualizing/index.md#schema-assisted-editing)
   for the target version. Vega-Lite syntax is only partially compatible.
3. **Check the input.** Inspect the columns and a bounded sample. Establish the
   assembly, contig names, and coordinate convention from the data or its
   metadata. For example, check whether a GWAS table supplies p-values or
   already transformed scores. Ask when a consequential detail is unknown. See
   [Genomic coordinates](https://genomespy.app/docs/grammar/genomic-coordinates/index.md#coordinate-counting)
   and [Data input](https://genomespy.app/docs/grammar/data/index.md).
4. **Validate and render.** For Core projects with a compatible
   `@genome-spy/cli`, run `npm exec -- genomespy check spec.json --json` from
   the project directory. The schema check covers the entry JSON. Core checks
   imported views during initialization. Follow the file and JSON Pointer in the
   diagnostic when available. Fix the issue and rerun, optionally adding
   `--view NAME` to inspect transformed rows in a named unit view. See the
   [CLI authoring workflow](https://genomespy.app/docs/using-genomespy-with-coding-agents/index.md#check-a-core-spec-from-the-terminal).
   For App specs or projects without the CLI, use
   [terminal schema validation](https://genomespy.app/docs/grammar/index.md#validate-from-the-terminal).
   Use [Core headless testing](https://genomespy.app/docs/api/headless/index.md)
   for custom assertions about rows and scale state. Render with the
   [JavaScript embed API](https://genomespy.app/docs/api/embedding/index.md) and
   compare at least one plotted observation with the input. For genomic data,
   check a known locus at base-level precision. With browser access, exercise
   the requested interaction. Report which checks you performed.

For loading failures, empty plots, or unexpected values, use
[Runtime diagnostics](references/runtime-diagnostics.md).
