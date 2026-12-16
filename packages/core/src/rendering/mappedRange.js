import { getOffsetProperty } from "../encoder/encoder.js";
import { bisectLeft, bisectRight } from "d3-array";

/** The control points of straight and diagonal links stay inside the endpoint
 * rectangle. Keep the entire interval between the two displayed slices, since
 * a link can cross the viewport with both ends outside it.
 * @param {import("../view/unitView.js").default} unit
 * @param {number} count
 * @returns {[number,number] | undefined}
 */
export function mappedRange(unit, count) {
    const edge = unit.navigationEdge;
    if (
        !edge?.map ||
        edge.columns[0].length !== count ||
        !unit.layoutCoords ||
        unit.getMarkType() !== "link"
    )
        return;
    const props = /** @type {import("../spec/mark.js").LinkProps} */ (
        unit.mark.properties
    );
    const encoding = unit.mark.encoding;
    const size = constantValue(encoding.size);
    if (
        props.clip !== true ||
        props.clamp ||
        (props.linkShape !== "diagonal" && props.linkShape !== "line") ||
        typeof size !== "number" ||
        typeof props.minPickingSize !== "number" ||
        unit.usesSampleFacetRendering()
    )
        return;

    const x = edge.channels[0].startsWith("x");
    const length = x ? unit.layoutCoords.width : unit.layoutCoords.height;
    if (!(length > 0)) return;
    const padding = (Math.max(size, props.minPickingSize) + 4) / length;
    let start = count,
        end = 0;
    for (let i = 0; i < 2; i++) {
        const scale = edge.nodes[i].resolution.getScale();
        const offset = encoding[getOffsetProperty(edge.channels[i])];
        if (
            (offset && constantValue(offset) !== 0) ||
            scale.props.clamp ||
            scale.props.reverse
        )
            return;
        const [lo, hi] = /** @type {number[]} */ (scale.domain());
        const margin = (hi - lo) * padding;
        start = Math.min(start, bisectLeft(edge.columns[i], lo - margin));
        end = Math.max(end, bisectRight(edge.columns[i], hi + margin));
    }
    return [start, end];
}

/** @param {import("../spec/channel.js").ChannelDef} def */
function constantValue(def) {
    if (def && "value" in def && !("condition" in def)) return def.value;
}
