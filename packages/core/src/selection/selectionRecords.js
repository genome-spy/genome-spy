import { pointSelectionRecords } from "./selectionState.js";
import { copyInteractionDatum, getPublicFields } from "../data/copyDatum.js";

/** @typedef {import("../types/selectionTypes.js").SinglePointSelection | import("../types/selectionTypes.js").MultiPointSelection} RecordSelection */
/** @typedef {import("../data/dataReadout.js").Datum} Datum */

// Multi-point updates reuse the membership map. Scope origins to that map,
// since the same row can participate in another selection through another unit.
// Neither the view nor the policy belongs in expression data or bookmarks.
/** @type {WeakMap<object, WeakMap<Datum, import("../data/copyDatum.js").PublicFields>>} */
const origins = new WeakMap();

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
    let fields = origins.get(owner);
    if (!fields) origins.set(owner, (fields = new WeakMap()));
    for (const datum of hit ? [hit] : pointSelectionRecords(selection))
        fields.set(datum, policy);
    return selection;
}

/** @param {RecordSelection} selection */
export function copySelectionRecords(selection) {
    const fields = origins.get(membership(selection));
    return Array.from(pointSelectionRecords(selection), (datum) =>
        copyInteractionDatum(datum, fields?.get(datum))
    );
}

/**
 * Preserve the generic parameter shape without handing out live selection rows.
 * @param {RecordSelection} selection
 */
export function publicSelectionValue(selection) {
    const fields = origins.get(membership(selection));
    if (!fields) return selection;
    if (selection.type === "single")
        return {
            ...selection,
            datum: copyInteractionDatum(
                selection.datum,
                fields.get(selection.datum)
            ),
        };
    const data = new Map();
    for (const [id, row] of selection.data)
        data.set(id, copyInteractionDatum(row, fields.get(row)));
    return { ...selection, data };
}
