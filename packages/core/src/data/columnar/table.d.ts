/** Facets in publication order. Treat all published buffers as immutable. */
export type Table = readonly Facet[];

export type Facet = Readonly<{
    /** Null for unfaceted data. A keyed facet can span several files. */
    key: readonly unknown[] | null;
    /** Visit blocks in order and respect each block's selection. */
    blocks: readonly Block[];
    metadata?: Readonly<Record<string, unknown>>;
}>;

export type Block = Readonly<{
    /** Physical row count. Use rowCount(block) for the number of visits. */
    length: number;
    /** Top-level fields keyed by literal name. */
    columns: Columns;
    /** Field names before projection, for missing-field diagnostics. */
    unprojectedFields?: readonly string[];
    /**
     * Logical position to physical row. May skip, reorder or repeat rows.
     * Without a selection, visit every physical row once in order.
     */
    selection?: Uint32Array;
    /** Source file identity for schema discovery and diagnostics. May be absent on combined results. */
    file?: unknown;
    /** Flatten a list-valued root before reading record rows. */
    root?: List;
}>;

export type Columns = Readonly<Record<string, Column>>;

/** Bind a field reader once per block and pass it physical indices. */
export type Column =
    FlatColumn | DictionaryColumn | LazyStringColumn | Indexed | Struct | List;

/** May have holes. Use getDenseFlatColumn to check coverage of every physical row. */
export type FlatColumn = (ArrayColumn | TypedColumn) & {
    readonly kind?: never;
};

/** Includes iterable Arrow values. Storage must be an object usable as a WeakMap key. */
export type ArrayColumn = object & ArrayLike<unknown> & Iterable<unknown>;
export type TypedColumn = ArrayBufferView & {
    readonly length: number;
    [row: number]: unknown;
    set(values: ArrayLike<unknown>): void;
    copyWithin(target: number, start: number, end: number): void;
    every(test: (value: unknown, index: number) => boolean): boolean;
};

/**
 * Omit when all entries are present. A hole means absent. Explicit null and
 * undefined retain their values. A true entry selects the child value.
 */
export type Presence = ReadonlyArray<true | null | undefined>;

export type Struct = Readonly<{
    kind: "struct";
    length: number;
    /** Child fields share the parent's physical row indices. */
    fields: Columns;
    presence?: Presence;
}>;

export type List = Readonly<{
    kind: "list";
    length: number;
    /** Consecutive offsets bound a half-open range in indices, or directly in values. */
    offsets: Uint32Array;
    values: Column;
    /** Maps each entry in the range to a row in the shared child column. */
    indices?: Uint32Array;
    /** Maps a list row to its parent row in offsets. Presence uses the list row. */
    selection?: Uint32Array;
    presence?: Presence;
}>;

/** Row i reads physical row rows[i] of sources[slots[i]]. */
export type Indexed = Readonly<{
    kind: "indexed";
    length: number;
    sources: readonly Column[];
    slots: Uint32Array;
    rows: Uint32Array;
}>;

export type DictionaryCodes =
    | Int8Array
    | Uint8Array
    | Int16Array
    | Uint16Array
    | Int32Array
    | Uint32Array;
/** An explicit undefined is a present cell. A cleared validity bit means null. */
export type DictionaryValue = string | number | boolean | null | undefined;
export type Dictionary = readonly DictionaryValue[];

export type DictionaryColumn = Readonly<{
    kind: "dictionary";
    length: number;
    /** Codes index this dictionary and may differ between blocks. */
    codes: DictionaryCodes;
    dictionary: Dictionary;
    /** Least-significant bit first. A cleared bit means null. Omit for all valid codes. */
    validity?: Uint8Array;
}>;

export type StringValues = readonly (string | null | undefined)[];
export type StringDecoder = {
    read: (row: number) => string | null;
    decodeAll: () => StringValues;
};

/** Readers share this cache. Replace the decoder only after a successful decode. */
export type StringBacking = {
    readonly length: number;
    data: StringDecoder | StringValues;
};

export type LazyStringColumn = Readonly<{
    kind: "lazyString";
    length: number;
    backing: StringBacking;
    /** Maps to backing rows. A negative index yields null. */
    selection?: ArrayLike<number>;
}>;
