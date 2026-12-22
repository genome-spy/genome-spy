/** Numeric storage accepted as series inputs. */
export type TypedArray =
    | Float32Array
    | Float64Array
    | Int32Array
    | Uint32Array
    | Int16Array
    | Uint16Array
    | Int8Array
    | Uint8Array;

declare const marker: unique symbol;
declare const layout: unique symbol;
declare const packet: unique symbol;

/** A host-only placeholder for a column supplied at preparation time. */
export type Series = { readonly [marker]: true };
export function series(): Series;

/** Opaque, cloneable requirements for a complete set of numeric series. */
export type SeriesLayout<K extends string = string> = { readonly [layout]: K };

/** Pass to createMark or series.replace. Only newly allocated storage is transferred. */
export type PreparedSeries<K extends string = string> = {
    readonly [packet]: K;
    readonly count: number;
    readonly transferables: ArrayBuffer[];
};

/** Pack all channels. Share the same typed array object to share storage.
 * Omit count to infer the row count, or supply a live prefix length. */
export function prepareSeries<K extends string>(
    layout: SeriesLayout<K>,
    inputs: Record<NoInfer<K>, TypedArray>,
    count?: number
): PreparedSeries<K>;
