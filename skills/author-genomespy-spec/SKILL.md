---
name: author-genomespy-spec
description: >
  Create, adapt, embed, or troubleshoot GenomeSpy JSON specifications for
  charts, genomic tracks, composed views, and sample collections.
---

# Author a GenomeSpy specification

GenomeSpy is a browser-based toolkit for interactive genomic visualization.
GenomeSpy Core uses declarative JSON specifications to turn data into charts,
genome tracks, and linked views. GenomeSpy App builds on Core to support
interactive analysis of sample collections and cohorts.

1. **Identify the deliverable and runtime.** Check the installed package or CDN
   version. For a new project, choose and pin a version. Use
   [GenomeSpy Core](https://genomespy.app/docs/getting-started/index.md) for
   standalone charts, tracks, and JavaScript embeds. Use the
   [GenomeSpy App documentation](https://genomespy.app/docs/sample-collections/visualizing/index.md)
   for sample collections that need App analysis features.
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
4. **Validate the spec and data.** For Core projects with a compatible
   `@genome-spy/cli`, run `npm exec -- genomespy check spec.json --json` from
   the project directory. The schema check covers the entry JSON. Core checks
   imported views during initialization. Follow the file and JSON Pointer in the
   diagnostic when available. Fix the issue and rerun, optionally adding
   `--view NAME` to inspect transformed rows in a named unit view. See the
   [CLI authoring workflow](https://genomespy.app/docs/using-genomespy-with-coding-agents/index.md#check-a-core-spec-from-the-terminal).
   For an App spec, run
   `npm exec -- genomespy check spec.json --target app --json`. It validates
   against the installed App schema and skips runtime checks.
   [App CLI workflow](https://genomespy.app/docs/using-genomespy-with-coding-agents/index.md#check-an-app-spec-from-the-terminal)
   For projects without the CLI, use
   [terminal schema validation](https://genomespy.app/docs/grammar/index.md#schema-only-validation).
   Use [Core headless testing](https://genomespy.app/docs/api/headless/index.md)
   for custom assertions about rows and scale state. Compare at least one
   plotted value with the input. For genomic data, verify a known encoded locus
   at base-level precision.
5. **Preview in the target environment.** For a standalone visualization, use an
   existing preview or run `npm exec -- genomespy dev spec.json` with the
   installed CLI and open the printed URL. Add `--target app` for App and check
   the sample tracks, metadata, and a relevant cohort interaction. If `npm exec`
   tries to contact the registry, invoke the local executable directly
   (`./node_modules/.bin/genomespy dev spec.json` on Unix). Run from the common
   project directory to keep sibling imports working. Grant specific additional
   paths with `--allow PATH` for data selected at runtime. A small HTML embed is
   another option. For an embedded visualization, try the host app's usual route
   and representative data. Use the browser or preview tools already available.
   Check expected marks, axes, and clipping, and exercise the interaction you
   changed. When the app or browser is unavailable, run the applicable spec,
   type, or integration checks and report what remains unverified. In the dev
   preview's browser tab, use `window.__genomeSpy.api` to inspect the live plot.
   Read it again after a reload.
   [Live runtime diagnostics](references/runtime-diagnostics.md#inspect-a-live-dev-preview)
   ·
   [Preview workflow](https://genomespy.app/docs/using-genomespy-with-coding-agents/index.md#preview-and-hand-off-a-visualization)
6. **Give the user a way to open the result.** Share the preview URL when
   available. For a local preview, include the exact launch command and working
   directory so the user can reopen it after the session ends. For an embed,
   include the app route and any data or UI state needed to see the plot. For a
   spec-only request, keep the requested deliverable and give concrete
   instructions for viewing it.

For loading failures, empty plots, or unexpected values, use
[Runtime diagnostics](references/runtime-diagnostics.md).
