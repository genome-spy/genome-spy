import Mark from "./mark.js";
import { annotateGapPeers, fixFill, fixStroke } from "./markUtils.js";
import { isValueDef } from "../encoder/encoder.js";
import { inheritSpecOrigin } from "../utils/specOrigin.js";
import ViewError from "../view/viewError.js";

/** @extends {Mark<import("../spec/mark.js").RibbonProps>} */
export default class RibbonMark extends Mark {
    /** @returns {import("./mark.js").HitTestMode} */
    get defaultHitTestMode() {
        return "endpoints";
    }

    /** @returns {import("../spec/channel.js").Channel[]} */
    getSupportedChannels() {
        return [
            ...super.getSupportedChannels(),
            "x2",
            "y2",
            "xEnd",
            "x2End",
            "yEnd",
            "y2End",
            "x2Offset",
            "y2Offset",
            "fill",
            "fillOpacity",
            "stroke",
            "strokeOpacity",
            "strokeWidth",
        ];
    }

    /** @param {import("../spec/channel.js").Encoding} encoding */
    fixEncoding(encoding) {
        const { orient } = this.properties;
        const view = this.unitView;
        if ("mapNavigation" in view.spec && view.spec.mapNavigation) {
            throw new ViewError(
                "mapNavigation requires corresponding points and cannot map ribbon intervals.",
                view
            ).withSpecLocation(view.spec, ["mapNavigation"]);
        }
        if (orient !== "vertical" && orient !== "horizontal")
            throw new ViewError("Invalid ribbon orientation.", view);
        const vertical = orient === "vertical";
        const axis = vertical ? "x" : "y";

        const configured = view.getEncoding();
        for (const start of /** @type {const} */ (["x", "x2", "y", "y2"])) {
            const end = /** @type {const} */ (`${start}End`);
            const first = encoding[start];
            const last = encoding[end];
            if (start[0] !== axis) {
                if (last)
                    throw new ViewError(
                        `A ${orient} ribbon cannot use ${end}.`,
                        view
                    ).withSpecLocation(view.spec, ["encoding", end]);
                continue;
            }
            if (!first || !last) {
                throw new ViewError(
                    `A ${orient} ribbon requires ${start} and ${end}.`,
                    view
                ).withSpecLocation(view.spec, [
                    "encoding",
                    first ? end : start,
                ]);
            }

            // Neighbor binding adds the resolved type after validation.
            const authored = configured[end];
            if (
                "scale" in authored ||
                "axis" in authored ||
                "type" in authored ||
                isValueDef(first) !== isValueDef(last)
            ) {
                throw new ViewError(
                    `${end} must use the coordinate system of ${start}.`,
                    view
                ).withSpecLocation(view.spec, ["encoding", end]);
            }
            const primary = encoding[axis];
            const type =
                ("type" in first && first.type) ||
                ("type" in primary && primary.type);
            if (type === "locus" || type === "index") {
                annotateGapPeers(encoding, start, end, type);
                for (const channel of [start, end]) {
                    const def = encoding[channel];
                    Object.assign(encoding, {
                        [channel]: inheritSpecOrigin(def, { ...def, band: 0 }),
                    });
                }
            }
        }

        if (vertical) {
            encoding.y ??= { value: 1 };
            encoding.y2 ??= { value: 0 };
        } else {
            encoding.x ??= { value: 0 };
            encoding.x2 ??= { value: 1 };
        }

        // The two-start x index can cull visible ends and reorder overlapping flows.
        encoding.x = inheritSpecOrigin(encoding.x, {
            ...encoding.x,
            buildIndex: false,
        });
        fixStroke(encoding, this.properties.filled);
        fixFill(encoding, this.properties.filled);
        delete encoding.color;
        delete encoding.opacity;
        return encoding;
    }
}
