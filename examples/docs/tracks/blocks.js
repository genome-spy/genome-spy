import { bedIntervals, tracksTheme } from "@genome-spy/tracks";

// Both tracks cover the same synthetic stretch of chr1. The thick
// range crosses a gap in the second track, leaving the gap empty.
/** @satisfies {import("@genome-spy/core/spec/root.js").RootSpec} */
const example = {
    assembly: "hg38",
    config: tracksTheme,
    scales: { x: { type: "locus", domain: [0, 99] } },
    resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
    vconcat: [
        bedIntervals({
            title: "BED8",
            url: "data/bed8.bb",
            thick: true,
            color: "#54769c",
        }),
        bedIntervals({
            title: "BED12+3",
            url: "data/bed12.bb",
            blocks: "chromStarts",
            thick: true,
            label: "name",
            color: "#258579",
        }),
    ],
};

export default example;
