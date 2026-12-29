import { InternMap } from "internmap";
import { isString } from "vega-util";
import latoRegular from "./Lato-Regular.json" with { type: "json" };
import getMetrics from "./bmFontMetrics.js";

const WEIGHTS = {
    thin: 100,
    light: 300,
    regular: 400,
    normal: 400,
    medium: 500,
    bold: 700,
    black: 900,
};

/** @type {FontKey} */
const DEFAULT_FONT_KEY = {
    family: "Lato",
    style: "normal",
    weight: 400,
};

/**
 * Loader for A-Frame fonts.
 *
 * See:
 * https://github.com/mattdesl/bmfont2json
 * https://github.com/etiennepinchon/aframe-fonts
 *
 *
 * @typedef {import("./bmFont.js").BMFont} BMFont
 * @typedef {import("./bmFontMetrics.js").BMFontMetrics} BMFontMetrics
 *
 * @typedef {"normal" | "italic"} FontStyle
 * @typedef {number} FontWeight
 *
 * @typedef {object} FontKey
 * @prop {string} family
 * @prop {FontStyle} style
 * @prop {FontWeight} weight
 *
 * @typedef {object} FontEntry
 * @prop {BMFontMetrics | undefined} metrics
 * @prop {string | undefined} bitmapUrl
 * @prop {import("../../../fonts/textMetrics.js").FontMeasurement} measurement
 *
 */
export default class BmFontManager {
    /**
     * @param {(bitmapUrl: string) => Promise<void>} [prepareBitmap]
     * @param {string} [defaultBitmapUrl]
     */
    constructor(prepareBitmap, defaultBitmapUrl) {
        this._prepareBitmap = prepareBitmap;

        this.fontRepository =
            "https://raw.githubusercontent.com/etiennepinchon/aframe-fonts/master/fonts/";

        /**
         * @type {Map<FontKey, FontEntry>}
         */
        this._fonts = new InternMap([], JSON.stringify);

        /** @type {Map<string, Promise<GoogleFontMetadataEntry[]>>} */
        this._metadataPromises = new Map();

        /** @type {Map<string, Promise<BMFontMetrics>>} */
        this._fontPromises = new Map();

        /** @type {Promise<void>[]} Keep track of overall font loading state */
        this._promises = [];

        const defaultBitmap =
            defaultBitmapUrl && prepareBitmap?.(defaultBitmapUrl);
        /** A default/fallback font to be used when font loading fails. */
        this._defaultFontEntry = /** @type {FontEntry} */ ({
            metrics: getMetrics(latoRegular),
            bitmapUrl: defaultBitmapUrl,
            measurement: undefined,
        });
        this._defaultFontEntry.measurement = this._createMeasurement(
            this._defaultFontEntry
        );
        if (defaultBitmap) {
            // Startup may abort before waitUntilReady attaches its handler.
            // Keep the original rejection available to readiness callers.
            defaultBitmap.catch(() => {});
            this._promises.push(defaultBitmap);
        }
        this._fonts.set(DEFAULT_FONT_KEY, this._defaultFontEntry);
    }

    async waitUntilReady() {
        await Promise.all(this._promises);
    }

    /**
     *
     * @param {string} family For example: "Lato"
     * @param {FontStyle} style
     * @param {FontWeight | keyof WEIGHTS} weight
     * @returns {FontEntry}
     */
    getFont(family = DEFAULT_FONT_KEY.family, style = "normal", weight = 400) {
        const key = normalizeFontKey(family, style, weight);
        let fontEntry = this._fonts.get(key);
        if (!fontEntry) {
            // Return and empty entry, load it asynchronously
            fontEntry = {
                metrics: undefined,
                bitmapUrl: undefined,
                measurement: undefined,
            };
            fontEntry.measurement = this._createMeasurement(fontEntry);
            this._fonts.set(key, fontEntry);

            this._promises.push(this._loadFontEntry(fontEntry, key));
        }

        return fontEntry;
    }

    /** @param {import("../../../fonts/textMetrics.js").FontConfig} config */
    requestFont(config) {
        return this.getFont(config.font, config.fontStyle, config.fontWeight)
            .measurement;
    }

    /** @param {FontEntry} entry */
    _createMeasurement(entry) {
        const getFontMetrics = () =>
            entry.metrics ?? this._defaultFontEntry.metrics;
        return {
            /** @type {import("../../../fonts/textMetrics.js").FontMeasurement["measureWidth"]} */
            measureWidth: (text, fontSize, prefix) =>
                getFontMetrics().measureWidth(text, fontSize, prefix),
            /** @param {number} fontSize */
            getHeight: (fontSize) => {
                const metrics = getFontMetrics();
                return (
                    ((metrics.capHeight + metrics.descent) /
                        metrics.common.base) *
                    fontSize
                );
            },
        };
    }

    /**
     *
     * @param {FontEntry} fontEntry An uninitialized font entry
     * @param {FontKey} key
     */
    async _loadFontEntry(fontEntry, key) {
        try {
            const metadataEntries = await this._loadMetadata(key.family);
            const filename = findFilename(metadataEntries, key);

            const urlBase =
                this.fontRepository +
                simplifyFamily(key.family) +
                "/" +
                filename.replace(/\.\w+/, "");
            fontEntry.bitmapUrl = urlBase + ".png";

            const metricsPromise = this._loadFont(urlBase + ".json");
            const bitmap = this._prepareBitmap?.(fontEntry.bitmapUrl);

            const [metrics] = await Promise.all([metricsPromise, bitmap]);
            fontEntry.metrics = metrics;
        } catch {
            console.warn(
                `Cannot load font: "${key.family}". Using the embedded default font.`
            );

            fontEntry.metrics = this._defaultFontEntry.metrics;
            fontEntry.bitmapUrl = this._defaultFontEntry.bitmapUrl;
        }
    }

    /**
     * @param {string} url
     */
    _loadFont(url) {
        let promise = this._fontPromises.get(url);
        if (!promise) {
            promise = fetch(url)
                .then((response) => {
                    if (!response.ok) {
                        throw new Error(
                            "Could not load font: " + response.status
                        );
                    }
                    return response;
                })
                .then((response) => response.json())
                .then((json) => getMetrics(/** @type {BMFont} */ (json)));

            this._fontPromises.set(url, promise);
        }
        return promise;
    }

    /**
     *
     * @param {string} family
     */
    _loadMetadata(family) {
        const dir = simplifyFamily(family);

        let promise = this._metadataPromises.get(dir);
        if (!promise) {
            const url = this.fontRepository + dir + "/METADATA.pb";
            promise = fetch(url)
                .then((response) => {
                    if (!response.ok) {
                        throw new Error(
                            "Could not load font metadata. Response status: " +
                                response.status +
                                ", url: " +
                                url
                        );
                    }
                    return response;
                })
                .then((response) => response.text())
                .then((text) => parseMetadataPb(text))
                .catch((error) => {
                    console.warn(error.message);
                    return /** @type {GoogleFontMetadataEntry[]} */ (undefined);
                });

            this._metadataPromises.set(dir, promise);
        }

        return promise;
    }

    getDefaultFont() {
        return this._defaultFontEntry;
    }
}

/**
 * @param {string} family
 * @param {FontStyle} style
 * @param {FontWeight | keyof WEIGHTS} weight
 * @returns {FontKey}
 */
function normalizeFontKey(family, style, weight) {
    return {
        family:
            family.toLowerCase() == "sans-serif"
                ? DEFAULT_FONT_KEY.family
                : family,
        style,
        weight: normalizeFontWeight(weight),
    };
}

/**
 * @param {FontWeight | keyof WEIGHTS} weight
 * @returns {FontWeight}
 */
function normalizeFontWeight(weight) {
    if (isString(weight)) {
        const numericWeight =
            WEIGHTS[/** @type {keyof WEIGHTS} */ (weight.toLowerCase())];
        if (!numericWeight) {
            throw new Error("Unknown font weight: " + weight);
        }

        return numericWeight;
    }

    return weight;
}

/**
 *
 * @param {string} family
 */
function simplifyFamily(family) {
    return family.toLowerCase().replaceAll(/[^\w]/g, "");
}

/**
 * A super-naive method for parsing METADATA.pb.
 * It's a text-format protobuf message, but I couldn't find a lightweight parser
 * for it.
 *
 * @typedef {object} GoogleFontMetadataEntry
 * @prop {string} name "Open Sans"
 * @prop {string} style "italic"
 * @prop {number} weight 400
 * @prop {string} filename "OpenSans-Italic.ttf"
 * @prop {string} post_script_name "OpenSans-Italic"
 * @prop {string} full_name "Open Sans Italic"
 * @prop {string} copyright "Digitized data copyright  2010-2011, Google Corporation."
 *
 * @param {string} metadata
 * @returns {GoogleFontMetadataEntry[]}
 */
function parseMetadataPb(metadata) {
    const lines = metadata.split("\n");

    /** @type {GoogleFontMetadataEntry[]} */
    const entries = [];

    /** @type {GoogleFontMetadataEntry} */
    let entry;

    for (const line of lines) {
        if (line.startsWith("fonts {")) {
            /** @type {GoogleFontMetadataEntry} */
            entry = {
                name: undefined,
                style: undefined,
                weight: undefined,
                filename: undefined,
                post_script_name: undefined,
                full_name: undefined,
                copyright: undefined,
            };
        }

        if (line.startsWith("}")) {
            entries.push(entry);
            entry = undefined;
        }

        if (entry) {
            let m = line.match(/^\s*([A-Za-z_]+):[ ]?"(.*)"$/);
            if (m) {
                const key = /** @type {keyof GoogleFontMetadataEntry}*/ (m[1]);
                // @ts-ignore
                entry[key] = m[2];
            }

            m = line.match(/^\s*([A-Za-z_]+):[ ]?(\d+)$/);
            if (m) {
                const key = /** @type {keyof GoogleFontMetadataEntry}*/ (m[1]);
                // @ts-ignore
                entry[key] = +m[2];
            }
        }
    }

    return entries;
}

/**
 * @param {GoogleFontMetadataEntry[]} metadataEntries
 * @param {FontKey} key
 */
function findFilename(metadataEntries, key) {
    /** @type {GoogleFontMetadataEntry}  */
    let closest;
    let closestDistance = Number.POSITIVE_INFINITY;

    for (const e of metadataEntries) {
        if (
            key.family.localeCompare(e.name, undefined, {
                sensitivity: "accent",
            }) != 0
        ) {
            continue;
        }

        if (key.style == e.style) {
            const distance = Math.abs(key.weight - e.weight);
            if (distance < closestDistance) {
                closestDistance = distance;
                closest = e;
            }
        }
    }

    return closest?.filename;
}
