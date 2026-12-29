# Invalidate record selections when IDs are reused

[Issue #924](https://github.com/genome-spy/genome-spy/issues/924) shows that a
selected row can silently become another mark after filtering. Preserve the
existing publication-scoped contract in embedApi.d.ts. Avoid key rematching, new
row columns and changes to renderers or categorical membership.

## Outcome

Both milestones shipped together on the prototype branch in `073f57535`. The
[journal](journal.md) covers verification, costs and limitations. The
implementation follows the existing publication-scoped API and does not attempt
automatic rematching. The App still supports explicit key restoration.

## Core identity and publication

The explicit identifier operator owns an ID generation shared across branches.
Carry it along primary publications, including captured worker inputs. Check
actual reserved blocks because transforms such as Aggregate can drop upstream
IDs. Unit-local IDs use the current readout publication. Retire shared worker
results that can no longer be displayed safely. Preserve ordinary worker
progress. Verify generated IDs, explicit identity through filtering and
expansion, empty replacement, shared selection and worker overlap in headless
Core.

## Selection and history

Track validity only for selected records. Prune affected members during
settlement before readout notifications. Preserve field policies on survivors
and notify selection subscribers. Distinguish invalidation from user edits in
App provenance. Test undo history and public snapshots. Clarify the existing
contract and include patch notes.

## Verification and risks

Check a shared upstream identifier as in the mouse brain cell atlas, selection
predicates and programmatic selection across worker and local views. Check
worker reply ordering and idle allocations. Selection-dependent transforms that
regenerate their own IDs can clear their selection. An explicit identifier
before them can preserve identity. Reject added complexity for hypothetical
persistence cases. Review size and static checks before submitting a prototype
PR.
