import { isFieldDef } from "../encoder/channelDef.js";
import createDomain from "../utils/domainArray.js";
import { physicalIndex, rowCount } from "./columnar/block.js";
import { usedDictionaryValues } from "./columnar/dictionaryColumn.js";
import {
    bindField,
    fieldPath,
    getDictionaryColumn,
} from "./columnar/fields.js";

/** @typedef {import("./columnar/block.js").Table} Table */
/** @typedef {import("../spec/channel.js").Type} Type */
/** @typedef {{field:string, type:Type, finite:boolean}} FieldDomain */
/** @typedef {FieldDomain & {values:import("../utils/domainArray.js").scalar[]}} Summary */

// The collector retains the exact table returned by the worker. Rejected
// replies cannot replace the summaries of a still-visible publication.
/** @type {WeakMap<Table, Summary[]>} */
export const preparedDomains = new WeakMap();

/**
 * Secondary channels can inherit their type. Keep the resolved type and
 * the accessor's finite-number policy independent of the scale channel.
 * @param {Type} type
 * @param {import("../types/encoder.js").Accessor} accessor
 * @returns {FieldDomain | undefined}
 */
export function fieldDomain(type, accessor) {
    const channel = accessor.channelDef;
    if (accessor.constant || !isFieldDef(channel)) return;
    const path = fieldPath(channel.field);
    if (path.length !== 1) return;
    const finite = ("type" in channel ? channel.type : type) === "quantitative";
    return { field: path[0], type, finite };
}

/**
 * @template {FieldDomain} T
 * @param {T[] | undefined} fields
 * @param {FieldDomain} request
 */
export function findFieldDomain(fields, { field, type, finite }) {
    return fields?.find(
        (d) => d.field === field && d.type === type && d.finite === finite
    );
}

/**
 * @param {Table} table
 * @param {FieldDomain} request
 * @param {number} [maxLevels] For transport, require small dictionaries throughout.
 */
export function scanFieldDomain(table, { field, type, finite }, maxLevels) {
    const domain = createDomain(type);
    const path = [field];
    const categorical = type === "nominal" || type === "ordinal";
    for (const { blocks } of table) {
        for (const block of blocks) {
            const length = rowCount(block);
            if (!length) continue;

            const column =
                categorical && !finite && getDictionaryColumn(block, field);
            // Avoid a dictionary-sized bitmap for each small facet. Worker
            // summaries already bound the dictionary size with maxLevels.
            if (column && (maxLevels || column.dictionary.length <= length)) {
                if (maxLevels && column.dictionary.length > maxLevels) return;
                domain.extendAll(usedDictionaryValues(column, block.selection));
                if (maxLevels && domain.length > maxLevels) return;
                continue;
            }
            if (categorical && maxLevels) return;

            const read = bindField(block, path);
            for (let i = 0; i < length; i++) {
                const value = read(physicalIndex(block, i));
                if (!finite || Number.isFinite(value)) domain.extend(value);
            }
        }
    }
    return domain;
}
