# Paste genome-browser coordinates into locus domains

Hand-authored specs should accept a copied range such as
`"domain": "chr10:86,792,828-90,706,695"`. Both
[IGV.js](https://igv.org/doc/igvjs/Browser-Creation/) and
[JBrowse](https://jbrowse.org/jb2/docs/config_guides/default_session/) accept
location strings at startup. GenomeSpy specifies exact extents, so a single
position covers one base. Use the existing coordinate grammar, including whole
contigs and explicit cross-contig ranges. Exclude feature search, padding and
multiple disjoint windows.

## Implementation and verification

One feature commit, `feat(core): accept genome-browser coordinates in literal locus domains`,
covers the following work.

- Extend `Scale.domain` in `packages/core/src/spec/scale.d.ts`. Check the
  effective locus type at runtime because it can be inferred. Recommend
  zero-based inclusive object endpoints for generated specs. A whole-domain
  expression must return an array. Keep categorical string elements valid.
  Limit the shorthand to scale declarations, excluding selection initials,
  zoom extents and navigation APIs.
- Share the parser from `src/coordinates.js` through a genome module. This
  intentionally makes parsing part of the default and minimal grammar, revising
  [#612](https://github.com/genome-spy/genome-spy/issues/612). Keep the public
  utility entry and search independent. Check the extracted parser path in the datum search bundle guard.
- In `src/scales/domainPlanner.js`, bind literals after assembly preflight
  using the resolution's genome. Validate empty input, names, order and bounds.
  Linearize the parser's zero-based half-open endpoints directly, avoiding
  inclusive expansion. Rebuild mutable union results per read. Keep domain
  state, resets and rendering with their existing owners. Recognize fixed
  strings for view-level visibility in `src/view/view.js`.
- Document both forms side by side in `docs/grammar/scale.md`. Migrate
  31 equivalent domains in 27 files under `examples/` by adding one to both explicit
  positions. Preserve whole-chromosome spans with omitted endpoints where
  the string grammar cannot express them without assembly-specific lengths.
  Verify converted endpoints, including remote-data examples, offline.
- Exercise inferred view-level types, single bases, assembly-specific bounds, shared domains and reset,
  visibility, invalid strings and expression results through focused tests.
  Build both schemas, check examples, types, lint and minimal bundles, and
  verify the Core minor changeset. Review the committed diff independently
  and address findings in a follow-up commit.
