# Variant explorer

Build a small browser app using the installed GenomeSpy Core package. The
starter includes Vite, strict TypeScript, a page with controls, and two
synthetic cohorts in `src/cohorts.ts`.

- In `src/spec.ts`, export a spec object checked with `satisfies RootSpec`. Use
  a point view named `variants` with circle marks. Plot genomic position on x
  and score on y. The positions are zero-based in GRCh38 (`hg38`).
- In `src/main.ts`, embed the spec in `#plot` with cohort A initially shown. Set
  `window.genomeSpy` to the resolved API so the grader can inspect the live
  plot.
- Use the `#cohort` dropdown to update a named dataset in the existing embed.
  When the user clicks a point, show its variant ID in `#selected-variant`.
  Preserve the starter controls and their option values.
- Run the TypeScript compiler and open the page in a browser. Check both the
  cohort switch and the variant click.

Use the supplied GenomeSpy docs and packages. Keep the two cohorts unchanged.
