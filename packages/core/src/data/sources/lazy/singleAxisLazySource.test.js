import { describe, expect, test, vi } from "vitest";

import { captureSource } from "../../columnar/tests/sourceFixtures.js";
import { loadDataSourceOnce } from "../../flowInit.js";
import SingleAxisLazySource from "./singleAxisLazySource.js";

class TestLazySource extends SingleAxisLazySource {
    /** @type {{ domain: number[], complexDomain: any[] }[]} */
    calls = [];

    /**
     * @param {ReturnType<typeof createViewStub>["view"]} view
     */
    constructor(view) {
        super(/** @type {any} */ (view), "x");
    }

    /**
     * @param {number[]} domain
     * @param {any[]} complexDomain
     */
    onDomainChanged(domain, complexDomain) {
        this.calls.push({ domain, complexDomain });
    }

    /** @param {number[]} domain */
    setLoadedDomain(domain) {
        this._lastLoadedDomain = domain;
    }
}

function createViewStub() {
    /** @type {Map<string, () => void>} */
    const scaleListeners = new Map();
    /** @type {Map<string, () => void>} */
    const broadcastListeners = new Map();
    const domain = [0, 10];
    const complexDomain = [
        { chrom: "chr1", pos: 0 },
        { chrom: "chr1", pos: 10 },
    ];
    const scaleResolution = {
        addEventListener: vi.fn((type, listener) => {
            scaleListeners.set(type, listener);
        }),
        removeEventListener: vi.fn(),
        getDomain: () => domain,
        getComplexDomain: () => complexDomain,
    };

    const view = {
        context: {
            addBroadcastListener: vi.fn((type, listener) => {
                broadcastListeners.set(type, listener);
            }),
            removeBroadcastListener: vi.fn(),
            dataFlow: {
                loadingStatusRegistry: {
                    setSource: vi.fn(),
                },
            },
        },
        getScaleResolution: () => scaleResolution,
        isVisible: () => true,
    };

    return { view, scaleListeners, broadcastListeners, domain, complexDomain };
}

describe("SingleAxisLazySource", () => {
    test("ignores domain events until initial load activates the source", async () => {
        const { view, scaleListeners, broadcastListeners, domain } =
            createViewStub();
        const source = new TestLazySource(view);
        const publications = captureSource(source);

        // Layout can be computed while view initialization is still waiting for
        // fonts. Lazy loading must not start before loadDataSourceOnce starts
        // the source-loading lifecycle.
        broadcastListeners.get("layoutComputed")?.();
        scaleListeners.get("domain")?.();
        expect(source.calls).toEqual([]);

        await loadDataSourceOnce(source);
        expect(source.calls).toEqual([]);
        expect(publications).toEqual([{ status: "pending" }]);
        expect(source.completed).toBe(false);

        broadcastListeners.get("layoutComputed")?.();
        expect(source.calls.map((call) => call.domain)).toEqual([domain]);
    });

    test("honors positional completion options from custom sources", () => {
        class EncodingSource extends TestLazySource {
            get supportsDictionaryEncoding() {
                return true;
            }
        }
        const source = new EncodingSource(createViewStub().view);
        const publications = captureSource(source);
        source.setLoadedDomain([0, 10]);
        source.complete();
        expect(publications.at(-1)).toMatchObject({ encodeCategories: true });

        source.reset();
        source.complete(true, undefined, false);
        expect(publications.at(-1)).toEqual({
            status: "ready",
            files: [],
            loadedDomain: [0, 10],
        });

        const error = new Error("Custom load failed");
        source.reset();
        source.complete(false, error);
        expect(publications.at(-1)).toEqual({ status: "failed", error });
        expect(source.resultError).toBe(error);
    });

    test("keeps coverage during a source reload", async () => {
        const { view } = createViewStub();
        const source = new TestLazySource(view);
        source.setLoadedDomain([0, 10]);

        await source.load();

        expect(source.isDataReadyForDomain({ x: [0, 10] })).toBe(true);
        expect(source.isViewportReady({ x: [-5, 5] })).toBe(false);
    });

    test("publishes an actual failure while waiting for replacement coverage", () => {
        const { view } = createViewStub();
        const source = new TestLazySource(view);
        source.setLoadedDomain([0, 10]);

        const publications = captureSource(source);
        source.invalidateData();

        expect(source.isDataReadyForDomain({ x: [0, 10] })).toBe(false);
        expect(source.completed).toBe(false);
        const error = new Error("Could not load replacement");
        source.complete({ status: "failed", error });
        expect(publications).toEqual([
            { status: "pending" },
            { status: "failed", error },
        ]);
        expect(source.resultError).toBe(error);
    });
});
