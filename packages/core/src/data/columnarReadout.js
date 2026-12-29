import { BLOCK_SIZE } from "./columnar/kernels/identifierAllocator.js";
import { InternMap } from "internmap";
import facetKey from "./columnar/facetKey.js";
import createDomain from "../utils/domainArray.js";
import { annotateSpecError } from "../utils/specError.js";
import {
    fieldDomain,
    findFieldDomain,
    preparedDomains,
    scanFieldDomain,
} from "./fieldDomain.js";
import { bindColumnarAccessor, bindRecord } from "./columnar/accessors.js";
import { materializeRows, physicalIndex, rowCount } from "./columnar/block.js";
import { bindField, fieldPath } from "./columnar/fields.js";
import ReservoirSlots from "./columnar/kernels/reservoirSlots.js";
import KeyIndex from "./keyIndex.js";
import { findPickingRow } from "./pickingIndex.js";
import {
    matchesViewportValues,
    normalizeViewportConstraint,
} from "./viewportDomain.js";

/** @typedef {import("./dataReadout.js").DataReadout} DataReadout */
/** @typedef {import("./columnar/graph.js").CollectorState} CollectorState */
/** @typedef {import("./dataReadout.js").Datum} Datum */
/** @typedef {import("./dataReadout.js").FacetId} FacetId */
/** @typedef {import("./dataReadout.js").FacetRows} FacetRows */
/** @typedef {FacetRows & { blocks: readonly import("./columnar/table.js").Block[] }} FacetBatch */

/** @implements {DataReadout} */
export default class ColumnarReadout {
    /** @type {CollectorState} */
    #state = { status: "pending" };

    /** @type {Set<() => void>} */
    #observers = new Set();

    /** @type {Set<() => void>} */
    #outcomeObservers = new Set();

    /** @type {Set<() => void>} */
    #domainObservers = new Set();

    /** @type {Map<string, import("../utils/domainArray.js").DomainArray> | undefined} */
    #customDomains;

    /** @type {{id: number, row: Datum} | undefined} */
    #lastPick;

    /** @type {InternMap<FacetId, FacetBatch> | undefined} */
    #facetBatches;

    /** @type {KeyIndex<number>} */
    #keyIndex = new KeyIndex();

    /**
     * @param {(error: unknown) => boolean} [reportProcessingError]
     * @param {(field: string) => import("./columnar/fields.js").FieldPath} [locateKeyField]
     */
    constructor(reportProcessingError, locateKeyField = fieldPath) {
        this.reportProcessingError = reportProcessingError;
        this.locateKeyField = locateKeyField;
    }

    /** @type {((snapshot: import("./columnar/collector.js").Snapshot) => void) | undefined} */
    validateSnapshot;

    /** The installed snapshot is displayable while its replacement runs. */
    provisional = false;

    /** Includes local consumers of a worker export. */
    hasDeferredInput = false;

    get completed() {
        return this.#state.status === "ready";
    }

    get failure() {
        return this.#state.status === "failed" ? this.#state : undefined;
    }

    get dataRevision() {
        return this.#state.status === "ready"
            ? this.#state.snapshot.revision
            : -1;
    }

    get snapshot() {
        if (this.#state.status !== "ready") {
            throw new Error("View data is not ready.");
        }
        return this.#state.snapshot;
    }

    /** @type {{expired: boolean} | undefined} */
    #localIds;

    /** @param {number} id */
    recordGeneration(id) {
        const shared = this.#state.status === "ready" && this.#state.sharedIds;
        if (shared && shared.blocks.has(Math.floor(id / BLOCK_SIZE)))
            return shared;
        return (this.#localIds ??= { expired: false });
    }

    /** @param {CollectorState} state */
    install(state) {
        if (state.status === "ready" && this.#localIds) {
            this.#localIds.expired = true;
            this.#localIds = undefined;
        }
        this.#state = state;
        this.#lastPick = undefined;
        this.#facetBatches = undefined;
        this.#customDomains?.clear();
        this.#keyIndex.invalidate();
    }

    notify() {
        for (const listener of this.#domainObservers) listener();
        if (this.completed) {
            for (const listener of this.#observers) listener();
        }
        this.notifyOutcome();
    }

    notifyOutcome() {
        for (const listener of this.#outcomeObservers) listener();
    }

    dispose() {
        this.install({ status: "pending" });
        // The binding already detached this owner. Wake any subtree wait
        // so it can recheck the surviving consumers before we drop listeners.
        this.notifyOutcome();
        this.#observers.clear();
        this.#outcomeObservers.clear();
        this.#domainObservers.clear();
    }

    isPublicationReady() {
        return this.completed && !this.provisional;
    }

    /** @type {DataReadout["observe"]} */
    observe(listener) {
        this.#observers.add(listener);
        return () => this.#observers.delete(listener);
    }

    /** @param {() => void} listener */
    observeOutcome(listener) {
        this.#outcomeObservers.add(listener);
        return () => this.#outcomeObservers.delete(listener);
    }

    /** @type {DataReadout["subscribeDomainChanges"]} */
    subscribeDomainChanges(listener) {
        this.#domainObservers.add(listener);
        return () => this.#domainObservers.delete(listener);
    }

    getItemCount() {
        return this.completed ? this.snapshot.rowCount : 0;
    }

    *getFacetIds() {
        if (!this.completed) return;
        for (const { key } of this.snapshot.facets) {
            yield key === null
                ? undefined
                : /** @type {import("../spec/channel.js").Scalar[]} */ (
                      key.slice()
                  );
        }
    }

    /** @type {DataReadout["getFacetRows"]} */
    getFacetRows(facetId) {
        return this.#getFacetBatches().get(/** @type {FacetId} */ (facetId));
    }

    getFacetBatches() {
        return this.#getFacetBatches().entries();
    }

    #getFacetBatches() {
        if (!this.#facetBatches) {
            /** @type {InternMap<FacetId, FacetBatch>} */
            const facets = new InternMap([], facetKey);
            if (this.completed) {
                for (const { key, blocks } of this.snapshot.facets) {
                    const rows = {
                        blocks,
                        length: blocks.reduce(
                            (total, block) => total + rowCount(block),
                            0
                        ),
                        [Symbol.iterator]: () => materializeRows(blocks),
                    };
                    facets.set(/** @type {FacetId} */ (key?.slice()), rows);
                }
            }
            this.#facetBatches = facets;
        }
        return this.#facetBatches;
    }

    /** @type {DataReadout["visitMatchingFacetRows"]} */
    visitMatchingFacetRows(facetId, accessor, accessor2, match, visit) {
        const batch = this.#getFacetBatches().get(
            /** @type {FacetId} */ (facetId)
        );
        if (!batch) return;

        for (const block of batch.blocks) {
            const length = rowCount(block);
            if (!length) continue;

            const record = bindRecord(block);
            const read = bindColumnarAccessor(block, accessor, record);
            const read2 =
                accessor2 && bindColumnarAccessor(block, accessor2, record);

            for (let i = 0; i < length; i++) {
                const row = physicalIndex(block, i);
                const result = match(read(row), read2?.(row));
                if (result !== undefined) visit(record(row), result);
            }
        }
    }

    *getData() {
        for (const { blocks } of this.snapshot.facets) {
            yield* materializeRows(blocks);
        }
    }

    /** @type {DataReadout["visitData"]} */
    visitData(visitor) {
        for (const row of this.getData()) visitor(row);
    }

    /** @type {DataReadout["sampleNumericField"]} */
    sampleNumericField(accessor, size) {
        const values = new Float32Array(Math.min(size, this.getItemCount()));
        if (!values.length) return values;

        const binding = accessor.fieldBinding;
        if (!binding) throw new Error("Sampling requires a field accessor.");

        const { field, normalize, diagnostic } = binding;
        const path = fieldPath(field);
        const slots = new ReservoirSlots(size);
        for (const { blocks } of this.snapshot.facets) {
            for (const block of blocks) {
                const length = rowCount(block);
                if (!length) continue;

                const read = bindField(block, path, diagnostic);
                for (let i = 0; i < length; i++) {
                    const value = read(physicalIndex(block, i));
                    const slot = slots.take();
                    if (slot >= 0) {
                        values[slot] = /** @type {number} */ (
                            normalize ? normalize(value) : value
                        );
                    }
                }
            }
        }
        return values;
    }

    /** @type {DataReadout["getCachedDomain"]} */
    getCachedDomain(key, read) {
        if (!this.completed) return read();
        const cache = (this.#customDomains ??= new Map());
        let domain = cache.get(key);
        if (!domain) {
            domain = read();
            cache.set(key, domain);
        }
        return domain;
    }

    /** @type {DataReadout["getDomain"]} */
    getDomain(type, accessor) {
        if (accessor.constant) return createDomain(type).extend(accessor({}));
        if (!this.completed) return createDomain(type);

        const request = fieldDomain(type, accessor);
        if (!request) return this.getViewportDomain(type, accessor, []);

        const table = this.snapshot.facets;
        const summary = findFieldDomain(preparedDomains.get(table), request);
        if (summary) return createDomain(type, summary.values);

        try {
            return scanFieldDomain(table, request);
        } catch (error) {
            const failure = annotateSpecError(
                error,
                accessor.fieldBinding?.diagnostic
            );
            if (this.reportProcessingError?.(failure))
                return createDomain(type);
            throw failure;
        }
    }

    /** @type {DataReadout["getViewportDomain"]} */
    getViewportDomain(type, accessor, constraints) {
        const domain = createDomain(type);
        if (!this.completed) return domain;
        const normalized = constraints.map(normalizeViewportConstraint);

        for (const { blocks } of this.snapshot.facets) {
            for (const block of blocks) {
                const length = rowCount(block);
                if (!length) continue;
                const record = bindRecord(block);
                const target = bindColumnarAccessor(block, accessor, record);
                const included = normalized.map((constraint) => {
                    const start = bindColumnarAccessor(
                        block,
                        constraint.accessor,
                        record
                    );
                    const end = constraint.accessor2
                        ? bindColumnarAccessor(
                              block,
                              constraint.accessor2,
                              record
                          )
                        : undefined;
                    return (/** @type {number} */ row) => {
                        const value = start(row);
                        return matchesViewportValues(
                            value,
                            end ? end(row) : value,
                            constraint
                        );
                    };
                });

                for (let i = 0; i < length; i++) {
                    const row = physicalIndex(block, i);
                    if (included.every((includes) => includes(row)))
                        domain.extend(target(row));
                }
            }
        }
        return domain;
    }

    /** @type {DataReadout["findDatumByUniqueId"]} */
    findDatumByUniqueId(id) {
        if (!this.completed) return;
        if (this.#lastPick?.id === id) return this.#lastPick.row;

        const snapshot = this.snapshot;
        const position = findPickingRow(snapshot, id);
        if (position === undefined) return;

        const row = snapshot.readRow(position);
        this.#lastPick = { id, row };
        return row;
    }

    /** @type {DataReadout["findDatumByKey"]} */
    findDatumByKey(keyFields, keyTuple) {
        const snapshot = this.snapshot;
        const position = this.#keyIndex.find(
            keyFields,
            keyTuple,
            this.#keyBatches(snapshot, keyFields)
        );
        if (position !== undefined) return snapshot.readRow(position);
    }

    /**
     * @param {import("./columnar/collector.js").Snapshot} snapshot
     * @param {string[]} keyFields
     * @returns {Iterable<import("./keyIndex.js").KeyBatch<number>>}
     */
    *#keyBatches(snapshot, keyFields) {
        const paths = keyFields.map(this.locateKeyField);
        let offset = 0;
        for (const { blocks } of snapshot.facets) {
            for (const block of blocks) {
                const length = rowCount(block);
                if (!length) continue;

                const start = offset;
                const readers = paths.map((path) => bindField(block, path));
                yield {
                    length,
                    readPart: (row, key) =>
                        readers[key](physicalIndex(block, row)),
                    readValue: (row) => start + row,
                };
                offset += length;
            }
        }
    }
}
