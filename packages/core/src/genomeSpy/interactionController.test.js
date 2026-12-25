import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FREEZE_INTERACTION_CLASS_NAME } from "../utils/ui/tooltip.js";
import UnitView from "../view/unitView.js";
import ContainerView from "../view/containerView.js";
import Rectangle from "../view/layout/rectangle.js";
import InteractionController from "./interactionController.js";
import { isTouchGestureEvent } from "../utils/interactionEvent.js";
import {
    createPointerEvent,
    installPointerCapture,
} from "../../testFixtures/pointerCanvas.js";

const publicUnit = {
    context: { publicFieldPolicy: "named" },
    spec: {},
    getEncoding: () => ({}),
};
const viewportBounds = Rectangle.create(0, 0, 100, 100);
const readPickingId = vi.fn();
const OriginalDocument = globalThis.document;
const OriginalMouseEvent = globalThis.MouseEvent;
const OriginalWindow = globalThis.window;

class CanvasStub extends EventTarget {
    constructor() {
        super();
        this.style = { cursor: "" };
        this.clientLeft = 0;
        this.clientTop = 0;
        this.clientWidth = 100;
        this.clientHeight = 100;
    }

    getBoundingClientRect() {
        return {
            left: 0,
            top: 0,
        };
    }
}

function installEventTargetDocument() {
    globalThis.document = /** @type {Document} */ (
        /** @type {any} */ (new EventTarget())
    );
    globalThis.document.body = /** @type {HTMLElement} */ (
        /** @type {any} */ ({
            classList: {
                contains: /** @returns {boolean} */ () => false,
            },
        })
    );
}

/**
 * @param {object} options
 * @param {EventTarget} [options.canvas]
 * @param {Partial<import("../utils/ui/tooltip.js").default>} [options.tooltip]
 * @param {(error: unknown) => void} [options.reportError]
 * @param {() => boolean} [options.canPick]
 * @param {(event: import("../utils/interaction.js").default) => void} [options.propagateInteraction]
 * @returns {{ controller: InteractionController, tooltip: any }}
 */
function createMinimalInteractionController({
    canvas,
    tooltip = {},
    reportError,
    canPick,
    propagateInteraction = () => {},
} = {}) {
    const actualTooltip = {
        clear: /** @returns {void} */ () => undefined,
        containsEvent: /** @returns {boolean} */ () => false,
        handleMouseMove: /** @returns {void} */ () => undefined,
        pushEnabledState: /** @returns {void} */ () => undefined,
        popEnabledState: /** @returns {void} */ () => undefined,
        updateWithDatum: /** @returns {void} */ () => undefined,
        visible: true,
        sticky: true,
        ...tooltip,
    };

    return {
        controller: new InteractionController({
            viewRoot: /** @type {any} */ ({
                propagateInteraction,
                visit: /** @returns {void} */ () => undefined,
            }),
            canvas: /** @type {HTMLCanvasElement} */ (
                /** @type {any} */ (canvas ?? new CanvasStub())
            ),
            tooltip: /** @type {any} */ (actualTooltip),
            animator: /** @type {any} */ ({
                cancelTransition: /** @returns {void} */ () => undefined,
                requestRender: /** @returns {void} */ () => undefined,
            }),
            emitEvent: /** @returns {void} */ () => undefined,
            tooltipHandlers: /** @type {Record<string, any>} */ ({}),
            renderPickingFramebuffer: /** @returns {void} */ () => undefined,
            readPickingId,
            reportError,
            canPick,
        }),
        tooltip: actualTooltip,
    };
}

/**
 * @param {object} [options]
 * @param {boolean} [options.supportsPicking]
 * @param {(x: number, y: number) => number | null | Promise<number | null>} [options.reader]
 * @param {() => void} [options.render]
 * @param {() => boolean} [options.canPick]
 * @param {import("./interactionController.js").ResolveCellIndex} [options.resolveCellIndex]
 */
function createPickingHarness({
    supportsPicking = true,
    reader = readPickingId,
    render = vi.fn(),
    canPick,
    resolveCellIndex,
} = {}) {
    const canvas = new CanvasStub();
    const scope = /** @type {any} */ ({ name: "scope" });
    const otherScope = /** @type {any} */ ({ name: "other" });
    const datum = { label: "picked" };
    const updateWithDatum = vi.fn();
    const mark = /** @type {any} */ ({
        isPickingParticipant: () => true,
        properties: { tooltip: /** @type {null} */ (null) },
        unitView: {
            getLayoutAncestors: () => [scope],
        },
    });
    const pickerUnitView = Object.create(UnitView.prototype);
    pickerUnitView.mark = mark;
    pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
    pickerUnitView.getLayoutAncestors = () => [scope];
    pickerUnitView.getDataReadout = () => ({
        findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
            uniqueId === 1 ? datum : undefined,
    });
    const viewRoot = /** @type {any} */ ({
        visit(/** @type {(view: UnitView) => any} */ visitor) {
            return visitor(pickerUnitView);
        },
        propagateInteraction() {},
    });
    const controller = new InteractionController({
        viewRoot,
        canvas: /** @type {any} */ (canvas),
        tooltip: /** @type {any} */ ({
            clear() {},
            containsEvent: () => false,
            handleMouseMove() {},
            pushEnabledState() {},
            popEnabledState() {},
            updateWithDatum,
            visible: false,
            sticky: false,
        }),
        animator: /** @type {any} */ ({
            requestRender() {},
            cancelTransition() {},
        }),
        emitEvent() {},
        tooltipHandlers: {},
        renderPickingFramebuffer: render,
        readPickingId: supportsPicking ? reader : undefined,
        canPick,
        resolveCellIndex,
    });

    return {
        canvas,
        controller,
        datum,
        otherScope,
        scope,
        updateWithDatum,
        pickerUnitView,
        viewRoot,
    };
}

describe("InteractionController", () => {
    it("keeps the spec event name and exposes the original pointer input", () => {
        installEventTargetDocument();
        globalThis.MouseEvent = /** @type {any} */ (class extends Event {});
        const canvas = new CanvasStub();
        const route = vi.fn();
        const { controller } = createMinimalInteractionController({
            canvas,
            tooltip: { sticky: false, visible: false },
            propagateInteraction: route,
        });
        const subscribe = vi.fn();
        controller.subscribeNativeEvent("mousedown", subscribe);
        const dispose = controller.registerInteractionEvents();
        const event = createPointerEvent("pointerdown", { shiftKey: true });

        canvas.dispatchEvent(event);

        expect(subscribe).toHaveBeenCalledWith(
            expect.objectContaining({ sourceEvent: event })
        );
        const [[interaction]] = route.mock.calls;
        expect(interaction.type).toBe("mousedown");
        expect(interaction.proxiedMouseEvent.type).toBe("mousedown");
        expect(interaction.proxiedMouseEvent.shiftKey).toBe(true);
        dispose();
    });

    it("maps pointer coordinates through CSS-scaled canvas bounds with borders", () => {
        installEventTargetDocument();
        globalThis.MouseEvent = /** @type {any} */ (class extends Event {});
        const canvas = new CanvasStub();
        canvas.clientLeft = 4;
        canvas.clientTop = 2;
        const borderedCanvas = Object.assign(canvas, {
            offsetWidth: 108,
            offsetHeight: 84,
        });
        canvas.getBoundingClientRect = () => ({
            left: 10,
            top: 20,
            width: 54,
            height: 42,
        });

        const route = vi.fn();
        const { controller } = createMinimalInteractionController({
            canvas: borderedCanvas,
            tooltip: { sticky: false, visible: false },
            propagateInteraction: route,
        });

        const dispose = controller.registerInteractionEvents();
        canvas.dispatchEvent(
            createPointerEvent("pointermove", {
                clientX: 37,
                clientY: 41,
            })
        );

        expect(route).toHaveBeenCalledWith(
            expect.objectContaining({
                point: expect.objectContaining({ x: 50, y: 40 }),
                type: "mousemove",
            })
        );
        dispose();
    });

    it("rebases pan and pinch as touches change and distinguishes cancellation", () => {
        installEventTargetDocument();
        globalThis.MouseEvent = /** @type {any} */ (class extends Event {});
        const canvas = new CanvasStub();
        installPointerCapture(/** @type {any} */ (canvas));
        /** @type {import("../utils/interactionEvent.js").TouchGestureEvent[]} */
        const gestures = [];
        const { controller } = createMinimalInteractionController({
            canvas,
            propagateInteraction: ({ uiEvent }) => {
                if (isTouchGestureEvent(uiEvent)) gestures.push(uiEvent);
            },
        });
        const onClick = vi.fn();
        controller.subscribeNativeEvent("click", onClick);
        const dispose = controller.registerInteractionEvents();
        /** @param {string} type @param {number} pointerId @param {number} clientX */
        const touch = (type, pointerId, clientX) =>
            canvas.dispatchEvent(
                createPointerEvent(type, {
                    pointerId,
                    clientX,
                    pointerType: "touch",
                })
            );

        touch("pointerdown", 1, 10);
        touch("pointermove", 1, 20);
        touch("pointerdown", 2, 30);
        touch("pointermove", 2, 40);
        touch("pointerup", 2, 40);
        touch("pointermove", 1, 25);
        touch("lostpointercapture", 1, 25);
        touch("pointermove", 1, 30);
        touch("pointerdown", 3, 50);
        touch("pointerup", 3, 50);

        // Touch taps can generate a compatibility MouseEvent in older Safari.
        const tap = new MouseEvent("click");
        Object.defineProperties(tap, {
            isTrusted: { value: true },
            detail: { value: 1 },
            clientX: { value: 50 },
            clientY: { value: 0 },
        });
        canvas.dispatchEvent(tap);
        touch("click", 3, 50);
        expect(onClick).not.toHaveBeenCalled();

        expect(gestures).toEqual([
            expect.objectContaining({
                phase: "move",
                pointerCount: 1,
                xDelta: 10,
                zDelta: 0,
            }),
            expect.objectContaining({
                phase: "move",
                pointerCount: 2,
                xDelta: 5,
                zDelta: -1,
            }),
            expect.objectContaining({
                phase: "move",
                pointerCount: 1,
                xDelta: 5,
                zDelta: 0,
            }),
            expect.objectContaining({ phase: "cancel", pointerCount: 1 }),
            expect.objectContaining({ phase: "end", pointerCount: 1 }),
        ]);

        const gestureCount = gestures.length;
        touch("pointerdown", 4, 50);
        touch("pointermove", 4, NaN);
        expect(gestures).toHaveLength(gestureCount);
        dispose();
    });

    beforeEach(() => {
        readPickingId.mockReset();
        vi.restoreAllMocks();
    });

    afterEach(() => {
        vi.useRealTimers();

        if (OriginalMouseEvent === undefined) {
            delete globalThis.MouseEvent;
        } else {
            globalThis.MouseEvent = OriginalMouseEvent;
        }

        if (OriginalWindow === undefined) {
            delete globalThis.window;
        } else {
            globalThis.window = OriginalWindow;
        }

        if (OriginalDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = OriginalDocument;
        }
    });

    it("refreshes the cursor after an asynchronous post-render pick", async () => {
        vi.spyOn(performance, "now")
            .mockReturnValueOnce(0)
            .mockReturnValue(1_000);

        /** @type {FrameRequestCallback[]} */
        const animationFrameQueue = [];
        globalThis.window = /** @type {any} */ ({
            requestAnimationFrame: (
                /** @type {FrameRequestCallback} */ callback
            ) => {
                animationFrameQueue.push(callback);
                return animationFrameQueue.length;
            },
        });

        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(
                            this,
                            {
                                button: 0,
                                buttons: 0,
                                clientX: 0,
                                clientY: 0,
                                ctrlKey: false,
                            },
                            init
                        );
                    }
                }
            )
        );

        class CanvasStub extends EventTarget {
            constructor() {
                super();
                this.style = { cursor: "" };
                this.clientLeft = 0;
                this.clientTop = 0;
                this.clientWidth = 100;
                this.clientHeight = 100;
            }

            getBoundingClientRect() {
                return {
                    left: 0,
                    top: 0,
                };
            }
        }

        const canvas = new CanvasStub();

        const mark = /** @type {{
            isPickingParticipant: () => boolean,
            properties: { tooltip: null },
            getCursorSpec: () => string,
            getCursor: () => string,
            watchCursor: () => void,
        }} */ ({
            isPickingParticipant: () => true,
            properties: { tooltip: null },
            getCursorSpec: () => "move",
            getCursor: () => "move",
            watchCursor: () => undefined,
        });

        const pickerUnitView = Object.create(UnitView.prototype);
        pickerUnitView.mark = mark;
        pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
        pickerUnitView.getDataReadout = () => ({
            findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
                uniqueId === 1 ? { id: "datum-1" } : undefined,
        });
        pickerUnitView.getLayoutAncestors = () => [pickerUnitView];
        pickerUnitView.getCursorSpec = /** @returns {undefined} */ () =>
            undefined;

        const targetView = /** @type {{
            getLayoutAncestors: () => any[],
            handleInteraction: () => void,
            getCursorSpec: () => undefined,
        }} */ ({
            getLayoutAncestors: () => [targetView],
            handleInteraction: () => undefined,
            getCursorSpec: () => undefined,
        });

        const viewRoot = {
            propagateInteraction(
                /** @type {import("../utils/interaction.js").default} */ event
            ) {
                event.target = /** @type {any} */ (targetView);
            },
            visit(/** @type {(view: UnitView) => any} */ visitor) {
                return visitor(pickerUnitView);
            },
        };

        const controller = new InteractionController({
            viewRoot: /** @type {any} */ (viewRoot),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                /** @returns {void} */
                clear() {
                    return undefined;
                },
                /** @returns {void} */
                handleMouseMove() {
                    return undefined;
                },
                /** @returns {void} */
                push() {
                    return undefined;
                },
                /** @returns {void} */
                updateWithDatum() {
                    return undefined;
                },
            }),
            animator: /** @type {any} */ ({
                cancelTransition: /** @returns {void} */ () => undefined,
                requestRender: () => {
                    window.requestAnimationFrame(() => {
                        pickingUniqueId = 0;
                    });
                },
            }),
            emitEvent: /** @returns {void} */ () => undefined,
            tooltipHandlers: /** @type {Record<string, any>} */ ({}),
            renderPickingFramebuffer: /** @returns {void} */ () => undefined,
            readPickingId,
        });

        controller.registerInteractionEvents();

        let pickingUniqueId = 1;
        let asyncRead = false;
        readPickingId.mockImplementation(() =>
            asyncRead ? Promise.resolve(pickingUniqueId) : pickingUniqueId
        );

        canvas.dispatchEvent(
            new MouseEvent("pointermove", { clientX: 20, clientY: 30 })
        );
        expect(canvas.style.cursor).toBe("move");

        canvas.dispatchEvent(
            new MouseEvent("dblclick", { clientX: 20, clientY: 30 })
        );
        expect(canvas.style.cursor).toBe("move");

        asyncRead = true;
        while (animationFrameQueue.length) {
            const callback = animationFrameQueue.shift();
            if (!callback) {
                throw new Error("Missing animation frame callback!");
            }
            callback(0);
        }

        await Promise.resolve();
        expect(canvas.style.cursor).toBe("");
    });

    it("dispatches pointer events with their asynchronous picking results", async () => {
        installEventTargetDocument();
        vi.spyOn(performance, "now")
            .mockReturnValueOnce(0)
            .mockReturnValue(1000);
        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(this, {
                            button: 0,
                            buttons: 0,
                            clientX: 0,
                            clientY: 0,
                            shiftKey: false,
                            ...init,
                        });
                    }
                }
            )
        );

        const canvas = new CanvasStub();
        /** @type {((value: number) => void)[]} */
        const pending = [];
        readPickingId.mockImplementation(
            () =>
                new Promise((resolve) => {
                    pending.push(resolve);
                })
        );

        /** @type {{type: string, event: any}[]} */
        const emitted = [];
        const mark = {
            isPickingParticipant: () => true,
            properties: { tooltip: /** @type {null} */ (null) },
            unitView: {
                ...publicUnit,
                getLayoutAncestors: /** @returns {any[]} */ () => [],
            },
        };
        const pickerUnitView = Object.create(UnitView.prototype);
        pickerUnitView.mark = mark;
        pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
        pickerUnitView.getDataReadout = () => ({
            findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
                [1, 2].includes(uniqueId)
                    ? { id: "datum-" + uniqueId }
                    : undefined,
        });
        /** @type {{type: string, shiftKey: boolean, hoverId: number | undefined}[]} */
        const dispatched = [];
        const viewRoot = {
            propagateInteraction(/** @type {any} */ interaction) {
                if (
                    ["mousemove", "click", "dblclick"].includes(
                        interaction.type
                    )
                ) {
                    dispatched.push({
                        type: interaction.type,
                        shiftKey: interaction.mouseEvent.shiftKey,
                        hoverId:
                            interaction.markHit?.uniqueId ??
                            controller.getCurrentHover()?.uniqueId,
                    });
                }
            },
            visit(/** @type {(view: UnitView) => any} */ visitor) {
                return visitor(pickerUnitView);
            },
        };

        let layoutMoving = false;
        const controller = new InteractionController({
            viewRoot: /** @type {any} */ (viewRoot),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear() {},
                containsEvent() {
                    return false;
                },
                handleMouseMove() {},
                pushEnabledState() {},
                popEnabledState() {},
                updateWithDatum() {},
                visible: false,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                requestRender() {},
                cancelTransition() {},
            }),
            emitEvent(/** @type {string} */ type, /** @type {any} */ event) {
                emitted.push({ type, event });
            },
            tooltipHandlers: {},
            renderPickingFramebuffer() {},
            readPickingId,
            canPick: () => !layoutMoving,
            canRouteViewInput: () => !layoutMoving,
        });
        const visit = vi.spyOn(viewRoot, "visit");
        controller.registerInteractionEvents();

        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 10 }));
        canvas.dispatchEvent(new MouseEvent("pointerdown", { clientX: 10 }));
        canvas.dispatchEvent(new MouseEvent("click", { clientX: 10 }));
        canvas.dispatchEvent(
            new MouseEvent("pointerdown", { clientX: 10, shiftKey: true })
        );
        canvas.dispatchEvent(
            new MouseEvent("click", { clientX: 10, shiftKey: true })
        );
        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 15 }));
        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 18 }));
        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 20 }));
        canvas.dispatchEvent(new MouseEvent("pointerdown", { clientX: 20 }));
        canvas.dispatchEvent(new MouseEvent("click", { clientX: 20 }));
        expect(pending).toHaveLength(4);
        expect(emitted).toHaveLength(0);
        expect(dispatched).toHaveLength(0);

        pending[0](1);
        await Promise.resolve();
        await Promise.resolve();
        expect(pending).toHaveLength(5);
        expect(emitted).toHaveLength(0);
        expect(dispatched).toHaveLength(0);

        // A superseded hover read must not traverse the view tree for a hit.
        expect(visit).not.toHaveBeenCalled();

        pending[1](1);
        await Promise.resolve();
        pending[2](1);
        await Promise.resolve();
        pending[3](2);
        await Promise.resolve();
        pending[4](2);
        await Promise.resolve();
        await Promise.resolve();
        await vi.waitFor(() => expect(emitted).toHaveLength(3));
        expect(emitted.map(({ event }) => event.datum.id)).toEqual([
            "datum-1",
            "datum-1",
            "datum-2",
        ]);
        expect(dispatched.filter(({ type }) => type === "click")).toEqual([
            { type: "click", shiftKey: false, hoverId: 1 },
            { type: "click", shiftKey: true, hoverId: 1 },
            { type: "click", shiftKey: false, hoverId: 2 },
        ]);
        expect(dispatched.filter(({ type }) => type === "mousemove")).toEqual([
            { type: "mousemove", shiftKey: false, hoverId: 2 },
        ]);

        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 30 }));
        canvas.dispatchEvent(new MouseEvent("pointerout", { clientX: 30 }));
        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 30 }));
        expect(pending).toHaveLength(7);

        pending[5](1);
        await Promise.resolve();
        pending[6](2);
        await Promise.resolve();
        await Promise.resolve();
        expect(dispatched.at(-1)).toEqual({
            type: "mousemove",
            shiftKey: false,
            hoverId: 2,
        });

        canvas.dispatchEvent(new MouseEvent("pointerdown", { clientX: 40 }));
        canvas.dispatchEvent(new MouseEvent("click", { clientX: 40 }));
        canvas.dispatchEvent(new MouseEvent("pointerout", { clientX: 40 }));
        expect(pending).toHaveLength(8);
        pending[7](1);
        await Promise.resolve();
        await Promise.resolve();
        expect(emitted.at(-1)?.event.datum.id).toBe("datum-1");

        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 50 }));
        canvas.dispatchEvent(
            new MouseEvent("pointermove", { buttons: 1, clientX: 60 })
        );
        expect(pending).toHaveLength(9);
        const dispatchCount = dispatched.length;
        pending[8](2);
        await Promise.resolve();
        await Promise.resolve();
        expect(dispatched).toHaveLength(dispatchCount);
        expect(controller.getCurrentHover()?.uniqueId).toBe(1);

        // A later double-click pick may finish before the clicks it must clear.
        globalThis.window = /** @type {any} */ ({
            requestAnimationFrame: () => 0,
        });
        const before = dispatched.length;
        canvas.dispatchEvent(new MouseEvent("pointerdown", { clientX: 10 }));
        canvas.dispatchEvent(new MouseEvent("click", { clientX: 10 }));
        canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 20 }));
        pending[10](2);
        await Promise.resolve();
        expect(dispatched).toHaveLength(before);
        pending[9](1);
        await vi.waitFor(() => expect(dispatched).toHaveLength(before + 2));
        expect(dispatched.slice(before)).toEqual([
            { type: "click", shiftKey: false, hoverId: 1 },
            { type: "dblclick", shiftKey: false, hoverId: 2 },
        ]);

        // A queued hover must stay suppressed after its pending read finishes.
        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 45 }));
        canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 50 }));
        expect(pending).toHaveLength(12);
        layoutMoving = true;
        controller.suspendForLayoutMotion();
        pending[11](1);
        await Promise.resolve();
        await Promise.resolve();
        expect(dispatched).toHaveLength(before + 2);
    });

    it("freezes hover-derived cursor state while interactions are frozen", () => {
        const frozenInteractionClasses = new Set();
        globalThis.document = /** @type {Document} */ (
            /** @type {any} */ ({
                body: {
                    classList: {
                        add(/** @type {string} */ className) {
                            frozenInteractionClasses.add(className);
                        },
                        remove(/** @type {string} */ className) {
                            frozenInteractionClasses.delete(className);
                        },
                        contains(/** @type {string} */ className) {
                            return frozenInteractionClasses.has(className);
                        },
                    },
                },
            })
        );

        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(
                            this,
                            {
                                button: 0,
                                buttons: 0,
                                clientX: 0,
                                clientY: 0,
                                ctrlKey: false,
                            },
                            init
                        );
                    }
                }
            )
        );

        class CanvasStub extends EventTarget {
            constructor() {
                super();
                this.style = { cursor: "" };
                this.clientLeft = 0;
                this.clientTop = 0;
                this.clientWidth = 100;
                this.clientHeight = 100;
            }

            getBoundingClientRect() {
                return {
                    left: 0,
                    top: 0,
                };
            }
        }

        const canvas = new CanvasStub();

        const firstTarget = /** @type {any} */ ({
            getLayoutAncestors: /** @returns {any[]} */ () => [firstTarget],
            handleInteraction: /** @returns {void} */ () => undefined,
            getCursorSpec: /** @returns {string} */ () => "move",
            getCursor: /** @returns {string} */ () => "move",
            watchCursor: /** @returns {void} */ () => undefined,
        });
        const secondTarget = /** @type {any} */ ({
            getLayoutAncestors: /** @returns {any[]} */ () => [secondTarget],
            handleInteraction: /** @returns {void} */ () => undefined,
            getCursorSpec: /** @returns {string} */ () => "crosshair",
            getCursor: /** @returns {string} */ () => "crosshair",
            watchCursor: /** @returns {void} */ () => undefined,
        });

        /** @type {any} */
        let currentTarget = firstTarget;
        /** @type {string[]} */
        const interactionTypes = [];

        const controller = new InteractionController({
            viewRoot: /** @type {any} */ ({
                propagateInteraction(
                    /** @type {import("../utils/interaction.js").default} */ event
                ) {
                    interactionTypes.push(event.type);
                    event.target = currentTarget;
                },
                visit: /** @returns {void} */ () => undefined,
            }),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear: /** @returns {void} */ () => undefined,
                handleMouseMove: /** @returns {void} */ () => undefined,
                pushEnabledState: /** @returns {void} */ () => undefined,
                popEnabledState: /** @returns {void} */ () => undefined,
                updateWithDatum: /** @returns {void} */ () => undefined,
                visible: false,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                cancelTransition: /** @returns {void} */ () => undefined,
                requestRender: /** @returns {void} */ () => undefined,
            }),
            emitEvent: /** @returns {void} */ () => undefined,
            tooltipHandlers: /** @type {Record<string, any>} */ ({}),
        });

        controller.registerInteractionEvents();

        canvas.dispatchEvent(
            new MouseEvent("pointermove", { clientX: 20, clientY: 30 })
        );
        expect(canvas.style.cursor).toBe("move");

        canvas.dispatchEvent(
            new MouseEvent(
                "wheel",
                /** @type {any} */ ({
                    clientX: 20,
                    clientY: 30,
                    deltaX: 10,
                    deltaY: 0,
                })
            )
        );
        canvas.dispatchEvent(
            new MouseEvent("pointerdown", { clientX: 20, clientY: 30 })
        );
        canvas.dispatchEvent(
            new MouseEvent("pointermove", {
                buttons: 1,
                clientX: 25,
                clientY: 35,
            })
        );
        canvas.dispatchEvent(
            new MouseEvent("pointerup", { clientX: 25, clientY: 35 })
        );

        expect(interactionTypes).toEqual(
            expect.arrayContaining([
                "wheel",
                "mousedown",
                "mousemove",
                "mouseup",
            ])
        );
        expect(readPickingId).not.toHaveBeenCalled();

        document.body.classList.add(FREEZE_INTERACTION_CLASS_NAME);
        currentTarget = secondTarget;

        canvas.dispatchEvent(
            new MouseEvent("pointermove", { clientX: 25, clientY: 35 })
        );
        expect(canvas.style.cursor).toBe("move");

        canvas.dispatchEvent(
            new MouseEvent("pointerout", { clientX: 25, clientY: 35 })
        );
        expect(canvas.style.cursor).toBe("move");
    });

    it("preserves a suspended cursor and refreshes it on resume", async () => {
        vi.spyOn(performance, "now")
            .mockReturnValueOnce(0)
            .mockReturnValue(1_000);

        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(
                            this,
                            {
                                button: 0,
                                buttons: 0,
                                clientX: 0,
                                clientY: 0,
                                ctrlKey: false,
                            },
                            init
                        );
                    }
                }
            )
        );

        class CanvasStub extends EventTarget {
            constructor() {
                super();
                this.style = { cursor: "" };
                this.clientLeft = 0;
                this.clientTop = 0;
                this.clientWidth = 100;
                this.clientHeight = 100;
            }

            getBoundingClientRect() {
                return {
                    left: 0,
                    top: 0,
                };
            }
        }

        const canvas = new CanvasStub();

        const mark = /** @type {{
            isPickingParticipant: () => boolean,
            properties: { tooltip: null },
            getCursorSpec: () => string,
            getCursor: () => string,
            watchCursor: () => void,
        }} */ ({
            isPickingParticipant: () => true,
            properties: { tooltip: null },
            getCursorSpec: () => "grabbing",
            getCursor: () => "grabbing",
            watchCursor: () => undefined,
        });

        const pickerUnitView = Object.create(UnitView.prototype);
        pickerUnitView.mark = mark;
        pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
        pickerUnitView.getDataReadout = () => ({
            findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
                uniqueId === 1 ? { id: "datum-1" } : undefined,
        });
        pickerUnitView.getLayoutAncestors = () => [pickerUnitView];
        pickerUnitView.getCursorSpec = /** @returns {undefined} */ () =>
            undefined;

        const targetView = /** @type {{
            getLayoutAncestors: () => any[],
            handleInteraction: () => void,
            getCursorSpec: () => undefined,
        }} */ ({
            getLayoutAncestors: () => [targetView],
            handleInteraction: () => undefined,
            getCursorSpec: () => undefined,
        });

        const controller = new InteractionController({
            viewRoot: /** @type {any} */ ({
                propagateInteraction(
                    /** @type {import("../utils/interaction.js").default} */ event
                ) {
                    event.target = /** @type {any} */ (targetView);
                },
                visit(/** @type {(view: UnitView) => any} */ visitor) {
                    return visitor(pickerUnitView);
                },
            }),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear: /** @returns {void} */ () => undefined,
                handleMouseMove: /** @returns {void} */ () => undefined,
                pushEnabledState: /** @returns {void} */ () => undefined,
                popEnabledState: /** @returns {void} */ () => undefined,
                updateWithDatum: /** @returns {void} */ () => undefined,
                visible: false,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                cancelTransition: /** @returns {void} */ () => undefined,
                requestRender: /** @returns {void} */ () => undefined,
            }),
            emitEvent: /** @returns {void} */ () => undefined,
            tooltipHandlers: /** @type {Record<string, any>} */ ({}),
            renderPickingFramebuffer: /** @returns {void} */ () => undefined,
            readPickingId,
        });

        controller.registerInteractionEvents();
        readPickingId.mockReturnValue(1);

        canvas.dispatchEvent(
            new MouseEvent("pointermove", { clientX: 20, clientY: 30 })
        );
        expect(canvas.style.cursor).toBe("grabbing");

        controller.suspendHoverTracking();

        canvas.dispatchEvent(
            new MouseEvent("pointerout", { clientX: 20, clientY: 30 })
        );
        expect(canvas.style.cursor).toBe("grabbing");

        canvas.dispatchEvent(
            new MouseEvent("pointermove", {
                clientX: 21,
                clientY: 31,
                buttons: 1,
            })
        );
        expect(canvas.style.cursor).toBe("grabbing");

        /** @type {(value: number) => void} */
        let resolvePick;
        readPickingId.mockReturnValue(
            new Promise((resolve) => {
                resolvePick = resolve;
            })
        );
        controller.resumeHoverTracking(
            new MouseEvent("pointerup", { clientX: 21, clientY: 31 })
        );

        expect(canvas.style.cursor).toBe("grabbing");

        controller.suspendHoverTracking();
        resolvePick(0);
        await Promise.resolve();

        expect(canvas.style.cursor).toBe("grabbing");

        readPickingId.mockResolvedValue(0);
        controller.resumeHoverTracking(
            new MouseEvent("pointerup", { clientX: 21, clientY: 31 })
        );
        await Promise.resolve();

        expect(canvas.style.cursor).toBe("");

        readPickingId.mockReturnValue(1);
        canvas.dispatchEvent(
            new MouseEvent("pointermove", { clientX: 21, clientY: 31 })
        );
        expect(canvas.style.cursor).toBe("grabbing");

        controller.suspendHoverTracking();
        controller.resumeHoverTracking(
            new MouseEvent("pointerup", { clientX: 101, clientY: 31 })
        );
        expect(canvas.style.cursor).toBe("");
    });

    it("does not clear a visible tooltip immediately when long press starts", () => {
        vi.useFakeTimers();

        globalThis.document = /** @type {Document} */ (
            /** @type {any} */ ({
                addEventListener: /** @returns {void} */ () => undefined,
                removeEventListener: /** @returns {void} */ () => undefined,
                body: {
                    classList: {
                        contains: /** @returns {boolean} */ () => false,
                    },
                },
            })
        );

        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(
                            this,
                            {
                                button: 0,
                                buttons: 0,
                                clientX: 0,
                                clientY: 0,
                                ctrlKey: false,
                                metaKey: false,
                                shiftKey: false,
                            },
                            init
                        );
                    }
                }
            )
        );

        class CanvasStub extends EventTarget {
            constructor() {
                super();
                this.style = { cursor: "" };
                this.clientLeft = 0;
                this.clientTop = 0;
                this.clientWidth = 100;
                this.clientHeight = 100;
            }

            getBoundingClientRect() {
                return {
                    left: 0,
                    top: 0,
                };
            }
        }

        const canvas = new CanvasStub();
        const clear = vi.fn();

        /** @type {InteractionController} */
        let controller;

        controller = new InteractionController({
            viewRoot: /** @type {any} */ ({
                propagateInteraction(
                    /** @type {import("../utils/interaction.js").default} */ event
                ) {
                    if (event.type === "mousedown") {
                        controller.suspendHoverTracking();
                    }
                },
                visit: /** @returns {void} */ () => undefined,
            }),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear,
                handleMouseMove: /** @returns {void} */ () => undefined,
                pushEnabledState: /** @returns {void} */ () => undefined,
                popEnabledState: /** @returns {void} */ () => undefined,
                updateWithDatum: /** @returns {void} */ () => undefined,
                visible: true,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                cancelTransition: /** @returns {void} */ () => undefined,
                requestRender: /** @returns {void} */ () => undefined,
            }),
            emitEvent: /** @returns {void} */ () => undefined,
            tooltipHandlers: /** @type {Record<string, any>} */ ({}),
            renderPickingFramebuffer: /** @returns {void} */ () => undefined,
        });

        controller.registerInteractionEvents();

        canvas.dispatchEvent(
            new MouseEvent("pointerdown", { clientX: 20, clientY: 30 })
        );

        expect(clear).not.toHaveBeenCalled();

        vi.useRealTimers();
    });

    it("does not clear a visible tooltip immediately on shift-click", () => {
        globalThis.document = /** @type {Document} */ (
            /** @type {any} */ ({
                addEventListener: /** @returns {void} */ () => undefined,
                removeEventListener: /** @returns {void} */ () => undefined,
                body: {
                    classList: {
                        contains: /** @returns {boolean} */ () => false,
                    },
                },
            })
        );

        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(
                            this,
                            {
                                button: 0,
                                buttons: 0,
                                clientX: 0,
                                clientY: 0,
                                ctrlKey: false,
                                metaKey: false,
                                shiftKey: false,
                            },
                            init
                        );
                    }
                }
            )
        );

        class CanvasStub extends EventTarget {
            constructor() {
                super();
                this.style = { cursor: "" };
                this.clientLeft = 0;
                this.clientTop = 0;
                this.clientWidth = 100;
                this.clientHeight = 100;
            }

            getBoundingClientRect() {
                return {
                    left: 0,
                    top: 0,
                };
            }
        }

        const canvas = new CanvasStub();
        const clear = vi.fn();

        /** @type {InteractionController} */
        let controller;

        controller = new InteractionController({
            viewRoot: /** @type {any} */ ({
                propagateInteraction(
                    /** @type {import("../utils/interaction.js").default} */ event
                ) {
                    if (event.type === "mousedown") {
                        controller.suspendHoverTracking();
                    }
                },
                visit: /** @returns {void} */ () => undefined,
            }),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear,
                handleMouseMove: /** @returns {void} */ () => undefined,
                pushEnabledState: /** @returns {void} */ () => undefined,
                popEnabledState: /** @returns {void} */ () => undefined,
                updateWithDatum: /** @returns {void} */ () => undefined,
                visible: true,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                cancelTransition: /** @returns {void} */ () => undefined,
                requestRender: /** @returns {void} */ () => undefined,
            }),
            emitEvent: /** @returns {void} */ () => undefined,
            tooltipHandlers: /** @type {Record<string, any>} */ ({}),
            renderPickingFramebuffer: /** @returns {void} */ () => undefined,
        });

        controller.registerInteractionEvents();

        canvas.dispatchEvent(
            new MouseEvent("pointerdown", {
                clientX: 20,
                clientY: 30,
                shiftKey: true,
            })
        );

        expect(clear).not.toHaveBeenCalled();
    });

    it("does not restore a dismissed sticky tooltip until mousemove", () => {
        vi.spyOn(performance, "now")
            .mockReturnValueOnce(0)
            .mockReturnValue(1_000);

        globalThis.document = /** @type {Document} */ (
            /** @type {any} */ ({
                addEventListener: /** @returns {void} */ () => undefined,
                removeEventListener: /** @returns {void} */ () => undefined,
                body: {
                    classList: {
                        contains: /** @returns {boolean} */ () => false,
                    },
                },
            })
        );

        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(
                            this,
                            {
                                button: 0,
                                buttons: 0,
                                clientX: 0,
                                clientY: 0,
                                ctrlKey: false,
                                metaKey: false,
                                shiftKey: false,
                            },
                            init
                        );
                    }
                }
            )
        );

        class CanvasStub extends EventTarget {
            constructor() {
                super();
                this.style = { cursor: "" };
                this.clientLeft = 0;
                this.clientTop = 0;
                this.clientWidth = 100;
                this.clientHeight = 100;
            }

            getBoundingClientRect() {
                return {
                    left: 0,
                    top: 0,
                };
            }
        }

        const canvas = new CanvasStub();
        const updateWithDatum = vi.fn();

        const mark = /** @type {{
            isPickingParticipant: () => boolean,
            properties: { tooltip: {} },
            getCursorSpec: () => undefined,
            getCursor: () => undefined,
            watchCursor: () => void,
        }} */ ({
            isPickingParticipant: () => true,
            properties: { tooltip: {} },
            getCursorSpec: () => undefined,
            getCursor: () => undefined,
            watchCursor: () => undefined,
        });

        const pickerUnitView = Object.create(UnitView.prototype);
        pickerUnitView.mark = mark;
        pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
        pickerUnitView.getDataReadout = () => ({
            findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
                uniqueId === 1 ? { id: "datum-1" } : undefined,
        });
        pickerUnitView.getLayoutAncestors = () => [pickerUnitView];
        pickerUnitView.getCursorSpec = /** @returns {undefined} */ () =>
            undefined;

        const targetView = /** @type {{
            getLayoutAncestors: () => any[],
            handleInteraction: () => void,
            getCursorSpec: () => undefined,
        }} */ ({
            getLayoutAncestors: () => [targetView],
            handleInteraction: () => undefined,
            getCursorSpec: () => undefined,
        });

        const controller = new InteractionController({
            viewRoot: /** @type {any} */ ({
                propagateInteraction(
                    /** @type {import("../utils/interaction.js").default} */ event
                ) {
                    event.target = /** @type {any} */ (targetView);
                },
                visit(/** @type {(view: UnitView) => any} */ visitor) {
                    return visitor(pickerUnitView);
                },
            }),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear: /** @returns {void} */ () => undefined,
                handleMouseMove: /** @returns {void} */ () => undefined,
                pushEnabledState: /** @returns {void} */ () => undefined,
                popEnabledState: /** @returns {void} */ () => undefined,
                updateWithDatum,
                visible: true,
                sticky: true,
            }),
            animator: /** @type {any} */ ({
                cancelTransition: /** @returns {void} */ () => undefined,
                requestRender: /** @returns {void} */ () => undefined,
            }),
            emitEvent: /** @returns {void} */ () => undefined,
            tooltipHandlers: /** @type {Record<string, any>} */ ({
                default: () => Promise.resolve("tooltip"),
            }),
            renderPickingFramebuffer: /** @returns {void} */ () => undefined,
            readPickingId,
        });

        controller.registerInteractionEvents();
        readPickingId.mockReturnValue(1);

        canvas.dispatchEvent(
            new MouseEvent("pointerdown", { clientX: 20, clientY: 30 })
        );

        controller.suspendHoverTracking();
        controller.resumeHoverTracking(
            new MouseEvent("pointerup", { clientX: 20, clientY: 30 })
        );

        expect(updateWithDatum).not.toHaveBeenCalled();

        canvas.dispatchEvent(
            new MouseEvent("pointermove", { clientX: 20, clientY: 30 })
        );

        expect(updateWithDatum).toHaveBeenCalledTimes(1);
    });

    it("dismisses a sticky tooltip when mousedown starts outside the canvas", () => {
        installEventTargetDocument();
        const clear = vi.fn();
        const { controller, tooltip } = createMinimalInteractionController({
            tooltip: { clear },
        });

        controller.registerInteractionEvents();

        document.dispatchEvent(new Event("pointerdown"));

        expect(tooltip.sticky).toBe(false);
        expect(clear).toHaveBeenCalledTimes(1);
    });

    it("keeps a sticky tooltip open when mousedown starts inside the tooltip", () => {
        installEventTargetDocument();
        const tooltipElement = new EventTarget();
        const clear = vi.fn();
        const { controller, tooltip } = createMinimalInteractionController({
            tooltip: {
                clear,
                containsEvent: (/** @type {Event} */ event) =>
                    event.composedPath().includes(tooltipElement),
            },
        });

        controller.registerInteractionEvents();

        const event = new Event("pointerdown");
        event.composedPath = () => [tooltipElement, document];
        document.dispatchEvent(event);

        expect(tooltip.sticky).toBe(true);
        expect(clear).not.toHaveBeenCalled();
    });

    it("removes the outside sticky tooltip listener during cleanup", () => {
        installEventTargetDocument();
        const clear = vi.fn();
        const { controller, tooltip } = createMinimalInteractionController({
            tooltip: { clear },
        });

        const cleanup = controller.registerInteractionEvents();
        cleanup();

        document.dispatchEvent(new Event("pointerdown"));

        expect(tooltip.sticky).toBe(true);
        expect(clear).not.toHaveBeenCalled();
    });

    it("delivers native subscriptions synchronously and can veto view handling", () => {
        installEventTargetDocument();
        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(this, {
                            button: 2,
                            buttons: 0,
                            clientX: 10,
                            clientY: 20,
                            ...init,
                        });
                    }
                }
            )
        );

        const canvas = new CanvasStub();
        /** @type {string[]} */
        const order = [];
        const viewRoot = {
            propagateInteraction() {
                order.push("view");
            },
            visit() {},
        };
        const controller = new InteractionController({
            viewRoot: /** @type {any} */ (viewRoot),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear() {},
                containsEvent() {
                    return false;
                },
                handleMouseMove() {},
                pushEnabledState() {},
                popEnabledState() {},
                updateWithDatum() {},
                sticky: false,
                visible: false,
            }),
            animator: /** @type {any} */ ({
                requestRender() {},
                cancelTransition() {},
            }),
            emitEvent() {},
            tooltipHandlers: {},
        });

        controller.subscribeNativeEvent("contextmenu", (event) => {
            order.push("native");
            expect(event.point).toEqual({ x: 10, y: 20 });
            event.preventViewDefault();
        });
        controller.registerInteractionEvents();

        canvas.dispatchEvent(new MouseEvent("contextmenu"));

        expect(order).toEqual(["native"]);
    });

    it("delivers mark events from the event coordinates", () => {
        vi.spyOn(performance, "now")
            .mockReturnValueOnce(0)
            .mockReturnValue(1_000);
        globalThis.window = /** @type {any} */ ({
            requestAnimationFrame() {},
        });
        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(this, {
                            button: 0,
                            buttons: 0,
                            clientX: 10,
                            clientY: 20,
                            ...init,
                        });
                    }
                }
            )
        );

        const canvas = new CanvasStub();
        const scope = /** @type {any} */ ({});
        const mark = /** @type {any} */ ({
            isPickingParticipant: () => true,
            properties: { tooltip: /** @type {null} */ (null) },
            unitView: {
                ...publicUnit,
                getLayoutAncestors: () => [scope],
            },
        });
        const pickerUnitView = Object.create(UnitView.prototype);
        pickerUnitView.mark = mark;
        pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
        pickerUnitView.getDataReadout = () => ({
            findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
                uniqueId === 1 ? { label: "one" } : undefined,
        });

        const read = vi.fn(() => 1);
        /** @type {string[]} */
        const order = [];
        const controller = new InteractionController({
            viewRoot: /** @type {any} */ ({
                visit(/** @type {(view: UnitView) => any} */ visitor) {
                    return visitor(pickerUnitView);
                },
                propagateInteraction(/** @type {any} */ interaction) {
                    order.push("routed " + interaction.type);
                },
            }),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear() {},
                handleMouseMove() {},
                updateWithDatum() {},
                visible: false,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                requestRender() {},
                cancelTransition() {},
            }),
            emitEvent(/** @type {string} */ type) {
                order.push("generic " + type);
            },
            tooltipHandlers: {},
            readPickingId: read,
        });
        /** @type {any[]} */
        const events = [];
        for (const type of ["click", "dblclick", "contextmenu"]) {
            controller.subscribeMarkEvent(scope, type, (event) => {
                order.push("mark " + event.sourceEvent.type);
                events.push(event);
                return type === "click" ? new Promise(() => {}) : undefined;
            });
        }
        controller.registerInteractionEvents();

        const inputEvents = [
            new MouseEvent("click", { clientX: 14, clientY: 25 }),
            new MouseEvent("dblclick", { clientX: 15, clientY: 26 }),
            new MouseEvent("contextmenu", { clientX: 16, clientY: 27 }),
        ];
        inputEvents.forEach((event) => canvas.dispatchEvent(event));

        expect(read).toHaveBeenCalledTimes(3);
        expect(events).toHaveLength(3);
        expect(events[0].hit.datum).toEqual({ label: "one" });
        expect(events.map(({ sourceEvent }) => sourceEvent)).toEqual(
            inputEvents
        );
        expect(events.map(({ point }) => [point.x, point.y])).toEqual([
            [14, 25],
            [15, 26],
            [16, 27],
        ]);
        expect(order).toEqual([
            "mark click",
            "generic click",
            "routed click",
            "mark dblclick",
            "routed dblclick",
            "mark contextmenu",
            "routed contextmenu",
        ]);
    });

    it("notifies hover changes once", () => {
        vi.spyOn(performance, "now")
            .mockReturnValueOnce(0)
            .mockReturnValue(1_000);
        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(this, {
                            button: 0,
                            buttons: 0,
                            clientX: 10,
                            clientY: 20,
                            ...init,
                        });
                    }
                }
            )
        );

        const canvas = new CanvasStub();
        const scope = /** @type {any} */ ({});
        const datum = { label: "one" };
        const mark = /** @type {any} */ ({
            isPickingParticipant: () => true,
            properties: { tooltip: /** @type {null} */ (null) },
            unitView: {
                getLayoutAncestors: () => [scope],
            },
        });
        const pickerUnitView = Object.create(UnitView.prototype);
        pickerUnitView.mark = mark;
        pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
        pickerUnitView.getDataReadout = () => ({
            findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
                uniqueId === 1 ? datum : undefined,
        });

        const controller = new InteractionController({
            viewRoot: /** @type {any} */ ({
                visit(/** @type {(view: UnitView) => any} */ visitor) {
                    return visitor(pickerUnitView);
                },
                propagateInteraction() {},
            }),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear() {},
                handleMouseMove() {},
                updateWithDatum() {},
                visible: false,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                requestRender() {},
                cancelTransition() {},
            }),
            emitEvent() {},
            tooltipHandlers: {},
            renderPickingFramebuffer() {},
            readPickingId: () => 1,
        });
        /** @type {(import("../types/interactionApi.d.ts").InternalMarkHit | undefined)[]} */
        const hoverChanges = [];
        controller.subscribeHover(scope, (hit) => hoverChanges.push(hit));
        controller.registerInteractionEvents();

        canvas.dispatchEvent(new MouseEvent("pointermove"));
        canvas.dispatchEvent(new MouseEvent("pointermove"));
        expect(hoverChanges).toHaveLength(2);
        expect(hoverChanges[1]?.datum).toBe(datum);

        canvas.dispatchEvent(new MouseEvent("pointerout"));
        expect(hoverChanges).toHaveLength(3);
        expect(hoverChanges.at(-1)).toBeUndefined();

        canvas.dispatchEvent(new MouseEvent("pointermove"));
        expect(hoverChanges).toHaveLength(4);
        controller.suspendHoverTracking();
        expect(hoverChanges).toHaveLength(5);
        expect(hoverChanges.at(-1)).toBeUndefined();
    });

    it("preserves mark events when pointer movement supersedes hover", async () => {
        installEventTargetDocument();
        vi.spyOn(performance, "now").mockReturnValue(1_000);
        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(this, {
                            button: 0,
                            buttons: 0,
                            clientX: 0,
                            clientY: 0,
                            ...init,
                        });
                    }
                }
            )
        );

        const canvas = new CanvasStub();
        const scope = /** @type {any} */ ({});
        const mark = /** @type {any} */ ({
            isPickingParticipant: () => true,
            properties: { tooltip: /** @type {null} */ (null) },
            unitView: {
                ...publicUnit,
                getLayoutAncestors: () => [scope],
            },
        });
        const pickerUnitView = Object.create(UnitView.prototype);
        pickerUnitView.mark = mark;
        pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
        pickerUnitView.getDataReadout = () => ({
            findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
                uniqueId === 1 ? { label: "one" } : undefined,
        });

        /** @type {((value: number) => void)[]} */
        const pending = [];
        readPickingId.mockImplementation(
            () =>
                new Promise((resolve) => {
                    pending.push(resolve);
                })
        );

        const viewRoot = {
            visit(/** @type {(view: UnitView) => any} */ visitor) {
                return visitor(pickerUnitView);
            },
            propagateInteraction() {},
        };
        const controller = new InteractionController({
            viewRoot: /** @type {any} */ (viewRoot),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear() {},
                containsEvent() {
                    return false;
                },
                handleMouseMove() {},
                pushEnabledState() {},
                popEnabledState() {},
                updateWithDatum() {},
                visible: false,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                requestRender() {},
                cancelTransition() {},
            }),
            emitEvent() {},
            tooltipHandlers: {},
            renderPickingFramebuffer() {},
            readPickingId,
        });
        /** @type {any[]} */
        const events = [];
        controller.subscribeMarkEvent(scope, "click", (event) => {
            events.push(event);
        });
        controller.registerInteractionEvents();

        canvas.dispatchEvent(new MouseEvent("click", { clientX: 20 }));
        canvas.dispatchEvent(
            new MouseEvent("pointermove", { clientX: 30, buttons: 1 })
        );
        canvas.dispatchEvent(new MouseEvent("pointerout"));

        expect(pending).toHaveLength(1);
        pending[0](1);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(events).toHaveLength(1);
        expect(events[0].point.x).toBe(20);
    });

    it("does not deliver a mark event after scene invalidation", async () => {
        installEventTargetDocument();
        vi.spyOn(performance, "now").mockReturnValue(1_000);
        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    constructor(
                        /** @type {string} */ type,
                        /** @type {Record<string, any>} */ init = {}
                    ) {
                        super(type);
                        Object.assign(this, {
                            button: 0,
                            buttons: 0,
                            clientX: 0,
                            clientY: 0,
                            ...init,
                        });
                    }
                }
            )
        );

        const canvas = new CanvasStub();
        const scope = /** @type {any} */ ({});
        const mark = /** @type {any} */ ({
            isPickingParticipant: () => true,
            properties: { tooltip: /** @type {null} */ (null) },
            unitView: {
                getLayoutAncestors: () => [scope],
            },
        });
        const pickerUnitView = Object.create(UnitView.prototype);
        pickerUnitView.mark = mark;
        pickerUnitView.facetCoords = new Map([[undefined, viewportBounds]]);
        pickerUnitView.getDataReadout = () => ({
            findDatumByUniqueId: (/** @type {number} */ uniqueId) =>
                uniqueId === 1 ? { label: "one" } : undefined,
        });

        /** @type {((value: number) => void) | undefined} */
        let resolvePick;
        readPickingId.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolvePick = resolve;
                })
        );

        const controller = new InteractionController({
            viewRoot: /** @type {any} */ ({
                visit(/** @type {(view: UnitView) => any} */ visitor) {
                    return visitor(pickerUnitView);
                },
                propagateInteraction() {},
            }),
            canvas: /** @type {any} */ (canvas),
            tooltip: /** @type {any} */ ({
                clear() {},
                containsEvent() {
                    return false;
                },
                handleMouseMove() {},
                pushEnabledState() {},
                popEnabledState() {},
                updateWithDatum() {},
                visible: false,
                sticky: false,
            }),
            animator: /** @type {any} */ ({
                requestRender() {},
                cancelTransition() {},
            }),
            emitEvent() {},
            tooltipHandlers: {},
            renderPickingFramebuffer() {},
            readPickingId,
        });
        /** @type {any[]} */
        const events = [];
        controller.subscribeMarkEvent(scope, "click", (event) => {
            events.push(event);
        });
        controller.registerInteractionEvents();

        canvas.dispatchEvent(new MouseEvent("click", { clientX: 20 }));
        controller.invalidatePendingPicks();

        if (!resolvePick) {
            throw new Error("Mark pick did not start.");
        }
        resolvePick(1);
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(events).toHaveLength(0);
    });

    it("reports initial hover listener errors without throwing", () => {
        const reportError = vi.fn();
        const { controller } = createMinimalInteractionController({
            reportError,
        });
        const view = /** @type {any} */ ({});
        // The public callback is synchronous, so a host can keep registering
        // after an initial listener failure.
        expect(() =>
            controller.subscribeHover(view, () => {
                throw new Error("hover failed");
            })
        ).not.toThrow();
        expect(reportError).toHaveBeenCalledWith(
            expect.objectContaining({ message: "hover failed" })
        );
    });

    it.each([
        { x: Number.NaN, y: 0 },
        { x: 0, y: Number.NaN },
        { x: Infinity, y: 0 },
        { x: 0, y: -Infinity },
        { x: 101, y: 0 },
    ])(
        "validates pick point $x,$y before scene availability",
        async (point) => {
            const canPick = vi.fn(() => false);
            const { controller } = createMinimalInteractionController({
                canPick,
            });

            await expect(controller.pick(point)).rejects.toThrow(
                "Pick point must be inside the canvas."
            );
            expect(canPick).not.toHaveBeenCalled();
        }
    );

    describe("explicit picking", () => {
        it("can refine a datum hit to cell zero or reject the hit", async () => {
            const { controller, datum } = createPickingHarness({
                reader: () => 1,
                resolveCellIndex: (_mark, _datum, x) => (x < 20 ? 0 : null),
            });

            await expect(
                controller.pick({ x: 10, y: 20 })
            ).resolves.toMatchObject({
                status: "hit",
                hit: { datum, cellIndex: 0 },
            });
            await expect(controller.pick({ x: 20, y: 20 })).resolves.toEqual({
                status: "empty",
            });
        });

        it("prefers the owning plot in nested views sharing record IDs", async () => {
            const { controller, pickerUnitView, viewRoot } =
                createPickingHarness({
                    reader: () => 1,
                });
            const other = Object.create(UnitView.prototype);
            other.mark = { ...pickerUnitView.mark, unitView: other };
            other.getLayoutAncestors = pickerUnitView.getLayoutAncestors;
            other.getDataReadout = pickerUnitView.getDataReadout;
            other.facetCoords = new Map([[undefined, Rectangle.ZERO]]);
            for (const views of [
                [pickerUnitView, other],
                [other, pickerUnitView],
            ]) {
                // Real nested traversal must reach the owning plot after a fallback hit.
                const groups = views.map((view) => {
                    const group = Object.create(ContainerView.prototype);
                    group[Symbol.iterator] = function* () {
                        yield view;
                    };
                    return group;
                });
                viewRoot[Symbol.iterator] = () => groups.values();
                viewRoot.visit = ContainerView.prototype.visit;
                const result = await controller.pick({ x: 10, y: 20 });
                expect(result.status).toBe("hit");
                if (result.status === "hit") {
                    expect(result.hit.mark).toBe(pickerUnitView.mark);
                }
            }
        });

        it.each([
            [false, "hit"],
            ["never", "hit"],
            ["y", "hit"],
            [true, "empty"],
            ["x", "empty"],
        ])(
            "respects clip %s for a rendered hit left of an ordinary plot",
            async (clip, status) => {
                const { controller, datum, pickerUnitView } =
                    createPickingHarness({
                        reader: () => 1,
                    });
                pickerUnitView.mark.properties.clip = clip;
                pickerUnitView.facetCoords = new Map([
                    [undefined, Rectangle.create(20, 0, 40, 80)],
                ]);
                await expect(
                    controller.pick({ x: 10, y: 20 })
                ).resolves.toMatchObject({
                    status,
                    ...(status === "hit" ? { hit: { datum } } : {}),
                });
            }
        );

        it("still rejects a rendered ID outside its logical facet cell", async () => {
            const { controller, pickerUnitView } = createPickingHarness({
                reader: () => 1,
            });
            pickerUnitView.facetCoords = new Map([[["A"], Rectangle.ZERO]]);
            pickerUnitView.getLayoutAncestors = () => [
                {
                    spec: {
                        facet: { field: "group" },
                        spec: { mark: "point" },
                    },
                },
            ];
            await expect(controller.pick({ x: 10, y: 20 })).resolves.toEqual({
                status: "empty",
            });
        });

        it("does not infer facet operator identity from overlapping sample bounds", async () => {
            const { controller, pickerUnitView } = createPickingHarness({
                reader: () => 1,
            });
            const coords = viewportBounds;
            pickerUnitView.facetCoords = new Map([
                [["sampleA"], coords],
                [["sampleB"], coords],
            ]);
            pickerUnitView.getLayoutAncestors = () => [
                { spec: { mark: "point" } },
            ];
            const result = await controller.pick({ x: 10, y: 20 });
            expect(result.status).toBe("hit");
            if (result.status === "hit") {
                expect(result.hit).not.toHaveProperty("facetId");
            }
        });

        it("checks support before validating coordinates", async () => {
            const canPick = vi.fn(() => false);
            const { controller } = createPickingHarness({
                supportsPicking: false,
                canPick,
            });

            await expect(
                controller.pick({ x: Number.NaN, y: 0 })
            ).rejects.toThrow(
                "Explicit picking is not supported by this renderer."
            );
            expect(canPick).not.toHaveBeenCalled();
        });

        it("returns invalidated before rendering when the scene is unavailable", async () => {
            const render = vi.fn();
            const reader = vi.fn(() => 1);
            const { controller } = createPickingHarness({
                render,
                reader,
                canPick: () => false,
            });

            await expect(controller.pick({ x: 10, y: 20 })).resolves.toEqual({
                status: "invalidated",
            });
            expect(render).not.toHaveBeenCalled();
            expect(reader).not.toHaveBeenCalled();
        });

        it("resolves scoped hits without publishing hover or tooltips", async () => {
            /** @type {string[]} */
            const order = [];
            const reader = vi.fn(() => {
                order.push("read");
                return 1;
            });
            const { controller, datum, otherScope, scope, updateWithDatum } =
                createPickingHarness({
                    reader,
                    render: () => order.push("render"),
                });
            const hover = vi.fn();
            controller.subscribeHover(scope, hover);

            const hit = await controller.pick({ x: 10, y: 20 }, scope);
            const outsideScope = await controller.pick(
                { x: 10, y: 20 },
                otherScope
            );

            expect(hit).toMatchObject({ status: "hit", hit: { datum } });
            expect(outsideScope).toEqual({ status: "empty" });
            expect(order).toEqual(["render", "read", "render", "read"]);
            expect(controller.getCurrentHover()).toBeUndefined();
            expect(hover).toHaveBeenCalledOnce();
            expect(hover).toHaveBeenCalledWith(undefined);
            expect(updateWithDatum).not.toHaveBeenCalled();
        });

        it("reports empty reads", async () => {
            const { controller } = createPickingHarness({
                reader: () => null,
            });

            await expect(controller.pick({ x: 10, y: 20 })).resolves.toEqual({
                status: "empty",
            });
        });

        it("invalidates delayed reads", async () => {
            /** @type {(uniqueId: number) => void} */
            let resolve;
            const { controller } = createPickingHarness({
                reader: () =>
                    new Promise((pendingResolve) => {
                        resolve = pendingResolve;
                    }),
            });

            const result = controller.pick({ x: 10, y: 20 });
            controller.invalidatePendingPicks();
            resolve(1);

            await expect(result).resolves.toEqual({ status: "invalidated" });
        });

        it("rejects synchronous and asynchronous read failures", async () => {
            const synchronous = new Error("sync read failed");
            const asynchronous = new Error("async read failed");
            const syncHarness = createPickingHarness({
                reader: () => {
                    throw synchronous;
                },
            });
            const asyncHarness = createPickingHarness({
                reader: () => Promise.reject(asynchronous),
            });

            await expect(
                syncHarness.controller.pick({ x: 10, y: 20 })
            ).rejects.toBe(synchronous);
            await expect(
                asyncHarness.controller.pick({ x: 10, y: 20 })
            ).rejects.toBe(asynchronous);
        });
    });

    it("logs asynchronous internal picking failures without dispatching", async () => {
        installEventTargetDocument();
        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {any} */ (
                class MouseEvent extends Event {
                    buttons = 0;
                    clientX = 10;
                    clientY = 20;
                }
            )
        );
        const error = new Error("read failed");
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const reader = vi.fn(() => Promise.reject(error));
        const { canvas, controller } = createPickingHarness({
            reader,
        });
        controller.registerInteractionEvents();

        canvas.dispatchEvent(new MouseEvent("click"));
        await Promise.resolve();
        await Promise.resolve();

        expect(reader).toHaveBeenCalledOnce();
        expect(consoleError).toHaveBeenCalledWith("Picking failed.", error);
        expect(controller.getCurrentHover()).toBeUndefined();
    });
});
