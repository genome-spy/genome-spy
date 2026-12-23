/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ValueDef}
 */
export function isValueDef(channelDef) {
    return channelDef && "value" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").FieldDefBase}
 */
export function isFieldDef(channelDef) {
    return channelDef && "field" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").DatumDef}
 */
export function isDatumDef(channelDef) {
    return channelDef && "datum" in channelDef;
}

/**
 * Returns true for direct channel definitions that participate in scale
 * resolution. Conditional wrappers must be unwrapped by the caller first.
 *
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ChannelDefWithScale}
 */
export function isChannelDefWithScale(channelDef) {
    return (
        isFieldDef(channelDef) ||
        isDatumDef(channelDef) ||
        isExprDef(channelDef) ||
        isChromPosDef(channelDef)
    );
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 */
export function findChannelDefWithScale(channelDef) {
    if (isValueDefWithCondition(channelDef)) {
        const condition = channelDef.condition;
        const conditions = Array.isArray(condition) ? condition : [condition];
        return conditions.find((condition) => isChannelDefWithScale(condition));
    } else {
        if (isChannelDefWithScale(channelDef)) {
            return channelDef;
        }
    }
}

/**
 * Returns true when an offset definition creates a discrete nested scale.
 * The scaled definition may be a field, datum, expression, or condition.
 *
 * @param {import("../spec/channel.js").OffsetDef | null | undefined} channelDef
 */
export function isNestedDiscreteOffsetDef(channelDef) {
    const scaleDef = channelDef && findChannelDefWithScale(channelDef);
    return (
        scaleDef != null &&
        scaleDef.type != "quantitative" &&
        scaleDef.scale !== null
    );
}

/**
 * @param {import("../view/unitView.js").default} view
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 */
export function getChannelDefWithScale(view, channel) {
    const channelDef = view.mark.encoding[channel];
    if (!Array.isArray(channelDef)) {
        const channelDefWithScale = findChannelDefWithScale(channelDef);
        if (channelDefWithScale) {
            return channelDefWithScale;
        }
    } else {
        throw new Error("Not a channel def with scale!");
    }

    throw new Error("Not a channel def with scale!");
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").TypeMixins<import("../spec/channel.js").Type>}
 */
export function isChannelDefWithType(channelDef) {
    return channelDef && "type" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ChromPosDef}
 */
export function isChromPosDef(channelDef) {
    return channelDef && "chrom" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ExprDef}
 */
export function isExprDef(channelDef) {
    return channelDef && "expr" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").FieldOrDatumDefWithCondition}
 */
export function isFieldOrDatumDefWithCondition(channelDef) {
    return (
        (isFieldDef(channelDef) || isDatumDef(channelDef)) &&
        "condition" in channelDef
    );
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ValueDefWithCondition}
 */
export function isValueDefWithCondition(channelDef) {
    return isValueDef(channelDef) && "condition" in channelDef;
}
