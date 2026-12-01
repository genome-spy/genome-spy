import { describe, expect, test } from "vitest";

import { normalizeIntervalForSelection } from "./selectionDomainUtils.js";

describe("selectionDomainUtils", () => {
    test("index brush edges snap at band centers in either drag direction", () => {
        /** @param {[number, number]} interval */
        const snap = (interval) =>
            normalizeIntervalForSelection(interval, [0, 20], {
                roundToIntegers: true,
            });

        expect(snap([6.2, 6.4])).toEqual([6, 6]);
        expect(snap([6.2, 6.6])).toEqual([6, 7]);
        expect(snap([6.8, 6.4])).toEqual([6, 7]);
        expect(snap([6.8, 7.4])).toEqual([7, 7]);
        expect(snap([6.8, 7.6])).toEqual([7, 8]);
    });
});
