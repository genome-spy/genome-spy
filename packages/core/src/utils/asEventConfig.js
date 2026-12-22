/**
 * @param {import("../spec/parameter.js").SelectionConfig["on"]} eventType
 * @returns {import("../spec/parameter.js").EventConfig}
 */
export function asEventConfig(eventType) {
    if (typeof eventType === "string") {
        const m = eventType.match(/^([a-zA-Z]+)(?:\[(.+)\])?$/);
        if (!m) {
            throw new Error(`Invalid event type string: ${eventType}`);
        }
        const [, type, filter] = m;
        /** @type {import("../spec/parameter.js").EventConfig} */
        const eventSpec = {
            type: /** @type {import("../spec/parameter.js").DomEventType} */ (
                type
            ),
        };
        if (filter) {
            eventSpec.filter = filter;
        }
        return eventSpec;
    } else {
        return eventType;
    }
}
