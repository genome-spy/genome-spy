import { pointStrokeAlign } from "../../marks/point.js";
import RasterMark from "../../marks/raster.js";
import { readNumericRasterCell } from "../../data/rasterTile.js";
import { physicalIndex, rowCount } from "../../data/columnar/block.js";
import {
    bindField,
    fieldPath,
    getDenseFlatColumn,
    getDictionaryColumn,
} from "../../data/columnar/fields.js";
import { createCategoryIndexer } from "../../selection/categorySelection.js";
import { finiteNumber } from "../../encoder/accessor.js";
import { getResolvedTriangleDirection } from "../../view/triangleProjection.js";
import {
    collectAppearanceSelections,
    isSelectionActive,
} from "../../selection/selection.js";
import { resolveCategoryInput } from "../../selection/categorySelection.js";
import { collectSamplingSelections } from "../../selection/selectionPredicateTree.js";
import { cssColorToRgba, packCssColor } from "../color.js";
import { format as numberFormat } from "d3-format";
import { hasGroupingGaps } from "../../genome/indexGapMapping.js";
import { getGapPeer, isMarkClamped } from "../../marks/markUtils.js";
import { rgba8Unorm } from "@genome-spy/webgpu-renderer";
import {
    packHighPrecisionU32Array,
    packHighPrecisionU32ArrayInto,
} from "@genome-spy/webgpu-renderer/high-precision";
import { pointMark } from "@genome-spy/webgpu-renderer/marks/point";
import { rectMark } from "@genome-spy/webgpu-renderer/marks/rect";
import { rasterMark } from "@genome-spy/webgpu-renderer/marks/raster";
import { ruleMark } from "@genome-spy/webgpu-renderer/marks/rule";
import { linkMark } from "@genome-spy/webgpu-renderer/marks/link";
import {
    ARROW_DIRECTIONS,
    arrowMark,
} from "@genome-spy/webgpu-renderer/marks/arrow";
import { textMark } from "@genome-spy/webgpu-renderer/marks/text";
import { bandScale } from "@genome-spy/webgpu-renderer/scales/band";
import { identityScale } from "@genome-spy/webgpu-renderer/scales/identity";
import { indexScale } from "@genome-spy/webgpu-renderer/scales/index";
import { logScale } from "@genome-spy/webgpu-renderer/scales/log";
import { linearScale } from "@genome-spy/webgpu-renderer/scales/linear";
import { ordinalScale } from "@genome-spy/webgpu-renderer/scales/ordinal";
import { powScale } from "@genome-spy/webgpu-renderer/scales/pow";
import { quantizeScale } from "@genome-spy/webgpu-renderer/scales/quantize";
import { sqrtScale } from "@genome-spy/webgpu-renderer/scales/sqrt";
import { symlogScale } from "@genome-spy/webgpu-renderer/scales/symlog";
import { thresholdScale } from "@genome-spy/webgpu-renderer/scales/threshold";

import { isLargeIndexDomain } from "../../scales/indexLikeDomainUtils.js";
import { isExprRef } from "../../paramRuntime/paramUtils.js";
import { resolveSemanticPointRange } from "./semanticPointRange.js";
import {
    getEncoderDataAccessor,
    getPrimaryChannel,
    isChannelWithScale,
    isDatumDef,
    isValueDef,
} from "../../encoder/encoder.js";
import { measurePerformance } from "../../debug/performanceProfiler.js";

/** @typedef {import("./webGpuMarkData.js").ColumnarMarkData} MarkData */
/** @typedef {import("../../types/encoder.js").Accessor} Accessor */
/** @typedef {import("../../spec/channel.js").Scalar} Scalar */

/** @type {WeakMap<import("../../marks/mark.js").default, Map<string, {param: string, input: string, membership: boolean}>>} */
const CATEGORY_SELECTION_BINDINGS = new WeakMap();

/** @type {WeakMap<import("../../marks/mark.js").default, Map<string, 1|2|4>>} */
const CATEGORY_SERIES_WIDTHS = new WeakMap();

export const POINT_SERIES_SHARING_MIN_COUNT = 10_001;

/** @typedef {Float32Array | Uint8Array | Uint16Array | Uint32Array} SharedArray */
/** @type {WeakMap<object, WeakMap<object, Map<object, WeakRef<SharedArray>>>>} */
const preparedSeries = new WeakMap();
/** @type {WeakMap<object, ReturnType<typeof createCategoryIndexer>>} */
const projectedCategoryIndexers = new WeakMap();

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @param {Accessor} accessor
 * @param {typeof getDictionaryColumn | typeof getDenseFlatColumn} getColumn
 */
function shareableColumn(mark, data, accessor, getColumn) {
    if (
        data.length < POINT_SERIES_SHARING_MIN_COUNT ||
        data.blocks.length !== 1 ||
        mark.getType() !== "point"
    )
        return;
    const binding = accessor.fieldBinding;
    if (!binding) return;
    const path = fieldPath(binding.field);
    if (path.length === 1) return getColumn(data.blocks[0], path[0]);
}

/** @param {MarkData} data @param {object} column */
function preparedColumn(data, column) {
    let orders = preparedSeries.get(column);
    if (!orders) preparedSeries.set(column, (orders = new WeakMap()));
    const order = data.blocks[0].selection ?? column;
    let encodings = orders.get(order);
    if (!encodings) orders.set(order, (encodings = new Map()));
    return encodings;
}

/**
 * Keep the ordinary renderer's mark-local alias layout stable.
 * @template {SharedArray} T
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {T} array
 * @returns {T}
 */
function independentSeries(mark, channel, array) {
    for (const [name, entry] of SERIES_CACHE.get(mark)?.channels ?? []) {
        if (name !== channel && entry.series === array) {
            return /** @type {T} */ (array.slice());
        }
    }
    return array;
}

/**
 * @template {Float32Array | Uint32Array} T
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {Accessor} accessor
 * @param {object} format
 * @param {() => T} create
 * @returns {T}
 */
function prepareScalarSeries(mark, channel, data, accessor, format, create) {
    const column = shareableColumn(mark, data, accessor, getDenseFlatColumn);
    if (!column) return create();
    const cache = preparedColumn(data, column);
    let array = /** @type {T | undefined} */ (cache.get(format)?.deref());
    if (!array) {
        array = create();
        cache.set(format, new WeakRef(array));
    }
    return independentSeries(mark, channel, array);
}

/** Values evaluated by Core can depend on scales without a renderer scale slot.
 * @type {WeakMap<object, import("../../scales/scaleResolution.js").default | undefined>}
 */
const SCALE_DEPENDENT_VALUES = new WeakMap();

/** @param {object} channel */
export function isWebGpuScaleDependentValue(channel) {
    return SCALE_DEPENDENT_VALUES.has(channel);
}

/** @param {object} channel */
export function getWebGpuChannelResolution(channel) {
    return SCALE_DEPENDENT_VALUES.get(channel);
}

/** @param {import("../../marks/mark.js").default} mark @param {string} slot */
export function getWebGpuCategorySelectionBinding(mark, slot) {
    return CATEGORY_SELECTION_BINDINGS.get(mark)?.get(slot);
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} param
 * @param {string} input
 * @param {boolean} [membership]
 */
function categorySelectionSlot(mark, param, input, membership = false) {
    let bindings = CATEGORY_SELECTION_BINDINGS.get(mark);
    if (!bindings) {
        bindings = new Map();
        CATEGORY_SELECTION_BINDINGS.set(mark, bindings);
    }
    for (const [slot, binding] of bindings) {
        if (binding.param === param && binding.input === input) {
            binding.membership ||= membership;
            return slot;
        }
    }
    let index = bindings.size;
    let slot;
    do {
        slot = "__categorySelection" + index++;
    } while (
        mark.unitView.paramRuntime.findConfiguredParam(slot) ||
        bindings.has(slot)
    );
    bindings.set(slot, { param, input, membership });
    return slot;
}

const SHAPE_NAMES = [
    "circle",
    "square",
    "cross",
    "diamond",
    "triangle-up",
    "triangle-right",
    "triangle-down",
    "triangle-left",
    "tick-up",
    "tick-right",
    "tick-down",
    "tick-left",
    "x",
    "+",
];

const ALIGN_CODES = new Map([
    ["left", 0],
    ["center", 1],
    ["right", 2],
]);

const BASELINE_CODES = new Map([
    ["alphabetic", 0],
    ["baseline", 0],
    ["middle", 1],
    ["top", 2],
    ["bottom", 3],
]);

const STROKE_ALIGN_CODES = new Map([
    ["inside", 0],
    ["center", 1],
    ["outside", 2],
]);

const STROKE_CAP_CODES = new Map([
    ["butt", 0],
    ["square", 1],
    ["round", 2],
]);

const ARROW_DIRECTION_CODES = new Map(Object.entries(ARROW_DIRECTIONS));

const HATCH_CODES = new Map(
    [
        "none",
        "diagonal",
        "antiDiagonal",
        "cross",
        "vertical",
        "horizontal",
        "grid",
        "dots",
        "rings",
        "ringsLarge",
    ].map((hatch, index) => [hatch, index])
);

const TEXT_EDGE_FADE_WIDTH_PROPERTIES = [
    "viewportEdgeFadeWidthTop",
    "viewportEdgeFadeWidthRight",
    "viewportEdgeFadeWidthBottom",
    "viewportEdgeFadeWidthLeft",
];

const TEXT_EDGE_FADE_DISTANCE_PROPERTIES = [
    "viewportEdgeFadeDistanceTop",
    "viewportEdgeFadeDistanceRight",
    "viewportEdgeFadeDistanceBottom",
    "viewportEdgeFadeDistanceLeft",
];

/**
 * Packed mark data identity acts as the data revision. Only field
 * accessors are cached because expression accessors may depend on parameters
 * that change without replacing the batch.
 *
 * @type {WeakMap<import("../../marks/mark.js").default, SeriesCache>}
 */
const SERIES_CACHE = new WeakMap();

/**
 * Converts one Core mark occurrence into the low-level configuration used by
 * the WebGPU renderer. Unsupported Core features fail here with a contextual
 * error rather than being silently dropped.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @param {MarkData} data
 * @param {import("@genome-spy/webgpu-renderer").MarkConfig["placementIndex"]} [placementIndex]
 * @returns {{definition: import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>, config: object, properties: Record<string, {value: any, dynamic?: boolean}>, pointVisibility?: {resolveRange: (range: [number, number]) => boolean, isSparse: () => boolean}} | undefined}
 */
export function createWebGpuMarkConfig(mark, coords, data, placementIndex) {
    mark.initializeRenderingRevisions([]);
    if (data.length == 0) {
        return undefined;
    }

    const markType = mark.getType();
    /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */
    let definition;

    /** @type {Record<string, any>} */
    let config;

    if (mark instanceof RasterMark) {
        return {
            definition: rasterMark,
            config: createRasterConfig(mark, data, coords, placementIndex),
            properties: {},
        };
    } else if (markType == "rect") {
        definition = rectMark;
        config = createRectConfig(mark, data, coords);
    } else if (markType == "point") {
        definition = pointMark;
        config = createPointConfig(mark, data, coords);
    } else if (markType == "rule" || markType == "tick") {
        definition = ruleMark;
        config = createRuleConfig(mark, data, coords);
    } else if (markType == "text") {
        definition = textMark;
        config = createTextConfig(mark, data, coords);
    } else if (markType == "link") {
        definition = linkMark;
        config = createLinkConfig(mark, data, coords);
    } else if (markType == "arrow") {
        definition = arrowMark;
        config = createArrowConfig(mark, data, coords);
    } else {
        throw unsupported(mark, `Mark type "${markType}" is not supported.`);
    }

    addOccurrenceConfig(config, placementIndex, mark, coords);
    const order = mark.getOrder?.();
    if (order) {
        config.order = {
            when: createSelectionCondition(mark, order.predicate.selection),
            matching: order.passes[0] === "matching" ? "first" : "last",
        };
    }

    const inputs = new Map(
        Array.from(mark.nonvisualInputs, (input) => [input, input])
    );
    for (const { input, membership } of CATEGORY_SELECTION_BINDINGS.get(
        mark
    )?.values() ?? []) {
        if (!membership) continue;
        const name = conditionalCategoryInput(mark, input);
        if (name) inputs.set(name, input);
    }
    for (const [name, input] of inputs) {
        const encoder = requireEncoder(mark, input);
        const accessor = getEncoderDataAccessor(encoder);
        const { scale, categoryIndexer } = encoder;
        config.inputs ??= {};
        if (categoryIndexer) {
            const column = shareableColumn(
                mark,
                data,
                accessor,
                getDictionaryColumn
            );
            let indexer = categoryIndexer;
            if (column) {
                indexer =
                    projectedCategoryIndexers.get(column) ??
                    createCategoryIndexer();
                projectedCategoryIndexers.set(column, indexer);
            }
            config.inputs[name] = {
                data: toCategorySeries(
                    mark,
                    name,
                    data,
                    accessor,
                    indexer,
                    indexer
                ),
                type: "u32",
                categoryIndexer: indexer,
            };
            continue;
        }
        config.inputs[name] = scale
            ? {
                  data: toCategoricalArray(mark, input, data, accessor, scale)
                      .values,
                  type: "u32",
              }
            : {
                  data: toFloat32Array(mark, input, data, accessor),
                  type: "f32",
              };
    }

    const properties = config.retainedProperties ?? {};
    const pointVisibility = config.pointVisibility;
    delete config.retainedProperties;
    delete config.pointVisibility;
    return {
        definition,
        config,
        properties,
        ...(pointVisibility && { pointVisibility }),
    };
}

/**
 * Returns the revision of translated data and shader configuration.
 *
 * @param {import("../../marks/mark.js").default} mark
 */
export function getWebGpuMarkConfigRevision(mark) {
    return mark.getRenderingRevision("configuration");
}

/**
 * Returns the revision of live scale, property, and selection resources.
 * Packed data has a separate revision, while view opacity is frame-group state.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @returns {number | undefined}
 */
export function getWebGpuMarkResourceRevision(mark) {
    return mark.getRenderingRevision("resources");
}

/**
 * @param {Record<string, any>} config
 * @param {unknown} placementIndex
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../view/layout/rectangle.js").default} coords
 */
function addOccurrenceConfig(config, placementIndex, mark, coords) {
    if (placementIndex) config.placementIndex = placementIndex;
    for (const axis of /** @type {const} */ (["x", "y"])) {
        if (isMarkClamped(mark, axis)) {
            const span = axis === "x" ? coords.width : coords.height;
            config.channels[axis + "ClampRange"] = {
                value: [0, span],
                dynamic: true,
            };
        }
    }
}

/**
 * Builds a channel from Core's ordered branches. Core permits at most one
 * non-constant branch, which matches the renderer's retained series model.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {(encoder: import("../../types/encoder.js").Encoder, branch: import("../../types/encoder.js").EncodingBranch) => any} build
 * @param {boolean} [cellPositions]
 * @returns {any}
 */
function createConditionalChannel(mark, channel, build, cellPositions = false) {
    const encoder = requireEncoder(mark, channel);
    const branches = encoder.branches;
    const fallback = branches.at(-1);
    if (!fallback) {
        throw unsupported(mark, `Channel "${channel}" has no fallback branch.`);
    }

    /** @param {import("../../types/encoder.js").EncodingBranch} branch */
    const buildBranch = (branch) => {
        const branchEncoder = createBranchEncoder(mark, encoder, branch);
        const config = build(branchEncoder, branch);
        if (branchEncoder.scale && !isValueDef(branchEncoder.channelDef)) {
            SCALE_DEPENDENT_VALUES.set(
                config,
                branchEncoder.scale.type === "null"
                    ? undefined
                    : branchEncoder.resolution
            );
        }
        return config;
    };
    const result = buildBranch(fallback);
    if (branches.length == 1) {
        return result;
    }

    const conditions = branches.slice(0, -1).map((branch) => {
        const branchConfig = buildBranch(branch);
        const when = createSelectionCondition(
            mark,
            branch.predicate.selection,
            cellPositions
        );
        return { when, channel: branchConfig };
    });

    result.conditions = conditions;
    return result;
}

/**
 * Reconstructs the branch encoder metadata while retaining the raw accessor
 * for series-backed channel configs. Scales are applied by the low-level
 * channel config, just as they are for unconditional channels.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @param {import("../../types/encoder.js").EncodingBranch} branch
 */
function createBranchEncoder(mark, encoder, branch) {
    const accessor = branch.accessor;
    const resolution = accessor.scaleChannel
        ? mark.unitView.getScaleResolution(accessor.scaleChannel)
        : undefined;
    const scale = accessor.scaleChannel
        ? resolution?.getScale()
        : encoder.scale;
    if (accessor.scaleChannel && !scale) {
        throw unsupported(
            mark,
            `Missing scale for conditional channel "${accessor.channel}".`
        );
    }

    return Object.assign(
        /** @param {any} datum */
        (datum) => accessor(datum),
        {
            constant: accessor.constant ?? encoder.constant,
            branches: [branch],
            scale,
            resolution,
            channelDef: accessor.channelDef ?? encoder.channelDef,
        }
    );
}

/**
 * A conditional channel can have a constant fallback and lack a named raw
 * series. Bind membership directly to its field in that case.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} input
 */
function conditionalCategoryInput(mark, input) {
    if (mark instanceof RasterMark) return undefined;
    const { branches } = requireEncoder(mark, input);
    return branches.length > 1 && branches.at(-1).accessor.constant
        ? input + "Category"
        : undefined;
}

/**
 * Converts a Core selection predicate to the renderer's selection contract.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {import("../../selection/selectionPredicateTree.js").ResolvedSelectionPredicate} predicate
 * @param {boolean} [cellPositions] Match interval selections against cell edges.
 * @returns {import("@genome-spy/webgpu-renderer").SelectionPredicate}
 */
function createSelectionCondition(mark, predicate, cellPositions = false) {
    if ("all" in predicate) {
        return {
            all: predicate.all.map((child) =>
                createSelectionCondition(mark, child, cellPositions)
            ),
        };
    }
    if ("any" in predicate) {
        return {
            any: predicate.any.map((child) =>
                createSelectionCondition(mark, child, cellPositions)
            ),
        };
    }
    if ("not" in predicate) {
        return {
            not: createSelectionCondition(mark, predicate.not, cellPositions),
        };
    }
    if ("selectionActive" in predicate) {
        const { param, type, components } = predicate.selectionActive;
        if (type === "categories") {
            const input = resolveCategoryInput(
                mark.selectionEncoding,
                /** @type {import("../../spec/parameter.js").CategorySelectionChannel} */ (
                    components[0]
                ),
                (channel) =>
                    mark.unitView.getScaleResolution(channel).getScale()
            ).input;
            return {
                selectionActive: {
                    selection: categorySelectionSlot(mark, param, input),
                    type: "multi",
                },
            };
        }
        return {
            selectionActive:
                type === "interval"
                    ? {
                          selection: param,
                          type,
                          components: /** @type {[string, ...string[]]} */ (
                              components
                          ),
                      }
                    : { selection: param, type },
        };
    }
    if (predicate.type === "categories") {
        const input = predicate.projections[0].input;
        return {
            selection: categorySelectionSlot(
                mark,
                predicate.param,
                input,
                true
            ),
            type: "multi",
            input:
                conditionalCategoryInput(mark, input) ??
                (mark.getType() === "text" && input === "color"
                    ? "fill"
                    : input),
            empty: predicate.empty,
        };
    }
    if (predicate.type === "interval") {
        return {
            selection: predicate.param,
            type: "interval",
            projections:
                /** @type {[import("@genome-spy/webgpu-renderer").IntervalSelectionProjection, ...import("@genome-spy/webgpu-renderer").IntervalSelectionProjection[]]} */ (
                    predicate.projections.map(
                        ({ component, input, secondaryInput, hitTest }) => {
                            if (
                                cellPositions &&
                                (input === "x" || input === "y")
                            ) {
                                return { component, position: input };
                            }
                            return {
                                component,
                                input,
                                secondaryInput,
                                hitTest,
                            };
                        }
                    )
                ),
            empty: predicate.empty,
        };
    }
    return {
        selection: predicate.param,
        type: predicate.type,
        empty: predicate.empty,
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 */
function createSpanChannels(mark, data, coords) {
    return {
        ...createUniqueIdChannel(mark, data),
        x: createPositionChannel(mark, "x", data, coords),
        x2: createPositionChannel(mark, "x2", data, coords),
        y: createPositionChannel(mark, "y", data, coords),
        y2: createPositionChannel(mark, "y2", data, coords),
        xOffset: createNumericChannel(mark, "xOffset", data),
        x2Offset: createNumericChannel(mark, "x2Offset", data),
        yOffset: createNumericChannel(mark, "yOffset", data),
        y2Offset: createNumericChannel(mark, "y2Offset", data),
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @returns {object}
 */
function createRectConfig(mark, data, coords) {
    mark.initializeRenderingRevisions([
        "cornerRadius",
        "cornerRadiusTopRight",
        "cornerRadiusBottomRight",
        "cornerRadiusTopLeft",
        "cornerRadiusBottomLeft",
        "minWidth",
        "minHeight",
        "minOpacity",
        "shadowOffsetX",
        "shadowOffsetY",
        "shadowBlur",
        "shadowOpacity",
        "shadowColor",
        "hatch",
    ]);
    return {
        count: data.length,
        channels: {
            ...createSpanChannels(mark, data, coords),
            fill: createColorChannel(mark, "fill", data),
            stroke: createColorChannel(mark, "stroke", data),
            fillOpacity: createNumericChannel(mark, "fillOpacity", data),
            strokeOpacity: createNumericChannel(mark, "strokeOpacity", data),
            strokeWidth: createNumericChannel(mark, "strokeWidth", data),
            cornerRadiusTopRight: cornerRadiusValue(
                mark,
                "cornerRadiusTopRight"
            ),
            cornerRadiusBottomRight: cornerRadiusValue(
                mark,
                "cornerRadiusBottomRight"
            ),
            cornerRadiusTopLeft: cornerRadiusValue(mark, "cornerRadiusTopLeft"),
            cornerRadiusBottomLeft: cornerRadiusValue(
                mark,
                "cornerRadiusBottomLeft"
            ),
            minWidth: numericPropertyValue(mark, "minWidth"),
            minHeight: numericPropertyValue(mark, "minHeight"),
            minOpacity: numericPropertyValue(mark, "minOpacity"),
            shadowOffsetX: numericPropertyValue(mark, "shadowOffsetX", 0),
            shadowOffsetY: numericPropertyValue(mark, "shadowOffsetY", 0),
            shadowBlur: numericPropertyValue(mark, "shadowBlur", 0),
            shadowOpacity: numericPropertyValue(mark, "shadowOpacity", 0),
            shadowColor: staticOrLivePropertyValue(mark, ["shadowColor"], () =>
                toRgba(mark, readProperty(mark, "shadowColor") ?? "black")
            ),
            hatchPattern: staticOrLivePropertyValue(
                mark,
                ["hatch"],
                () => mapProperty(mark, "hatch", HATCH_CODES, "none"),
                "u32"
            ),
        },
    };
}

/**
 * @typedef {import("@genome-spy/webgpu-renderer/marks/raster").RasterData} RasterData
 * @typedef {import("@genome-spy/webgpu-renderer/marks/raster").RasterConfig} RasterConfig
 */

/** @type {WeakMap<RasterMark, {data: MarkData, palette: import("../../types/encoder.js").VegaScale | undefined, packed: ReturnType<typeof packRasterTiles>, snapshot?: RasterData}>} */
const rasterDataCache = new WeakMap();

/**
 * @param {RasterMark} mark
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @param {import("@genome-spy/webgpu-renderer").MarkConfig["placementIndex"]} placementIndex
 * @returns {RasterConfig}
 */
function createRasterConfig(mark, data, coords, placementIndex) {
    const { channel, bandAxis, type } = mark.getCellBinding();
    const cellScale = mark.validateRenderingScales()?.getScale();
    const color = channel === "color" ? cellScale : undefined;
    const palette = type !== "quantitative" ? color : undefined;
    const categories = palette && getCategoricalMapping(mark, "color", palette);

    const fill = createConditionalChannel(
        mark,
        "color",
        (encoder) =>
            isValueDef(encoder.channelDef)
                ? createColorBranch(mark, "color", data, encoder)
                : {
                      input: "color",
                      scale: color
                          ? createColorScale(
                                mark,
                                "color",
                                color,
                                categories?.readDomain
                            )
                          : rgba8Unorm,
                  },
        true
    );
    const opacity =
        mark.encoders.opacity &&
        createConditionalChannel(
            mark,
            "opacity",
            (encoder) =>
                encoder.constant
                    ? createNumericBranch(mark, "opacity", data, encoder)
                    : {
                          input: "opacity",
                          scale: createNonPositionalScale(
                              mark,
                              "opacity",
                              encoder.scale
                          ),
                      },
            true
        );

    let cached = rasterDataCache.get(mark);
    if (cached?.data !== data || cached.palette !== palette) {
        try {
            /** @type {Record<string, Uint32Array>} */
            const cellInputs = {};
            const bindings = CATEGORY_SELECTION_BINDINGS.get(mark)?.values();
            for (const { input, membership } of bindings ?? []) {
                if (
                    !membership ||
                    input === "color" ||
                    Object.hasOwn(cellInputs, input)
                )
                    continue;
                const inputEncoder = requireEncoder(mark, input);
                cellInputs[input] = /** @type {Uint32Array} */ (
                    toCategoricalArray(
                        mark,
                        input,
                        data,
                        inputEncoder.branches[0].accessor,
                        inputEncoder.scale
                    ).values
                );
            }
            cached = {
                data,
                palette,
                packed: packRasterTiles(
                    mark,
                    data,
                    categories?.intern,
                    cellInputs
                ),
            };
        } catch (error) {
            throw unsupported(mark, error.message, error);
        }
        rasterDataCache.set(mark, cached);
    }

    const { rowEdges, indexEndX, indexEndY } = cached.packed;
    // Grid endpoints are genomic boundaries. Index band 0 is on the lower
    // pixel side, which is the trailing side on a reversed range.
    const xScale = mark.encoders.x.scale;
    const yScale = mark.encoders.y?.scale;
    const xBand = bandAxis === "x" ? undefined : xScale.props.reverse ? 1 : 0;
    const yBand =
        bandAxis === "y" || rowEdges ? undefined : yScale.props.reverse ? 0 : 1;
    /** @param {"x" | "y" | "x2" | "y2"} channel @param {number} [band] */
    const positionChannel = (channel, band) =>
        createPositionChannel(mark, channel, data, coords, band, true);
    const channels = {
        x: positionChannel("x", xBand),
        ...(rowEdges ? {} : { y: positionChannel("y", yBand) }),
    };
    const position = Object.fromEntries(
        Object.entries(channels).map(([name, channel]) => {
            const { scale, inputComponents } = channel;
            // A strip covers the symmetric interval within its band.
            const bandEnd =
                name === bandAxis && "band" in scale
                    ? 1 - scale.band
                    : undefined;
            const descriptor = { scale, inputComponents, bandEnd };
            SCALE_DEPENDENT_VALUES.set(
                descriptor,
                getWebGpuChannelResolution(channel)
            );
            return [name, descriptor];
        })
    );
    if (rowEdges) position.y = position.x;
    const tiles = /** @type {RasterData["tiles"]} */ ({
        ...cached.packed.tiles,
        x0: channels.x.data,
        y0: rowEdges ? rowEdges.start : channels.y.data,
        x1:
            bandAxis === "x"
                ? channels.x.data
                : (indexEndX ?? positionChannel("x2", xBand).data),
        y1: rowEdges
            ? rowEdges.end
            : bandAxis === "y"
              ? channels.y.data
              : (indexEndY ?? positionChannel("y2", yBand).data),
    });
    if (
        !cached.snapshot ||
        Object.entries(tiles).some(
            ([key, array]) => array !== cached.snapshot.tiles[key]
        )
    ) {
        cached.snapshot = { tiles, cells: cached.packed.cells };
    }

    const direction = mark.triangleDirection;
    return {
        data: cached.snapshot,
        projection: direction
            ? direction === "down"
                ? "triangle-down"
                : "triangle"
            : undefined,
        placementIndex,
        position,
        channels: {
            fill,
            ...(opacity && {
                opacity: /** @type {RasterConfig["channels"]["opacity"]} */ (
                    opacity
                ),
            }),
        },
    };
}

/**
 * @param {RasterMark} mark
 * @param {MarkData} data
 * @param {((value: import("../../spec/channel.js").Scalar) => number) | undefined} intern
 * @param {Record<string, Uint32Array>} cellInputs
 */
function packRasterTiles(mark, data, intern, cellInputs) {
    const { channel, direct, readTileData, bandAxis } = mark.getCellBinding();
    /** @type {ReturnType<typeof readTileData>[]} */
    const tiles = [];
    for (const block of data.blocks) {
        const dimensions = bindField(block, ["dimensions"]);
        const fields = bindField(block, ["fields"]);
        for (let i = 0, count = rowCount(block); i < count; i++) {
            const row = physicalIndex(block, i);
            tiles.push(readTileData(dimensions(row), fields(row)));
        }
    }
    const columns = new Uint32Array(tiles.length);
    const rows = new Uint32Array(tiles.length);
    const offsets = new Uint32Array(tiles.length);
    const length = tiles.reduce((count, tile) => count + tile.values.length, 0);
    const cellValues =
        direct || intern ? new Uint32Array(length) : new Float32Array(length);
    const encodeCell = intern ?? readNumericRasterCell;
    /** @type {RasterData["cells"]} */
    const cells = { [channel]: cellValues };
    let offset = 0;
    for (const [index, { horizontal, vertical, values }] of tiles.entries()) {
        columns[index] = horizontal.count;
        rows[index] = vertical.count;
        offsets[index] = offset;
        if (
            values instanceof Uint32Array ||
            (!intern && values instanceof Float32Array)
        ) {
            cellValues.set(values, offset);
        } else {
            for (let cell = 0; cell < values.length; cell++) {
                cellValues[offset + cell] = encodeCell(values[cell]);
            }
        }
        offset += values.length;
    }
    for (const [name, values] of Object.entries(cellInputs)) {
        const field = new Uint32Array(length);
        cells[name] = field;
        for (const [index, start] of offsets.entries()) {
            field.fill(values[index], start, offsets[index + 1] ?? length);
        }
    }
    // Core keeps the last covered index for domain inference. The tile
    // snapshot uses the exclusive edge for rendering and brush membership.
    /** @param {"x" | "y"} axis @param {"horizontal" | "vertical"} dimension */
    const packIndexEnd = (axis, dimension) => {
        if (
            mark.isTriangle ||
            bandAxis === axis ||
            mark.encoders[axis].scale.type !== "index"
        )
            return;
        return packHighPrecisionU32Array(
            tiles.map((tile) => {
                const { origin, step, count } = tile[dimension];
                return readIndexValue(mark, axis + "2", origin + step * count);
            })
        );
    };
    const packRowEdges =
        mark.encoders.x.scale.type === "linear"
            ? (/** @type {number[]} */ values) => Float32Array.from(values)
            : packHighPrecisionU32Array;
    return {
        indexEndX: packIndexEnd("x", "horizontal"),
        indexEndY: packIndexEnd("y", "vertical"),
        rowEdges: mark.isTriangle && {
            start: packRowEdges(tiles.map(({ vertical }) => vertical.origin)),
            end: packRowEdges(
                tiles.map(
                    ({ vertical }) =>
                        vertical.origin + vertical.step * vertical.count
                )
            ),
        },
        cells,
        tiles: {
            columns,
            rows,
            offsets,
            pickingIds: mark.isPickingParticipant()
                ? toUint32Array(
                      data,
                      mark.encoders.uniqueId.branches[0].accessor,
                      (value) => readUnsignedInteger(mark, "uniqueId", value)
                  )
                : undefined,
        },
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @returns {object}
 */
function createPointConfig(mark, data, coords) {
    const explicitAlign =
        "strokeAlign" in mark.properties && mark.properties.strokeAlign != null;
    const alignProperty = explicitAlign ? "strokeAlign" : "inwardStroke";
    mark.initializeRenderingRevisions([
        ...(explicitAlign ? ["strokeAlign"] : []),
        "fillGradientStrength",
        "inwardStroke",
        "minPickingSize",
    ]);
    const visibility = createPointVisibilityConfig(mark, data);
    const shape = createPointShapeConfig(mark, data);
    return {
        ...shape.config,
        count: data.length,
        channels: {
            ...createUniqueIdChannel(mark, data),
            x: createPositionChannel(mark, "x", data, coords),
            y: createPositionChannel(mark, "y", data, coords),
            size: createNumericChannel(mark, "size", data),
            ...shape.channel,
            strokeWidth: createNumericChannel(mark, "strokeWidth", data),
            xOffset: createNumericChannel(mark, "xOffset", data),
            yOffset: createNumericChannel(mark, "yOffset", data),
            dx: createGlyphOffsetChannel(mark, "x", data),
            dy: createGlyphOffsetChannel(mark, "y", data),
            fill: createColorChannel(mark, "fill", data),
            stroke: createColorChannel(mark, "stroke", data),
            fillOpacity: createNumericChannel(mark, "fillOpacity", data),
            strokeOpacity: createNumericChannel(mark, "strokeOpacity", data),
            angle: createNumericChannel(mark, "angle", data),
            gradientStrength: numericPropertyValue(
                mark,
                "fillGradientStrength"
            ),
            strokeAlign: staticOrLivePropertyValue(
                mark,
                [alignProperty],
                () => pointStrokeAlign(readProperty(mark, alignProperty)),
                "u32"
            ),
            ...(explicitAlign && {
                strokeOnlyAlign: staticOrLivePropertyValue(
                    mark,
                    ["inwardStroke"],
                    () => pointStrokeAlign(readProperty(mark, "inwardStroke")),
                    "u32"
                ),
            }),
            minPickingSize: numericPropertyValue(mark, "minPickingSize", 2),
        },
        ...visibility,
    };
}

/**
 * Resolve fixed circles to the analytic program and every other finite shape
 * set to renderer-owned SVG paths.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 */
function createPointShapeConfig(mark, data) {
    const encoder = mark.encoders.shape;
    if (encoder.constant) {
        return {
            config: { shape: String(readFirstEncoded(data, encoder)) },
            channel: {},
        };
    }

    const shapes = Array.from(SHAPE_NAMES);
    const seen = new Set(shapes);
    /** @param {unknown} value */
    const addShape = (value) => {
        const shape = String(value);
        if (!seen.has(shape)) {
            seen.add(shape);
            shapes.push(shape);
        }
    };
    for (const branch of encoder.branches) {
        if (encoder.scale && encoder.scale.type !== "null") {
            for (const value of encoder.scale.range()) {
                addShape(value);
            }
        } else {
            data.visitValues(branch.accessor, addShape);
        }
    }
    const codes = new Map(shapes.map((shape, index) => [shape, index]));
    return {
        config: { shapes },
        channel: { shape: createEnumChannel(mark, "shape", data, codes) },
    };
}

/**
 * Translate Core point semantic zoom into the renderer's generic visibility
 * contract while keeping score sampling, zoom policy, and selection grammar in
 * Core.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @returns {object}
 */
function createPointVisibilityConfig(mark, data) {
    const encoder = /** @type {Record<string, any>} */ (mark.encoders)
        .semanticScore;
    if (!encoder) {
        return {};
    }
    assertUnconditional(mark, "semanticScore", encoder);
    if (encoder.constant) {
        return {};
    }

    const accessor = encoder.branches[0].accessor;
    const scoreData = toFloat32Array(mark, "semanticScore", data, accessor);
    const point = /** @type {import("../../marks/point.js").default} */ (mark);
    const appearance = collectAppearanceSelections(mark.encoders);
    const overrides = collectSamplingSelections(appearance);
    const selections = (
        point.hasSemanticSelectionFraction
            ? collectSamplingSelections(appearance, true)
            : overrides
    ).map((selection) => createSelectionCondition(mark, selection));
    const threshold = liveValue(() => point.getSemanticThreshold(), "f32");
    const selectedThreshold =
        point.hasSemanticSelectionFraction && selections.length
            ? liveValue(() => point.getSemanticThreshold("selected"), "f32")
            : undefined;
    const scorePredicate = {
        compare: ">=",
        left: { input: "semanticScoreInput" },
        right: { slot: "semanticThreshold" },
    };
    const boosted = selectedThreshold && {
        all: [
            { ...scorePredicate, right: { slot: "selectedSemanticThreshold" } },
            { any: selections },
        ],
    };
    const visibleWhen = selections.length
        ? {
              any: boosted
                  ? [scorePredicate, boosted]
                  : [...selections, scorePredicate],
          }
        : scorePredicate;

    return {
        inputs: {
            semanticScoreInput: {
                data: scoreData,
                type: "f32",
            },
        },
        scalarSlots: {
            semanticThreshold: threshold,
            ...(selectedThreshold && {
                selectedSemanticThreshold: selectedThreshold,
            }),
        },
        visibleWhen,
        pointVisibility: {
            /** @param {[number, number]} range */
            resolveRange: (range) => {
                const active =
                    selections.length > 0 &&
                    overrides.some((leaf) => {
                        if (!("param" in leaf)) return true;
                        const value = mark.unitView.paramRuntime.findValue(
                            leaf.param
                        );
                        return value == null || isSelectionActive(value);
                    });
                // Bound the draw by the lower cutoff. An unrestricted
                // selection still needs the full draw-list fallback.
                const selected = active
                    ? (selectedThreshold?.value ?? -Infinity)
                    : Infinity;
                return (
                    selected !== -Infinity &&
                    resolveSemanticPointRange(
                        scoreData,
                        Math.min(threshold.value, selected),
                        range
                    )
                );
            },
            // The scan pays off when it replaces enough vertex work. This
            // estimate counts score survivors before a brush restores points.
            isSparse: () => point.getSemanticVisibleFraction() <= 0.5,
        },
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @returns {object}
 */
function createRuleConfig(mark, data, coords) {
    mark.initializeRenderingRevisions([
        "strokeAlign",
        "minLength",
        "strokeCap",
        "strokeDashOffset",
    ]);
    const strokeDash = readProperty(mark, "strokeDash");

    return {
        count: data.length,
        channels: {
            ...createSpanChannels(mark, data, coords),
            size: createNumericChannel(mark, "size", data),
            fill: createColorChannel(mark, "fill", data),
            ...(mark.getType() === "rule"
                ? {
                      strokeAlign: staticOrLivePropertyValue(
                          mark,
                          ["strokeAlign"],
                          () =>
                              STROKE_ALIGN_CODES.get(
                                  readProperty(mark, "strokeAlign")
                              ) ?? 2,
                          "u32"
                      ),
                      fillOpacity: createNumericChannel(
                          mark,
                          "fillOpacity",
                          data
                      ),
                      stroke: createColorChannel(mark, "stroke", data),
                      strokeWidth: createNumericChannel(
                          mark,
                          "strokeWidth",
                          data
                      ),
                      strokeOpacity: createNumericChannel(
                          mark,
                          "strokeOpacity",
                          data
                      ),
                  }
                : {}),
            opacity: createNumericChannel(mark, "opacity", data),
            minLength: numericPropertyValue(mark, "minLength"),
            strokeCap: staticOrLivePropertyValue(
                mark,
                ["strokeCap"],
                () => mapProperty(mark, "strokeCap", STROKE_CAP_CODES),
                "u32"
            ),
            strokeDashOffset: numericPropertyValue(mark, "strokeDashOffset"),
            strokeDash: { value: 0, type: "u32" },
        },
        dashPatterns: strokeDash == null ? null : [strokeDash],
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @returns {object}
 */
function createTextConfig(mark, data, coords) {
    const viewport = [0, 0, coords.width, coords.height];
    const retainedProperties = {
        viewport: { value: viewport },
        ...createDynamicNumericVectorProperty(
            mark,
            "viewportEdgeFadeWidth",
            TEXT_EDGE_FADE_WIDTH_PROPERTIES,
            [0, 0, 0, 0]
        ),
        ...createDynamicNumericVectorProperty(
            mark,
            "viewportEdgeFadeDistance",
            TEXT_EDGE_FADE_DISTANCE_PROPERTIES,
            [-Infinity, -Infinity, -Infinity, -Infinity]
        ),
        ...createDynamicProperties(mark, {
            paddingX: (value) => value,
            paddingY: (value) => value,
            flushX: (value) => !!value,
            flushY: (value) => !!value,
            squeeze: (value) => !!value,
            logoLetters: (value) => !!value,
        }),
    };
    const encoders = /** @type {Record<string, any>} */ (mark.encoders);
    const textMetrics =
        /** @type {import("./outlineTextMetrics.js").default} */ (
            mark.unitView.context.textMetrics
        );
    const textProperties =
        /** @type {import("../../spec/mark.js").TextProps} */ (mark.properties);
    const outlineFont = textMetrics.getPreparedFont(textProperties);
    if (!outlineFont) {
        throw unsupported(mark, "Outline font is not prepared.");
    }
    return {
        count: data.length,
        channels: {
            ...createUniqueIdChannel(mark, data),
            x: createPositionChannel(mark, "x", data, coords),
            ...(mark.encoders.x2
                ? {
                      x2: createPositionChannel(mark, "x2", data, coords),
                  }
                : {}),
            y: createPositionChannel(mark, "y", data, coords),
            ...(mark.encoders.y2
                ? {
                      y2: createPositionChannel(mark, "y2", data, coords),
                  }
                : {}),
            text: createTextChannel(mark, data),
            size: createNumericChannel(mark, "size", data),
            angle: createNumericChannel(mark, "angle", data),
            xOffset: createNumericChannel(mark, "xOffset", data),
            yOffset: createNumericChannel(mark, "yOffset", data),
            dx: createGlyphOffsetChannel(mark, "x", data),
            dy: createGlyphOffsetChannel(mark, "y", data),
            ...(encoders.x2Offset
                ? { x2Offset: createNumericChannel(mark, "x2Offset", data) }
                : {}),
            ...(encoders.y2Offset
                ? { y2Offset: createNumericChannel(mark, "y2Offset", data) }
                : {}),
            align: {
                value: mapProperty(mark, "align", ALIGN_CODES),
                type: "u32",
            },
            baseline: {
                value: mapProperty(mark, "baseline", BASELINE_CODES),
                type: "u32",
            },
            fill: createColorChannel(mark, "fill", data),
            opacity: createNumericChannel(mark, "opacity", data),
            fillOpacity: createNumericChannel(mark, "fillOpacity", data),
        },
        font: outlineFont,
        viewport,
        viewportEdgeFadeWidth: readNumericPropertyVector(
            mark,
            TEXT_EDGE_FADE_WIDTH_PROPERTIES,
            [0, 0, 0, 0]
        ),
        viewportEdgeFadeDistance: readNumericPropertyVector(
            mark,
            TEXT_EDGE_FADE_DISTANCE_PROPERTIES,
            [-Infinity, -Infinity, -Infinity, -Infinity]
        ),
        paddingX: readNumericProperty(mark, "paddingX"),
        paddingY: readNumericProperty(mark, "paddingY"),
        flushX: !!readProperty(mark, "flushX"),
        flushY: !!readProperty(mark, "flushY"),
        squeeze: !!readProperty(mark, "squeeze"),
        logoLetters: !!readProperty(mark, "logoLetters"),
        retainedProperties,
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @returns {object}
 */
function createLinkConfig(mark, data, coords) {
    const retainedProperties = createDynamicProperties(mark, {
        arcFadingDistance: (value) => value || [0, 0],
        noFadingOnSecondPass: (value) => !!value,
        arcHeightFactor: (value) => value,
        minArcHeight: (value) => value,
        linkShape: (value) => value ?? "arc",
        orient: (value) => value ?? "vertical",
        clampApex: (value) => !!value,
        maxChordLength: (value) => value,
        segments: (value) => value,
        minPickingSize: (value) => value,
    });
    return {
        count: data.length,
        channels: {
            ...createSpanChannels(mark, data, coords),
            size: createNumericChannel(mark, "size", data),
            color: createColorChannel(mark, "color", data),
            opacity: createNumericChannel(mark, "opacity", data),
        },
        minPickingSize: readNumericProperty(mark, "minPickingSize", 3),
        linkShape: readProperty(mark, "linkShape") ?? "arc",
        orient: readProperty(mark, "orient") ?? "vertical",
        arcFadingDistance: readDistancePair(mark, "arcFadingDistance"),
        noFadingOnSecondPass: !!readProperty(mark, "noFadingOnSecondPass"),
        arcHeightFactor: readNumericProperty(mark, "arcHeightFactor", 1),
        flipArc: getResolvedTriangleDirection(mark.unitView) === "down",
        minArcHeight: readNumericProperty(mark, "minArcHeight", 1.5),
        clampApex: !!readProperty(mark, "clampApex"),
        maxChordLength: readNumericProperty(mark, "maxChordLength", 50000),
        segments: readNumericProperty(mark, "segments", 101),
        retainedProperties,
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @returns {object}
 */
function createArrowConfig(mark, data, coords) {
    const retainedProperties = createDynamicProperties(mark, {
        headAngle: (value) => value,
        headNotchAngle: (value) => value,
        minSize: (value) => value,
        headWidth: (value) => value,
        startNotch: (value) => !!value,
        minStemLength: (value) => value,
        headSpacing: (value) => value,
        stem: (value) => value !== false,
        headShape: (value) => value ?? "triangle",
        headPlacement: (value) => value ?? "inside",
    });
    const headAngle = readNumericProperty(mark, "headAngle", 45);
    const headNotchAngle = readNumericProperty(mark, "headNotchAngle", 90);
    return {
        count: data.length,
        channels: {
            ...createSpanChannels(mark, data, coords),
            fill: createColorChannel(mark, "fill", data),
            stroke: createColorChannel(mark, "stroke", data),
            fillOpacity: createNumericChannel(mark, "fillOpacity", data),
            strokeOpacity: createNumericChannel(mark, "strokeOpacity", data),
            strokeWidth: createNumericChannel(mark, "strokeWidth", data),
            size: createNumericChannel(mark, "size", data),
            direction: createEnumChannel(
                mark,
                "direction",
                data,
                ARROW_DIRECTION_CODES
            ),
        },
        headAngle,
        headNotchAngle,
        minSize: readNumericProperty(mark, "minSize", 1),
        headWidth: readNumericProperty(mark, "headWidth", 3),
        startNotch: !!readProperty(mark, "startNotch"),
        minStemLength: readNumericProperty(mark, "minStemLength", 0),
        headSpacing: readNullableNumericProperty(mark, "headSpacing"),
        stem: readProperty(mark, "stem") !== false,
        headShape: readProperty(mark, "headShape") ?? "triangle",
        headPlacement: readProperty(mark, "headPlacement") ?? "inside",
        retainedProperties,
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {"x" | "x2" | "y" | "y2"} channel
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @param {number} [bandOverride]
 * @param {boolean} [packedIndex]
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createPositionChannel(
    mark,
    channel,
    data,
    coords,
    bandOverride,
    packedIndex
) {
    return createConditionalChannel(mark, channel, (encoder) =>
        createPositionBranch(
            mark,
            channel,
            data,
            coords,
            encoder,
            bandOverride,
            packedIndex
        )
    );
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @param {number} [bandOverride]
 * @param {boolean} [packedIndex]
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createPositionBranch(
    mark,
    channel,
    data,
    coords,
    encoder,
    bandOverride,
    packedIndex
) {
    const accessor = encoder.branches[0].accessor;
    // Value definitions are viewport-relative even when another conditional
    // branch uses a data scale. Datum definitions share the field scale path.
    const scale = isValueDef(encoder.channelDef) ? undefined : encoder.scale;
    const range = getPositionRange(channel, coords, scale);
    const band =
        bandOverride ??
        /** @type {import("../../spec/channel.js").BandMixins} */ (
            encoder.channelDef
        ).band ??
        (getGapPeer(encoder.channelDef) && scale && hasGroupingGaps(scale.props)
            ? 0
            : 0.5);
    if (
        scale?.type == "band" ||
        scale?.type == "point" ||
        scale?.type == "ordinal"
    ) {
        const { intern, indexer, readDomain, readViewport } =
            getCategoricalMapping(mark, channel, scale);
        const input = encoder.constant
            ? liveValue(() => intern(data.readFirst(accessor)), "u32")
            : {
                  data: toCategorySeries(
                      mark,
                      channel,
                      data,
                      accessor,
                      intern,
                      indexer
                  ),
                  type: /** @type {const} */ ("u32"),
              };
        return Object.assign(input, {
            scale:
                scale.type == "ordinal"
                    ? // Ordinal outputs already include Core's range reversal.
                      createOrdinalPositionScale(
                          scale,
                          getPositionRange(channel, coords, undefined),
                          readDomain
                      )
                    : createBandPositionScale(
                          scale,
                          getPositionRange(channel, coords, undefined),
                          readDomain,
                          readViewport,
                          band,
                          channel
                      ),
        });
    } else if (scale?.type == "index" || scale?.type == "locus") {
        // Core's projected x uses the genomic band start. WebGPU's band
        // position starts at the lower pixel edge on a reversed range.
        const indexBand =
            bandOverride === undefined &&
            range[0] > range[1] &&
            (channel === "x" || channel === "x2") &&
            getResolvedTriangleDirection(mark.unitView)
                ? 1 - band
                : band;
        const large =
            packedIndex || isLargeIndexDomain(scale.domain().map(Number));
        const input = encoder.constant
            ? createIndexValue(
                  mark,
                  channel,
                  () => data.readFirst(accessor),
                  large
              )
            : {
                  data: toIndexArray(mark, channel, data, accessor, large),
                  type: /** @type {const} */ ("u32"),
              };
        return Object.assign(input, {
            ...(large ? { inputComponents: /** @type {const} */ (2) } : {}),
            scale: createIndexPositionScale(
                scale,
                range,
                indexBand,
                channel,
                getGapPeer(encoder.channelDef)
            ),
        });
    }

    const input = encoder.constant
        ? liveValue(() => {
              const value = Number(data.readFirst(accessor));
              if (!Number.isFinite(value)) {
                  throw unsupported(
                      mark,
                      `Channel "${channel}" is not finite.`
                  );
              }
              return value;
          }, "f32")
        : {
              data: toFloat32Array(mark, channel, data, accessor),
              type: /** @type {const} */ ("f32"),
          };
    return Object.assign(input, {
        scale: createPositionScale(mark, channel, scale, range),
    });
}

/**
 * @param {import("../../types/encoder.js").VegaScale} scale
 * @param {[number, number]} range
 * @param {() => number[]} readDomain
 * @param {() => import("../../scales/scaleBand.js").CategoricalViewport | null} readViewport
 * @param {number} band
 * @param {string} channel
 */
function createBandPositionScale(
    scale,
    range,
    readDomain,
    readViewport,
    band,
    channel
) {
    const configurableScale = /** @type {any} */ (scale);
    const reverse = range[1] < range[0];
    // Core's effective range already includes reversal and can extend beyond
    // the viewport when an App layout translates or expands complete bands.
    const readRange = () =>
        scale
            .range()
            .map((value) => range[0] + Number(value) * (range[1] - range[0]));
    const result = retainScaleLeaves(
        bandScale({
            domain: readDomain(),
            range: readRange(),
            paddingInner:
                scale.type == "point" ? 1 : configurableScale.paddingInner(),
            paddingOuter: configurableScale.paddingOuter(),
            align: reverse
                ? 1 - configurableScale.align()
                : configurableScale.align(),
            band: reverse ? 1 - band : band,
        }),
        readDomain,
        readRange
    );
    retainScaleLeaf(result, "viewport", readViewport);
    return retainBandScaleProperties(result, scale, channel);
}

/**
 * Map Core's ordinal positional outputs into the requested coordinate range.
 *
 * @param {import("../../types/encoder.js").VegaScale} scale
 * @param {[number, number]} range
 * @param {() => number[]} readDomain
 */
function createOrdinalPositionScale(scale, range, readDomain) {
    const readRange = () =>
        scale
            .range()
            .map((value) => range[0] + Number(value) * (range[1] - range[0]));
    return retainScaleLeaves(
        ordinalScale({
            domain: readDomain(),
            range: readRange(),
        }),
        readDomain,
        readRange
    );
}

/**
 * @param {import("../../types/encoder.js").VegaScale} scale
 * @param {[number, number]} range
 * @param {number} band
 * @param {string} channel
 * @param {string | undefined} peer
 */
function createIndexPositionScale(scale, range, band, channel, peer) {
    const configurableScale = /** @type {any} */ (scale);
    const result = retainScaleLeaves(
        indexScale({
            domain: scale.domain().map(Number),
            range,
            paddingInner: configurableScale.paddingInner(),
            paddingOuter: configurableScale.paddingOuter(),
            align: configurableScale.align(),
            band,
        }),
        () => scale.domain().map(Number)
    );
    return retainBandScaleProperties(result, scale, channel, peer);
}

/** Keep padding and grouping-gap inputs live in retained scale configs.
 * @param {import("@genome-spy/webgpu-renderer").DefinedChannelScale} target
 * @param {import("../../types/encoder.js").VegaScale} scale
 * @param {string} channel
 * @param {string} [peer]
 */
function retainBandScaleProperties(target, scale, channel, peer) {
    const source = /** @type {any} */ (scale);
    /** @type {(keyof import("@genome-spy/webgpu-renderer").DefinedChannelScale)[]} */
    const properties =
        scale.type === "band" || scale.type === "index"
            ? ["paddingInner", "paddingOuter"]
            : [];
    target.gapEnabled = hasGroupingGaps(scale.props);
    if (target.gapEnabled) {
        Object.assign(target, {
            gapAxis: channel[0] === "y" ? "y" : "x",
        });
        properties.push("gapPositions", "gapWidth");
        if ("gapDomain" in source) {
            Object.assign(target, { gapPeer: peer });
            properties.push("gapDomain");
        }
    }
    for (const property of properties) {
        retainScaleLeaf(target, property, () => source[property]());
    }
    return target;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createNumericChannel(mark, channel, data) {
    return createConditionalChannel(mark, channel, (encoder) =>
        isStaticConstantEncoder(encoder)
            ? {
                  value: Number(data.readFirst(encoder.branches[0].accessor)),
              }
            : createNumericBranch(mark, channel, data, encoder)
    );
}

/** @param {import("../../types/encoder.js").Encoder} encoder */
function isStaticConstantEncoder(encoder) {
    const channelDef = encoder.channelDef;
    return (
        encoder.constant &&
        !encoder.scale &&
        ((isValueDef(channelDef) && !isExprRef(channelDef.value)) ||
            (isDatumDef(channelDef) && !isExprRef(channelDef.datum)))
    );
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createNumericBranch(mark, channel, data, encoder) {
    if (encoder.constant) {
        return liveValue(() =>
            Number(data.readFirst(encoder.branches[0].accessor))
        );
    }

    const accessor = encoder.branches[0].accessor;
    if (
        encoder.scale?.type == "ordinal" ||
        encoder.scale?.type == "band" ||
        encoder.scale?.type == "point"
    ) {
        const { values, readDomain, readViewport } = toCategoricalArray(
            mark,
            channel,
            data,
            accessor,
            encoder.scale
        );
        return {
            data: values,
            type: "u32",
            scale:
                encoder.scale.type == "ordinal"
                    ? createNonPositionalScale(
                          mark,
                          channel,
                          encoder.scale,
                          readDomain
                      )
                    : createBandPositionScale(
                          encoder.scale,
                          [0, 1],
                          readDomain,
                          readViewport,
                          /** @type {import("../../spec/channel.js").BandMixins} */ (
                              encoder.channelDef
                          ).band ?? 0.5,
                          channel
                      ),
        };
    }
    const config = {
        data: toFloat32Array(mark, channel, data, accessor),
        type: /** @type {const} */ ("f32"),
    };
    const scale = createNonPositionalScale(mark, channel, encoder.scale);
    return scale ? { ...config, scale } : config;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {Map<string, number>} values
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createEnumChannel(mark, channel, data, values) {
    return createConditionalChannel(mark, channel, (encoder) =>
        createEnumBranch(mark, channel, data, values, encoder)
    );
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {Map<string, number>} values
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createEnumBranch(mark, channel, data, values, encoder) {
    if (encoder.constant) {
        return liveValue(
            () =>
                getEnumValue(
                    mark,
                    channel,
                    values,
                    data.readFirst(encoder.branches[0].accessor)
                ),
            "u32"
        );
    }

    const accessor = encoder.branches[0].accessor;
    if (encoder.scale?.type == "ordinal") {
        const { values: categoryValues, readDomain } = toCategoricalArray(
            mark,
            channel,
            data,
            accessor,
            encoder.scale
        );
        return {
            data: categoryValues,
            type: "u32",
            scale: retainScaleLeaves(
                ordinalScale({
                    domain: readDomain(),
                    range: encoder.scale
                        .range()
                        .map((value) =>
                            getEnumValue(mark, channel, values, value)
                        ),
                }),
                readDomain,
                () =>
                    encoder.scale
                        .range()
                        .map((value) =>
                            getEnumValue(mark, channel, values, value)
                        )
            ),
        };
    }

    if (encoder.scale?.type == "threshold") {
        return {
            data: toFloat32Array(mark, channel, data, accessor),
            type: "f32",
            scale: retainScaleLeaves(
                thresholdScale({
                    domain: encoder.scale.domain().map(Number),
                    range: createEnumThresholdRange(
                        mark,
                        channel,
                        values,
                        encoder.scale
                    ),
                }),
                () => encoder.scale.domain().map(Number),
                () =>
                    createEnumThresholdRange(
                        mark,
                        channel,
                        values,
                        encoder.scale
                    )
            ),
        };
    }

    return {
        data: toCategorySeries(mark, channel, data, accessor, (value) =>
            getEnumValue(mark, channel, values, value)
        ),
        type: "u32",
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createColorChannel(mark, channel, data) {
    return createConditionalChannel(mark, channel, (encoder) =>
        createColorBranch(mark, channel, data, encoder)
    );
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {import("../../types/encoder.js").Encoder} encoder
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createColorBranch(mark, channel, data, encoder) {
    if (isStaticConstantEncoder(encoder)) {
        return {
            value: toRgba(mark, data.readFirst(encoder.branches[0].accessor)),
        };
    }
    if (encoder.constant) {
        return liveValue(() =>
            toRgba(mark, data.readFirst(encoder.branches[0].accessor))
        );
    }

    const accessor = encoder.branches[0].accessor;
    const scale = encoder.scale;
    if (!scale || scale.type === "null") {
        return {
            data: getCachedSeries(mark, channel, data, accessor, () => {
                try {
                    return toUint32Array(data, accessor, packCssColor);
                } catch (error) {
                    throw unsupported(mark, error.message, error);
                }
            }),
            type: "u32",
            scale: rgba8Unorm,
        };
    }

    if (scale.type == "ordinal") {
        const { values, readDomain } = toCategoricalArray(
            mark,
            channel,
            data,
            accessor,
            scale
        );
        return {
            data: values,
            type: "u32",
            inputComponents: 1,
            scale: createColorScale(mark, channel, scale, readDomain),
        };
    }

    return {
        data: toFloat32Array(mark, channel, data, accessor),
        type: "f32",
        inputComponents: 1,
        scale: createColorScale(mark, channel, scale),
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {import("../../types/encoder.js").VegaScale} scale
 * @param {(() => number[])} [readOrdinalDomain]
 */
function createColorScale(mark, channel, scale, readOrdinalDomain) {
    const configurableScale = /** @type {any} */ (scale);
    if (scale.type == "ordinal") {
        return retainScaleLeaves(
            ordinalScale({
                domain: readOrdinalDomain?.(),
                range: scale.range(),
            }),
            readOrdinalDomain,
            () => scale.range()
        );
    } else if (
        scale.type == "sequential-linear" ||
        scale.type == "diverging-linear"
    ) {
        return retainScaleLeaves(
            linearScale({
                domain: getInterpolatorDomain(scale),
                range: configurableScale.interpolator(),
                clamp: configurableScale.clamp(),
            }),
            () => getInterpolatorDomain(scale),
            () => configurableScale.interpolator()
        );
    } else if (scale.type == "sequential-log") {
        return retainScaleLeaves(
            logScale({
                domain: getInterpolatorDomain(scale),
                range: configurableScale.interpolator(),
                base: configurableScale.base(),
                clamp: configurableScale.clamp(),
            }),
            () => getInterpolatorDomain(scale),
            () => configurableScale.interpolator()
        );
    } else if (scale.type == "linear") {
        return retainScaleLeaves(
            linearScale({
                domain: scale.domain().map(Number),
                range: scale.range(),
                interpolate: configurableScale.interpolate(),
                clamp: configurableScale.clamp(),
            }),
            () => scale.domain().map(Number),
            () => scale.range()
        );
    } else if (scale.type == "threshold") {
        return retainScaleLeaves(
            thresholdScale({
                domain: scale.domain().map(Number),
                range: scale.range(),
            }),
            () => scale.domain().map(Number),
            () => scale.range()
        );
    } else if (scale.type == "quantize") {
        return retainScaleLeaves(
            quantizeScale({
                domain: scale.domain().map(Number),
                range: scale.range(),
            }),
            () => scale.domain().map(Number),
            () => scale.range()
        );
    }

    throw unsupported(
        mark,
        `Scale type "${scale.type}" on channel "${channel}" is not supported.`
    );
}

/** @param {import("../../types/encoder.js").VegaScale} scale */
function getInterpolatorDomain(scale) {
    const domain = scale.domain().map(Number);
    return [domain[0], domain.at(-1)];
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @returns {import("@genome-spy/webgpu-renderer").TextStringChannelConfigInput}
 */
function createTextChannel(mark, data) {
    const encoder = requireEncoder(mark, "text");
    assertUnconditional(mark, "text", encoder);
    const channelDef = encoder.channelDef;
    const formatValue =
        "format" in channelDef
            ? numberFormat(channelDef.format)
            : (/** @type {any} */ d) => d;
    const accessor = encoder.branches[0].accessor;
    /** @param {Scalar} raw */
    const stringify = (raw) => {
        const value = formatValue(raw);
        return value == null ? "" : String(value);
    };
    if (encoder.constant) {
        return { value: stringify(readFirstEncoded(data, encoder)) };
    }
    return {
        data: getCachedSeries(mark, "text", data, accessor, () => {
            /** @type {string[]} */
            const strings = new Array(data.length);
            data.visitValues(accessor, (value, index) => {
                strings[index] = stringify(
                    encoder.scale
                        ? /** @type {any} */ (encoder.scale)(value)
                        : value
                );
            });
            return strings;
        }),
    };
}

/**
 * Creates an unscaled glyph-local offset channel. dx/dy move the glyph before
 * rotation, whereas xOffset/yOffset are independently scaleable mark offsets.
 *
 * @deprecated Remove the channel representation in GenomeSpy v2.0.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {"x" | "y"} axis
 * @param {MarkData} data
 * @returns {import("@genome-spy/webgpu-renderer").ChannelConfigInput}
 */
function createGlyphOffsetChannel(mark, axis, data) {
    const channel = axis == "x" ? "dx" : "dy";
    const encoder = mark.encoders[channel];
    if (!encoder) {
        return numericPropertyValue(mark, channel);
    }

    assertUnconditional(mark, channel, encoder);
    const accessor = encoder.branches[0].accessor;
    if (accessor.constant) {
        return liveValue(() => Number(data.readFirst(accessor)));
    }
    return {
        data: data.writeSeries(accessor, new Float32Array(data.length), Number),
        type: "f32",
    };
}

/**
 * Returns the viewport-relative pixel range used by text marks. Keeping text
 * positions local lets the renderer apply facet placement and fit ranges
 * without losing precision to large canvas coordinates.
 *
 * @param {string} channel
 * @param {import("../../view/layout/rectangle.js").default} coords
 * @param {import("../../types/encoder.js").VegaScale | undefined} scale
 * @returns {[number, number]}
 */
function getPositionRange(channel, coords, scale) {
    const reverse =
        /** @type {{ props?: { reverse?: boolean } } | undefined} */ (
            /** @type {unknown} */ (scale)
        )?.props?.reverse;
    if (channel[0] == "x") {
        return reverse ? [coords.width, 0] : [0, coords.width];
    }
    return reverse ? [0, coords.height] : [coords.height, 0];
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {import("../../types/encoder.js").VegaScale | undefined} scale
 * @param {[number, number]} range
 * @returns {import("@genome-spy/webgpu-renderer").ConfiguredScale<"linear">}
 */
function createPositionScale(mark, channel, scale, range) {
    if (!scale || scale.type == "null") {
        return linearScale({ domain: [0, 1], range });
    }
    return createNumericScale(mark, channel, scale, range);
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {import("../../types/encoder.js").VegaScale | undefined} scale
 * @param {number[] | (() => number[])} [domain]
 * @returns {import("@genome-spy/webgpu-renderer").ConfiguredScale<"identity" | "linear"> | undefined}
 */
function createNonPositionalScale(mark, channel, scale, domain) {
    if (!scale || scale.type == "null") {
        return undefined;
    }
    if (scale.type == "identity") {
        return identityScale();
    }
    return createNumericScale(
        mark,
        channel,
        scale,
        () => scale.range().map(Number),
        domain
    );
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {import("../../types/encoder.js").VegaScale} scale
 * @param {number[] | (() => number[])} range
 * @param {number[] | (() => number[])} [domain]
 * @returns {import("@genome-spy/webgpu-renderer").ConfiguredScale<any>}
 */
function createNumericScale(mark, channel, scale, range, domain) {
    const configurableScale = /** @type {any} */ (scale);
    const readDomain =
        typeof domain == "function"
            ? domain
            : domain
              ? () => domain
              : () => scale.domain().map(Number);
    const readRange = typeof range == "function" ? range : () => range;
    const options = /** @type {Record<string, any>} */ ({
        domain: readDomain(),
        range: readRange(),
        clamp: getScaleProperty(configurableScale, "clamp", false),
    });
    const round = getScaleProperty(
        configurableScale,
        "round",
        scale.props?.round ?? false
    );
    if (round) {
        options.round = true;
    }

    let configured;
    switch (scale.type) {
        case "linear":
        case "sequential-linear":
        case "diverging-linear":
            configured = linearScale(options);
            break;
        case "log":
            configured = logScale({
                ...options,
                base: getScaleProperty(configurableScale, "base", 10),
            });
            break;
        case "pow":
            configured = powScale({
                ...options,
                exponent: getScaleProperty(configurableScale, "exponent", 1),
            });
            break;
        case "sqrt":
            configured = sqrtScale(options);
            break;
        case "symlog":
            configured = symlogScale({
                ...options,
                constant: getScaleProperty(configurableScale, "constant", 1),
            });
            break;
        case "quantize":
            configured = quantizeScale(options);
            break;
        case "threshold":
            configured = thresholdScale(options);
            break;
        case "ordinal":
            configured = ordinalScale(options);
            break;
        default:
            throw unsupported(
                mark,
                `Scale type "${scale.type}" on channel "${channel}" is not supported.`
            );
    }
    return retainScaleLeaves(configured, readDomain, readRange);
}

/**
 * Keeps a renderer scale's updateable leaves connected to its Core source.
 *
 * @param {import("@genome-spy/webgpu-renderer").DefinedChannelScale} scale
 * @param {(() => number[])} [readDomain]
 * @param {(() => any)} [readRange]
 */
function retainScaleLeaves(scale, readDomain, readRange) {
    if (readDomain) retainScaleLeaf(scale, "domain", readDomain);
    if (readRange) retainScaleLeaf(scale, "range", readRange);
    return scale;
}

/**
 * @param {import("@genome-spy/webgpu-renderer").DefinedChannelScale} scale
 * @param {keyof import("@genome-spy/webgpu-renderer").DefinedChannelScale} property
 * @param {() => any} read
 */
function retainScaleLeaf(scale, property, read) {
    Object.defineProperty(scale, property, { enumerable: true, get: read });
}

/**
 * @param {Record<string, any>} scale
 * @param {string} property
 * @param {any} fallback
 */
function getScaleProperty(scale, property, fallback) {
    const value = scale[property];
    return typeof value == "function" ? value() : (value ?? fallback);
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {Map<string, number>} values
 * @param {unknown} raw
 */
function getEnumValue(mark, channel, values, raw) {
    const value = values.get(String(raw));
    if (value === undefined) {
        throw unsupported(mark, `Unsupported ${channel}: ${String(raw)}`);
    }
    return value;
}

/**
 * Core's configurable default shape range has five entries, while a
 * threshold with five domain breaks needs six slots. WebGL reuses the final
 * range entry for the open-ended last bucket; make that compatibility explicit.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {Map<string, number>} values
 * @param {import("../../types/encoder.js").VegaScale} scale
 */
function createEnumThresholdRange(mark, channel, values, scale) {
    const domain = scale.domain();
    const range = scale
        .range()
        .map((value) => getEnumValue(mark, channel, values, value));
    while (range.length < domain.length + 1) {
        range.push(range.at(-1));
    }
    return range;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {MarkData} data
 * @returns {Record<string, import("@genome-spy/webgpu-renderer").ChannelConfigInput>}
 */
function createUniqueIdChannel(mark, data) {
    const encoder = mark.encoders.uniqueId;
    if (!encoder) {
        return {};
    }
    assertUnconditional(mark, "uniqueId", encoder);
    if (encoder.constant) {
        return {
            uniqueId: liveValue(
                () =>
                    readUnsignedInteger(
                        mark,
                        "uniqueId",
                        readFirstEncoded(data, encoder)
                    ),
                "u32"
            ),
        };
    }

    const accessor = encoder.branches[0].accessor;
    return {
        uniqueId: {
            data: getCachedSeries(mark, "uniqueId", data, accessor, () => {
                const create = () =>
                    toUint32Array(data, accessor, (value) =>
                        readUnsignedInteger(mark, "uniqueId", value)
                    );
                return accessor.fieldBinding?.normalize
                    ? create()
                    : prepareScalarSeries(
                          mark,
                          "uniqueId",
                          data,
                          accessor,
                          Uint32Array,
                          create
                      );
            }),
            type: "u32",
        },
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {unknown} raw
 */
function readUnsignedInteger(mark, channel, raw) {
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
        throw unsupported(
            mark,
            `Channel "${channel}" must contain u32 integers.`
        );
    }
    return value;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @returns {import("../../types/encoder.js").Encoder}
 */
function requireEncoder(mark, channel) {
    const encoder =
        /** @type {Record<string, import("../../types/encoder.js").Encoder | undefined>} */ (
            mark.encoders
        )[channel];
    if (!encoder) {
        throw unsupported(mark, `Missing encoder for channel "${channel}".`);
    }
    return encoder;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {import("../../types/encoder.js").Encoder} encoder
 */
function assertUnconditional(mark, channel, encoder) {
    if (encoder.branches.length != 1) {
        throw unsupported(
            mark,
            `Conditional channel "${channel}" is not supported.`
        );
    }
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {import("../../types/encoder.js").Accessor} accessor
 */
function toFloat32Array(mark, channel, data, accessor) {
    return getCachedSeries(mark, channel, data, accessor, () => {
        const normalize = accessor.fieldBinding?.normalize;
        const create = () =>
            data.writeSeries(
                accessor,
                new Float32Array(data.length),
                (rawValue) => {
                    const value = Number(rawValue);
                    if (!Number.isFinite(value) && !Number.isNaN(value)) {
                        throw unsupported(
                            mark,
                            `Channel "${channel}" contains an infinite value.`
                        );
                    }
                    return value;
                }
            );
        return !normalize || normalize === finiteNumber
            ? prepareScalarSeries(
                  mark,
                  channel,
                  data,
                  accessor,
                  normalize ?? Float32Array,
                  create
              )
            : create();
    });
}

/** @param {MarkData} data @param {import("../../types/encoder.js").Encoder} encoder */
function readFirstEncoded(data, encoder) {
    const value = data.readFirst(encoder.branches[0].accessor);
    return encoder.scale ? /** @type {any} */ (encoder.scale)(value) : value;
}

/**
 * @param {MarkData} data
 * @param {Accessor} accessor
 * @param {(value: Scalar) => number} convert
 * @param {import("../dictionaryIds.js").CategoryIndexer} [indexer]
 */
function toUint32Array(data, accessor, convert, indexer) {
    return data.writeSeries(
        accessor,
        new Uint32Array(data.length),
        convert,
        indexer
    );
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {Accessor} accessor
 * @param {(value: Scalar) => number} convert
 * @param {import("../dictionaryIds.js").CategoryIndexer} [indexer]
 */
function toCategorySeries(mark, channel, data, accessor, convert, indexer) {
    return getCachedSeries(mark, channel, data, accessor, () => {
        if (mark instanceof RasterMark) {
            return toUint32Array(data, accessor, convert, indexer);
        }

        let widths = CATEGORY_SERIES_WIDTHS.get(mark);
        if (!widths) CATEGORY_SERIES_WIDTHS.set(mark, (widths = new Map()));

        // Keep the format across filtering and updates that happen to omit large IDs.
        let width = widths.get(channel) ?? 1;
        const column =
            indexer &&
            !accessor.fieldBinding?.normalize &&
            shareableColumn(mark, data, accessor, getDictionaryColumn);
        const cache = column && preparedColumn(data, column);
        const cached =
            /** @type {Uint8Array | Uint16Array | Uint32Array | undefined} */ (
                cache && cache.get(indexer)?.deref()
            );
        if (cached && cached.BYTES_PER_ELEMENT >= width) {
            widths.set(
                channel,
                /** @type {1 | 2 | 4} */ (cached.BYTES_PER_ELEMENT)
            );
            return independentSeries(mark, channel, cached);
        }

        const values = toUint32Array(data, accessor, convert, indexer);
        if (width !== 4) {
            for (const id of values) {
                if (id > 0xffff) {
                    width = 4;
                    break;
                }
                if (id > 0xff) width = 2;
            }
        }
        widths.set(channel, width);
        const prepared =
            width === 1
                ? new Uint8Array(values)
                : width === 2
                  ? new Uint16Array(values)
                  : values;
        if (cache) cache.set(indexer, new WeakRef(prepared));
        return prepared;
    });
}

/**
 * The renderer accepts Float64 index data as a request to pack each safe
 * integer into two u32 components. Always use that path so scale-domain updates
 * cannot change the series representation.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {import("../../types/encoder.js").Accessor} accessor
 * @param {boolean} large
 */
function toIndexArray(mark, channel, data, accessor, large) {
    const indexFormat = large ? "large" : "regular";
    return getCachedSeries(
        mark,
        `${channel}:${indexFormat}`,
        data,
        accessor,
        () => {
            const convert = (/** @type {Scalar} */ value) =>
                readIndexValue(mark, channel, value);
            if (!large) return toUint32Array(data, accessor, convert);
            const values = data.writeSeries(
                accessor,
                new Float64Array(data.length),
                convert
            );
            return packHighPrecisionU32Array(values);
        },
        indexFormat
    );
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {unknown} rawValue
 */
function readIndexValue(mark, channel, rawValue) {
    const value = Math.floor(Number(rawValue));
    if (!Number.isSafeInteger(value) || value < 0) {
        throw unsupported(
            mark,
            `Channel "${channel}" must contain finite non-negative values within the safe integer range.`
        );
    }
    return value;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {() => unknown} read
 * @param {boolean} large
 */
function createIndexValue(mark, channel, read, large) {
    if (!large) {
        return liveValue(() => readIndexValue(mark, channel, read()), "u32");
    }

    // Reuse the packing buffers when a parameter-backed datum changes.
    const source = [0];
    const packed = new Uint32Array(2);
    return liveValue(() => {
        source[0] = readIndexValue(mark, channel, read());
        packHighPrecisionU32ArrayInto(source, packed);
        return packed;
    }, "u32");
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {import("../../types/encoder.js").Accessor} accessor
 * @param {import("../../types/encoder.js").VegaScale} scale
 */
function toCategoricalArray(mark, channel, data, accessor, scale) {
    const { intern, indexer, readDomain, readViewport } = getCategoricalMapping(
        mark,
        channel,
        scale
    );
    const values = toCategorySeries(
        mark,
        channel,
        data,
        accessor,
        intern,
        indexer
    );
    return { values, readDomain, readViewport };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {import("../../types/encoder.js").VegaScale} scale
 */
function getCategoricalMapping(mark, channel, scale) {
    const indexer = /** @type {any} */ (scale).props?.domainIndexer;
    /** @param {import("../../spec/channel.js").Scalar} value */
    const intern = (value) =>
        readUnsignedInteger(mark, channel, indexer ? indexer(value) : value);

    const key = /** @type {import("../../spec/channel.js").Channel} */ (
        channel
    );
    const encoder = mark.encoders[key];
    const scaleChannel =
        encoder.branches.find((branch) => branch.accessor.scaleChannel)
            ?.accessor.scaleChannel ?? getPrimaryChannel(key);
    if (!isChannelWithScale(scaleChannel))
        throw unsupported(mark, "Missing categorical scale channel.");
    const resolution = mark.unitView.getScaleResolution(scaleChannel);
    const domainRef = resolution.getDomainRef();
    const mappingRef = resolution.getMappingRef();
    /** @type {readonly any[] | undefined} */
    let previous;
    /** @type {number[]} */
    let mapped;
    const readDomain = () => {
        const domain = domainRef.get();
        if (domain !== previous) {
            previous = domain;
            mapped = domain.map(intern);
            // Membership changes replace this private array; navigation can reuse it.
            Object.freeze(mapped);
        }
        return mapped;
    };
    // Completed mappings retain owned viewport snapshots; the public scale
    // getter validates and copies the same value on every read.
    const readViewport = () => mappingRef.get()?.viewport ?? null;
    return { intern, indexer, readDomain, readViewport };
}

/**
 * @template {import("@genome-spy/webgpu-renderer").SeriesData} T
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} channel
 * @param {MarkData} data
 * @param {import("../../types/encoder.js").Accessor} accessor
 * @param {() => T} create
 * @param {"large" | "regular"} [indexFormat]
 * @returns {T}
 */
function getCachedSeries(mark, channel, data, accessor, create, indexFormat) {
    if (!("field" in accessor.channelDef)) {
        return measurePerformance("seriesExtraction." + channel, create);
    }

    let cache = SERIES_CACHE.get(mark);
    if (!cache || cache.data !== data) {
        cache = { data, channels: new Map() };
        SERIES_CACHE.set(mark, cache);
    }

    const cached = cache.channels.get(channel);
    if (cached?.accessor === accessor) {
        return /** @type {T} */ (cached.series);
    }

    // Raw index values can be shared even when channels use different bands.
    const binding = accessor.fieldBinding;
    const shared =
        indexFormat &&
        binding &&
        cache.channels.values().find((entry) => {
            const peer = entry.accessor.fieldBinding;
            return (
                entry.indexFormat === indexFormat &&
                peer?.field === binding.field &&
                peer.normalize === binding.normalize
            );
        });
    const series =
        shared?.series ??
        measurePerformance("seriesExtraction." + channel, create);
    cache.channels.set(channel, { accessor, series, indexFormat });
    return /** @type {T} */ (series);
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string[]} properties
 * @param {number[]} fallbacks
 * @param {number[]} [target]
 * @param {(() => any)[]} [readers]
 * @returns {number[]}
 */
function readNumericPropertyVector(
    mark,
    properties,
    fallbacks,
    target = fallbacks.slice(),
    readers
) {
    for (let i = 0; i < properties.length; i++)
        target[i] = readNumericProperty(
            mark,
            properties[i],
            fallbacks[i],
            readers?.[i]
        );
    return target;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} property
 * @param {number} [fallback]
 * @param {() => any} [read]
 */
function readNumericProperty(mark, property, fallback, read) {
    const value = (read ? read() : readProperty(mark, property)) ?? fallback;
    if (typeof value != "number") {
        throw unsupported(
            mark,
            `Property "${property}" must be a number for the WebGPU renderer.`
        );
    }
    return value;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} property
 * @returns {number | null}
 */
function readNullableNumericProperty(mark, property) {
    const value = readProperty(mark, property);
    if (value == null) {
        return null;
    }
    if (typeof value != "number") {
        throw unsupported(
            mark,
            `Property "${property}" must be a number for the WebGPU renderer.`
        );
    }
    return value;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} property
 * @returns {[number, number]}
 */
function readDistancePair(mark, property) {
    const value = readProperty(mark, property);
    if (value == null || value === false) {
        return [0, 0];
    }
    if (
        !Array.isArray(value) ||
        value.length != 2 ||
        !value.every((entry) => typeof entry == "number")
    ) {
        throw unsupported(mark, `Property "${property}" must be a pair.`);
    }
    return /** @type {[number, number]} */ (value);
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} property
 */
function cornerRadiusValue(mark, property) {
    if (/** @type {Record<string, any>} */ (mark.properties)[property] == null)
        return numericPropertyValue(mark, "cornerRadius");
    const readRadius = createPropertyReader(mark, "cornerRadius");
    const readCorner = createPropertyReader(mark, property);
    return staticOrLivePropertyValue(mark, ["cornerRadius", property], () =>
        readNumericProperty(
            mark,
            property,
            readNumericProperty(mark, "cornerRadius", undefined, readRadius),
            readCorner
        )
    );
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} property
 * @param {Map<string, number>} values
 * @param {string} [fallback]
 */
function mapProperty(mark, property, values, fallback) {
    const raw = String(readProperty(mark, property) ?? fallback);
    const value = values.get(raw);
    if (value === undefined) {
        throw unsupported(mark, `Unsupported ${property}: ${raw}`);
    }
    return value;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} property
 */
function readProperty(mark, property) {
    const value = /** @type {Record<string, any>} */ (mark.properties)[
        property
    ];
    return isExprRef(value) ? mark.getRenderingExpression(value)() : value;
}

/**
 * Captures the existing expression owner once, without another subscription.
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} property
 * @returns {() => any}
 */
function createPropertyReader(mark, property) {
    const value = /** @type {Record<string, any>} */ (mark.properties)[
        property
    ];
    return isExprRef(value) ? mark.getRenderingExpression(value) : () => value;
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} property
 * @param {number} [fallback]
 */
function numericPropertyValue(mark, property, fallback) {
    const value = /** @type {Record<string, any>} */ (mark.properties)[
        property
    ];
    if (!isExprRef(value))
        return { value: readNumericProperty(mark, property, fallback) };
    const read = mark.getRenderingExpression(value);
    return liveValue(() => readNumericProperty(mark, property, fallback, read));
}

/**
 * Emits literal mark properties as renderer constants while keeping expression
 * properties updateable. Every listed property contributes to the value.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {string[]} properties
 * @param {() => number | number[]} read
 * @param {import("@genome-spy/webgpu-renderer").ScalarType} [type]
 */
function staticOrLivePropertyValue(mark, properties, read, type) {
    const rawProperties = /** @type {Record<string, any>} */ (mark.properties);
    if (properties.some((property) => isExprRef(rawProperties[property]))) {
        return liveValue(read, type);
    }
    return {
        value: read(),
        ...(type ? { type } : {}),
    };
}

/**
 * Exposes a retained leaf that already has an explicit slot contract.
 *
 * @template T
 * @param {() => T} read
 * @param {import("@genome-spy/webgpu-renderer").ScalarType} [type]
 */
function liveValue(read, type) {
    return {
        get value() {
            return read();
        },
        dynamic: true,
        ...(type ? { type } : {}),
    };
}

/**
 * Converts expression-backed mark properties into semantic slot updates.
 * Shader representation stays inside the renderer program that owns it.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {Record<string, (value: any) => any>} definitions
 * @returns {Record<string, {value: any, dynamic?: boolean}>}
 */
function createDynamicProperties(mark, definitions) {
    mark.initializeRenderingRevisions(Object.keys(definitions));
    /** @type {Record<string, {value: any, dynamic?: boolean}>} */
    const properties = {};
    for (const [property, adjust] of Object.entries(definitions)) {
        const value = /** @type {Record<string, any>} */ (mark.properties)[
            property
        ];
        if (!isExprRef(value)) {
            continue;
        }
        const read = mark.getRenderingExpression(value);
        properties[property] = liveValue(() => adjust(read()));
    }
    return properties;
}

/**
 * Keeps a vector uniform live when any of its individual Core properties is an
 * expression reference.
 *
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} name
 * @param {string[]} properties
 * @param {number[]} fallbacks
 * @returns {Record<string, {value: number[]}>}
 */
function createDynamicNumericVectorProperty(mark, name, properties, fallbacks) {
    const rawProperties = /** @type {Record<string, any>} */ (mark.properties);
    const expressionProperties = properties.filter((property) =>
        isExprRef(rawProperties[property])
    );
    mark.initializeRenderingRevisions(expressionProperties);
    if (expressionProperties.length == 0) {
        return {};
    }
    const vector = fallbacks.slice();
    const readers = properties.map((property) =>
        createPropertyReader(mark, property)
    );
    return {
        [name]: liveValue(() =>
            readNumericPropertyVector(
                mark,
                properties,
                fallbacks,
                vector,
                readers
            )
        ),
    };
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {unknown} value
 * @returns {[number, number, number, number]}
 */
function toRgba(mark, value) {
    if (value == null) {
        return [0, 0, 0, 0];
    }
    try {
        return cssColorToRgba(String(value));
    } catch {
        throw unsupported(mark, `Invalid color: ${String(value)}`);
    }
}

/**
 * @param {import("../../marks/mark.js").default} mark
 * @param {string} message
 * @param {Error} [cause]
 */
function unsupported(mark, message, cause) {
    const error = new Error(
        `${message} Mark: ${mark.getType()}. View: ${mark.unitView.getPathString()}`,
        { cause }
    );
    /** @type {any} */ (error).view = mark.unitView;
    return error;
}

/**
 * @typedef {object} SeriesCache
 * @prop {MarkData} data
 * @prop {Map<string, {accessor: import("../../types/encoder.js").Accessor, series: import("@genome-spy/webgpu-renderer").SeriesData, indexFormat?: "large" | "regular"}>} channels
 */
