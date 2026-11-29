import { describe, expect, test } from "vitest";
import Collector from "./collector.js";
import { SynchronousSequenceSource } from "./flowTestUtils.js";

describe("Test flow graphs", () => {
    test("Trivial graph: sequence to collector", () => {
        const source = new SynchronousSequenceSource(5);
        const collector = new Collector();
        source.addChild(collector);

        source.dispatch();

        expect(collector.getData()).toEqual(
            [0, 1, 2, 3, 4].map((d) => ({
                data: d,
            }))
        );
    });

    test("Trivial branching: sequence to two collectors", () => {
        const source = new SynchronousSequenceSource(5);
        const collector1 = new Collector();
        source.addChild(collector1);
        const collector2 = new Collector();
        source.addChild(collector2);

        source.dispatch();

        expect(collector1.getData()).toEqual(
            [0, 1, 2, 3, 4].map((d) => ({
                data: d,
            }))
        );

        expect(collector2.getData()).toEqual(
            [0, 1, 2, 3, 4].map((d) => ({
                data: d,
            }))
        );
    });
});
