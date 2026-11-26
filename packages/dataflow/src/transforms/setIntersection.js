import { blockRows, bindBlockRowField } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import SetIntersections, {
    validateSetIntersection,
} from "../kernels/setIntersections.js";

/** @param {import("../../../core/src/spec/transform.js").SetIntersectionParams} spec @returns {import("../graph.js").Operator} */
export function createSetIntersection(spec) {
    validateSetIntersection(spec);
    const element = [spec.element]
        .flat()
        .map((field) => bindBlockRowField(fieldPath(field)));
    const set = bindBlockRowField(fieldPath(spec.set));
    const membership =
        spec.membership && bindBlockRowField(fieldPath(spec.membership));
    return {
        name: "setIntersection",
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
                const columns = {
                    profileKey: new Array(length),
                    profileSize: new Uint32Array(length),
                    profileDegree: new Uint32Array(length),
                    set: new Array(length),
                    setIndex: new Uint32Array(length),
                    member: new Array(length),
                };
                let row = 0;
                for (const profile of profiles.values()) {
                    for (let i = 0; i < sets.length; i++, row++) {
                        columns.profileKey[row] = profile.profileKey;
                        columns.profileSize[row] = profile.profileSize;
                        columns.profileDegree[row] = profile.profileDegree;
                        columns.set[row] = sets[i];
                        columns.setIndex[row] = i;
                        columns.member[row] = profile.memberships[i];
                    }
                }
                return { ...facet, blocks: [{ length, columns }] };
            });
        },
    };
}
