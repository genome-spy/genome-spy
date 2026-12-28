import { toCoordinate } from "../../../utils/coordinate.js";
import derivedFields from "../derivedFields.js";
import {
    compactSparseBlock,
    finishFilter,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../block.js";
import {
    bindField,
    fieldPath,
    getDenseFlatColumn,
    getDictionaryColumn,
} from "../fields.js";

/**
 * Preserve fractional and out-of-range positions without widening other columns.
 * @param {Uint32Array | Float64Array} column
 * @param {number} coordinate
 */
function needsWidening(column, coordinate) {
    return coordinate !== coordinate >>> 0 && column instanceof Uint32Array;
}

/**
 * Keep the contiguous scan free of selection checks. A selection can reorder
 * or repeat rows, but results still belong at their physical indices.
 * @param {import("../table.js").FlatColumn} input
 * @param {Uint32Array<ArrayBuffer> | Float64Array<ArrayBuffer>} column
 * @param {number} offset
 * @param {number} adjustment
 * @param {Uint32Array | undefined} selection
 */
function linearizeDense(input, column, offset, adjustment, selection) {
    if (selection) {
        for (let i = 0; i < selection.length; i++) {
            const row = selection[i];
            const coordinate = offset + toCoordinate(input[row]) - adjustment;
            if (needsWidening(column, coordinate))
                column = new Float64Array(column);
            column[row] = coordinate;
        }
    } else {
        for (let row = 0, count = input.length; row < count; row++) {
            const coordinate = offset + toCoordinate(input[row]) - adjustment;
            if (needsWidening(column, coordinate))
                column = new Float64Array(column);
            column[row] = coordinate;
        }
    }
    return column;
}

/**
 * @typedef {{
 *     totalSize: number,
 *     chromosomeOffsets: ReadonlyMap<string | number, number>
 * }} LinearizationAssembly
 */

/** @param {LinearizationAssembly["chromosomeOffsets"]} offsets */
export function bindChromosomeOffsets(offsets) {
    /** @param {string | number} chromosome */
    return function getOffset(chromosome) {
        const offset = offsets.get(chromosome);
        if (offset === undefined)
            throw new Error(`Unknown chromosome/contig "${chromosome}".`);
        return offset;
    };
}

/**
 * The host supplies the scoped assembly without sharing loader or view state.
 * @param {Pick<import("../../../spec/transform.js").LinearizeGenomicCoordinateParams, "chrom" | "pos" | "as" | "offset"> & {forMark?: boolean}} spec
 * @param {string | LinearizationAssembly} [assembly] Fixed metadata or a parameter name.
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createLinearizeGenomicCoordinate(
    { chrom, pos, as, offset = 0, forMark = false },
    assembly = "assembly",
    locate = fieldPath
) {
    const names = [as].flat();
    const positions = [pos].flat().map((name, i) => locate(name, "pos", i));
    const offsets = [offset].flat();
    const chromPath = locate(chrom, "chrom");
    if (
        positions.length !== names.length ||
        (offsets.length !== 1 && offsets.length !== names.length)
    ) {
        throw new Error("Invalid coordinate input, output, or offset arity.");
    }
    const adjustments = positions.map(
        (_, i) => offsets[offsets.length === 1 ? 0 : i]
    );
    return {
        name: "linearizeGenomicCoordinate",
        ...derivedFields(
            names,
            [chromPath, ...positions].map((path) => path[0])
        ),
        parameters: typeof assembly === "string" ? [assembly] : [],
        run(table, values) {
            const { totalSize, chromosomeOffsets } =
                typeof assembly === "string"
                    ? /** @type {LinearizationAssembly} */ (values[assembly])
                    : assembly;
            const getOffset = bindChromosomeOffsets(chromosomeOffsets);
            const Storage =
                totalSize <= 0xffffffff ? Uint32Array : Float64Array;

            return mapBlocks(table, (input) => {
                const block = compactSparseBlock(input, names.length);
                const encoded =
                    chromPath.length === 1 &&
                    getDictionaryColumn(block, chromPath[0]);
                // Empty selections must not validate an unused chromosome.
                const singleOffset =
                    encoded &&
                    !encoded.validity &&
                    encoded.dictionary.length === 1 &&
                    rowCount(block)
                        ? getOffset(encoded.dictionary[0])
                        : undefined;
                const output = names.map(() => new Storage(block.length));

                // With a fixed origin, dense positions can be read one column at a time.
                const inputs =
                    singleOffset !== undefined &&
                    positions.map((path) =>
                        path.length === 1
                            ? getDenseFlatColumn(block, path[0])
                            : undefined
                    );
                if (inputs && inputs.every(Boolean)) {
                    for (let j = 0; j < inputs.length; j++) {
                        output[j] = linearizeDense(
                            inputs[j],
                            output[j],
                            singleOffset,
                            adjustments[j],
                            block.selection
                        );
                    }
                } else {
                    const readChromosome = bindField(block, chromPath);
                    const reads = positions.map((path) =>
                        bindField(block, path)
                    );
                    for (let i = 0, count = rowCount(block); i < count; i++) {
                        const row = physicalIndex(block, i);
                        const offset =
                            singleOffset ?? getOffset(readChromosome(row));
                        for (let j = 0; j < reads.length; j++) {
                            const coordinate =
                                offset +
                                toCoordinate(reads[j](row)) -
                                adjustments[j];
                            let column = output[j];
                            if (needsWidening(column, coordinate))
                                column = output[j] = new Float64Array(column);
                            column[row] = coordinate;
                        }
                    }
                }
                const result = {
                    ...block,
                    columns: {
                        ...block.columns,
                        ...Object.fromEntries(
                            names.map((name, i) => [name, output[i]])
                        ),
                    },
                };

                // Integer vertex buffers turn NaN into zero. Only the generated
                // mark input drops missing positions. Authored transforms keep rows.
                if (
                    forMark &&
                    output.some(
                        (c) => c instanceof Float64Array && c.includes(NaN)
                    )
                ) {
                    const count = rowCount(block);
                    const rows = new Uint32Array(count);
                    let size = 0;
                    for (let i = 0; i < count; i++) {
                        const row = physicalIndex(block, i);
                        if (
                            output.every((column) =>
                                Number.isFinite(column[row])
                            )
                        )
                            rows[size++] = row;
                    }
                    return finishFilter(result, rows, size);
                }
                return result;
            });
        },
    };
}
