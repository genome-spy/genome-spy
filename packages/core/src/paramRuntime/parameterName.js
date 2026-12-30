import { constants } from "vega-expression";

/**
 * Validates a parameter name. If the name is invalid, throws an error.
 * Otherwise, returns the name.
 *
 * @param {string} name
 * @returns {string} the name
 */
export function validateParameterName(name) {
    if (!/^[a-zA-Z_$][0-9a-zA-Z_$]*$/.test(name)) {
        throw new Error(
            "Invalid parameter name: " +
                name +
                ". Must be a valid JavaScript identifier."
        );
    }

    if (Object.hasOwn(constants, name)) {
        throw new Error(
            `Invalid parameter name: "${name}" is a built-in expression constant.`
        );
    }

    return name;
}
