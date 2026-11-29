import { describe, expect, test, vi } from "vitest";
import Genome from "../../../genome/genome.js";
import { readoutForSource } from "../../columnar/tests/sourceFixtures.js";
import AxisGenomeSource from "./axisGenomeSource.js";

const genome = new Genome({
    name: "test",
    contigs: [
        { name: "chr1", size: 10 },
        { name: "chr2", size: 20 },
    ],
});

function createViewStub() {
    const scaleResolution = {
        getDomain: () => [0, genome.totalSize],
        getScale: () => ({
            genome: () => genome,
        }),
    };

    return /** @type {import("../../../view/view.js").default} */ (
        /** @type {any} */ ({
            context: {
                dataFlow: {
                    loadingStatusRegistry: {
                        setSource: vi.fn(),
                    },
                },
            },
            getScaleResolution: () => scaleResolution,
        })
    );
}

describe("AxisGenomeSource", () => {
    test("loads static genome data when requested", async () => {
        const source = new AxisGenomeSource(
            { type: "axisGenome", channel: "x" },
            createViewStub()
        );
        const collector = readoutForSource(source);

        expect(source.isDataReadyForDomain({ x: [100, 200] })).toBe(false);

        source.ensureDataForDomain([100, 200]);
        await Promise.resolve();

        expect(source.isDataReadyForDomain({ x: [100, 200] })).toBe(true);
        expect([...collector.getData()].map((datum) => datum.name)).toEqual([
            "chr1",
            "chr2",
        ]);
    });
});
