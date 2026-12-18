/**
 * @typedef {object} AuxiliaryDataInput
 * @prop {import("../../spec/data.js").Data} data
 * @prop {import("../../spec/transform.js").TransformParams[]} transforms
 */

/**
 * Tests whether a lookup uses its current input batch as the lookup table.
 *
 * @param {import("../../spec/transform.js").LookupParams} params
 */
export function isSelfLookup(params) {
    return "source" in params.from && params.from.source == "input";
}

/**
 * @param {import("../../spec/transform.js").TransformParamsBase} params
 */
export function hasAuxiliaryDataInput(params) {
    return (
        (params.type == "lookup" &&
            !isSelfLookup(
                /** @type {import("../../spec/transform.js").LookupParams} */ (
                    params
                )
            )) ||
        params.type == "coordinateLookup" ||
        params.type == "cross"
    );
}

/**
 * Returns the source branch required by a transform, if any.
 *
 * @param {import("../../spec/transform.js").TransformParams} params
 * @returns {AuxiliaryDataInput | undefined}
 */
export function getAuxiliaryDataInput(params) {
    if (params.type == "lookup") {
        const lookup =
            /** @type {import("../../spec/transform.js").LookupParams} */ (
                params
            );
        if (isSelfLookup(lookup)) {
            return;
        }
        if ("lazy" in lookup.from && lookup.from.lazy.type !== "axisGenome") {
            throw new Error(
                "Lookup tables cannot use lazy data sources other than axisGenome."
            );
        }
        return {
            data: /** @type {import("../../spec/data.js").DataSource} */ (
                lookup.from
            ),
            transforms: [],
        };
    } else if (params.type == "coordinateLookup") {
        const lookup =
            /** @type {import("../../spec/transform.js").CoordinateLookupParams} */ (
                params
            );
        const { lazy } = lookup.from.data;
        if ("metadataParam" in lazy && lazy.metadataParam !== undefined) {
            throw new Error(
                "metadataParam requires the view's main data source."
            );
        }
        return {
            data: lookup.from.data,
            transforms: validateSideTransforms(lookup.from.transform ?? []),
        };
    } else if (params.type == "cross") {
        const cross =
            /** @type {import("../../spec/transform.js").CrossParams} */ (
                params
            );
        if ("lazy" in cross.from.data) {
            throw new Error("Cross cannot use lazy foreign data.");
        }
        return {
            data: cross.from.data,
            transforms: validateSideTransforms(cross.from.transform ?? []),
        };
    }
}

/** @param {import("../../spec/transform.js").TransformParams[]} transforms */
function validateSideTransforms(transforms) {
    if (transforms.some(hasAuxiliaryDataInput)) {
        throw new Error(
            "Transforms with side inputs cannot be used in a side-input transform pipeline."
        );
    }
    return transforms;
}
