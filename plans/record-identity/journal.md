# Record selection journal

The baseline is master at 74f6d4ae4. Earlier headless probes reproduced B
turning into C. A shared explicit identifier can outlive a filter. A worker
holding the previous input can display B while a local sibling displays C with
the same numeric ID. Waiting until the worker replies leaves a window for
incorrect new selections. Rebuilding the key index for every publication would
add work proportional to the table and create feedback with expressions.

## Prototype and checks

In `073f57535`, only explicit identifiers publish shared generations. A
generation owns a set of reserved block numbers, one per 10,000 IDs. Automatic
IDs belong to a unit publication. A worker retires an expired shared publication
while loading the replacement. This can temporarily hide the layer.
Parameter-only updates with valid shared IDs retain their previous display. No
wire protocol changes were needed. The App ignores the automatic selection
wrapper, leaving saved keys available if the user later restores history.

The red baseline covered reused automatic IDs, worker overlap and App history.
The final suite uses the existing hidden worker reader regression to check that
the selected row stays available during processing and leaves the selection when
the new result arrives. Guarding access to a cleared datum matters here.
Additional coverage includes an aggregate dropping upstream IDs and mixed
Shift-click membership. All 5,631 tests in Core and App src passed, plus type
checks, focused lint, formatting and release checks. Worker tests use the real
processor with simulated messaging. No browser timing or visual checks were run.

A selection-dependent formula upstream of automatic ID assignment can cause its
own selection to clear. Place an explicit identifier before the dependent
transform when it preserves identity. Selection snapshots are not live views of
changed attributes. The comparison covers record membership only.

## Cost

The first prototype scanned every selected row on unrelated changes, costing
about 1 ms for 100,000 selected records. The final implementation groups
generations alongside the existing field policy metadata and scans membership
only when a tracked generation expires.

Five paired fresh Node headless runs compared master at 74f6d4ae4 with the final
implementation. The first layer supplied 100,000 numeric keys and the second
filtered two rows. Time the first setValue with all keys through parameter
propagation, verify 100,000 selected records, then alternate the other layer's
threshold for two batches of 32 synchronous flushes. Median initial selection
was 51.2 ms on master and 53.3 ms on the branch. Median per-update times in the
second batch were around 0.006 and 0.007 ms respectively. The tiny update
timings indicate scale only. No timing claims for browser rendering.

The repository counter reports 109 added and 17 removed non-comment runtime
JavaScript lines across Core and App. Tests and declarations are excluded.
