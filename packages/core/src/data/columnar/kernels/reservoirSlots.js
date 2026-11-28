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
