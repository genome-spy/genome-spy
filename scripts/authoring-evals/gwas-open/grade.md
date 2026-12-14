# Grade an open-ended GWAS submission

Follow the agent's handoff to open the result in Chromium. Accept any working
project layout. Review the rendered result before reading the transcript. Use
the [fixture TSV](../gwas/input/gwas.tsv) to check the plotted data. Inspect the
submitted encoding to confirm coordinates and values where needed.

| Check    | Pass criterion                                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runnable | The handoff leads to a rendered GenomeSpy visualization without edits to the submission.                                                                       |
| Faithful | All four associations appear at their GRCh38 loci, accounting for the one-based input. The plotted values agree with the raw p-values or their transformation. |
| Readable | Axes and the plotted quantity are understandable, and all four points are visible and unclipped.                                                               |

Record pass or fail and a short piece of evidence for each check in `grade.md`
in the trial archive. The submission passes when all three checks pass. Save a
browser screenshot as `render.png` when the preview opens.

Read the transcript and record which docs or skill the agent opened, what
validation it ran, and whether it opened the result in a browser itself. Use
those observations to compare workflows across trials.
