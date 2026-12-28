import { getDirectory } from "@genome-spy/core/utils/url.js";

/**
 * Bookmark bases are directories even without a trailing slash. A leading
 * slash on the file path supplies the separator instead of resetting the path.
 * @param {string | undefined} baseUrl
 * @param {string} url
 */
export function resolveRemoteBookmarkUrl(baseUrl, url) {
    if (baseUrl && !URL.canParse(url) && !url.startsWith("//")) {
        const separator =
            baseUrl.endsWith("/") || url.startsWith("/") ? "" : "/";
        url = baseUrl + separator + url;
    }

    // Preserve the protocol used by the previous bookmark loader.
    if (url.startsWith("//")) url = "http:" + url;
    const { protocol } = new URL(url, document.baseURI);
    if (!["http:", "https:", "data:"].includes(protocol)) {
        throw new Error("Unsupported bookmark URL scheme: " + protocol);
    }
    return url;
}

/**
 * Relative assets in bookmark notes use the directory of the requested file.
 * @param {string} url Resolved bookmark file URL.
 */
export function getRemoteBookmarkBaseUrl(url) {
    // Data URLs have no directory. Let the caller use the spec base.
    if (/^data:/i.test(url)) return undefined;
    return getDirectory(url.split(/[?#]/, 1)[0]);
}
