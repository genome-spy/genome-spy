import { createEventFilterFunction } from "./expression.js";

export { asEventConfig } from "./asEventConfig.js";

/**
 * @typedef {import("./interactionEvent.js").InteractionUiEvent} InteractionUiEvent
 */

/**
 * @param {import("../spec/parameter.js").EventConfig | undefined} eventConfig
 * @param {import("../types/embedApi.js").SpecLocation} [location]
 * @returns {(event: InteractionUiEvent) => boolean}
 */
export function createEventPredicate(eventConfig, location) {
    return eventConfig?.filter
        ? createEventFilterFunction(eventConfig.filter, location)
        : () => true;
}

/**
 * @param {import("../paramRuntime/viewParamRuntime.js").default} runtime
 * @param {Partial<Record<"on" | "clear" | "zoom", unknown>> | undefined} config Authored interaction config, before shorthand normalization.
 * @param {"on" | "clear" | "zoom"} key
 */
export function getEventFilterLocation(runtime, config, key) {
    return runtime.getSpecLocation(config, [
        key,
        ...(typeof config?.[key] === "object" ? ["filter"] : []),
    ]);
}

/**
 * @template {import("../spec/parameter.js").EventConfig} T
 * @param {T} eventConfig
 * @param {string[]} allowedTypes
 * @param {string} message
 * @returns {T}
 */
export function validateEventType(eventConfig, allowedTypes, message) {
    if (!allowedTypes.includes(eventConfig.type)) {
        throw new Error(message);
    }

    return eventConfig;
}
