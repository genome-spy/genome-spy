/**
 * @param {import("../../../genome/genome.js").default} genome
 * @param {number[]} interval
 * @param {(chrom: string, start: number, end: number) => Promise<string | undefined>} read
 */
export default async function readSequenceWindow(genome, interval, read) {
    const intervals = genome.continuousToDiscreteChromosomeIntervals(interval);
    const features = await Promise.all(
        intervals.map(async ({ chrom, startPos, endPos }) => {
            const sequence = await read(chrom, startPos, endPos);
            if (sequence !== undefined) {
                return { chrom, start: startPos, sequence };
            }
        })
    );

    return {
        interval,
        data: [features.filter((feature) => feature !== undefined)],
    };
}
