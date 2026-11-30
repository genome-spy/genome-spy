# Core dataflow

- Read
  [Views, Layout, Dataflow, and Lifecycle](../../docs/architecture/views-and-dataflow.md#dataflow-graph)
  for ownership and the [operator guide](columnar/README.md) for implementation
  and tests.
- Keep graph operators in `columnar/`. Supply their data, parameters, and host
  capabilities through explicit inputs. Keep view state, resource lifetimes,
  scheduling, and I/O in Core's bindings and loaders.
- Share published column buffers as read-only data. Preserve logical selections,
  facet membership, and physical file provenance unless the transform
  intentionally changes them.
- Use the existing block and field helpers for direct column access. Views and
  renderers consume publications through readouts and shared block readers.
- Test operator behavior on blocks in isolation. Exercise the Core binding when
  behavior depends on authored diagnostics, scoped parameters, side inputs, or
  source lifecycle.
