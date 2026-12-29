import {
    bedIntervals,
    figureTracksTheme,
    genes,
    signal,
    tracksTheme,
} from "@genome-spy/tracks";
import { gencode } from "./genes.js";

// Pooled K562 CTCF ChIP-seq from ENCODE experiment ENCSR000EGM.
const files = "https://encode-public.s3.amazonaws.com/";

/** @satisfies {import("@genome-spy/tracks").SignalOptions} */
export const ctcfSignal = {
    title: "CTCF",
    subtitle: "Fold change over control",
    url:
        files +
        "2020/09/25/694603d6-5903-45ed-b72b-8ac7d6657423/ENCFF682MFJ.bigWig",
};

/** @satisfies {import("@genome-spy/tracks").BedIntervalsOptions} */
export const ctcfPeaks = {
    title: "CTCF peaks",
    url:
        files +
        "2016/11/02/c4109611-1309-4080-b844-140c75aa833c/ENCFF651WYF.bigBed",
    summitOffset: "peak",
    // The significance columns store −log10 values or −1 when absent.
    tooltip: [
        {
            field: "signalValue",
            title: "Enrichment",
            type: "quantitative",
            format: ".2f",
        },
        {
            expr: "datum.pValue >= 0 ? format(datum.pValue, '.2f') : '—'",
            title: "−log₁₀ p",
        },
        {
            expr: "datum.qValue >= 0 ? format(datum.qValue, '.2f') : '—'",
            title: "−log₁₀ q",
        },
    ],
};

export const peakStyles = {
    "gene-feature": { color: "#75849c" },
    "track-summit": { color: "#163c51", thickness: 2 },
};

/** @satisfies {import("@genome-spy/core/spec/root.js").RootSpec} */
const example = {
    assembly: "hg38",
    config: [tracksTheme, figureTracksTheme, { style: peakStyles }],
    scales: {
        x: {
            type: "locus",
            domain: [
                { chrom: "chr11", pos: 5286000 },
                { chrom: "chr11", pos: 5294000 },
            ],
        },
    },
    resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
    vconcat: [signal(ctcfSignal), bedIntervals(ctcfPeaks), genes(gencode)],
};

export default example;
