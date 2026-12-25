# Default to named public fields in GenomeSpy 1.x

Related to [#815](https://github.com/genome-spy/genome-spy/issues/815).
Base for the measurements and this plan is `193a4cf74` after #935, #936 and #938.

## Decision and evidence

Make the existing named policy the default for public records and eligible
worker replies. Authors can use underscore-prefixed fields for intermediate
results without sending every temporary column to the main thread. A public
field guarantee applies even when a view runs synchronously or a worker has
to send a wider table.

On the NA12878 ONT example with both `copyFields` lists, the prototype reduced
median load, pan and filter replay times from 506/250/207 ms to 473/234/179 ms.
The comparison used 12 balanced blocks in Chrome on Apple M5, identical local
BAM ranges and a 25 ms debounce. Without the lists, named took 597/332/250 ms.
Keep both lists. Broader propagation alone made no measurable difference.

The earlier offline audit found changed records in 3 of 246 sampled examples
under named versus 131 under encoded-only. Named changed no visible tooltip
keys in 477 comparable units. External API usage remains unknown. Reserve the
larger migration for 2.0.

## Public contract

- Start from the unit's transformed record. Keep every non-underscore root
  whole, including nested underscore keys. For an underscore root, keep the
  paths directly encoded or requested via `encoding.retain`. A direct root
  request keeps the whole value. Keep missing properties missing.
- Use effective encodings after inheritance and locus rewriting. Include
  `key`, `search`, explicit tooltip fields and normalized genomic coordinates.
  Expressions can read private fields without publishing them. Preserve the
  existing handling of internal picking IDs and stable selection keys.
- `retain: "*"` requests the complete public row after transforms. It cannot
  recover columns dropped upstream. Retention alone adds no tooltip rows.
  Preserve default underscore hiding, genomic formatting, explicit rows and
  swatches. A custom handler that reads `datum._batch` needs
  `"encoding": { "retain": { "field": "_batch" } }` unless directly encoded.
- Apply the same rule to clicks, picks, search results, selection snapshots,
  custom tooltip data, view reads and analysis inputs. Keep internal data
  for rendering, domains, expressions, identity and diagnostics independent
  of what a caller can read.

## Implementation and review

One implementation milestone, with the compatibility note and tests in the
same PR. Suggested commit title is
`feat(core): prune unrequested underscore fields from public records`.

1. Set the default in `packages/core/src/genomeSpy/viewContextFactory.js`,
   shared by browser and headless bootstraps. Preserve the internal
   `experimentalEncodedPublicFields: true` override in `genomeSpyBase.js`.
   Confirm omitted and false options agree. No new schema or embed option.
2. Keep `data/copyDatum.js` responsible for per-unit public fields. Keep
   the documented shallow copies for named mark hits and selection rows.
   Verify nested identity, selection origins, clicks and raster cells.
   When only one raw genomic coordinate is private, keep it internally
   for duplicate suppression and verify against the internal row. Test both
   orientations of a mixed pair on the main thread and in a worker. Avoid cloning
   entire datasets for a bounded read. Keep internal hover and expression
   data separate from returned snapshots.
3. Reuse `data/worker/placement.js` and `data/worker/fieldRequirements.js`.
   Combine all consumers of a worker output, including shared and hidden
   branches. Preserve whole-row fallbacks for unknown dependencies, record
   selections and wildcard requests. Project each unit's public record even
   when a sibling needs more. Keep the encoded-only collector path in
   `data/columnarViewBinding.js` gated. A finite list of encoded roots cannot
   represent “all ordinary roots”. No new source or graph optimization.
4. Review the integrations and examples for public reads of private fields.
   Check App sample labels, selection expansion, Playground, CLI, agent
   search and embed examples. Revisit `interval_points.json`,
   `displace2d-labels.json` and `pileup-projected-labels.json`. Add retention
   only for demonstrated dependencies. Keep examples independent of test flags.
5. Update the Dataflow guide, non-visual channels, view API and any stale
   generated API or architecture descriptions. Show a targeted migration
   and the wildcard escape hatch. Review the complete diff independently,
   address findings and trim redundant code and tests. Measure production
   SLOC before and after trimming. Remove obsolete unrestricted paths only
   where no valid caller remains. Keep conservative physical fallbacks.

## Acceptance checks

- Adapt `view/publicRecords.test.js` and `data/worker/tableWorker.test.js`
  to exercise the actual default alongside encoded-only. Replace duplicate
  explicit named cases. Check worker and synchronous results for siblings
  with different retention, expression-only inputs, private keys, restored
  selections, wildcard retention and missing-field diagnostics. Include a
  case where the worker actually omits an unused column. Confirm browser
  and headless entry points use the same default.
- Run focused Vitest cases, then the full suite, workspace TypeScript,
  lint, strict docs build and release checks. Verify visible tooltip rows
  and custom handler data separately. Preserve error messages listing
  available fields even if a reader skips loading their values.
- Replay the ONT comparison against the real production build and the base
  with the same requests, viewport and timing boundaries. Compare all three
  phases, worker buffers, first reply access, settled screenshots, domains,
  data counts, picks and explicit tooltip rows. Inspect expected differences
  in public keys. Investigate regressions before proposing merge.

## Release and follow-up

This deliberately revises the 1.x decision in #815. It breaks callers that
read unrequested underscore fields. The repository currently requires a major
bump for breaking API changes across the fixed release group. For a 1.x
release, document a narrow maintainer-approved exception and clearly label the
migration. Do not silently classify the change as compatible or trigger 2.0.
Update the unreleased `.changeset/retain-encoding-fields.md`, which currently
promises unchanged defaults. Preserve its separate tooltip fix. Check the
resulting bump and migration text before merge.

At PR preparation, reconcile #815 and track the 2.0 transition separately.
Defer encoded-only defaults, the tooltip wildcard, integration migrations,
removing the testing flag and reconsidering `copyFields` to that work.
Archive this plan in branch history and retire it before merge.

## Completion and measurements

Implemented in `4dd6dd528` after independent plan and implementation reviews.
The default now comes from the shared context factory. Encoded-only remains
an internal test override. No example needed a retention change. The review
caught mixed public/private genomic coordinate pairs, shallow interaction
copies and unresolved single selections. Regression tests cover them.
The final production change is +61/−51 non-comment Core JavaScript lines.

All 6,413 tests passed, along with workspace TypeScript, lint, dependency
checks, strict documentation build and release checks. The existing Core
minor changeset explicitly flags the 1.x break and explains migration.
Accepting the PR means accepting that narrow exception to the usual major
version rule. No repository-wide versioning rules changed.

### Production benchmark

Compared `193a4cf74` and `4dd6dd528` with both ONT copy lists, using the
same captured BAM ranges and index (20 requests, 64,197,227 bytes per trial).
Headed Chrome for Testing 151.0.7922.34, Apple M5, Metal WebGL2, 1280 × 850
at DPR 1. Set debounce to 25 ms and import Core before timing. Use a fresh
document for each load, then pan 25 kb and change minMapq from 0 to 30.
Measure to the first CPU draw with the new backbone revision. Exclude WAN
latency and GPU presentation. After eight warmups, alternate the order of
the two builds over 12 pairs.

| Phase | Base median ms | Named median ms | Median paired reduction | Approx. 95% interval |
| --- | ---: | ---: | ---: | ---: |
| Load | 555.65 | 511.45 | 7.45% | 1.58–8.59% |
| Pan | 269.05 | 253.40 | 6.77% | 1.02–10.57% |
| Filter replay | 218.20 | 193.00 | 9.96% | 6.39–15.93% |

Intervals resample paired percentage changes 5,000 times. Initial transfer
buffers fell from 14.56 to 12.40 MB and first access to the reply from 20.95
to 11.50 ms. Buffer counts exclude strings. Counts and x domains matched in
every timed run. In separate checks the new default and encoded preview
matched the baseline for six settled screenshots, sampled pick values,
explicit tooltip rows and coordinates, and four track domains. The set of
public fields intentionally differs.

### Follow-up

[Issue #940](https://github.com/genome-spy/genome-spy/issues/940) tracks
the deferred 2.0 migration and the separate five-policy benchmark. Keep
[#815](https://github.com/genome-spy/genome-spy/issues/815) as the tracker
and link this archived plan there when opening the PR. No additional
optimizer work or example edits belong in this change.
