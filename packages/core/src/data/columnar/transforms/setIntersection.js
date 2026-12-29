import { blockRows, bindBlockRowField } from "../blockRows.js";
import {
    allocateDictionaryColumn,
    booleanValues,
} from "../dictionaryColumn.js";
import { fieldPath } from "../fields.js";
import SetIntersections, {
    validateSetIntersection,
} from "../kernels/setIntersections.js";

/** @param {number} length */
function createColumns(length) {
    return {
        profileKey: new Array(length),
        profileSize: new Uint32Array(length),
        profileDegree: new Uint32Array(length),
        set: new Array(length),
        setIndex: new Uint32Array(length),
        member: allocateDictionaryColumn(length, booleanValues),
    };
}

const closedFields = Object.keys(createColumns(0));

/** @param {import("../../../spec/transform.js").SetIntersectionParams} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
export function createSetIntersection(spec, locate = fieldPath) {
    validateSetIntersection(spec);
    const element = [spec.element]
        .flat()
        .map((field, i) => bindBlockRowField(locate(field, "element", i)));
    const set = bindBlockRowField(locate(spec.set, "set"));
    const membership =
        spec.membership &&
        bindBlockRowField(locate(spec.membership, "membership"));
    return {
        name: "setIntersection",
        closedFields,
        run(table) {
            return table.map((facet) => {
                const intersections = new SetIntersections(
                    element,
                    set,
                    membership
                );
                for (const row of blockRows(facet.blocks))
                    intersections.add(row);
                const { sets, profiles } = intersections.result();
                const length = sets.length * profiles.size;
                const columns = createColumns(length);
                let row = 0;
                for (const profile of profiles.values()) {
                    for (let i = 0; i < sets.length; i++, row++) {
                        columns.profileKey[row] = profile.profileKey;
                        columns.profileSize[row] = profile.profileSize;
                        columns.profileDegree[row] = profile.profileDegree;
                        columns.set[row] = sets[i];
                        columns.setIndex[row] = i;
                        columns.member.codes[row] = Number(
                            profile.profileKey[i]
                        );
                    }
                }
                return { ...facet, blocks: [{ length, columns }] };
            });
        },
    };
}
