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
