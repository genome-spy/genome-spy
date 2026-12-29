import { createSinglePointSelection } from "./selection.js";
import { UNIQUE_ID_KEY } from "../data/columnar/kernels/identifierAllocator.js";
import { pointSelectionRecords } from "./selectionState.js";
import { copyInteractionDatum, getPublicFields } from "../data/copyDatum.js";

/** @typedef {import("../types/selectionTypes.js").SinglePointSelection | import("../types/selectionTypes.js").MultiPointSelection} RecordSelection */
/** @typedef {import("../data/dataReadout.js").Datum} Datum */

/** @typedef {{expired: boolean}} Generation */
/** @typedef {{policy: import("../data/copyDatum.js").PublicFields, generation?: Generation}} Origin */

// Multi-point updates reuse the membership map. Scope origins to that map,
// since the same row can participate in another selection through another unit.
// Neither the view nor the policy belongs in expression data or bookmarks.
/** @type {WeakMap<object, {rows: WeakMap<Datum, Origin>, generations: Set<Generation>}>} */
const origins = new WeakMap();

/** @type {WeakSet<RecordSelection>} */
const invalidations = new WeakSet();

/** @param {RecordSelection} selection */
export function isRecordInvalidation(selection) {
    return invalidations.has(selection);
}

/** @param {import("../paramRuntime/viewParamRuntime.js").default} runtime */
export function invalidateRecordSelections(runtime) {
    for (const param of runtime.paramConfigs.values()) {
        if (!("select" in param)) continue;
        const selection = runtime.findValue(param.name);
        if (!selection) continue;
        const origin = origins.get(membership(selection));
        if (!origin) continue;
        // An unrelated publication should never scan all selected rows.
        const { rows, generations } = origin;
        const count = generations.size;
        for (const generation of generations)
            if (generation.expired) generations.delete(generation);
        if (generations.size === count) continue;

        let next;
        if (selection.type === "single")
            next = createSinglePointSelection(null);
        else {
            // Preserve unaffected members and their field policies as on a toggle.
            const { data } = selection;
            const size = data.size;
            for (const [id, row] of data)
                if (rows.get(row)?.generation?.expired) data.delete(id);
            if (size === data.size) continue;
            next = { ...selection };
        }
        invalidations.add(next);
        runtime.setValue(param.name, next);
    }
}

/** @param {RecordSelection} selection */
function membership(selection) {
    return selection.type === "multi" ? selection.data : selection;
}

/**
 * Use the resolving unit for a replacement and only the hit row for a toggle.
 * @template {RecordSelection} T
 * @param {T} selection
 * @param {import("../view/view.js").default} view
 * @param {Datum} [hit]
 * @returns {T}
 */
export function withSelectionSource(selection, view, hit) {
    if (selection.type === "single" && !selection.datum) return selection;
    const policy = getPublicFields(view);
    const owner = membership(selection);
    let origin = origins.get(owner);
    if (!origin) {
        origin = { rows: new WeakMap(), generations: new Set() };
        origins.set(owner, origin);
    }
    const readout = view.context.columnarBinding?.readout(view);
    /** @type {Origin} */
    let source = { policy };
    for (const datum of hit ? [hit] : pointSelectionRecords(selection)) {
        const generation = readout?.recordGeneration(datum[UNIQUE_ID_KEY]);
        if (generation && source.generation !== generation) {
            source = { policy, generation };
            origin.generations.add(generation);
        }
        origin.rows.set(datum, source);
    }
    return selection;
}

/** @param {RecordSelection} selection */
export function copySelectionRecords(selection) {
    const rows = origins.get(membership(selection))?.rows;
    return Array.from(pointSelectionRecords(selection), (datum) =>
        copyInteractionDatum(datum, rows?.get(datum)?.policy)
    );
}

/**
 * Preserve the generic parameter shape without handing out live selection rows.
 * @param {RecordSelection} selection
 */
export function publicSelectionValue(selection) {
    const rows = origins.get(membership(selection))?.rows;
    if (!rows) return selection;
    if (selection.type === "single")
        return {
            ...selection,
            datum: copyInteractionDatum(
                selection.datum,
                rows.get(selection.datum)?.policy
            ),
        };
    const data = new Map();
    for (const [id, row] of selection.data)
        data.set(id, copyInteractionDatum(row, rows.get(row)?.policy));
    return { ...selection, data };
}
