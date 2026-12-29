import type { Table } from "./table.js";

/** Top-level names. "*" requests all fields. An empty set requests none. */
export type FieldDemand = ReadonlySet<string> | "*";

export interface ColumnProjection {
    /** Missing fields in this set need diagnostics. */
    required: ReadonlySet<string>;
    /** Includes required fields and optional fields to keep when present. */
    retained: ReadonlySet<string>;
}

/** Resolved against each file in header order before reading values. */
export interface HeaderProjection extends ColumnProjection {
    matches?: readonly RegExp[];
}

/** How downstream field requests map back to the primary input. */
export interface Projection {
    /** Guaranteed additions or replacements, even when inherited names are unknown. */
    addedFields?: readonly string[] | ReadonlySet<string>;

    /** Trace an unchanged field through an alias. Return undefined to stop dictionary hints. */
    inputField?: (field: string) => string | undefined;

    /** Map inherited fields back to inputs and include every read. Omit for full width. */
    inputFields?: (demand: FieldDemand) => FieldDemand;

    /** Keep optional fields whose presence matters, e.g. for collision checks. */
    preserveFields?: ReadonlySet<string>;

    /** Only declare these for expansions that honor the projection passed to run. */
    generatedFields?: ReadonlySet<string>;
}

/** Parameter values keyed by the names bound to this operator. */
export type Values = Readonly<Record<string, unknown>>;

/** A parameter published from the result table. */
export interface ValueOutput {
    /** Value available before the first result. */
    initial: unknown;
    /** Extract the next value from a successful result. */
    read: (table: Table) => unknown;
    /** Equal values retain the previous publication and revision. */
    equals: (previous: any, next: any) => boolean;
}

type Sides = Readonly<Record<string, Table>>;

/** Reserved ID blocks shared by branches of one identifier publication. */
export type SharedIds = { expired: boolean; blocks: ReadonlySet<number> };

/** A pure transform over immutable inputs. */
export interface Operator extends Projection {
    /** Diagnostic name, which may include context such as a dataset name. */
    name: string;

    /** Publish the new ID generation after assigning shared record IDs. */
    sharedIds?: () => SharedIds;

    /**
     * Share unchanged buffers. Keep all inherited fields unless a projection
     * narrows them. Always emit generated fields.
     */
    run: (
        input: Table,
        values: Values,
        sides: Sides,
        projection?: ColumnProjection
    ) => Table;

    /** Parameter names used by this operator, including readiness checks. */
    parameters?: readonly string[];

    /** Used only by ready. Changes recheck readiness and can reuse a still-ready result. */
    readinessParameters?: readonly string[];

    /** Return false to keep the result pending until the inputs are ready. */
    ready?: (values: Values, sides: Sides, primary: Table) => boolean;

    /** Publish a parameter alongside the table. */
    output?: ValueOutput;

    /** Full schema, even on empty tables. */
    closedFields?: readonly string[];

    /** Forward pending patterns unchanged or supply a mapping that discovers input names. */
    sourceProjection?:
        "preserve" | (Projection & { matches: readonly RegExp[] });

    /** Override for current collectors. Top-level rules must also suit future readers. */
    collectorProjection?: Projection;

    /** Nominate an input field for dictionary encoding. */
    dictionaryKey?: string;

    /** Inputs that need plain values on replay. These override dictionary nominations. */
    plainFields?: ReadonlySet<string>;
}
