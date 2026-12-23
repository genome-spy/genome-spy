import { getPublicFields } from "../copyDatum.js";
import { fieldPath } from "../columnar/fields.js";
import { UNIQUE_ID_KEY } from "../columnar/kernels/identifierAllocator.js";
import { isDatumDef, isValueDef } from "../../encoder/channelDef.js";
import { selectionPredicateLeaves } from "../../selection/selectionPredicateTree.js";
import { getTooltipAccessor } from "../../tooltip/configuredTooltipRows.js";

/**
 * Root columns for one bound unit, before deciding whether its output is
 * exclusive. Named mode additionally needs every non-underscore root.
 * The set is independent of the public tree, which can be narrower.
 *
 * @param {import("../../view/unitView.js").default} unit
 * @param {import("./region.js").OutputRequest} request
 * @returns {"*" | {named: boolean, fields: Set<string>}}
 */
export function unitFieldRequirements(unit, request) {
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
    const fields = new Set(policy.root.children.keys());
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

    /** @param {import("../../types/encoder.js").Predicate} predicate */
    function collectPredicate(predicate) {
        const tree = predicate.selection;
        if (!tree) return;
        for (const leaf of selectionPredicateLeaves(tree)) {
            if (!("type" in leaf)) continue;
            if (leaf.type === "single" || leaf.type === "multi")
                fields.add(UNIQUE_ID_KEY);
            for (const { field, secondaryField } of leaf.projections ?? []) {
                add(field);
                if (secondaryField) add(secondaryField);
            }
        }
    }

    for (const encoder of Object.values(mark.encoders)) {
        for (const { accessor, predicate } of encoder.branches) {
            if (!collect(accessor)) return "*";
            collectPredicate(predicate);
        }
    }
    const order = mark.getOrder();
    if (order) collectPredicate(order.predicate);
    if (mark.requiresRecordIdentity()) fields.add(UNIQUE_ID_KEY);
    for (const field of unit.getFacetFields() ?? []) add(field);

    const tooltip = mark.encoding.tooltip;
    if (tooltip) {
        for (const def of Array.isArray(tooltip) ? tooltip : [tooltip]) {
            let accessor;
            try {
                accessor = getTooltipAccessor(mark, def);
            } catch {
                // Tooltip definitions are normally validated on first hover.
                // Keep the row intact and let that path report the error.
                return "*";
            }
            if (!collect(accessor)) return "*";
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
