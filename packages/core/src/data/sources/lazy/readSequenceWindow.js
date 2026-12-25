/**
 * @param {import("../../../genome/genome.js").default} genome
 * @param {number[]} interval
 * @param {(chrom: string, start: number, end: number) => Promise<string | undefined>} read
 */
export default async function readSequenceWindow(genome, interval, read) {
    const intervals = genome.continuousToDiscreteChromosomeIntervals(interval);
    const rows = await Promise.all(
        intervals.map(async ({ chrom, startPos: start, endPos: end }) => {
            const sequence = await read(chrom, start, end);
            if (sequence !== undefined) return { chrom, start, sequence };
        })
    );

    return {
        interval,
        data: [rows.filter((row) => row !== undefined)],
    };
}
