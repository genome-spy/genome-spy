import { UNIQUE_ID_KEY } from "../data/columnar/kernels/identifierAllocator.js";
import { getTooltipAccessor } from "../tooltip/configuredTooltipRows.js";
import { asArray } from "../utils/arrayUtils.js";

/**
 * Collect the columns a mark can read across all states of its selections.
 * The bound encoders include nonvisual field projections used only by order.
 * @param {import("./mark.js").default} mark
 * @returns {import("../types/encoder.js").Accessor["datumRoots"]}
 */
export function getMarkDatumRoots(mark) {
    if (!mark.encoders || mark.getType() === "raster") return "*";

    const roots = new Set();
    /** @param {import("../types/encoder.js").Accessor} accessor */
    function collect({ datumRoots }) {
        if (datumRoots === "*") return false;
        for (const root of datumRoots) roots.add(root);
        return true;
    }

    for (const encoder of Object.values(mark.encoders))
        for (const { accessor } of encoder.branches)
            if (!collect(accessor)) return "*";

    if (mark.requiresRecordIdentity()) roots.add(UNIQUE_ID_KEY);

    for (const def of asArray(mark.encoding.tooltip ?? undefined)) {
        let accessor;
        try {
            accessor = getTooltipAccessor(mark, def);
        } catch {
            // Leave lazy binding diagnostics for the first hover.
            return "*";
        }
        if (!collect(accessor)) return "*";
    }
    return roots;
}
