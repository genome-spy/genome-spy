import { isContinuous } from "vega-scale";
import { clampRange } from "vega-util";
import clamp from "../../utils/clamp.js";
import { isIndexLikeDomainType } from "../../scales/indexLikeDomainUtils.js";
import { createPrimitiveEventProxy } from "../../utils/interactionEvent.js";
import { invertScalePosition } from "../../scales/scalePosition.js";
import {
    asEventConfig,
    createEventPredicate,
    getEventFilterLocation,
    validateEventType,
} from "../../utils/interactionConfig.js";
import { startPointerDrag } from "../../utils/pointerDrag.js";
import { isExprRef } from "../../paramRuntime/paramUtils.js";
import { screenAxis, scaleFraction } from "../scaleProjection.js";
import Point from "../layout/point.js";
import Rectangle from "../layout/rectangle.js";
import {
    createSelectionRectOverlay,
    INTERVAL_DRAG_ACTIVE_PARAM,
} from "./selectionRect.js";
import { normalizeIntervalForSelection } from "../../scales/selectionDomainUtils.js";
import { zoomDomainByScaleType } from "../../scales/zoomDomainUtils.js";
import {
    createIntervalSelection,
    isActiveIntervalSelection,
} from "../../selection/selection.js";
import { ViewInteractionListenerTracker } from "../viewInteractionListenerTracker.js";

const EDGE_HIT_RADIUS = 3;
const EDGE_STROKE_OUTSET = 1;
const MIN_RESIZE_SPAN_PX = 1;
const MIN_TRANSLATE_SPAN_PX = 3;

/** @typedef {{ channel: import("../../spec/parameter.js").IntervalSelectionChannel, bound: 0 | 1, position: number, anchor: number, distance: number, sharedHandle: boolean }} ResizeEdge */

/**
 * @typedef {object} IntervalSelectionHost
 * @property {import("../view.js").default} view
 * @property {import("../containerView.js").default} layoutParent
 * @property {import("../../types/viewContext.js").default} context
 * @property {{ horizontal: boolean, getScale: () => import("../../scales/legendGradientMapping.js").NormalizedPositionScale | undefined, getDomain: () => [number, number], setDragActive: (active: boolean, creating: boolean) => void }} [ramp]
 * @property {boolean} [rotated]
 * @property {boolean} [captureInteractions]
 * @property {(point: Point) => Rectangle | undefined} getInteractionCoords
 * @property {(name: string, point: Point) => boolean} [ownsInteraction]
 * @property {(channel: import("../../spec/parameter.js").IntervalSelectionChannel, point: Point) => Rectangle} getProjectionCoords
 * @property {() => import("./selectionRect.js").SelectionRectOverlay | undefined} [getSelectionRect]
 * @property {(overlay: import("./selectionRect.js").SelectionRectOverlay) => void} [setSelectionRect]
 */

/** Handles interval selection interaction listeners for one layout host. */
export class IntervalSelectionController {
    /**
     * @param {IntervalSelectionHost} host
     * @param {string} name
     * @param {import("../../spec/parameter.js").Parameter} param
     * @param {import("../../spec/parameter.js").IntervalSelectionConfig} select
     * @param {import("../../paramRuntime/viewParamRuntime.js").default} [paramRuntime]
     * @param {boolean} [renderOverlay]
     * @param {import("./selectionRect.js").SelectionRectOverlay} [selectionRect]
     */
    constructor(
        host,
        name,
        param,
        select,
        paramRuntime = host.view.paramRuntime,
        renderOverlay = true,
        selectionRect
    ) {
        this.host = host;
        this.#viewListeners = new ViewInteractionListenerTracker(host.view);

        this.#setup(
            name,
            param,
            select,
            paramRuntime,
            renderOverlay,
            selectionRect
        );

        this.#unregisterSelectionController =
            paramRuntime.registerSelectionController(name, this);
    }

    /** @type {IntervalSelectionHost} */
    host;

    /** @type {ViewInteractionListenerTracker} */
    #viewListeners;

    /** @type {() => boolean} */
    #cancelActiveDrag = () => false;

    /** @type {(point: Point) => boolean} */
    #containsPoint = () => false;

    /** @type {() => void} */
    #unregisterSelectionController = () => {};

    /** @type {(() => void)[]} */
    #scaleDisposers = [];

    /**
     * @param {string} type
     * @param {import("../view.js").InteractionListener} listener
     * @param {boolean} [capture]
     */
    #addViewInteractionListener(
        type,
        listener,
        capture = this.host.captureInteractions
    ) {
        this.#viewListeners.add(type, listener, capture);
    }

    dispose() {
        this.#cancelActiveDrag();
        this.#unregisterSelectionController();
        this.#viewListeners.dispose();
        this.#scaleDisposers.splice(0).forEach((dispose) => dispose());
    }

    /**
     * Tests a canvas point against this controller's actual interaction host,
     * ownership, and current domain selection.
     *
     * @param {{ x: number, y: number }} point
     * @returns {boolean}
     */
    contains(point) {
        return this.#containsPoint(/** @type {Point} */ (point));
    }

    /**
     * @param {string} name
     * @param {import("../../spec/parameter.js").Parameter} param
     * @param {import("../../spec/parameter.js").IntervalSelectionConfig} select
     * @param {import("../../paramRuntime/viewParamRuntime.js").default} paramRuntime
     * @param {boolean} renderOverlay
     * @param {import("./selectionRect.js").SelectionRectOverlay | undefined} selectionRect
     */
    #setup(name, param, select, paramRuntime, renderOverlay, selectionRect) {
        const view = this.host.view;
        const channels = select.encodings ?? ["x"];
        const ramp = this.host.ramp;

        const scaleResolutions = Object.fromEntries(
            channels.map((channel) => {
                const resolution = view.getScaleResolution(channel);
                const scaleType = resolution?.getResolvedScaleType();

                if (!resolution || !scaleType || !isContinuous(scaleType)) {
                    throw new Error(
                        `No continuous scale found for interval selection param "${name}" on channel "${channel}"! Scale type is "${scaleType ?? "none"}".`
                    );
                }
                return [channel, resolution];
            })
        );
        for (const resolution of Object.values(scaleResolutions)) {
            const cancel = () => this.#cancelActiveDrag();
            if (ramp) {
                this.#scaleDisposers.push(resolution.observeMapping(cancel));
                continue;
            }
            resolution.addEventListener("domain", cancel);
            this.#scaleDisposers.push(() =>
                resolution.removeEventListener("domain", cancel)
            );
        }

        const requiresShiftToBrush = channels.some((channel) =>
            scaleResolutions[channel].isZoomable()
        );
        const eventConfig =
            /** @type {import("../../spec/parameter.js").EventConfig} */ (
                select.on ??
                    (requiresShiftToBrush
                        ? {
                              type: "mousedown",
                              filter: "event.shiftKey",
                          }
                        : {
                              type: "mousedown",
                          })
            );

        if (eventConfig.type !== "mousedown") {
            throw new Error(
                `Interval selection param "${name}" currently supports only "mousedown" in "on".`
            );
        }

        const { touchDrag = !eventConfig.filter && !requiresShiftToBrush } =
            select;
        const overridesPan = select.touchDrag !== undefined;
        const touchDragEnabled = isExprRef(touchDrag)
            ? paramRuntime.createExpression(touchDrag)
            : () => touchDrag;

        const source =
            "select" in param && typeof param.select === "object"
                ? param.select
                : undefined;
        const eventPredicate = createEventPredicate(
            eventConfig,
            getEventFilterLocation(paramRuntime, source, "on")
        );

        const zoomEventConfig = resolveIntervalZoomEventConfig(
            select.zoom,
            requiresShiftToBrush,
            name
        );
        const zoomEventPredicate = createEventPredicate(
            zoomEventConfig,
            getEventFilterLocation(paramRuntime, source, "zoom")
        );
        const clearEventConfig =
            /** @type {import("../../spec/parameter.js").EventConfig | undefined} */ (
                select.clear
            );
        const clearEventPredicate = createEventPredicate(
            clearEventConfig,
            getEventFilterLocation(paramRuntime, source, "clear")
        );

        const state = paramRuntime.getIntervalSelectionState(name);
        let preventNextClickPropagation = false;
        /** @type {Point | undefined} */
        let pendingClearStart;
        let dragging = false;

        const selectionExpr = paramRuntime.createExpression(name);
        const setter = (
            /** @type {import("../../types/selectionTypes.js").IntervalSelection} */
            selection,
            /** @type {0 | 1 | undefined} */ resizedBound = undefined
        ) => {
            if (ramp && selection.intervals[channels[0]]) {
                const component = channels[0];
                const bounds = selection.intervals[component];
                const [min, max] = ramp.getDomain();
                const visible = (/** @type {number} */ value) =>
                    clamp(value, min, max);
                const previous = /** @type {[number, number] | null} */ (
                    selectionExpr().intervals[component]
                );
                const scale = ramp.getScale();
                if (
                    previous &&
                    previous.every(
                        (value, index) =>
                            (resizedBound !== undefined &&
                                index !== resizedBound) ||
                            Math.abs(
                                scale(visible(value)) - scale(bounds[index])
                            ) < 1e-12
                    )
                )
                    return;
                if (
                    resizedBound !== 0 &&
                    bounds[0] < bounds[1] &&
                    bounds[1] === max
                )
                    bounds[1] = Infinity;
            }
            paramRuntime.setValue(name, selection, {
                intervalGesture: dragging ? this : undefined,
            });
        };

        const clearSelection = () => {
            if (isActiveIntervalSelection(selectionExpr())) {
                setter(createIntervalSelection(channels));
            }
        };

        const isInsideHost = (/** @type {Point} */ point) =>
            this.host
                .getInteractionCoords(point)
                ?.containsPoint(point.x, point.y) ?? false;
        const ownsPoint = (/** @type {Point} */ point) =>
            isInsideHost(point) &&
            (this.host.ownsInteraction?.(name, point) ?? true);

        let dragOverlay = selectionRect;
        if (renderOverlay) {
            if (!this.host.getSelectionRect || !this.host.setSelectionRect) {
                throw new Error(
                    "Interval selection hosts must provide a selection rectangle."
                );
            }
            if (this.host.getSelectionRect()) {
                throw new Error(
                    "Only one interval selection per container is currently allowed!"
                );
            }
            dragOverlay = createSelectionRectOverlay({
                selectionExpr,
                selectionExpression: name,
                channels:
                    /** @type {import("../../spec/channel.js").PrimaryPositionalChannel[]} */ (
                        channels
                    ),
                brushConfig: select.mark,
                context: this.host.context,
                layoutParent: this.host.layoutParent,
                dataParent: view,
                scaleResolutionSource: view,
            });
            this.host.setSelectionRect(dragOverlay);
        }
        const setIntervalDragActive = (
            /** @type {boolean} */ translating,
            creating = false
        ) => {
            if (dragOverlay) {
                dragOverlay.view.paramRuntime.setValue(
                    INTERVAL_DRAG_ACTIVE_PARAM,
                    translating
                );
            } else {
                ramp?.setDragActive(translating, creating);
            }
        };
        const { rotated } = this.host;
        const axisFor = (
            /** @type {import("../../spec/parameter.js").IntervalSelectionChannel} */ channel
        ) => {
            if (ramp) return ramp.horizontal ? "x" : "y";
            return screenAxis(channel, rotated);
        };

        /**
         * @param {import("../../spec/parameter.js").IntervalSelectionChannel} channel
         * @param {number} position
         * @param {Rectangle} coords
         */
        const invertPosition = (channel, position, coords) => {
            const axis = axisFor(channel);
            const size = axis === "x" ? coords.width : coords.height;
            const fraction = (position - coords[axis]) / size;
            const normalized = scaleFraction(axis, fraction, rotated);
            if (!ramp) {
                return invertScalePosition(
                    scaleResolutions[channel].getScale(),
                    normalized,
                    size
                );
            }

            const scale = ramp.getScale();
            const [min, max] = ramp.getDomain();
            if (normalized === scale(min)) return min;
            if (normalized === scale(max)) return max;
            return scale.invert(normalized);
        };

        /**
         * @param {import("../../spec/parameter.js").IntervalSelectionChannel} channel
         * @param {number[]} bounds
         * @param {number[]} extent
         */
        const normalizeBounds = (channel, bounds, extent) =>
            normalizeIntervalForSelection(bounds, extent, {
                roundToIntegers:
                    !ramp &&
                    isIndexLikeDomainType(
                        scaleResolutions[channel].getResolvedScaleType()
                    ),
            });

        const brushOutset = ramp ? 0 : EDGE_STROKE_OUTSET;
        const brushContainsPoint = (
            /** @type {Rectangle} */ rectangle,
            /** @type {Point} */ point,
            padding = brushOutset
        ) => {
            const outset = rectangle.width && rectangle.height ? padding : 0;
            return (
                point.x >= rectangle.x - outset &&
                point.x < rectangle.x2 + outset &&
                point.y >= rectangle.y - outset &&
                point.y < rectangle.y2 + outset
            );
        };

        const brushAt = (
            /** @type {Point} */ point,
            outset = brushOutset,
            projectionCoords = this.host.getProjectionCoords(
                channels[0],
                point
            ),
            selection = selectionExpr()
        ) => {
            if (!isActiveIntervalSelection(selection)) return;
            const rampScale = ramp?.getScale();
            if (ramp && !rampScale) return;

            const { intervals } = selection;
            if (
                Object.values(intervals).some(
                    (bounds) => bounds && bounds[0] === bounds[1]
                )
            ) {
                return;
            }

            const positionOf = (
                /** @type {"x" | "y"} */ axis,
                /** @type {0 | 1} */ bound
            ) => {
                if (ramp) {
                    const channel = channels[0];
                    return axis === axisFor(channel)
                        ? rampScale(
                              clamp(
                                  intervals[channel][bound],
                                  ...ramp.getDomain()
                              )
                          )
                        : bound;
                }

                const interval = intervals[axis];
                if (!interval) return bound;

                const scale = scaleResolutions[axis].getScale();
                if (isIndexLikeDomainType(scale.type)) {
                    const mapping =
                        /** @type {import("../../genome/scaleIndex.js").ScaleIndex} */ (
                            scale
                        ).gapMapping(
                            axisFor(axis) === "x"
                                ? projectionCoords.width
                                : projectionCoords.height
                        );
                    if (mapping) {
                        return mapping.position(
                            interval[bound],
                            0,
                            bound === 1 && interval[1] > interval[0]
                        );
                    }
                }
                return scale(interval[bound]);
            };

            const mapCorner = (/** @type {0 | 1} */ bound) => {
                const x = positionOf("x", bound);
                const y = positionOf("y", bound);
                return rotated
                    ? projectionCoords.denormalizePoint(1 - y, x, true)
                    : projectionCoords.denormalizePoint(x, y, true);
            };

            // Keep the domain order alongside the rectangle's screen order.
            const lower = mapCorner(0);
            const upper = mapCorner(1);
            const rectangle = Rectangle.create(
                Math.min(lower.x, upper.x),
                Math.min(lower.y, upper.y),
                Math.abs(upper.x - lower.x),
                Math.abs(upper.y - lower.y)
            );
            if (brushContainsPoint(rectangle, point, outset)) {
                return { rectangle, lower, upper, intervals };
            }
        };

        /**
         * @param {Point} point
         * @param {ReturnType<typeof brushAt>} brush
         * @returns {ResizeEdge | undefined}
         */
        const resizeEdgeAt = (point, brush) => {
            if (!brush || channels.some((channel) => !brush.intervals[channel]))
                return;

            /** @type {ResizeEdge | undefined} */
            let nearest;
            for (const channel of channels) {
                const axis = axisFor(channel);
                const lower = brush.lower[axis];
                const upper = brush.upper[axis];
                const lowerDistance = Math.abs(point[axis] - lower);
                const upperDistance = Math.abs(point[axis] - upper);
                const distance = Math.min(lowerDistance, upperDistance);
                const span = Math.abs(upper - lower);
                // Reserve a pixel for moving only if each edge can keep a pixel too.
                const sharedHandle = span < MIN_TRANSLATE_SPAN_PX;
                const tolerance = sharedHandle
                    ? EDGE_HIT_RADIUS
                    : Math.min(EDGE_HIT_RADIUS, (span - 1) / 2);
                if (
                    distance < tolerance &&
                    (!nearest || distance < nearest.distance)
                ) {
                    const bound = lowerDistance <= upperDistance ? 0 : 1;
                    nearest = {
                        channel,
                        bound,
                        position: bound === 0 ? lower : upper,
                        anchor: bound === 0 ? upper : lower,
                        distance,
                        sharedHandle,
                    };
                }
            }
            return nearest;
        };

        /**
         * @param {ResizeEdge} edge
         * @param {number[]} interval
         * @param {number} position
         * @param {Rectangle} coords
         */
        const resizeInterval = (
            { channel, bound, anchor, position: edgePosition },
            interval,
            position,
            coords
        ) => {
            const axis = axisFor(channel);
            const origin = coords[axis];
            const size = axis === "x" ? coords.width : coords.height;
            const beforeAnchor = edgePosition < anchor;
            const start = beforeAnchor
                ? origin
                : Math.max(origin, anchor + MIN_RESIZE_SPAN_PX);
            const end = beforeAnchor
                ? Math.min(origin + size, anchor - MIN_RESIZE_SPAN_PX)
                : origin + size;
            if (start > end) return;

            const value = invertPosition(
                channel,
                clamp(position, start, end),
                coords
            );
            if (!Number.isFinite(value)) return;

            const resolution = scaleResolutions[channel];
            const fixed = interval[1 - bound];
            const discrete =
                !ramp &&
                isIndexLikeDomainType(resolution.getResolvedScaleType());
            const minSpan = discrete ? 1 : 0;
            const [extentMin, extentMax] = ramp
                ? ramp.getDomain()
                : resolution.zoomExtent;
            const min =
                bound === 0 ? extentMin : Math.max(extentMin, fixed + minSpan);
            const max =
                bound === 0 ? Math.min(extentMax, fixed - minSpan) : extentMax;
            if (min > max) return;

            const moving = clamp(
                discrete ? Math.round(value) : value,
                min,
                max
            );
            if (moving !== fixed) {
                return bound === 0 ? [moving, fixed] : [fixed, moving];
            }
        };

        const showResizeCursor = select.mark?.cursor === undefined;
        const resizeCursor = (/** @type {ResizeEdge} */ edge) =>
            axisFor(edge.channel) === "x" ? "ew-resize" : "ns-resize";

        /** @param {import("../../utils/interaction.js").default} event */
        const claimResizeCursor = (event) => {
            const point = event.point;
            if (showResizeCursor && ownsPoint(point)) {
                const edge = resizeEdgeAt(
                    point,
                    brushAt(point, EDGE_HIT_RADIUS)
                );
                if (edge) event.cursor ??= resizeCursor(edge);
            }
        };

        /** @param {import("../../utils/interaction.js").default} event */
        const canStartDrag = (event) =>
            event.mouseEvent.button === 0 &&
            ownsPoint(event.point) &&
            (!ramp || !!ramp.getScale());

        /**
         * @param {import("../../utils/interaction.js").default} event
         * @param {PointerEvent} [touchEvent]
         */
        const startDrag = (event, touchEvent) => {
            const selection = selectionExpr();
            const start = event.point;
            const projectionCoords = this.host.getProjectionCoords(
                channels[0],
                start
            );
            pendingClearStart = undefined;
            const brush = brushAt(
                start,
                touchEvent ? brushOutset : EDGE_HIT_RADIUS,
                projectionCoords,
                selection
            );
            const resizeEdge = !touchEvent && resizeEdgeAt(start, brush);
            // Keep translation geometry in screen coordinates because scales
            // may be nonlinear.
            const rectangle = brush?.rectangle;
            const translatedRectangle =
                !resizeEdge && rectangle && brushContainsPoint(rectangle, start)
                    ? rectangle
                    : undefined;

            if (!touchEvent) {
                const hasSelection = isActiveIntervalSelection(selection);
                // Let the first click on or outside a brush belong to that brush.
                if (hasSelection) preventNextClickPropagation = true;
                if (
                    !resizeEdge &&
                    !translatedRectangle &&
                    !eventPredicate(event.proxiedMouseEvent)
                ) {
                    // If mouse button is released and there was a selection,
                    // it should be cleared unless the viewport was panned by dragging.
                    if (clearEventConfig && hasSelection) {
                        pendingClearStart = start;
                    }
                    return;
                }
            }

            // Prevent panning interaction
            event.stopPropagation();

            state.begin(this, () => this.#cancelActiveDrag());
            dragging = true;
            setIntervalDragActive(
                !!translatedRectangle,
                !resizeEdge && !translatedRectangle
            );
            if (showResizeCursor && resizeEdge) {
                event.cursor = resizeCursor(resizeEdge);
            }
            if (!touchEvent && !resizeEdge && !translatedRectangle) {
                clearSelection();
            }

            const dragEvent = touchEvent ?? event.mouseEvent;
            const onMove = (/** @type {PointerEvent} */ event) => {
                const end = Point.fromCanvasEvent(event);
                if (resizeEdge) {
                    const { channel } = resizeEdge;
                    const axis = axisFor(channel);
                    const delta = end[axis] - start[axis];
                    if (resizeEdge.sharedHandle) {
                        if (!delta) return;

                        // The first movement picks the edge to expand for this drag.
                        const { position, anchor, bound } = resizeEdge;
                        if (delta < 0 !== position < anchor) {
                            resizeEdge.position = anchor;
                            resizeEdge.anchor = position;
                            resizeEdge.bound = bound === 0 ? 1 : 0;
                        }
                        resizeEdge.sharedHandle = false;
                    }
                    const resized = resizeInterval(
                        resizeEdge,
                        selection.intervals[channel],
                        resizeEdge.position + delta,
                        projectionCoords
                    );
                    if (resized) {
                        setter(
                            {
                                ...selection,
                                intervals: {
                                    ...selection.intervals,
                                    [channel]: resized,
                                },
                            },
                            resizeEdge.bound
                        );
                    }
                    return;
                }

                /** @type {import("../../types/selectionTypes.js").IntervalSelection["intervals"]} */
                const intervals = {};
                for (const channel of channels) {
                    const scaleResolution = scaleResolutions[channel];
                    const zoomExtent = ramp
                        ? ramp.getDomain()
                        : scaleResolution.zoomExtent;
                    const axis = axisFor(channel);
                    let first = start[axis];
                    let last = end[axis];
                    if (translatedRectangle) {
                        first = translatedRectangle[axis] + (last - first);
                        last =
                            first +
                            (axis === "x"
                                ? translatedRectangle.width
                                : translatedRectangle.height);
                    }

                    const a = invertPosition(channel, first, projectionCoords);
                    const b = invertPosition(channel, last, projectionCoords);
                    // Keep a lower bound of -0 when ordering the endpoints.
                    const bounds = [Math.min(a, b), Math.max(a, b)];
                    // Translation preserves the domain span before clipping and rounding.
                    const interval = translatedRectangle
                        ? clampRange(bounds, zoomExtent[0], zoomExtent[1])
                        : bounds;
                    const normalized = normalizeBounds(
                        channel,
                        interval,
                        zoomExtent
                    );
                    intervals[channel] = normalized ?? [
                        zoomExtent[0],
                        zoomExtent[0],
                    ];
                }

                setter({ type: "interval", intervals });
            };

            this.#cancelActiveDrag = startPointerDrag(dragEvent, {
                onMove,
                capture: !touchEvent,
                hoverContext: touchEvent ? undefined : view.context,
                onFinish: (released) => {
                    dragging = false;
                    setIntervalDragActive(false);
                    if (!released) {
                        preventNextClickPropagation = false;
                        state.finish(this, false);
                    }
                },
                onRelease: () => state.finish(this, true),
            });
            if (touchEvent) onMove(touchEvent);
            return this.#cancelActiveDrag;
        };
        this.#addViewInteractionListener("mousedown", (event) => {
            if (canStartDrag(event)) startDrag(event);
        });
        if (showResizeCursor) {
            this.#addViewInteractionListener("mousemove", claimResizeCursor);
        }
        if (touchDrag) {
            this.#addViewInteractionListener("touchdragstart", (event) => {
                const drag = event.uiEvent;
                if (
                    "activeEvent" in drag &&
                    !event.stopped &&
                    (!drag.brush ||
                        (overridesPan && !drag.brush.overridesPan)) &&
                    touchDragEnabled() &&
                    canStartDrag(event)
                ) {
                    drag.brush = {
                        start: () => startDrag(event, drag.activeEvent),
                        overridesPan,
                    };
                }
            });
            if (
                clearEventConfig?.type === "dblclick" &&
                !clearEventConfig.filter
            ) {
                this.#addViewInteractionListener("touchtap", (event) => {
                    if (
                        touchDragEnabled() &&
                        ownsPoint(event.point) &&
                        !brushAt(event.point)
                    ) {
                        state.clear();
                    }
                });
            }
        }

        this.#viewListeners.add("mouseup", (event) => {
            claimResizeCursor(event);
            if (!pendingClearStart) {
                return;
            }

            const mouseDownPoint = pendingClearStart;
            pendingClearStart = undefined;

            // Retain the selection if the viewport was panned by dragging.
            if (mouseDownPoint.subtract(event.point).length < 2) {
                clearSelection();
            }
        });

        this.#addViewInteractionListener(
            "click",
            (event) => {
                if (event.mouseEvent.button == 0) {
                    if (preventNextClickPropagation) {
                        event.stopPropagation();
                        preventNextClickPropagation = false;
                    }
                }
            },
            true
        );

        this.#containsPoint = (point) => ownsPoint(point) && !!brushAt(point);

        if (clearEventConfig) {
            /** @param {import("../../utils/interaction.js").default} event */
            const canClear = (event) =>
                clearEventPredicate(event.proxiedMouseEvent) &&
                (ramp
                    ? isInsideHost(event.point)
                    : this.#containsPoint(event.point));

            if (clearEventConfig.type === "wheel") {
                this.#addViewInteractionListener(
                    "wheelclaimprobe",
                    (event) => {
                        if (event.wheelIntent !== "scroll" && canClear(event)) {
                            event.claimWheel(this, { smooth: false });
                            event.stopPropagation();
                        }
                    },
                    true
                );
            }

            this.#addViewInteractionListener(
                clearEventConfig.type,
                (event) => {
                    if (canClear(event)) {
                        state.clear();
                        event.stopPropagation();
                    }
                },
                true
            );
        }

        /** @param {import("../../utils/interaction.js").default} event */
        const canWheelZoom = (event) => {
            if (event.wheelIntent === "scroll") {
                return false;
            }
            const wheelEvent = event.wheelEvent;
            return (
                !!zoomEventConfig &&
                zoomEventPredicate(createPrimitiveEventProxy(wheelEvent)) &&
                this.#containsPoint(event.point) &&
                wheelEvent.deltaY !== 0 &&
                Math.abs(wheelEvent.deltaX) <= Math.abs(wheelEvent.deltaY)
            );
        };

        this.#addViewInteractionListener("wheelclaimprobe", (event) => {
            if (canWheelZoom(event)) {
                event.claimWheel(this, { smooth: false });
                event.stopPropagation();
            }
        });

        this.#addViewInteractionListener("wheel", (event) => {
            if (!canWheelZoom(event)) {
                return;
            }
            const wheelEvent = event.wheelEvent;
            const selection = selectionExpr();

            const wheelMultiplier = wheelEvent.deltaMode ? 120 : 1;
            const scaleFactor =
                2 ** ((wheelEvent.deltaY * wheelMultiplier) / 300);

            const projectionCoords = this.host.getProjectionCoords(
                channels[0],
                event.point
            );
            /** @type {typeof selection.intervals} */
            const intervals = { ...selection.intervals };
            let changed = false;

            for (const channel of channels) {
                const currentInterval = intervals[channel];
                if (!currentInterval || currentInterval.length !== 2) {
                    continue;
                }

                const scaleResolution = scaleResolutions[channel];
                const scale = scaleResolution.getScale();
                const extent = ramp?.getDomain();
                const visibleInterval = extent
                    ? currentInterval.map((/** @type {number} */ v) =>
                          clamp(v, ...extent)
                      )
                    : currentInterval;
                const zoomed = zoomDomainByScaleType(
                    scale,
                    /** @type {[number, number]} */ ([...visibleInterval]),
                    invertPosition(
                        channel,
                        event.point[axisFor(channel)],
                        projectionCoords
                    ),
                    scaleFactor,
                    { onUnsupported: "identity" }
                );

                const normalized = normalizeBounds(
                    channel,
                    zoomed,
                    extent ?? scaleResolution.zoomExtent
                );
                if (!normalized) {
                    continue;
                }

                if (
                    normalized[0] !== currentInterval[0] ||
                    normalized[1] !== currentInterval[1]
                ) {
                    intervals[channel] = normalized;
                    changed = true;
                }
            }

            if (changed) {
                setter({
                    ...selection,
                    type: "interval",
                    intervals,
                });
                wheelEvent.preventDefault();
                event.stopPropagation();
            }
        });
    }
}

/**
 * @param {import("../../spec/parameter.js").IntervalSelectionConfig["zoom"]} zoom
 * @param {boolean} hasZoomableChannel
 * @param {string} paramName
 * @returns {import("../../spec/parameter.js").EventConfig | undefined}
 */
export function resolveIntervalZoomEventConfig(
    zoom,
    hasZoomableChannel,
    paramName
) {
    const defaultEnabled = !hasZoomableChannel;
    const resolved = zoom === undefined ? defaultEnabled : zoom;
    if (resolved === false) {
        return;
    }

    if (resolved === true) {
        return { type: "wheel" };
    }

    const eventConfig = asEventConfig(resolved);
    validateEventType(
        eventConfig,
        ["wheel"],
        `Interval selection param "${paramName}" currently supports only "wheel" in "zoom".`
    );

    return eventConfig;
}
