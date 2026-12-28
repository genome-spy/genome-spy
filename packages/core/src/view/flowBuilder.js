import {
    isPositionalChannel,
    isSecondaryChannel,
    isRibbonEndChannel,
    getPrimaryChannel,
} from "../encoder/channels.js";
import {
    isChannelDefWithScale,
    isChromPosDef,
    isFieldDef,
    isExprDef,
} from "../encoder/channelDef.js";
import { invalidate } from "../utils/propertyCacher.js";
import { VISIT_SKIP } from "./visit.js";
import { isFacetSpec } from "./viewSpecGuards.js";

/** @param {import("../spec/transform.js").TransformParams} params */
export function validateFacetTransform(params) {
    if (params.type === "collect" && params.groupby?.length) {
        throw new Error(
            "collect.groupby cannot repartition inherited facet data."
        );
    }
    if (
        [
            "displace1d",
            "filterScoredLabels",
            "packLegendLabels",
            "axisLabelLayout",
        ].includes(params.type)
    ) {
        throw new Error(
            `Transform "${params.type}" does not support inherited facet data.`
        );
    }
}

/**
 * An explicit data source overrides the surrounding facet execution scope.
 * Layout ancestry alone also includes child-owned and auxiliary data.
 *
 * @param {import("./view.js").default} view
 * @returns {boolean}
 */
export function inheritsFacetData(view) {
    for (const ancestor of view.getDataAncestors()) {
        if (ancestor !== view && isFacetSpec(ancestor.spec)) {
            return true;
        }
        if (ancestor.spec.data) {
            return false;
        }
    }
    return false;
}

/**
 * @param {import("./view.js").default} root
 * @param {(view: import("./view.js").default) => boolean} [viewFilter]
 * @returns {import("./view.js").default[]}
 */
export function collectSubtreeViews(root, viewFilter) {
    if (!viewFilter) {
        return root.getDescendants();
    }

    /** @type {import("./view.js").default[]} */
    const views = [];
    root.visit((view) => {
        if (!viewFilter(view)) {
            return VISIT_SKIP;
        }
        views.push(view);
    });
    return views;
}

/**
 * Changes the ChromPos channelDefs into FieldDefs and returns
 * the linearization transform parameters that should be inserted into
 * the data flow.
 *
 * @param {import("./unitView.js").default} view
 */
export function linearizeLocusAccess(view) {
    /** @typedef {import("../spec/transform.js").LinearizeGenomicCoordinateParams & {pos: string[], offset: number[], as: string[], forMark: true}} Linearize */

    /** @type {{resolution: import("../scales/scaleResolution.js").default, spec: Linearize}[]} */
    const transforms = [];
    /** @type {Record<string, any>} */
    const rewrittenEncoding = {};
    const configured = view.getEncoding();

    /** @param {string} field */
    const strip = (field) => field.replace(/[^A-Za-z0-9_]/g, "");

    for (const [channel, def] of Object.entries(view.mark.encoding)) {
        // Leave implicit secondary endpoints to mark normalization.
        if (
            !isPositionalChannel(channel) ||
            Array.isArray(def) ||
            !isChromPosDef(def) ||
            (isSecondaryChannel(channel) && !configured[channel])
        )
            continue;

        const { chrom, pos, offset } = def;
        const suffix = view.neighborScales.size || offset ? "_" + channel : "";
        const field = `_linearized_${strip(chrom)}_${strip(pos ?? "")}${suffix}`;
        /** @type {Record<string, any>} */
        const rewritten = { ...(configured[channel] ?? def), field };
        delete rewritten.chrom;
        delete rewritten.pos;
        if (def.type && !isRibbonEndChannel(channel))
            rewritten.type ??= def.type;
        rewrittenEncoding[channel] = rewritten;

        // Only batch positions using the same assembly mapping.
        const resolution = view.getEncodingScaleResolution(channel);
        let transform = transforms.find(
            (t) => t.spec.chrom === chrom && t.resolution === resolution
        );
        if (!transform) {
            transform = {
                resolution,
                spec: {
                    type: "linearizeGenomicCoordinate",
                    forMark: true,
                    channel: /** @type {"x" | "y"} */ (
                        getPrimaryChannel(channel)
                    ),
                    chrom,
                    pos: [],
                    offset: [],
                    as: [],
                },
            };
            transforms.push(transform);
        }
        transform.spec.pos.push(pos);
        transform.spec.offset.push(offset ?? 0);
        transform.spec.as.push(field);
    }

    if (!transforms.length) return;
    return {
        transforms,
        rewrittenEncoding,
        // Defer rewriting until the whole flow has read inherited encodings.
        rewrite() {
            view.spec.encoding = {
                ...view.spec.encoding,
                ...rewrittenEncoding,
            };
            invalidate(view.mark, "encoding");
        },
    };
}

/**
 * @param {import("./unitView.js").default} view
 * @param {Record<string, any>} [encoding]
 * @returns {import("../spec/transform.js").CompareParams}
 */
export function getCompareParamsForView(view, encoding) {
    const e = { ...view.getEncoding(), ...encoding }.x;
    if (
        !isChannelDefWithScale(e) ||
        view.hasMixedScales("x") ||
        !view.getEncodingScaleResolution("x")?.isZoomable()
    ) {
        return;
    }
    const normalizedX = view.mark.encoding.x;
    const buildIndex =
        isChannelDefWithScale(normalizedX) && "buildIndex" in normalizedX
            ? normalizedX.buildIndex
            : undefined;
    if (buildIndex === false) {
        return null;
    }
    if (isFieldDef(e)) {
        return buildIndex ? { field: e.field } : null;
    }
    if (isExprDef(e)) {
        throw new Error(
            "An indexed zoomable x channel must be mapped to a field."
        );
    }
}
