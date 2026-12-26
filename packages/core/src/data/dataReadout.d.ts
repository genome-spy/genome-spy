import type { Scalar, Type } from "../spec/channel.js";
import type { Accessor } from "../types/encoder.js";
import type { DomainArray } from "../utils/domainArray.js";
import type { ViewportConstraint } from "./viewportDomain.js";

export type Datum = Record<string, any>;

export type FacetId = Scalar[] | undefined;

/** A facet's logical rows. Identity is stable within one publication. */
export type FacetRows = Iterable<Datum> & {
    readonly length: number;
    readonly blocks?: readonly import("./columnar/table.js").Block[];
};

/** Reads a view's published data without access to execution nodes. @internal */
export interface DataReadout {
    /** Whether a complete snapshot is available for display, including async progress. */
    readonly completed: boolean;
    /** Identifies the published data. A revision of -1 invalidates the previous publication. */
    readonly dataRevision: number;
    /** Whether the displayed publication is current for all required inputs. */
    isPublicationReady(): boolean;
    observe(listener: () => void): () => void;
    /** Includes failure and finality changes that reuse the displayed rows. */
    observeOutcome(listener: () => void): () => void;

    getItemCount(): number;
    getFacetIds(): Iterable<FacetId>;
    getData(): Iterable<Datum>;
    visitData(visitor: (datum: Datum) => void): void;
    sampleNumericField(accessor: Accessor<number>, size: number): Float32Array;
    findDatumByUniqueId(uniqueId: number): Datum | undefined;
    findDatumByKey(
        keyFields: string[],
        keyTuple: readonly Scalar[]
    ): Datum | undefined;

    getDomain(type: Type, accessor: Accessor): DomainArray;
    /** Memoizes a mark-provided domain for the current publication. */
    getCachedDomain(key: string, read: () => DomainArray): DomainArray;
    getViewportDomain(
        type: Type,
        accessor: Accessor,
        constraints: ViewportConstraint[]
    ): DomainArray;
    subscribeDomainChanges(listener: () => void): () => void;

    getFacetRows(
        facetId: readonly unknown[] | undefined
    ): FacetRows | undefined;
    getFacetBatches(): Iterable<[FacetId, FacetRows]>;

    /** Match bound values in facet order and materialize records for visits. Return undefined from match to skip a row. */
    visitMatchingFacetRows<T>(
        facetId: readonly unknown[] | undefined,
        accessor: Accessor,
        accessor2: Accessor | undefined,
        match: (value: Scalar, value2: Scalar | undefined) => T | undefined,
        visit: (datum: Datum, match: T) => void
    ): void;
}
