/** @typedef {import("../../../spec/data.js").LazyDataParams} LazyParams */
/** @typedef {import("../../../view/view.js").default} View */
/** @template P @typedef {new (params: P, view: View) => import("../dataSource.js").default} SourceConstructor */
/** @template {LazyParams["type"]} T @typedef {SourceConstructor<Extract<LazyParams, {type:T}>>} BuiltInSource */

/** @type {{guard: (params: LazyParams) => boolean, Source: SourceConstructor<any>}[]} */
const customLazySources = [];

/** @type {Map<LazyParams["type"], SourceConstructor<any>>} */
const builtinSources = new Map();

/** @type {Map<LazyParams["type"], () => Promise<{default: SourceConstructor<any>}>>} */
const builtinSourceLoaders = new Map();

/**
 * @template {LazyParams["type"]} T
 * @param {T} type
 * @param {BuiltInSource<T>} Source
 */
export function registerBuiltInLazyDataSource(type, Source) {
    builtinSources.set(type, Source);
}

/**
 * @template {LazyParams["type"]} T
 * @param {T} type
 * @param {() => Promise<{default: BuiltInSource<T>}>} load
 */
export function registerBuiltInLazyDataSourceLoader(type, load) {
    builtinSourceLoaders.set(type, load);
}

/** @param {LazyParams} params */
export function prepareLazyDataSource(params) {
    const { type } = params;
    const load = builtinSourceLoaders.get(type);
    if (load && !builtinSources.has(type) && !customSource(params)) {
        return load().then(({ default: Source }) => {
            builtinSources.set(type, Source);
        });
    }
}

/** @param {LazyParams} params */
function customSource(params) {
    return customLazySources.find(({ guard }) => guard(params))?.Source;
}

/**
 * Registers a lazy data source for a custom type.
 *
 * Infer P from the guard alone. Existing guards may accept the built-in
 * grammar. The predicate must guarantee every required constructor option
 * even when strictFunctionTypes is off.
 *
 * @template {{type: string}} P
 * @template {SourceConstructor<NoInfer<P>>} [C = SourceConstructor<P>]
 * @param {(params: LazyParams | NoInfer<P>) => params is P & ConstructorParameters<C>[0]} guard
 * @param {C} Source
 * @returns {() => void}
 */
export function registerLazyDataSource(guard, Source) {
    const entry = { guard, Source };
    customLazySources.push(entry);
    return () => {
        const index = customLazySources.indexOf(entry);
        if (index >= 0) {
            customLazySources.splice(index, 1);
        }
    };
}

/**
 * @param {LazyParams} params
 * @param {View} view
 */
export function createLazyDataSource(params, view) {
    const Source = customSource(params) ?? builtinSources.get(params.type);
    if (!Source)
        throw new Error(
            "Cannot figure out the data source type: " + JSON.stringify(params)
        );
    return new Source(params, view);
}
