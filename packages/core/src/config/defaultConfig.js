import {
    ARROW_MARK_DEFAULTS,
    ARROW_STYLE_DEFAULTS,
    LINK_MARK_DEFAULTS,
    RIBBON_MARK_DEFAULTS,
    MARK_DEFAULTS,
    POINT_MARK_DEFAULTS,
    RECT_MARK_DEFAULTS,
    RULE_MARK_DEFAULTS,
    TICK_MARK_DEFAULTS,
    TEXT_MARK_DEFAULTS,
} from "./defaults/markDefaults.js";
import {
    AXIS_DEFAULTS,
    AXIS_STYLE_DEFAULTS,
    AXIS_X_DEFAULTS,
    AXIS_Y_DEFAULTS,
    LOCUS_AXIS_DEFAULTS,
} from "./defaults/axisDefaults.js";
import {
    LEGEND_DEFAULTS,
    LEGEND_STYLE_DEFAULTS,
    LEGEND_TRACK_DEFAULTS,
} from "./defaults/legendDefaults.js";
import { RANGE_DEFAULTS, SCALE_DEFAULTS } from "./defaults/scaleDefaults.js";
import {
    TITLE_DEFAULTS,
    TITLE_STYLE_DEFAULTS,
} from "./defaults/titleDefaults.js";
import { VIEW_DEFAULTS } from "./defaults/viewDefaults.js";

/** @type {import("../spec/config.js").GenomeSpyConfig} */
export const INTERNAL_DEFAULT_CONFIG = {
    view: VIEW_DEFAULTS,

    mark: MARK_DEFAULTS,
    point: POINT_MARK_DEFAULTS,
    rect: RECT_MARK_DEFAULTS,
    arrow: ARROW_MARK_DEFAULTS,
    rule: RULE_MARK_DEFAULTS,
    tick: TICK_MARK_DEFAULTS,
    text: TEXT_MARK_DEFAULTS,
    link: LINK_MARK_DEFAULTS,
    ribbon: RIBBON_MARK_DEFAULTS,

    axis: AXIS_DEFAULTS,
    axisX: AXIS_X_DEFAULTS,
    axisY: AXIS_Y_DEFAULTS,
    axisLocus: LOCUS_AXIS_DEFAULTS,
    legend: LEGEND_DEFAULTS,
    legendTrack: LEGEND_TRACK_DEFAULTS,

    scale: SCALE_DEFAULTS,
    range: RANGE_DEFAULTS,

    title: TITLE_DEFAULTS,
    style: {
        ...TITLE_STYLE_DEFAULTS,
        ...AXIS_STYLE_DEFAULTS,
        ...LEGEND_STYLE_DEFAULTS,
        ...ARROW_STYLE_DEFAULTS,
        separator: {
            size: 1,
            color: "#ccc",
            opacity: 1,
            strokeDash: [4, 4],
            strokeCap: "butt",
        },
        "scrollbar-thumb": {
            fill: "#b0b0b0",
            fillOpacity: 0.6,
            stroke: "white",
            strokeWidth: 1,
            strokeOpacity: 1,
            cornerRadius: 5,
        },
        "selection-brush": {
            fill: "#808080",
            fillOpacity: 0.05,
            stroke: "black",
            strokeWidth: 1,
            strokeOpacity: 0.2,
        },
    },
};
