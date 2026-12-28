import { annotateSpecError } from "../../../utils/specError.js";
import { toCoordinate } from "../../../utils/coordinate.js";
import derivedFields from "../derivedFields.js";
import {
    compactSparseBlock,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../block.js";
import {
    bindDictionaryMatch,
    bindField,
    fieldPath,
    getDenseFlatColumn,
    getDictionaryColumn,
} from "../fields.js";

/** @typedef {Uint32Array<ArrayBuffer> | Float64Array<ArrayBuffer>} Positions */

/**
 * Keep the contiguous scan free of selection checks. A selection can reorder
 * or repeat rows, but results still belong at their physical indices.
 * @param {import("../table.js").FlatColumn} input
 * @param {Positions} column
 * @param {number} origin
 * @param {number} offset
 * @param {Uint32Array | undefined} selection
 * @param {number} j Position field index for diagnostics.
 * @param {(column: Positions, coordinate: number, j: number, row: number) => Float64Array<ArrayBuffer>} widen
 */
function linearizeDense(input, column, origin, offset, selection, j, widen) {
    if (selection) {
        for (let i = 0; i < selection.length; i++) {
            const row = selection[i];
            const coordinate = origin + toCoordinate(input[row]) - offset;
            if (coordinate !== coordinate >>> 0)
                column = widen(column, coordinate, j, row);
            column[row] = coordinate;
        }
    } else {
        for (let row = 0, count = input.length; row < count; row++) {
            const coordinate = origin + toCoordinate(input[row]) - offset;
            if (coordinate !== coordinate >>> 0)
                column = widen(column, coordinate, j, row);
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
 * @param {Pick<import("../../../spec/transform.js").LinearizeGenomicCoordinateParams, "chrom" | "pos" | "as" | "offset">} spec
 * @param {string | LinearizationAssembly} [assembly] Fixed metadata or a parameter name.
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createLinearizeGenomicCoordinate(
    { chrom, pos, as, offset = 0 },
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
                const count = rowCount(block);
                const encoded =
                    chromPath.length === 1 &&
                    getDictionaryColumn(block, chromPath[0]);
                const singleOrigin =
                    count &&
                    encoded &&
                    !encoded.validity &&
                    encoded.dictionary.length === 1
                        ? getOffset(encoded.dictionary[0])
                        : undefined;
                const output = names.map(() => new Storage(block.length));

                /**
                 * Only values outside uint32 need a finiteness check. Even
                 * columns that already use Float64 must reject invalid positions.
                 * @param {Positions} column
                 * @param {number} coordinate
                 * @param {number} j
                 * @param {number} row
                 */
                function widen(column, coordinate, j, row) {
                    if (!Number.isFinite(coordinate)) {
                        const path = positions[j];
                        const contig = bindField(block, chromPath)(row);
                        const raw = bindField(block, path)(row);
                        throw annotateSpecError(
                            new Error(
                                `Expected a finite position in field "${path.join(".")}" on contig "${contig}", got "${raw}".`
                            ),
                            path.diagnostic
                        );
                    }
                    return column instanceof Uint32Array
                        ? new Float64Array(column)
                        : column;
                }

                // With a fixed origin, dense positions can be read one column at a time.
                const inputs =
                    singleOrigin !== undefined &&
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
                            singleOrigin,
                            adjustments[j],
                            block.selection,
                            j,
                            widen
                        );
                    }
                } else {
                    const readChromosome = bindField(block, chromPath);
                    const byCode = bindDictionaryMatch(
                        block,
                        chromPath,
                        chromosomeOffsets
                    );
                    const reads = positions.map((path) =>
                        bindField(block, path)
                    );
                    for (let i = 0; i < count; i++) {
                        const row = physicalIndex(block, i);
                        // Only report unknown chromosomes when a selected row uses them.
                        const origin =
                            singleOrigin ??
                            byCode?.(row) ??
                            getOffset(readChromosome(row));
                        for (let j = 0; j < reads.length; j++) {
                            const coordinate =
                                origin +
                                toCoordinate(reads[j](row)) -
                                adjustments[j];
                            let column = output[j];
                            if (coordinate !== coordinate >>> 0) {
                                column = widen(column, coordinate, j, row);
                                output[j] = column;
                            }
                            column[row] = coordinate;
                        }
                    }
                }
                return {
                    ...block,
                    columns: {
                        ...block.columns,
                        ...Object.fromEntries(
                            names.map((name, i) => [name, output[i]])
                        ),
                    },
                };
            });
        },
    };
}
