import { getPublicFields } from "../copyDatum.js";
import { fieldPath } from "../columnar/fields.js";
import { UNIQUE_ID_KEY } from "../columnar/kernels/identifierAllocator.js";
import { isDatumDef, isValueDef } from "../../encoder/channelDef.js";
import { asArray } from "../../utils/arrayUtils.js";
import { getTooltipAccessor } from "../../tooltip/configuredTooltipRows.js";

/**
 * Root columns for one bound unit, before deciding whether its output is
 * exclusive. Named mode additionally needs every non-underscore root.
 * The set is independent of the public tree, which can be narrower.
 *
 * @param {import("../../view/unitView.js").default} unit
 * @param {import("./region.js").OutputRequest} request
 * @param {Set<string>} [fields] Shared by all readers of one output in this binding.
 * @returns {"*" | import("./region.js").Projection}
 */
export function unitFieldRequirements(unit, request, fields = new Set()) {
    const policy = getPublicFields(unit);
    if (!policy || policy.root.whole) return "*";

    // A later consumer of selected.datum may outlive this publication.
    // Key writes are possible even when the mark cannot be picked.
    if (
        unit.paramRuntime.hasPointSelections({
            inherited: true,
            recordsOnly: true,
        })
    )
        return "*";

    const { mark } = unit;
    if (!mark.encoders || mark.getType() === "raster") return "*";
    for (const root of policy.root.children.keys()) fields.add(root);

    /** @param {string} path */
    const add = (path) => fields.add(fieldPath(path)[0]);

    /** @param {import("../../types/encoder.js").Accessor} accessor */
    function collect(accessor) {
        const { fieldBinding, datumRoots, channelDef } = accessor;
        if (fieldBinding) add(fieldBinding.field);
        else if (datumRoots === "*") return false;
        else if (datumRoots) {
            for (const root of datumRoots) fields.add(root);
        } else if (!isValueDef(channelDef) && !isDatumDef(channelDef))
            return false;
        return true;
    }

    // Mark.initializeEncoders also binds nonvisual selection targets,
    // including field projections used only by the order predicate.
    for (const encoder of Object.values(mark.encoders))
        for (const { accessor } of encoder.branches)
            if (!collect(accessor)) return "*";

    if (mark.requiresRecordIdentity()) fields.add(UNIQUE_ID_KEY);
    for (const field of unit.getFacetFields() ?? []) add(field);

    for (const def of asArray(mark.encoding.tooltip ?? undefined)) {
        try {
            // Direct fields are already public.
            if ("field" in def) continue;
            if (!collect(getTooltipAccessor(mark, def))) return "*";
        } catch {
            // Preserve first-hover diagnostics for invalid expressions.
            return "*";
        }
    }

    // Domain requests already carry literal roots. Index requests carry paths.
    for (const domain of request.domains) fields.add(domain.field);
    if (request.index) {
        add(request.index.x);
        add(request.index.x2);
    }
    return { named: policy.named, fields };
}
