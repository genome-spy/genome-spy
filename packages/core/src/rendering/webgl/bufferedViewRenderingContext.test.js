import { describe, expect, test, vi } from "vitest";

import Rectangle from "../../view/layout/rectangle.js";
import BufferedViewRenderingContext from "./bufferedViewRenderingContext.js";

describe("BufferedViewRenderingContext", () => {
    test("does not render marks rejected by the mark predicate", () => {
        const markPredicate = vi.fn(() => false);
        const context = new BufferedViewRenderingContext(
            { picking: false },
            {
                webGLHelper:
                    /** @type {import("./gl/webGLHelper.js").default} */ (
                        /** @type {unknown} */ ({ gl: {} })
                    ),
                canvasSize: { width: 100, height: 100 },
                devicePixelRatio: 1,
                markPredicate,
                markAdapter: /** @type {any} */ ({
                    beginDrawPass: vi.fn(),
                    prepareMarks: vi.fn(),
                    hasStructuralChanges: vi.fn(() => false),
                    synchronize: vi.fn(),
                }),
            }
        );
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );

        context.renderMark(mark, {});
        context.render();

        expect(markPredicate).toHaveBeenCalledWith(mark);
    });

    test("retains placements until data arrives and reuses value-equal viewports", () => {
        const coords = Rectangle.create(0, 0, 20, 10);
        const gl = /** @type {WebGL2RenderingContext} */ (
            /** @type {unknown} */ ({
                COLOR_BUFFER_BIT: 0x4000,
                SCISSOR_TEST: 0x0c11,
                drawingBufferWidth: 100,
                drawingBufferHeight: 100,
                /** @returns {void} */
                viewport: () => undefined,
                /** @returns {void} */
                disable: () => undefined,
                /** @returns {void} */
                clearColor: vi.fn(),
                /** @returns {void} */
                clear: () => undefined,
            })
        );
        const placement = {
            source: /** @type {import("../../view/layout/placementSource.js").default} */ (
                /** @type {unknown} */ ({})
            ),
        };
        let draws = 0;

        /** @returns {void} */
        const onBeforeRender = () => undefined;

        /** @returns {boolean} */
        const isPickingParticipant = () => true;

        const prepareRender = vi.fn(() => []);

        /** @returns {number} */
        const getEffectiveOpacity = () => 1;

        /**
         * @returns {boolean}
         */
        const setViewport = vi.fn(
            /** @type {import("./types.js").WebGLMark["setViewport"]} */ (
                () => true
            )
        );

        /** @returns {() => void} */
        const render = () => () => {
            draws++;
        };

        const view = /** @type {import("../../view/view.js").default} */ (
            /** @type {unknown} */ ({ onBeforeRender })
        );
        const graphics = {
            prepareRender,
            setViewport,
            render,
        };
        const entry = { graphics, state: "ready" };
        let dataAvailable = false;
        let drawable = false;
        const markAdapter = {
            beginDrawPass: vi.fn(),
            prepareMarks: vi.fn(),
            hasStructuralChanges: vi.fn(() => false),
            getMarkEntry: () => entry,
            isEntryActive: () => true,
            isEntryDrawable: () => drawable,
            synchronize: vi.fn(() => {
                drawable = dataAvailable;
            }),
        };
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({
                encoders: {},
                properties: { clip: true },
                unitView: { getEffectiveOpacity },
                isPickingParticipant,
            })
        );
        const context = new BufferedViewRenderingContext(
            { picking: false },
            {
                webGLHelper:
                    /** @type {import("./gl/webGLHelper.js").default} */ (
                        /** @type {unknown} */ ({ gl })
                    ),
                canvasSize: { width: 100, height: 100 },
                devicePixelRatio: 1,
                clearColor: null,
                pixelOffset: 0,
                markAdapter: /** @type {any} */ (markAdapter),
            }
        );

        // Each renderMark call prepares a fresh self-clip object. The buffered
        // batch should still recognize equal viewport state and reuse setup.
        context.pushView(view, coords);
        context.renderMark(mark, { placement });
        context.pushView(view, coords);
        context.renderMark(mark, { placement });
        // The same local viewport can be placed in a different physical frame.
        const frame = Rectangle.create(30, 40, 10, 20);
        context.renderMark(mark, { placement, rotationFrame: frame });
        context.render();

        expect(draws).toBe(0);
        expect(setViewport).not.toHaveBeenCalled();

        dataAvailable = true;
        context.render();

        expect(draws).toBe(3);
        expect(gl.clearColor).toHaveBeenLastCalledWith(0, 0, 0, 0);
        expect(prepareRender).toHaveBeenCalledWith({
            picking: false,
            placement,
        });
        expect(setViewport).toHaveBeenCalledTimes(2);
        expect(setViewport.mock.calls.map((call) => call[7])).toContain(frame);
        expect(setViewport.mock.calls[0][5]).toBe(0);
        expect(markAdapter.prepareMarks).toHaveBeenCalledWith([
            mark,
            mark,
            mark,
        ]);
        expect(markAdapter.synchronize).toHaveBeenCalledWith(new Set([entry]));

        // Refreshing paint colors must reuse the existing placement batch.
        context.setClearColor("black");
        context.render();
        expect(gl.clearColor).toHaveBeenLastCalledWith(0, 0, 0, 1);
        context.setClearColor("transparent");
        context.render();
        expect(gl.clearColor).toHaveBeenLastCalledWith(0, 0, 0, 0);
        expect(draws).toBe(9);
        expect(markAdapter.prepareMarks).toHaveBeenCalledOnce();
    });

    test("updates retained order passes and keeps picking in the all pass", () => {
        const coords = Rectangle.create(0, 0, 20, 10);
        const gl = /** @type {WebGL2RenderingContext} */ (
            /** @type {unknown} */ ({
                COLOR_BUFFER_BIT: 0x4000,
                SCISSOR_TEST: 0x0c11,
                drawingBufferWidth: 100,
                drawingBufferHeight: 100,
                viewport: vi.fn(),
                disable: vi.fn(),
                clearColor: vi.fn(),
                clear: vi.fn(),
            })
        );
        const globalOptions = { picking: false };
        const order = {
            passes: /** @type {const} */ (["nonmatching", "matching"]),
            isActive: vi.fn(() => active),
            predicate: () => true,
        };
        let active = false;
        /** @type {string[]} */
        const renderCalls = [];
        /** @type {string[]} */
        const draws = [];
        const render = vi.fn((options) => {
            const pass = options.orderPass ?? "missing";
            renderCalls.push(pass);
            return () => draws.push(pass);
        });
        /** @returns {(() => void)[]} */
        const prepareRender = () => [];
        const graphics = {
            isReady: () => true,
            prepareRender,
            setViewport: vi.fn(() => true),
            render,
        };
        const entry = { graphics, state: "ready" };
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({
                encoders: {},
                properties: { clip: true },
                unitView: { getEffectiveOpacity: () => 1 },
                isPickingParticipant: () => true,
                getOrder: () => order,
            })
        );
        const markAdapter = {
            beginDrawPass: vi.fn(),
            prepareMarks: vi.fn(),
            hasStructuralChanges: vi.fn(() => false),
            getMarkEntry: () => entry,
            isEntryActive: () => true,
            isEntryDrawable: () => true,
            synchronize: vi.fn(),
        };
        const view = /** @type {import("../../view/view.js").default} */ (
            /** @type {unknown} */ ({ onBeforeRender: vi.fn() })
        );
        const context = new BufferedViewRenderingContext(globalOptions, {
            webGLHelper: /** @type {import("./gl/webGLHelper.js").default} */ (
                /** @type {unknown} */ ({ gl })
            ),
            canvasSize: { width: 100, height: 100 },
            devicePixelRatio: 1,
            markAdapter: /** @type {any} */ (markAdapter),
        });

        context.pushView(view, coords);
        context.renderMark(mark, {});
        context.render();
        active = true;
        context.render();
        active = false;
        context.render();
        globalOptions.picking = true;
        context.render();

        expect(renderCalls).toEqual(["all", "nonmatching", "matching"]);
        expect(draws).toEqual(["all", "nonmatching", "matching", "all", "all"]);
        expect(graphics.setViewport).toHaveBeenCalledTimes(4);
        expect(order.isActive).toHaveBeenCalledTimes(3);
    });
});
