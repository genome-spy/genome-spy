import { fetchJson } from "./utils/fetchUtils.js";
import inferSpecBaseUrl from "./utils/inferSpecBaseUrl.js";

export { getSpecErrorLocation } from "./utils/specError.js";

/**
 * Loads a JSON specification and infers its base URL when omitted.
 *
 * @param {string} url
 */
export async function loadSpec(url) {
    let spec;

    try {
        spec = /** @type {any} */ (await fetchJson(url));
    } catch (e) {
        throw new Error(
            `Could not load or parse configuration: ${url}, reason: ${e.message}`,
            { cause: e }
        );
    }

    if (!spec.baseUrl) {
        spec.baseUrl = inferSpecBaseUrl(url);
    }

    return spec;
}
