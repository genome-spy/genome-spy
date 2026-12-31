/**
 * Themes are adapted from vega-themes (https://github.com/vega/vega-themes).
 * They are not generally exact matches, but are intended to provide a similar
 * look and feel.
 */

import { LOCUS_AXIS_DEFAULTS } from "./defaults/axisDefaults.js";
import { mergeConfigScopes } from "./mergeConfig.js";
import { defaultThemeColor } from "./defaultThemeColors.js";

/** @type {import("../spec/config.js").GenomeSpyConfig} */
const VEGALITE_THEME = {
    mark: {
        color: "#4c78a8",
    },
    point: {
        filled: false,
        size: 30,
    },
    rule: {
        color: "black",
    },
    text: {
        color: "black",
    },
    link: {
        color: "black",
    },
    header: {
        color: "black",
    },
    view: {
        continuousWidth: 300,
        continuousHeight: 300,
        step: 20,
        stroke: "#ddd",
        strokeWidth: 1,
    },
    axis: {
        grid: false,
        domain: true,
        tickColor: "gray",
        domainColor: "gray",
        gridColor: "#ddd",
        labelColor: "#333",
        titleColor: "black",
        titleFontSize: 11,
        titleFontWeight: "bold",
    },
    axisX: {
        tickCount: { expr: "ceil(axisLength / 40)" },
    },
    axisY: {
        tickCount: { expr: "ceil(axisLength / 40)" },
    },
    axisLocus: {
        // Locus labels need more space than ordinary ticks.
        tickCount: LOCUS_AXIS_DEFAULTS.tickCount,
        chromTickColor: "#989898",
        chromLabelColor: "black",
        chromGridColor: "gray",
    },
    legend: {
        symbolBaseStrokeColor: "#888",
        titleColor: "black",
        titleFontSize: 11,
        titleFontWeight: "bold",
    },
    style: {
        "group-title": {
            color: "black",
            fontSize: 13,
            fontWeight: "bold",
        },
        "group-subtitle": {
            color: "black",
            fontSize: 12,
        },
        "arrow-transcript": {
            color: "black",
        },
        "scrollbar-thumb": {
            fill: "gray",
        },
        "selection-brush": {
            stroke: "black",
        },
    },
    axisQuantitative: {
        grid: true,
    },
    scale: {
        nominalColorScheme: "tableau10",
        ordinalColorScheme: "blues",
        quantitativeColorScheme: "blues",
    },
    range: {
        heatmap: "yellowgreenblue",
        ramp: "blues",
        diverging: "blueorange",
    },
};

/**
 * Built-in themes. These can be selected with the `theme` property
 * in view specs.
 *
 * TODO: Vega themes include additional properties (for example legend config,
 * top-level background, and custom categorical range arrays) that are not yet
 * configurable through GenomeSpy's theme/config surface.
 *
 * `background` mirrors Vega(-Lite) theme shape. GenomeSpy uses it only for
 * root canvas clear color; subtree config resolution ignores it.
 *
 * @type {Record<import("../spec/config.js").BuiltInThemeName, import("../spec/config.js").GenomeSpyConfig & { background?: string}>}
 */
const BUILT_IN_THEME_DEFINITIONS = {
    genomespy: {
        mark: {
            color: "#4c78a8",
        },
        rule: {
            color: defaultThemeColor("foreground"),
        },
        text: {
            color: defaultThemeColor("foreground"),
        },
        link: {
            color: defaultThemeColor("foreground"),
        },
        header: {
            color: defaultThemeColor("foreground"),
        },
        axis: {
            labelColor: defaultThemeColor("foreground"),
            titleColor: defaultThemeColor("foreground"),
            domainColor: defaultThemeColor("stroke"),
            tickColor: defaultThemeColor("stroke"),
            gridColor: defaultThemeColor("grid"),
        },
        axisLocus: {
            chromTickColor: defaultThemeColor("chromosomeTick"),
            chromLabelColor: defaultThemeColor("foreground"),
            chromGridColor: defaultThemeColor("stroke"),
        },
        legend: {
            symbolBaseStrokeColor: defaultThemeColor("symbolStroke"),
        },
        style: {
            "arrow-transcript": {
                color: defaultThemeColor("foreground"),
            },
            "scrollbar-thumb": {
                fill: defaultThemeColor("stroke"),
            },
            "selection-brush": {
                stroke: defaultThemeColor("foreground"),
            },
            "gradient-selection-brush": {
                shadowColor: {
                    expr: "defaultThemeColors.background || 'white'",
                },
            },
        },
    },
    vegalite: VEGALITE_THEME,
    quartz: mergeConfigScopes([
        VEGALITE_THEME,
        {
            background: "#f9f9f9",
            view: {
                fill: "#f9f9f9",
            },
            mark: {
                color: "#ab5787",
            },
            point: {
                size: 30,
            },
            axis: {
                domainColor: "#979797",
                domainWidth: 0.5,
                gridWidth: 0.2,
                labelColor: "#979797",
                tickColor: "#979797",
                tickWidth: 0.2,
                titleColor: "#979797",
            },
            axisX: {
                grid: true,
                tickSize: 10,
            },
            axisY: {
                domain: false,
                grid: true,
                tickSize: 0,
            },
        },
    ]),
    dark: mergeConfigScopes([
        VEGALITE_THEME,
        {
            background: "#333",
            view: {
                fill: "#333",
                stroke: "#888",
            },
            title: {
                color: "#fff",
                subtitleColor: "#fff",
            },
            axis: {
                domainColor: "#fff",
                gridColor: "#888",
                tickColor: "#fff",
                labelColor: "#fff",
                titleColor: "#fff",
            },
            text: {
                color: "#fff",
            },
            rule: {
                color: "#fff",
            },
            link: {
                color: "#fff",
            },
            header: {
                color: "#fff",
            },
            axisLocus: {
                chromLabelColor: "#fff",
                chromTickColor: "#aaa",
                chromGridColor: "#888",
            },
            legend: {
                labelColor: "#fff",
                titleColor: "#fff",
            },
            style: {
                "group-title": { color: "#fff" },
                "group-subtitle": { color: "#fff" },
                "arrow-transcript": { color: "#fff" },
                "scrollbar-thumb": { fill: "#aaa" },
                "selection-brush": { stroke: "#fff" },
                "gradient-selection-brush": { shadowColor: "#333" },
            },
        },
    ]),
    fivethirtyeight: mergeConfigScopes([
        VEGALITE_THEME,
        {
            background: "#f0f0f0",
            view: {
                fill: "#f0f0f0",
            },
            mark: {
                color: "#30a2da",
            },
            point: {
                filled: true,
                shape: "circle",
            },
            axis: {
                domainColor: "#cbcbcb",
                grid: true,
                gridColor: "#cbcbcb",
                gridWidth: 1,
                labelColor: "#999",
                labelFontSize: 10,
                titleColor: "#333",
                tickColor: "#cbcbcb",
                tickSize: 10,
                titleFontSize: 14,
                titlePadding: 10,
                labelPadding: 4,
            },
            axisNominal: {
                grid: false,
            },
            axisOrdinal: {
                grid: false,
            },
            title: {
                anchor: "start",
                fontSize: 24,
                fontWeight: 600,
                offset: 20,
            },
        },
    ]),
    urbaninstitute: mergeConfigScopes([
        VEGALITE_THEME,
        {
            background: "#FFFFFF",
            view: {
                fill: "#FFFFFF",
                // Vega theme uses "transparent". GenomeSpy color channels are RGB-only,
                // so represent a transparent stroke via zero opacity.
                stroke: "#000000",
                strokeOpacity: 0,
            },
            mark: {
                color: "#1696d2",
            },
            point: {
                filled: true,
            },
            text: {
                font: "Lato",
                color: "#1696d2",
                size: 11,
                align: "center",
                fontWeight: 400,
            },
            title: {
                anchor: "start",
                fontSize: 18,
                font: "Lato",
            },
            axisX: {
                domain: true,
                domainColor: "#000000",
                domainWidth: 1,
                grid: false,
                labelFontSize: 12,
                labelFont: "Lato",
                labelAngle: 0,
                tickColor: "#000000",
                tickSize: 5,
                titleFontSize: 12,
                titlePadding: 10,
                titleFont: "Lato",
            },
            axisY: {
                domain: false,
                domainWidth: 1,
                grid: true,
                gridColor: "#DEDDDD",
                gridWidth: 1,
                labelFontSize: 12,
                labelFont: "Lato",
                labelPadding: 8,
                ticks: false,
                titleFontSize: 12,
                titlePadding: 10,
                titleFont: "Lato",
            },
        },
    ]),
};

/** @type {import("../spec/config.js").BuiltInThemeName[]} */
const BUILT_IN_THEME_NAMES =
    /** @type {import("../spec/config.js").BuiltInThemeName[]} */ (
        Object.keys(BUILT_IN_THEME_DEFINITIONS)
    );

/**
 * @param {import("../spec/config.js").BuiltInThemeName} name
 * @returns {import("../spec/config.js").GenomeSpyConfig}
 */
function getThemeConfig(name) {
    const config = { ...BUILT_IN_THEME_DEFINITIONS[name] };
    delete config.background;
    return /** @type {import("../spec/config.js").GenomeSpyConfig} */ (config);
}

/**
 * @param {import("../spec/config.js").BuiltInThemeName | import("../spec/config.js").BuiltInThemeName[] | undefined} selection
 * @returns {import("../spec/config.js").BuiltInThemeName[]}
 */
function resolveThemeNames(selection) {
    if (!selection) {
        return [];
    }

    const names = Array.isArray(selection) ? selection : [selection];
    const unknown = names.filter(
        (name) => !(name in BUILT_IN_THEME_DEFINITIONS)
    );
    if (unknown.length > 0) {
        throw new Error(
            'Unknown theme "' +
                unknown[0] +
                '". Available themes: ' +
                BUILT_IN_THEME_NAMES.join(", ")
        );
    }

    return names;
}

/**
 * @type {import("../spec/config.js").BuiltInThemeName}
 */
export const DEFAULT_THEME_NAME = "genomespy";

/**
 * @param {import("../spec/config.js").BuiltInThemeName} name
 * @returns {string | undefined}
 */
export function getBuiltInThemeBackground(name) {
    return BUILT_IN_THEME_DEFINITIONS[name].background;
}

/**
 * @param {import("../spec/config.js").BuiltInThemeName | import("../spec/config.js").BuiltInThemeName[] | undefined} selection
 * @returns {import("../spec/config.js").GenomeSpyConfig | undefined}
 */
export function resolveThemeSelection(selection) {
    const names = resolveThemeNames(selection);
    if (names.length == 0) {
        return undefined;
    }

    return /** @type {import("../spec/config.js").GenomeSpyConfig} */ (
        mergeConfigScopes(names.map((name) => getThemeConfig(name)))
    );
}
