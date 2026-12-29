import { bedIntervals, tracksTheme } from "@genome-spy/tracks";
import { ccres } from "./bedIntervals.js";
import { gencode } from "./genes.js";
import { ctcfPeaks } from "./peaks.js";

// All three files use hg38. A shared locus scale keeps them aligned.
/** @satisfies {import("@genome-spy/core/spec/root.js").RootSpec} */
const example = {
    description: "Compare three BigBed files at the alpha-globin locus",
    assembly: "hg38",
    params: [
        {
            name: "labelMode",
            value: "symbol",
            bind: {
                input: "select",
                name: "GENCODE labels",
                options: ["symbol", "transcript", "both"],
                labels: ["Gene symbol", "Transcript ID", "Both"],
            },
        },
    ],
    scales: {
        x: {
            name: "genome",
            type: "locus",
            domain: [
                { chrom: "chr16", pos: 180000 },
                { chrom: "chr16", pos: 182000 },
            ],
        },
    },
    resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
    config: [
        tracksTheme,
        { style: { "track-summit": { color: "#123d4c", thickness: 2 } } },
    ],

    vconcat: [
        // BED9+6. Reuse the dense row and legend keyed by encodeLabel.
        bedIntervals(ccres),

        // BED6+4 (narrowPeak). Each summit is relative to its peak start.
        bedIntervals({
            url: ctcfPeaks.url,
            title: "K562 CTCF",
            summitOffset: "peak",
            tooltip: ctcfPeaks.tooltip,
            color: "#5cb5a5",
        }),

        // BED12+15. Connect the blocks of each transcript with a plain line.
        bedIntervals({
            url: gencode.url,
            title: "GENCODE v49",
            blocks: "chromStarts",
            connector: "line",
            thick: true,
            // The same expression determines the text and the space it occupies.
            label: {
                expr: `labelMode == 'symbol' ? datum.geneName
                     : labelMode == 'transcript' ? datum.name
                     : join(compact([datum.geneName, datum.name]), ' / ')`,
            },
            color: "#7459ad",
            tooltip: [
                { field: "geneName", title: "Gene" },
                { field: "name", title: "Transcript" },
            ],
        }),
    ],
};

export default example;
