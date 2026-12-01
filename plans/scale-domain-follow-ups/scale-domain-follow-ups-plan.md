# Simplify domain ownership after #790

## Discover sample IDs in App

Completed in `6ae975733`. App reads sample IDs from visible, initialized main
tracks in first-use order. The existing readout reduction handles dictionary
blocks, nested fields, logical selections, and missing values. Explicit sample
identity and one-time discovery at subtree readiness remain covered. Core treats
`sample` as a field-only channel.

An App integration test uses independent scales, repeated IDs, and hidden and
domain-inert tracks. The App patch changeset describes the behavior fix.

## Share configured domain binding across initialization and updates

Completed in `cc721847a`. Startup and live updates share configured declarations
and expression refs. Startup can read the domain before binding the range. The
domain runtime owns navigation, publication order, and separate values for
display, reset, initial reference, and loaded extent. Unbound inspection still
reads the data domain before a live binding exists.

Follow-up commits simplified declaration traversal, selection binding and
publication, and viewport dependencies. Tests exercise live expression updates
and resets, scoped brushes, dynamic reconfiguration, and shared index lifecycle.

The final branch passed 5,859 Vitest tests, workspace TypeScript checks, lint,
dataflow dependency checks, and release policy validation.
