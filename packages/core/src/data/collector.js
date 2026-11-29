import { InternMap } from "internmap";
import { bisector } from "d3-array";
import { compare, splitAccessPath } from "vega-util";
import { runFlowPublication } from "./flowOutput.js";
import { isDataReady } from "./dataReadiness.js";
import FlowNode, { BEHAVIOR_COLLECTS, isFacetBatch } from "./flowNode.js";
import { field } from "../utils/field.js";
import { asArray } from "../utils/arrayUtils.js";
import { radixSortIntoLookupArray } from "../utils/radixSort.js";
import { UNIQUE_ID_KEY } from "./columnar/kernels/identifierAllocator.js";
import KeyIndex from "./keyIndex.js";
import ViewportDomainManager from "./viewportDomain.js";
import createDomain from "../utils/domainArray.js";
import {
    createFileBatchAccessor,
    createFileBatchPropagator,
} from "./fileBatchUtils.js";

/** @typedef {import("./dataReadout.js").DataReadout} DataReadout */

/**
 * Collects (materializes) the data that flows through this node.
 * The collected data can be optionally grouped and sorted.
 *
 * Grouping is primarily intended for handling faceted data.
 * @implements {DataReadout}
 */
export default class Collector extends FlowNode {
    /**
     * @typedef {import("./flowNode.js").Datum} Datum
     * @typedef {import("./flowNode.js").Data} Data
     */

    /**
     * Current batch that is being collected.
     * @type {Data}
     */
    #buffer = [];

    /** @type {import("./fileBatchUtils.js").FileBatchStart[]} */
    #fileBatchStarts = [];

    /** @type {import("./fileBatchUtils.js").FileBatchAccessor} */
    #getFileBatch = () => undefined;

    #rowCount = 0;

    #uniqueIdAccessor = field(UNIQUE_ID_KEY);

    /**
     * @type {Uint32Array}
     */
    #uniqueIdIndex = new Uint32Array(0);

    /** @type {KeyIndex<Datum>} */
    #keyIndex = new KeyIndex();

    /**
     * Start and end indices of all facets if they are concatenated into a single array.
     * Used together with the uniqueIdIndex for looking up data items by their unique id.
     * @type {{start: number, stop: number, facetId: import("../spec/channel.js").Scalar[]}[]}
     */
    #facetIndices;

    /**
     * @type {(a: Datum, b: Datum) => number}
     */
    #comparator;

    /** @type {DomainCache} */
    #domainCache = new DomainCache();

    /** @type {ViewportDomainManager} */
    #viewportDomains;

    get behavior() {
        return BEHAVIOR_COLLECTS;
    }

    get label() {
        return "collect";
    }

    /**
     * @param {import("../spec/transform.js").CollectParams} [params]
     * @param {import("./flowNode.js").ParamRuntimeProvider} [paramRuntimeProvider]
     */
    constructor(params, paramRuntimeProvider) {
        super(paramRuntimeProvider);

        this.params = params ?? { type: "collect" };
        this.#viewportDomains = new ViewportDomainManager(
            this.params,
            () => this.facetBatches.values(),
            () => this.completed
        );

        /** @type {Set<function(Collector):void>} */
        this.observers = new Set();

        /** Increments whenever the materialized facet batches are replaced. */
        this.dataRevision = 0;

        // TODO: Consider nested maps instead of InternMap
        /** @type {Map<import("../spec/channel.js").Scalar[], Data>} TODO: proper type for key */
        this.facetBatches = new InternMap([], JSON.stringify);

        this.#comparator = makeComparator(
            this.params.sort,
            paramRuntimeProvider
        );

        this.#init();
    }

    #init() {
        this.#buffer = [];
        this.#fileBatchStarts = [];
        this.#getFileBatch = () => undefined;
        this.#rowCount = 0;
        this.#uniqueIdIndex = new Uint32Array(0);
        this.#keyIndex.invalidate();
        this.#viewportDomains.reset();

        this.facetBatches.clear();
        this.facetBatches.set(undefined, this.#buffer);
    }

    reset() {
        super.reset();
        this.#init();
    }

    /**
     * @param {Datum} datum
     */
    handle(datum) {
        this.#buffer.push(datum);
        this.#rowCount++;
    }

    /**
     * @param {import("../types/flowBatch.js").FlowBatch} flowBatch
     */
    beginBatch(flowBatch) {
        this.#keyIndex.invalidate();

        if (isFacetBatch(flowBatch)) {
            this.#buffer = [];
            this.facetBatches.set(asArray(flowBatch.facetId), this.#buffer);
        } else {
            this.#fileBatchStarts.push({
                index: this.#rowCount,
                batch: flowBatch,
            });
        }
    }

    complete() {
        this.#getFileBatch = createFileBatchAccessor(
            iterateFacetBatchData(this.facetBatches.values()),
            this.#fileBatchStarts
        );

        // Free some memory
        this.#buffer = [];

        if (this.params.groupby?.length) {
            const accessors = this.params.groupby.map((fieldName, index) =>
                field(
                    fieldName,
                    undefined,
                    this.paramRuntimeProvider?.paramRuntime?.getSpecLocation(
                        this.params,
                        ["groupby", index]
                    )
                )
            );
            const data =
                this.facetBatches.size > 1
                    ? iterateFacetBatchData(this.facetBatches.values())
                    : this.facetBatches.get(undefined);
            const groups = groupData(data, accessors);

            this.facetBatches.clear();
            for (const [key, data] of groups) {
                this.facetBatches.set(key, data);
            }
        }

        if (this.#comparator) {
            for (const data of this.facetBatches.values()) {
                // TODO: Only sort if not already sorted
                data.sort(this.#comparator);
            }
        }

        this.#viewportDomains.complete();

        this.#buildUniqueIdIndex();
        this.#propagateToChildren();

        super.complete();

        this.dataRevision++;

        this.#invalidateDomains();
        this.#notifyObservers();
    }

    /**
     * @param {function(Collector):void} listener
     * @returns {() => void}
     */
    observe(listener) {
        this.observers.add(listener);
        return () => {
            this.observers.delete(listener);
        };
    }

    #propagateToChildren() {
        if (!this.children.length) return;

        const beginBatch = super.beginBatch.bind(this);
        /** @param {Datum} datum */
        const emit = (datum) => this._propagate(datum);

        for (const [facetId, data] of this.facetBatches) {
            if (facetId) beginBatch({ type: "facet", facetId });
            const propagate = createFileBatchPropagator(
                this.#getFileBatch,
                beginBatch,
                emit
            );
            for (let i = 0, n = data.length; i < n; i++) {
                propagate(data[i]);
            }
        }
    }

    get replaySource() {
        return this;
    }

    get replaysSynchronously() {
        return true;
    }

    repropagate() {
        // An upstream async reload may have reset this collector after replay
        // was queued. Its completion will publish the new rows; replaying now
        // would prematurely finalize downstream buffers still awaiting data.
        if (!this.completed) {
            return;
        }
        // Batch the full downstream replay and observer fan-out so reactive
        // effects cannot run between sibling branches completing.
        runFlowPublication(
            this,
            () => this.#replay(),
            this.parent ? this.paramRuntime : undefined
        );
    }

    /**
     * Recompute downstream output from the rows already stored here, for example
     * after a transform parameter or lookup side input changes. Reset descendants,
     * resend stored rows with their facet boundaries, then complete descendants.
     * Ungrouped rows have no explicit beginBatch boundary.
     *
     * This collector retains its materialized data and dataRevision: replay does
     * not reload upstream data. Domain caches and observers are refreshed because
     * their results can depend on changed parameters even when rows are unchanged.
     */
    #replay() {
        for (const child of this.children) {
            child.reset();
        }

        this.#propagateToChildren();

        for (const child of this.children) {
            child.complete();
        }

        this.#invalidateDomains();
        this.#notifyObservers();
    }

    #notifyObservers() {
        for (const observer of this.observers) {
            observer(this);
        }
    }

    /**
     * @param {string} domainKey
     * @param {import("../spec/channel.js").Type} type
     * @param {import("../types/encoder.js").Accessor} accessor
     * @returns {import("../utils/domainArray.js").DomainArray}
     */
    getDomain(domainKey, type, accessor) {
        return this.#domainCache.getDomain(domainKey, () => {
            const domain = createDomain(type);

            if (accessor.constant) {
                domain.extend(accessor({}));
            } else if (this.completed) {
                for (const data of this.facetBatches.values()) {
                    for (let i = 0, n = data.length; i < n; i++) {
                        domain.extend(accessor(data[i]));
                    }
                }
            }

            return domain;
        });
    }

    /** @type {DataReadout["getCachedDomain"]} */
    getCachedDomain(key, read) {
        return this.completed ? this.#domainCache.getDomain(key, read) : read();
    }

    /**
     * Calculates a target domain from rows that overlap the positional
     * viewport. X-sorted data use a flat block index; other data use the same
     * exact row predicate over the full collector.
     *
     * @param {string} domainKey
     * @param {import("../spec/channel.js").Type} type
     * @param {import("../types/encoder.js").Accessor} targetAccessor
     * @param {import("./viewportDomain.js").ViewportConstraint[]} constraints
     * @returns {import("../utils/domainArray.js").DomainArray}
     */
    getViewportDomain(domainKey, type, targetAccessor, constraints) {
        return this.#viewportDomains.getDomain(
            domainKey,
            type,
            targetAccessor,
            constraints
        );
    }

    /**
     * Exposes conditional construction for focused contract tests and
     * diagnostics.
     *
     * @internal
     */
    getViewportIndexCount() {
        return this.#viewportDomains.getIndexCount();
    }

    /**
     * @param {string} domainKey
     * @param {() => void} listener
     * @returns {() => void}
     */
    subscribeDomainChanges(domainKey, listener) {
        return this.#domainCache.subscribe(domainKey, listener);
    }

    /**
     * @returns {Iterable<Datum>}
     */
    getData() {
        this.#checkStatus();

        switch (this.facetBatches.size) {
            case 0:
                return [];
            case 1:
                return [...this.facetBatches.values()][0];
            default: {
                const groups = this.facetBatches;
                return {
                    [Symbol.iterator]: function* generator() {
                        for (const data of groups.values()) {
                            yield* data;
                        }
                    },
                };
            }
        }
    }

    /**
     *
     * @param {(datum: Datum) => void} visitor
     */
    visitData(visitor) {
        this.#checkStatus();

        for (const data of this.facetBatches.values()) {
            for (let i = 0; i < data.length; i++) {
                visitor(data[i]);
            }
        }
    }

    /**
     * Returns the total number of data items collected.
     */
    getItemCount() {
        let count = 0;
        for (const data of this.facetBatches.values()) {
            count += data.length;
        }
        return count;
    }

    isPublicationReady() {
        return isDataReady(this);
    }

    getFacetIds() {
        return this.facetBatches.keys();
    }

    /** @param {import("./dataReadout.js").FacetId} facetId */
    getFacetRows(facetId) {
        return this.facetBatches.get(facetId);
    }

    getFacetBatches() {
        return this.facetBatches.entries();
    }

    #checkStatus() {
        if (!this.completed) {
            throw new Error(
                "Data propagation is not completed! No data are available."
            );
        }
    }

    #invalidateDomains() {
        if (this.#domainCache.hasCachedDomains()) {
            this.#domainCache.clear();
        }
        this.#domainCache.notify();
    }

    /**
     * Builds an index for looking up data items by their unique id.
     * Using a sorted index and binary search for O(log n) complexity.
     */
    #buildUniqueIdIndex() {
        this.#facetIndices = [];

        /** @type {Datum} */
        const obj = this.facetBatches.values().find((data) => data.length)?.[0];
        if (obj == null || !(UNIQUE_ID_KEY in obj)) {
            return; // No unique ids in the data
        }

        let cumulativePos = 0;

        /** @type {number[]} */
        const ids = [];

        const a = this.#uniqueIdAccessor;

        for (const [facetId, data] of this.facetBatches) {
            this.#facetIndices.push({
                start: cumulativePos,
                stop: cumulativePos + data.length,
                facetId,
            });
            cumulativePos += data.length;

            for (let i = 0, n = data.length; i < n; i++) {
                ids.push(a(data[i]));
            }
        }

        this.#uniqueIdIndex = radixSortIntoLookupArray(ids);
    }

    /**
     * Use an index to find a datum by its unique id.
     *
     * @param {number} uniqueId
     */
    findDatumByUniqueId(uniqueId) {
        if (!this.#uniqueIdIndex.length) {
            return;
        }

        const facetBisector = bisector((f) => f.start).right;
        const a = this.#uniqueIdAccessor;
        const indexBisector = bisector((i) => a(getDatum(i))).left;

        const getDatum = (/** @type {number} */ i) => {
            const fi = facetBisector(this.#facetIndices, i);
            const facet = this.#facetIndices[fi - 1];
            if (!facet || i >= facet.stop) {
                return;
            }
            const data = this.facetBatches.get(facet.facetId);
            return data[i - facet.start];
        };

        const index = indexBisector(this.#uniqueIdIndex, uniqueId);
        if (index >= 0) {
            const datum = getDatum(this.#uniqueIdIndex[index]);
            if (datum && a(datum) === uniqueId) {
                return datum;
            }
        }
    }

    /**
     * Uses a lazy index to find a datum by its key fields.
     *
     * @param {string[]} keyFields
     * @param {readonly import("../spec/channel.js").Scalar[]} keyTuple
     */
    findDatumByKey(keyFields, keyTuple) {
        this.#checkStatus();
        return this.#keyIndex.find(
            keyFields,
            keyTuple,
            this.#keyBatches(keyFields)
        );
    }

    /**
     * @param {string[]} keyFields
     * @returns {Iterable<import("./keyIndex.js").KeyBatch<Datum>>}
     */
    *#keyBatches(keyFields) {
        const accessors = keyFields.map((name) => field(name));
        for (const data of this.facetBatches.values()) {
            yield {
                length: data.length,
                readPart: (row, key) => accessors[key](data[row]),
                readValue: (row) => data[row],
            };
        }
    }
}

/**
 * Manages cached domains and subscriptions for invalidation.
 */
class DomainCache {
    /** @type {Map<string, import("../utils/domainArray.js").DomainArray>} */
    #cache = new Map();

    /** @type {Map<string, Set<() => void>>} */
    #observers = new Map();

    hasCachedDomains() {
        return this.#cache.size > 0;
    }

    clear() {
        this.#cache.clear();
    }

    /**
     * @param {string} domainKey
     * @param {() => import("../utils/domainArray.js").DomainArray} build
     * @returns {import("../utils/domainArray.js").DomainArray}
     */
    getDomain(domainKey, build) {
        const cached = this.#cache.get(domainKey);
        if (cached) {
            return cached;
        } else {
            const domain = build();
            this.#cache.set(domainKey, domain);
            return domain;
        }
    }

    /**
     * @param {string} domainKey
     * @param {() => void} listener
     * @returns {() => void}
     */
    subscribe(domainKey, listener) {
        let listeners = this.#observers.get(domainKey);
        if (!listeners) {
            listeners = new Set();
            this.#observers.set(domainKey, listeners);
        }
        listeners.add(listener);

        return () => {
            const entry = this.#observers.get(domainKey);
            if (!entry) {
                return;
            }
            entry.delete(listener);
            if (entry.size === 0) {
                this.#observers.delete(domainKey);
            }
        };
    }

    notify() {
        if (this.#observers.size === 0) {
            return;
        }

        /** @type {Set<() => void>} */
        const listeners = new Set();
        for (const observers of this.#observers.values()) {
            for (const observer of observers) {
                listeners.add(observer);
            }
        }

        for (const listener of listeners) {
            listener();
        }
    }
}

/**
 * @param {Iterable<Data>} batches
 * @returns {Iterable<Datum>}
 */
function iterateFacetBatchData(batches) {
    return {
        [Symbol.iterator]: function* generator() {
            for (const data of batches) {
                yield* data;
            }
        },
    };
}

/**
 * @param {Iterable<Datum>} data
 * @param {((data: Datum) => import("../spec/channel.js").Scalar)[]} accessors
 */
function groupData(data, accessors) {
    // Keep first-occurrence order across compound keys, so facet column order
    // does not depend on which row category was encountered first.
    const root = new Map();
    /** @type {[import("../spec/channel.js").Scalar[], Data][]} */
    const groups = [];
    const parentAccessors = accessors.slice(0, -1);
    const lastAccessor = accessors.at(-1);

    for (const datum of data) {
        let node = root;
        for (const accessor of parentAccessors) {
            const key = accessor(datum);
            let next = node.get(key);
            if (!next) {
                next = new Map();
                node.set(key, next);
            }
            node = next;
        }

        const key = lastAccessor(datum);
        let group = node.get(key);
        if (!group) {
            group = [];
            node.set(key, group);
            groups.push([accessors.map((accessor) => accessor(datum)), group]);
        }
        group.push(datum);
    }
    return groups;
}

/**
 * Creates a comparator function based on the provided sort parameters.
 *
 * @param {import("../spec/transform.js").CompareParams} sort
 * @param {import("./flowNode.js").ParamRuntimeProvider} [paramRuntimeProvider]
 * @returns {(a: Datum, b: Datum) => number}
 */
function makeComparator(sort, paramRuntimeProvider) {
    // Keep the generated numeric fast path. Complex sorts use Vega's comparator
    // with our compiled accessors to keep field accesses monomorphic.
    if (sort?.field) {
        const fields = asArray(sort.field);
        const accessors = fields.map((name, index) =>
            field(
                name,
                undefined,
                paramRuntimeProvider?.paramRuntime?.getSpecLocation(
                    sort,
                    Array.isArray(sort.field) ? ["field", index] : ["field"]
                )
            )
        );
        const path = fields.length == 1 ? splitAccessPath(fields[0]) : [];
        if (path.length == 1 && !fields[0].includes(".")) {
            const order = asArray(sort.order)[0] ?? "ascending";
            const fieldName = JSON.stringify(path[0]);
            return /** @type {(a: Datum, b: Datum) => number} */ (
                new Function(
                    "accessor",
                    `return (a, b) => {
                        if (!(${fieldName} in a)) accessor(a);
                        if (!(${fieldName} in b)) accessor(b);
                        return ${
                            order === "ascending"
                                ? `a[${fieldName}] - b[${fieldName}]`
                                : `b[${fieldName}] - a[${fieldName}]`
                        };
                    };`
                )(accessors[0])
            );
        }

        return compare(accessors, sort.order);
    }
}
