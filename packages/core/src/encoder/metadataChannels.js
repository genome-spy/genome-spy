import { splitAccessPath } from "vega-util";

/**
 * Returns key fields used for point selections, if configured.
 *
 * @param {import("../spec/channel.js").Encoding} encoding
 * @returns {string[] | undefined}
 */
export function getEncodingKeyFields(encoding) {
    return getEncodingFieldDefs(encoding?.key, "key")?.map((def) => def.field);
}

/**
 * Returns search fields configured in encoding.search, if any.
 *
 * @param {import("../spec/channel.js").Encoding} encoding
 * @returns {string[] | undefined}
 */
export function getEncodingSearchFields(encoding) {
    return getEncodingFieldDefs(encoding?.search, "search")?.map(
        (def) => def.field
    );
}

/** @param {import("../spec/channel.js").Encoding} encoding */
export function getRetainedFieldDefs({ retain }) {
    return retain === "*" ? retain : getEncodingFieldDefs(retain, "retain");
}

/**
 * @param {import("../spec/channel.js").FieldDefWithoutScale | import("../spec/channel.js").FieldDefWithoutScale[] | undefined} channelDef
 * @param {"key" | "search" | "retain"} channelName
 * @returns {import("../spec/channel.js").FieldDefWithoutScale[] | undefined}
 */
export function getEncodingFieldDefs(channelDef, channelName) {
    if (channelDef == null) {
        return;
    }

    const definitions = Array.isArray(channelDef) ? channelDef : [channelDef];
    if (definitions.length === 0) {
        throw new Error(
            "The " + channelName + " channel array must not be empty."
        );
    }

    for (const definition of definitions) {
        if (
            !definition ||
            typeof definition !== "object" ||
            !("field" in definition)
        ) {
            throw new Error(
                "The " +
                    channelName +
                    " channel must be a field definition or an array of field definitions."
            );
        }

        const fieldName = definition.field;
        if (
            typeof fieldName !== "string" ||
            !splitAccessPath(fieldName).length
        ) {
            throw new Error(
                "The " +
                    channelName +
                    " channel field definition must include a string field name."
            );
        }
    }

    return definitions;
}
