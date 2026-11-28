import {
    isChannelDefWithScale,
    isChromPosDef,
    isDatumDef,
    isFieldDef,
    isPositionalChannel,
    getPrimaryChannel,
    isExprDef,
} from "../encoder/encoder.js";
import { group } from "d3-array";
import { invalidate } from "../utils/propertyCacher.js";
import { VISIT_SKIP } from "./view.js";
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
    /**
     * @typedef {import("../spec/channel.js").Channel} Channel
     * @typedef {import("../spec/channel.js").Encoding} Encoding
     */

    /** @type {import("../spec/transform.js").LinearizeGenomicCoordinateParams[]} */
    const transforms = [];

    /** @type {Record<string, any>} */
    const rewrittenEncoding = {};

    // Use mark.encoding so we see the same channel defs that encoders consume,
    // including inherited channels and mark defaults. Keep the configured
    // encoding too so we can avoid rewriting synthesized channels (e.g., x2
    // introduced by mark defaults/fixups).
    const encoding = view.mark.encoding;
    const configuredEncoding = view.getEncoding();

    /** @type {{ channel: Channel, chromPosDef: import("../spec/channel.js").ChromPosDef}[]} */
    const channelsAndChromPosDefs = [];

    // Optimize the number of transforms. Use only a single transform for positions
    // that share the chromosome field and channel.
    for (const [c, channelDef] of Object.entries(encoding)) {
        const channel = /** @type {Channel} */ (c);
        if (
            getPrimaryChannel(channel) !== channel &&
            !(channel in configuredEncoding)
        ) {
            continue;
        }

        if (
            isPositionalChannel(channel) &&
            !Array.isArray(channelDef) &&
            isChromPosDef(channelDef)
        ) {
            channelsAndChromPosDefs.push({ channel, chromPosDef: channelDef });
        }
    }

    // Nngh. group uses InternMap but doesn't have a way to define an interning function.
    // Have to use multi-level grouping.
    const grouped = group(
        channelsAndChromPosDefs,
        (d) => /** @type {"x" | "y"} */ (getPrimaryChannel(d.channel)),
        (d) => d.chromPosDef.chrom
    );

    for (const [primaryChan, chromAndStuff] of grouped.entries()) {
        for (const [chrom, chanChromPos] of chromAndStuff.entries()) {
            /** @type {string[]} */
            const pos = [];
            /** @type {string[]} */
            const as = [];
            /** @type {number[]} */
            const offset = [];

            for (const { channel, chromPosDef } of chanChromPos) {
                /** @param {string} str */
                const strip = (str) => str.replace(/[^A-Za-z0-9_]/g, "");
                const linearizedField = [
                    "_linearized_",
                    strip(chromPosDef.chrom),
                    "_",
                    strip(chromPosDef.pos),
                ].join("");

                // Prefer using the spec directly because getEncoding() returns inherited props too.
                // TODO: I think this is not robust enough. Needs more work...
                /** @type {Record<string, any>} */
                const currentEncoding =
                    view.spec.encoding?.[channel] ??
                    configuredEncoding[channel] ??
                    encoding[channel] ??
                    {};

                /** @type {Record<string, any>} */
                const newFieldDef = {
                    ...currentEncoding,
                    field: linearizedField,
                };
                delete newFieldDef.chrom;
                delete newFieldDef.pos;
                if (!newFieldDef.type && chromPosDef.type) {
                    newFieldDef.type = chromPosDef.type;
                }

                rewrittenEncoding[channel] = newFieldDef;

                pos.push(chromPosDef.pos);
                offset.push(chromPosDef.offset ?? 0);
                as.push(linearizedField);
            }

            transforms.push({
                type: "linearizeGenomicCoordinate",
                channel: primaryChan,
                chrom,
                pos,
                offset,
                as,
            });
        }
    }

    return transforms.length
        ? {
              transforms,
              rewrittenEncoding,
              /**
               * Should be called after the whole flow has been created in order to
               * not disrupt inheritance of encodings
               */
              rewrite: () => {
                  view.spec.encoding = {
                      ...view.spec.encoding,
                      ...rewrittenEncoding,
                  };
                  // This is so ugly...
                  // @ts-ignore
                  invalidate(view.mark, "encoding");
              },
          }
        : undefined;
}

/**
 * @param {import("./unitView.js").default} view
 * @param {Record<string, any>} [encoding]
 * @returns {import("../spec/transform.js").CompareParams}
 */
export function getCompareParamsForView(view, encoding) {
    const e = { ...view.getEncoding(), ...encoding }.x;
    const normalizedX = view.mark.encoding.x;
    if (isChannelDefWithScale(e)) {
        if (view.getScaleResolution("x")?.isZoomable()) {
            if (isFieldDef(e)) {
                // TODO: Don't sort if the data is already sorted.
                // The sort status should be tracked in the data flow.
                // For instance, genomic data is typically already sorted
                // by position within a chromosome (but not necessarily
                // across chromosomes).
                return isChannelDefWithScale(normalizedX) &&
                    "buildIndex" in normalizedX &&
                    normalizedX.buildIndex
                    ? { field: e.field }
                    : null;
            } else if (isDatumDef(e)) {
                // Nop
            } else if (isExprDef(e)) {
                // TODO: Support expr by inserting a Formula transform
                throw new Error(
                    "A zoomable x channel must be mapped to a field."
                );
            }
        }
    }
}
