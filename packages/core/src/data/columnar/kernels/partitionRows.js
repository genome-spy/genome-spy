import { isValidCode } from "../dictionaryColumn.js";

/**
 * Resolve codes on first use so aliases and nulls share a logical group.
 * Batches can reuse slots only when they share the dictionary.
 * @template Group
 * @param {import("../dictionaryColumn.js").DictionaryColumn} column
 * @param {Map<unknown, Group>} groups
 * @param {() => Group} create
 * @param {Map<import("../dictionaryColumn.js").Dictionary, Group[]>} [cache]
 */
export function bindDictionaryGroup(column, groups, create, cache) {
    const { codes, dictionary, validity } = column;
    const slots = cache?.get(dictionary) ?? [];
    cache?.set(dictionary, slots);

    /** @param {import("../dictionaryColumn.js").DictionaryValue} label */
    function resolve(label) {
        let group = groups.get(label);
        if (group === undefined) groups.set(label, (group = create()));
        return group;
    }

    /** @type {Group} */
    let nullGroup;
    return (/** @type {number} */ row) => {
        if (validity && !isValidCode(validity, row))
            return (nullGroup ??= resolve(null));
        const code = codes[row];
        return (slots[code] ??= resolve(dictionary[code]));
    };
}

/**
 * Partition rows by their full key tuple, in order of first occurrence.
 * @template Row
 * @param {Row[]} rows
 * @param {((datum: Row) => any)[]} accessors
 * @returns {Row[][]}
 */
export default function partitionRows(rows, accessors) {
    if (accessors.length === 0) return [rows];
    let groups = Array.from(Map.groupBy(rows, accessors[0]).values());
    if (accessors.length === 1) return groups;

    let reorder = false;
    /** @type {Map<unknown, Row[]>} */
    const subgroups = new Map();
    // Defer subgroup allocation until a key differs from the group's first key.
    for (let depth = 1; depth < accessors.length; depth++) {
        const accessor = accessors[depth];
        const refined = [];
        for (const group of groups) {
            const firstKey = accessor(group[0]);
            let split = 1;
            let key;
            while (split < group.length) {
                key = accessor(group[split]);
                if (
                    key !== firstKey &&
                    !(Number.isNaN(key) && Number.isNaN(firstKey))
                )
                    break;
                split++;
            }
            if (split === group.length) {
                refined.push(group);
                continue;
            }

            subgroups.set(firstKey, group.slice(0, split));
            subgroups.set(key, [group[split]]);
            for (let i = split + 1; i < group.length; i++) {
                const row = group[i];
                const key = accessor(row);
                let subgroup = subgroups.get(key);
                if (!subgroup) subgroups.set(key, (subgroup = []));
                subgroup.push(row);
            }
            for (const subgroup of subgroups.values()) refined.push(subgroup);
            subgroups.clear();
        }
        reorder ||= groups.length > 1 && refined.length > groups.length;
        groups = refined;
    }

    if (!reorder) return groups;

    // Refinement orders groups by prefix. Restore the order of complete keys.
    const byFirstRow = new Map();
    for (const group of groups) byFirstRow.set(group[0], group);
    groups.length = 0;
    for (const datum of rows) {
        const partition = byFirstRow.get(datum);
        if (partition) {
            groups.push(partition);
            byFirstRow.delete(datum);
        }
    }

    return groups;
}

/**
 * Yield complete groups in logical order when equal tuples are contiguous.
 * @template Row
 * @param {Iterable<Row>} rows
 * @param {((datum: Row) => unknown)[]} accessors
 * @param {Uint32Array} [ends] Exclusive logical ends of the groups.
 */
export function contiguousGroups(rows, accessors, ends) {
    return ends ? groupsByEnd(rows, ends) : groupsByKey(rows, accessors);
}

/** @template Row @param {Iterable<Row>} rows @param {Uint32Array} ends */
function* groupsByEnd(rows, ends) {
    let offset = 0;
    let groupIndex = 0;
    /** @type {Row[]} */
    let group = [];
    for (const row of rows) {
        group.push(row);
        if (++offset === ends[groupIndex]) {
            yield group;
            group = [];
            groupIndex++;
        }
    }
    if (group.length || groupIndex !== ends.length)
        throw new Error("Group ends do not cover the facet's logical rows.");
}

/** @template Row @param {Iterable<Row>} rows @param {((datum: Row) => unknown)[]} accessors */
function* groupsByKey(rows, accessors) {
    const keys = new Array(accessors.length);
    /** @type {Row[]} */
    let group = [];
    for (const row of rows) {
        let split = false;
        for (let i = 0; i < accessors.length; i++) {
            const key = accessors[i](row);
            const previous = keys[i];
            if (
                key !== previous &&
                !(Number.isNaN(key) && Number.isNaN(previous))
            ) {
                keys[i] = key;
                split = true;
            }
        }
        if (split && group.length) {
            yield group;
            group = [];
        }
        group.push(row);
    }
    if (group.length) yield group;
}

/** @param {Map<number, Date>} dates @param {Date} date */
export function internDate(dates, date) {
    const time = +date;
    if (!dates.has(time)) dates.set(time, date);
    return dates.get(time);
}

/**
 * Group equal dates together while keeping them distinct from timestamps.
 * @template Row
 * @param {((row: Row) => any)[]} keyReaders
 */
export function internDates(keyReaders) {
    const dates = new Map();
    return keyReaders.map((read) => (/** @type {Row} */ row) => {
        const key = read(row);
        if (typeof key !== "object" || !(key instanceof Date)) return key;
        return internDate(dates, key);
    });
}
