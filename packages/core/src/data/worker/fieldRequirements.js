import { getLinearizationMappings } from "../../tooltip/tooltipContext.js";
import { getPublicFields } from "../copyDatum.js";
import { fieldPath } from "../columnar/fields.js";
import { getMarkDatumRoots } from "../../marks/markDatumRoots.js";

/**
 * Root columns for one bound unit, before deciding whether its output is
 * exclusive. Named mode additionally needs every non-underscore root.
 * The set is independent of the public tree, which can be narrower.
 *
 * @param {import("../../view/unitView.js").default} unit
 * @param {import("./region.js").OutputRequest} [request]
 * @param {Set<string>} [fields] Shared by all readers of one output in this binding.
 * @returns {"*" | import("./region.js").Projection}
 */
export function unitFieldRequirements(unit, request, fields = new Set()) {
    const policy = getPublicFields(unit);
    if (policy.root.whole) return "*";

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
    const roots = getMarkDatumRoots(mark);
    if (roots === "*") return "*";
    for (const root of roots) fields.add(root);
    for (const root of policy.root.children.keys()) fields.add(root);

    /** @param {string} path */
    const add = (path) => fields.add(fieldPath(path)[0]);

    // Verify a visible genomic coordinate against its private partner
    // before suppressing duplicate tooltip rows.
    const { tooltip } = mark.properties;
    if (policy.named && tooltip !== null && tooltip !== false) {
        for (const [field, { chrom, pos }] of getLinearizationMappings(mark)) {
            if (!roots.has(field)) continue;
            if (!chrom.startsWith("_")) fields.add(pos);
            if (!pos.startsWith("_")) fields.add(chrom);
        }
    }

    for (const field of unit.getFacetFields() ?? []) add(field);

    // Domain requests already carry literal roots. Index requests carry paths.
    for (const domain of request?.domains ?? []) fields.add(domain.field);
    if (request?.index) {
        add(request.index.x);
        add(request.index.x2);
    }
    return { named: policy.named, fields };
}
