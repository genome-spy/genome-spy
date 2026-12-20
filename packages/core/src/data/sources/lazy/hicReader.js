import { HicFile } from "@gmod/hic";
import { RemoteFileWithRangeCache } from "@gmod/range-cache-filehandle";
import { packHicTile } from "./hicTiles.js";
import { createWindowReader } from "./windowReader.js";

/** @typedef {{tiles:import("./hicTiles.js").HicTileLocation[],binSize:number,normalization:string}} Request */
/** @typedef {{tiles:(import("./hicTiles.js").HicRasterTile|null)[]}} Result */

/**
 * @param {AbortSignal} [lifetime]
 * @returns {import("./windowReader.js").WindowReader<Pick<import("@gmod/hic").HicMetadata,"chromosomes"|"resolutions">,Request,Result>}
 */
export function createHicReader(lifetime) {
    return createWindowReader("hic", {
        async open({ url }) {
            const file = new HicFile({
                filehandle: new RemoteFileWithRangeCache(url),
                blockCacheMaxBytes: 32 * 1024 ** 2,
            });
            const timeout = AbortSignal.timeout(30000);
            const signal = lifetime
                ? AbortSignal.any([lifetime, timeout])
                : timeout;
            const { chromosomes, resolutions } = await file.getMetaData({
                signal,
            });
            signal.throwIfAborted();
            return { file, header: { chromosomes, resolutions } };
        },
        async read([reader], { tiles, binSize, normalization }, { signal }) {
            const result = [];
            // The filehandle coalesces overlapping reads across tile queries.
            for (let i = 0; i < tiles.length; i += 4) {
                signal.throwIfAborted();
                result.push(
                    ...(await Promise.all(
                        tiles
                            .slice(i, i + 4)
                            .map((tile) =>
                                readTile(
                                    reader,
                                    tile,
                                    binSize,
                                    normalization,
                                    signal
                                )
                            )
                    ))
                );
            }
            return { tiles: result };
        },
        async close(file) {
            file.clearCache();
        },
    });
}

/**
 * @param {HicFile} reader
 * @param {import("./hicTiles.js").HicTileLocation} tile
 * @param {number} binSize
 * @param {string} normalization
 * @param {AbortSignal} signal
 */
async function readTile(reader, tile, binSize, normalization, signal) {
    const { column, row } = tile;
    const matrix = await reader.getMatrix(column.index, row.index, {
        signal,
    });
    if (!matrix) return null;
    if (!matrix.getZoomData(binSize)) {
        const levels = matrix.getZoomLevels().map(({ zoom }) => zoom.binSize);
        const detail = levels.length
            ? `Available bin sizes are ${levels.join(", ")} bp.`
            : "This pair has no base-pair resolutions.";
        throw new Error(
            `No ${binSize} bp .hic matrix is stored for ${column.region.chr}/${row.region.chr}. ${detail}`
        );
    }

    const { records, appliedNormalization } = await reader.getContactRecords(
        normalization,
        column.region,
        row.region,
        binSize,
        { signal, bothOrientations: true }
    );
    if (appliedNormalization !== normalization) {
        throw new Error(
            `.hic normalization "${normalization}" is unavailable for ${column.region.chr}/${row.region.chr} at ${binSize} bp.`
        );
    }

    // The reader omits masked contacts. Keep those bins distinct from valid zeros.
    const weights =
        normalization === "NONE"
            ? undefined
            : await Promise.all(
                  [column, row].map(async ({ region, dimension }) => {
                      const vector = await reader.getNormalizationVector(
                          normalization,
                          region.chr,
                          binSize,
                          { signal }
                      );
                      const start = region.start / binSize;
                      return vector.getValues(start, start + dimension.count, {
                          signal,
                      });
                  })
              );
    return packHicTile(tile, binSize, records, weights);
}
