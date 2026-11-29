import { expect, test } from "vitest";
import { runRows } from "../tests/fixtures.js";
import { createLinearizeGenomicCoordinate } from "./linearizeGenomicCoordinate.js";

const linearize = createLinearizeGenomicCoordinate({
    chrom: "chrom",
    pos: "end",
    as: "linearEnd",
    offset: 1,
});
const assembly = {
    totalSize: 20,
    contigs: new Map([
        ["chr1", { continuousStart: 0, size: 10 }],
        ["chr2", { continuousStart: 10, size: 10 }],
    ]),
};

test.each([0, 1.5, 12, null, ""])(
    "reports invalid position %s at the contig boundary",
    (end) => {
        expect(() =>
            runRows(linearize, [{ chrom: "chr1", end }], { assembly })
        ).toThrow(/field "end" for contig "chr1"/);
    }
);
