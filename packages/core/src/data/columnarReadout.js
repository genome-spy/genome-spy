import createDomain from "../utils/domainArray.js";
import { isFieldDef } from "../encoder/encoder.js";
import { materializeRow, physicalIndex, rowCount } from "./columnar/block.js";
import { bindField, fieldPath } from "./columnar/fields.js";
import { UNIQUE_ID_KEY } from "./columnar/kernels/identifierAllocator.js";
import { matchesViewport } from "./viewportDomain.js";

/** @typedef {import("./dataReadout.js").DataReadout} DataReadout */
/** @typedef {import("./columnar/graph.js").CollectorState} CollectorState */
/** @typedef {import("./dataReadout.js").Datum} Datum */

/** @implements {DataReadout} */
export default class ColumnarReadout {
    /** @type {CollectorState} */
    #state = { status: "pending" };

    /** @type {Set<() => void>} */
    #observers = new Set();

    /** @type {Set<() => void>} */
    #domainObservers = new Set();

    /** @type {{id: number, row: Datum} | undefined} */
    #lastPick;

    get completed() {
        return this.#state.status === "ready";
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

    /** @param {CollectorState} state */
    install(state) {
        this.#state = state;
        this.#lastPick = undefined;
    }

    notify() {
        for (const listener of this.#domainObservers) listener();
        if (this.completed) {
            for (const listener of this.#observers) listener();
        }
    }

    dispose() {
        this.install({ status: "pending" });
        this.#observers.clear();
        this.#domainObservers.clear();
    }

    isPublicationReady() {
        return this.completed;
    }

    /** @type {DataReadout["observe"]} */
    observe(listener) {
        this.#observers.add(listener);
        return () => this.#observers.delete(listener);
    }

    /** @type {DataReadout["subscribeDomainChanges"]} */
    subscribeDomainChanges(_key, listener) {
        const subscription = () => listener();
        this.#domainObservers.add(subscription);
        return () => this.#domainObservers.delete(subscription);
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

    /** @returns {never} */
    getFacetRows() {
        throw new Error(
            "This renderer requires native columnar read preparation."
        );
    }

    /** @returns {never} */
    getFacetBatches() {
        throw new Error(
            "This renderer requires native columnar read preparation."
        );
    }

    *getData() {
        const snapshot = this.snapshot;
        for (const { blocks } of snapshot.facets) {
            for (const block of blocks) {
                for (let i = 0, length = rowCount(block); i < length; i++) {
                    yield materializeRow(block, physicalIndex(block, i));
                }
            }
        }
    }

    /** @type {DataReadout["visitData"]} */
    visitData(visitor) {
        for (const row of this.getData()) visitor(row);
    }

    /** @type {DataReadout["getDomain"]} */
    getDomain(_key, type, accessor) {
        const domain = createDomain(type);
        if (accessor.constant) {
            domain.extend(accessor({}));
        } else if (this.completed) {
            const channel = accessor.channelDef;
            const path = isFieldDef(channel) && fieldPath(channel.field);
            if (path && path.length === 1) {
                const quantitative =
                    !channel || !("type" in channel)
                        ? type === "quantitative"
                        : channel.type === "quantitative";
                for (const { blocks } of this.snapshot.facets) {
                    for (const block of blocks) {
                        const length = rowCount(block);
                        if (!length) continue;
                        const read = bindField(block, path);
                        for (let i = 0; i < length; i++) {
                            const value = read(physicalIndex(block, i));
                            if (!quantitative || Number.isFinite(value))
                                domain.extend(value);
                        }
                    }
                }
            } else {
                for (const row of this.getData()) domain.extend(accessor(row));
            }
        }
        return domain;
    }

    /** @type {DataReadout["getViewportDomain"]} */
    getViewportDomain(_key, type, accessor, constraints) {
        const domain = createDomain(type);
        if (this.completed) {
            for (const row of this.getData()) {
                if (
                    constraints.every((constraint) =>
                        matchesViewport(row, constraint)
                    )
                ) {
                    domain.extend(accessor(row));
                }
            }
        }
        return domain;
    }

    /** @type {DataReadout["findDatumByUniqueId"]} */
    findDatumByUniqueId(id) {
        if (!this.completed) return;
        if (this.#lastPick?.id === id) return this.#lastPick.row;
        for (const { blocks } of this.snapshot.facets) {
            for (const block of blocks) {
                const length = rowCount(block);
                if (length && block.columns[UNIQUE_ID_KEY]) {
                    const read = bindField(block, [UNIQUE_ID_KEY]);
                    for (let i = 0; i < length; i++) {
                        const position = physicalIndex(block, i);
                        if (read(position) === id) {
                            const row = materializeRow(block, position);
                            this.#lastPick = { id, row };
                            return row;
                        }
                    }
                }
            }
        }
    }

    /** @returns {never} */
    findDatumByKey() {
        throw new Error("Columnar authored-key lookup is not bound yet.");
    }
}
