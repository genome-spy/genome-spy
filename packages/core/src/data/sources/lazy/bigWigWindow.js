import { createWindowReader } from "./windowReader.js";
import { checkDescriptorField } from "./descriptorField.js";
import {
    allocateDictionaryCodes,
    allocateDictionaryColumn,
    dictionaryColumn,
} from "../../columnar/dictionaryColumn.js";
import { markDenseColumn } from "../../columnar/fields.js";

/** @typedef {import("../../../spec/channel.js").Scalar} Scalar */
/** @typedef {import("./intervalUrlSource.js").CoordinateColumn} CoordinateColumn */
/** @typedef {import("../../columnar/dictionaryColumn.js").DictionaryColumn} DictionaryColumn */
/** @typedef {import("@gmod/bbi").BigWigFeatureArraysMulti | import("@gmod/bbi").SummaryFeatureArraysMulti} BigWigArrays */

/** @typedef {{bbi:import("@gmod/bbi").BigWig, fields:Map<string,Scalar>}} BigWigFile */
/** @typedef {{reductionLevels:number[]}} BigWigHeader */
/** @typedef {{regions:{refName:string,start:number,end:number}[], scales:number[]}} WindowRequest */
/** @typedef {{block:import("./singleAxisLazySource.js").WindowBlock, summaryFileCount:number}} WindowResult */

/** @returns {import("./windowReader.js").WindowReader<BigWigHeader,WindowRequest,WindowResult>} */
export function createBigWigReader() {
    // All descriptors of a window can open concurrently.
    const load = () =>
        Promise.all([import("@gmod/bbi"), import("generic-filehandle2")]);
    /** @type {ReturnType<typeof load>} */
    let modules;
    return createWindowReader("bigwig", {
        async open({ url, fields }) {
            const [{ BigWig }, { RemoteFile }] = await (modules ??= load());
            const bbi = new BigWig({ filehandle: new RemoteFile(url) });
            const header = await bbi.getHeader();
            const reductionLevels = /** @type {{reductionLevel: number}[]} */ (
                header.zoomLevels
            )
                .map((z) => z.reductionLevel)
                .reverse();
            // The unreduced level has no advertised bin size.
            reductionLevels.push(1);
            return {
                file: { bbi, fields: new Map(Object.entries(fields ?? {})) },
                header: { reductionLevels },
            };
        },
        async read(
            files,
            { regions, scales },
            { signal, onProgress, beginProcessing }
        ) {
            const arrays = await Promise.all(
                files.map(({ bbi }, i) =>
                    bbi.getFeaturesAsArraysMulti(regions, {
                        scale: scales[i],
                        signal,
                        onProgress: files.length === 1 ? onProgress : undefined,
                    })
                )
            );
            await beginProcessing?.();
            signal.throwIfAborted();
            return {
                block: writeFeatureBlock(files, regions, arrays),
                summaryFileCount: arrays.reduce(
                    (n, file) => n + Number(file.isSummary),
                    0
                ),
            };
        },
    });
}

/** @param {Int32Array} values */
function unsignedView(values) {
    return new Uint32Array(values.buffer, values.byteOffset, values.length);
}

/**
 * BBI packs unsigned BigWig coordinates into signed arrays. A raw interval
 * crossing zero has a genuinely negative start, unlike a pair of high-bit
 * coordinates on a long chromosome.
 * @param {BigWigArrays} features
 */
function featureColumns({ starts, ends, scores, regionOffsets, isSummary }) {
    /** @type {CoordinateColumn} */
    let start = unsignedView(starts);
    if (!isSummary) {
        for (let i = 0; i < starts.length; i++) {
            if (starts[i] < 0 && ends[i] >= 0) {
                if (start instanceof Uint32Array)
                    start = new Float64Array(start);
                start[i] = starts[i];
            }
        }
    }
    return { start, end: unsignedView(ends), score: scores, regionOffsets };
}

/**
 * @param {BigWigFile[]} handles
 * @param {{refName: string}[]} regions
 * @param {BigWigArrays[]} arrays
 * @returns {import("../../columnar/block.js").Block}
 */
function writeFeatureBlock(handles, regions, arrays) {
    const length = arrays.reduce((sum, file) => sum + file.starts.length, 0);
    if (!length) return { length, columns: {} };

    const chrom = allocateDictionaryColumn(
        length,
        regions.map((region) => region.refName)
    );

    // One file is already in region order. Interleave multiple files by region.
    const files = arrays.map(featureColumns);
    const single = files.length === 1 ? files[0] : undefined;
    const StartArray = files.some((file) => file.start instanceof Float64Array)
        ? Float64Array
        : Uint32Array;
    const start = single?.start ?? new StartArray(length);
    const end = single?.end ?? new Uint32Array(length);
    const score = single?.score ?? new Float32Array(length);
    /** @type {Record<string, import("../../columnar/block.js").Column>} */
    const coreColumns = { chrom, start, end, score };
    /** @type {Map<string, {values: Scalar[] | DictionaryColumn, present: number}>} */
    const extraColumns = new Map();
    /** @type {import("../../columnar/dictionaryColumn.js").DictionaryCodes | undefined} */
    let fileCodes;

    // Complete string fields such as sample IDs can share the file index.
    // Keep ordinary arrays for other fields, including holes for absent values.
    /** @param {string} key @returns {Scalar[] | DictionaryColumn} */
    function allocateField(key) {
        const labels = [];
        for (const { fields } of handles) {
            const value = fields.get(key);
            if (typeof value !== "string") return new Array(length);
            labels.push(value);
        }
        fileCodes ??= allocateDictionaryCodes(length, handles.length);
        return dictionaryColumn(fileCodes, labels);
    }

    let offset = 0;
    for (const regionIndex of regions.keys()) {
        for (const [handleIndex, handle] of handles.entries()) {
            const file = files[handleIndex];
            const from = file.regionOffsets[regionIndex];
            const to = file.regionOffsets[regionIndex + 1];
            const count = to - from;
            if (!count) continue;

            const first = offset;
            if (!single) {
                start.set(file.start.subarray(from, to), first);
                end.set(file.end.subarray(from, to), first);
                score.set(file.score.subarray(from, to), first);
            }
            offset += count;
            if (regionIndex) chrom.codes.fill(regionIndex, first, offset);

            for (const [key, value] of handle.fields) {
                if (key in coreColumns) {
                    checkDescriptorField(
                        coreColumns,
                        key,
                        value,
                        first,
                        offset
                    );
                } else {
                    let column = extraColumns.get(key);
                    if (!column) {
                        column = { values: allocateField(key), present: 0 };
                        extraColumns.set(key, column);
                    }
                    if (Array.isArray(column.values)) {
                        column.values.fill(value, first, offset);
                    }
                    column.present += count;
                }
            }
            if (fileCodes && handleIndex)
                fileCodes.fill(handleIndex, first, offset);
        }
    }

    for (const column of Object.values(coreColumns)) markDenseColumn(column);
    for (const [name, { values, present }] of extraColumns) {
        coreColumns[name] = values;
        if (present === length) markDenseColumn(values);
    }
    return { length, columns: coreColumns };
}
