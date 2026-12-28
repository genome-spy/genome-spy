# Lazy data sources

If a file loads in full, add a
[format reader](../../formats/registerBuiltInFormats.js) and reuse
[UrlSource](../urlSource.js). Add a lazy source when the visible domain
determines which records to load.

## Adding an interval source

Start with [TwoBit](twoBitSource.js) for a single indexed file or
[BigBed](bigBedSource.js) for a worker-capable reader. An interval is a
coordinate range. A window is the region loaded for a viewport and can span
several chromosome intervals.

1. Add the options and a literal `type` to `LazyDataParams` in
   [data.d.ts](../../../spec/data.d.ts). Choose a registration method below.
2. Extend [IntervalUrlSource](intervalUrlSource.js). Set the channel and window
   defaults, activate reactive options with `activateUrlParams`, then call
   `setupUrlLoading`. Put options that change the open file in `descriptorKeys`
   and include them in the handle cache key. Use `windowKeys` for options that
   only change the query.
3. Implement `loadWindow(interval, handles, signal, progress)`. Return
   `{ interval, data }` with the interval actually covered. For one file, `data`
   can be an array of row chunks. The base method `requestWindow` handles
   cancellation, checks coverage and calls `publishWindow` for the accepted
   result.
4. Override `publishWindow` for additional metadata or multiple files. With no
   descriptors, Core publishes an empty result with viewport coverage and skips
   both `loadWindow` and `publishWindow`. If the source supports
   `metadataParam`, add its initial values in
   [sourceMetadata.js](../sourceMetadata.js) and publish metadata with the data.

If you subclassed `IntervalUrlSource` in 1.4, change `requestInterval` calls to
`requestWindow` and rename `publishInterval` overrides to `publishWindow`. The
base class only calls the new hook.

## Registering a built-in source

Import the registration module in
[registerBuiltInLazySources.js](registerBuiltInLazySources.js).

- [BigBed](bigBedSource.js) registers its class directly with
  `registerBuiltInLazyDataSource("bigbed", BigBedSource)`.
- [Hi-C](hicSource.js) defers loading its adapter with
  `registerBuiltInLazyDataSourceLoader("hic", () => import("./hicTileSource.js"))`.
  Keep the class in a separate module and export it as the default.

[ViewFactory](../../../view/viewFactory.js) awaits the loader before
construction. The [registry](lazyDataSourceRegistry.js) caches the constructor.
A matching custom source registered with `registerLazyDataSource(guard, Source)`
takes priority and skips the loader.

## Running the read in a worker

Keep viewport planning on the source. Put file opening and parsing in a
[window reader](windowReader.js) shared by both execution modes. See
[BigBed's reader](bigBedWindow.js) for an example.

- Assign the reader to `this.windowReader` and call
  `this.setupUrlLoading(windowReaderHandles(this))`. Placement can replace the
  reader before files open. Keep live file objects inside the reader and pass
  handle IDs and cloneable query options to `read`.
- Add the type to `ReaderType` and the dynamic import to
  [loadReader](../../worker/readerRunner.js). Use `publishData` for one block.
  It accepts local columns or a reference to data retained in the worker. For
  separate file batches, follow [Tabix](tabixSource.js). After the freshness
  check, reset the source and pass the result to
  `this.complete(this.stageResult(result, { loadedDomain, metadata }))`.
  Local reads supply ordered `files`. A worker can return one resident ticket
  for all of them. Only single-block results can override the file label.
- Test a real spec with and without `execution: "worker"`. Check the published
  values after changing the domain, including an empty replacement. Use the
  [worker fixture](../../columnar/tests/sourceFixtures.js) for structured
  cloning and [Tabix integration tests](tabixSource.integration.test.js) for
  examples of preserving file boundaries and projected fields.
