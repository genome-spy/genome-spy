import {
    compactSparseBlock,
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
 * @param {import("../block.js").Column} input
 * @param {Uint32Array<ArrayBuffer> | Float64Array<ArrayBuffer>} column
 * @param {number} offset
 * @param {number} adjustment
 * @param {Uint32Array | undefined} selection
 */
function linearizeDense(input, column, offset, adjustment, selection) {
    if (selection) {
        for (let i = 0; i < selection.length; i++) {
            const row = selection[i];
            const coordinate = offset + +input[row] - adjustment;
            if (needsWidening(column, coordinate))
                column = new Float64Array(column);
            column[row] = coordinate;
        }
    } else {
        for (let row = 0, count = input.length; row < count; row++) {
            const coordinate = offset + +input[row] - adjustment;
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

/**
 * The host supplies the scoped assembly without sharing loader or view state.
 * @param {{chrom: string, pos: string | string[], as: string | string[], offset?: number | number[]}} spec
 * @param {string | LinearizationAssembly} [assembly] Fixed metadata or a parameter name.
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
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
        collectorProjection: {
            inputFields(demand) {
                if (demand === "*") return "*";
                const fields = demand.difference(new Set(names));
                for (const path of [chromPath, ...positions])
                    fields.add(path[0]);
                return fields;
            },
        },
        fieldOrigin: (field) => (names.includes(field) ? "output" : "input"),
        parameters: typeof assembly === "string" ? [assembly] : [],
        run(table, values) {
            const { totalSize, chromosomeOffsets } =
                typeof assembly === "string"
                    ? /** @type {LinearizationAssembly} */ (values[assembly])
                    : assembly;
            const Storage =
                totalSize <= 0xffffffff ? Uint32Array : Float64Array;

            /** @param {string | number} chromosome */
            function getOffset(chromosome) {
                const offset = chromosomeOffsets.get(chromosome);
                if (offset === undefined)
                    throw new Error(
                        `Unknown chromosome/contig "${chromosome}".`
                    );
                return offset;
            }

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
                                offset + +reads[j](row) - adjustments[j];
                            let column = output[j];
                            if (needsWidening(column, coordinate))
                                column = output[j] = new Float64Array(column);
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
