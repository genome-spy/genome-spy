/**
 * Selects replacements for a reservoir using Algorithm L. Consumers store the
 * value and any associated metadata in the slot returned for each observation.
 */
export default class ReservoirSlots {
    /** @type {number} */
    #size;

    #seen = 0;

    /** @type {number | undefined} */
    #next;

    /** @type {number} */
    #weight;

    /**
     * @param {number} size
     * @param {() => number} [random]
     */
    constructor(size, random = Math.random) {
        this.random = random;
        this.#size = size;
    }

    /** @returns {number} The slot to write, or -1 to skip the observation. */
    take() {
        if (this.#next === undefined) {
            const slot = this.#seen++;
            if (this.#seen === this.#size) {
                this.#initializeReplacements();
            }
            return slot;
        }

        if (++this.#seen !== this.#next) return -1;

        return this.#replace();
    }

    #initializeReplacements() {
        this.#weight = this.#randomWeight();
        this.#next = this.#seen;
        this.#advance();
    }

    #replace() {
        const slot = Math.floor(this.random() * this.#size);
        this.#weight *= this.#randomWeight();
        this.#advance();
        return slot;
    }

    #randomWeight() {
        return Math.exp(Math.log(this.random()) / this.#size);
    }

    #advance() {
        this.#next +=
            Math.floor(Math.log(this.random()) / Math.log(1 - this.#weight)) +
            1;
    }
}

/**
 * Samples values from an iterable in reservoir slot order.
 * @template T
 * @template R
 * @param {number} size
 * @param {Iterable<T>} iterable
 * @param {(item: T) => R} accessor
 * @returns {R[]}
 */
export function sampleIterable(size, iterable, accessor) {
    const slots = new ReservoirSlots(size || 500);
    const selected = [];
    for (const item of iterable) {
        const value = accessor(item);
        const slot = slots.take();
        if (slot >= 0) selected[slot] = value;
    }
    return selected;
}
