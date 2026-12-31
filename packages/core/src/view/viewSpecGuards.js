import { isArray, isObject, isString } from "vega-util";

/**
 * @param {unknown} value
 * @returns {value is import("../spec/view.js").ContentViewportSizeDef}
 */
export function isContentViewport(value) {
    return isObject(value) && "basis" in value && value.basis === "content";
}

/**
 *
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").UnitSpec}
 */
export function isUnitSpec(spec) {
    return "mark" in spec && (isString(spec.mark) || isObject(spec.mark));
}

/**
 *
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").LayerSpec}
 */
export function isLayerSpec(spec) {
    return "layer" in spec && isObject(spec.layer);
}

/**
 * @param {object} spec
 * @returns {spec is import("../spec/view.js").MultiscaleSpec}
 */
export function isMultiscaleSpec(spec) {
    return "multiscale" in spec && isArray(spec.multiscale);
}

/**
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").UnitSpec | import("../spec/view.js").LayerSpec | import("../spec/view.js").MultiscaleSpec}
 */
export function isLayerableSpec(spec) {
    return isUnitSpec(spec) || isLayerSpec(spec) || isMultiscaleSpec(spec);
}

/**
 *
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").FacetSpec}
 */
export function isFacetSpec(spec) {
    return (
        "facet" in spec &&
        isObject(spec.facet) &&
        "spec" in spec &&
        isObject(spec.spec)
    );
}

/**
 *
 * @param {object} spec
 * @returns {spec is import("../spec/view.js").ImportSpec}
 */
export function isImportSpec(spec) {
    return "import" in spec;
}

/**
 *
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").VConcatSpec}
 */
export function isVConcatSpec(spec) {
    return "vconcat" in spec && isArray(spec.vconcat);
}

/**
 *
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").HConcatSpec}
 */
export function isHConcatSpec(spec) {
    return "hconcat" in spec && isArray(spec.hconcat);
}

/**
 * The channel aligned across a stack, independent of scale or axis sharing.
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {"x" | "y" | undefined}
 */
export function getAlignedChannel(spec) {
    return isVConcatSpec(spec) ? "x" : isHConcatSpec(spec) ? "y" : undefined;
}

/**
 *
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").ConcatSpec}
 */
export function isConcatSpec(spec) {
    return "concat" in spec && isArray(spec.concat);
}

/**
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").AnyConcatSpec}
 */
export function isAnyConcatSpec(spec) {
    return isVConcatSpec(spec) || isHConcatSpec(spec) || isConcatSpec(spec);
}

/**
 * @param {import("../spec/view.js").ViewSpec} spec
 * @returns {spec is import("../spec/view.js").SurroundSpec}
 */
export function isSurroundSpec(spec) {
    return "surround" in spec && isObject(spec.surround) && "spec" in spec;
}
