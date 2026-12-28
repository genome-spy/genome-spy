import FlatQueue from "flatqueue";

/** Sweep start-sorted intervals within one chromosome and partition. */
export default class CoverageSweep {
    /** @type {FlatQueue<number>} */
    #ends = new FlatQueue();

    /** @type {number | undefined} */
    #position;

    #coverage = 0;

    /** @param {(start: number, end: number, coverage: number) => void} span */
    constructor(span) {
        this.span = span;
    }

    /** @param {number} start @param {number} end @param {number} weight */
    add(start, end, weight) {
        if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
            throw new Error(
                "coverage requires finite coordinates with start < end."
            );
        if (!Number.isFinite(weight))
            throw new Error("coverage requires finite weights.");
        if (this.#position !== undefined && start < this.#position)
            throw new Error("coverage requires start-sorted intervals.");
        this.#drainEnds(start);
        this.#advance(start);
        this.#coverage += weight;
        this.#ends.push(weight, end);
    }

    flush() {
        this.#drainEnds();
        this.#position = undefined;
    }

    /**
     * Keep tied ends queued until after the next start to preserve weight arithmetic.
     * @param {number} [start]
     */
    #drainEnds(start) {
        let end;
        while (
            (end = this.#ends.peekValue()) !== undefined &&
            (start === undefined || end < start)
        ) {
            this.#advance(end);
            const weight = this.#ends.pop();
            // An empty queue is zero coverage even after roundoff.
            this.#coverage = this.#ends.length ? this.#coverage - weight : 0;
        }
    }

    /** @param {number} end */
    #advance(end) {
        const start = this.#position;
        this.#position = end;
        if (start !== undefined && start !== end)
            this.span(start, end, this.#coverage);
    }
}
