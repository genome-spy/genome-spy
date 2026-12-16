import { toPaintString } from "../immediate/markEncoding.js";
import { formatSvgNumber } from "./svgNumber.js";

/** @typedef {((datum: object) => import("../../spec/channel.js").Scalar) & {constant: boolean}} SvgAttributeSource */

/**
 * Moves constant presentation attributes to the mark group and returns an
 * encoder for the remaining data-dependent attributes. SVG presentation
 * attributes inherit without relying on CSS.
 *
 * @param {SVGGElement} group
 * @param {Record<string, {
 *     encoder: SvgAttributeSource,
 *     transform?: (value: import("../../spec/channel.js").Scalar) => string | number
 * }>} definitions
 */
export function createSvgAttributeEncoder(group, definitions) {
    const variableDefinitions = Object.entries(definitions).filter(
        ([name, definition]) => {
            if (definition.encoder.constant) {
                group.setAttribute(
                    name,
                    "" + encodeAttributeValue(definition, {})
                );
                return false;
            } else {
                return true;
            }
        }
    );

    return (/** @type {object} */ datum) =>
        Object.fromEntries(
            variableDefinitions.map(([name, definition]) => [
                name,
                encodeAttributeValue(definition, datum),
            ])
        );
}

/**
 * @param {{
 *     encoder: SvgAttributeSource,
 *     transform?: (value: import("../../spec/channel.js").Scalar) => string | number
 * }} definition
 * @param {object} datum
 */
function encodeAttributeValue(definition, datum) {
    const value = definition.encoder(datum);
    return definition.transform ? definition.transform(value) : "" + value;
}

/**
 * @param {SVGGElement} group
 * @param {Record<string, import("../../types/encoder.js").Encoder>} encoders
 * @param {number} [viewOpacity]
 * @param {number} [strokeScale]
 */
export function createSvgPaintEncoder(
    group,
    encoders,
    viewOpacity = 1,
    strokeScale = 1
) {
    return createSvgAttributeEncoder(group, {
        fill: { encoder: encoders.fill, transform: toPaintString },
        "fill-opacity": {
            encoder: encoders.fillOpacity,
            transform: (value) => +value * viewOpacity,
        },
        stroke: { encoder: encoders.stroke, transform: toPaintString },
        "stroke-opacity": {
            encoder: encoders.strokeOpacity,
            transform: (value) => +value * viewOpacity,
        },
        "stroke-width": {
            encoder: encoders.strokeWidth,
            transform: (value) => formatSvgNumber(+value * strokeScale),
        },
    });
}
