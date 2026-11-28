export const UNIQUE_ID_KEY = "__uniqueId";
export const BLOCK_SIZE = 10000;

// Block zero is reserved for "none". Both execution backends share the namespace.
let nextBlock = 1;

/**
 * Reserves disjoint blocks of picking IDs and reuses them in encounter order on
 * reset. An allocator belongs to one identifier operation.
 */
export default class IdentifierAllocator {
    /** @type {number[]} */
    #blocks = [];

    #usedBlocks = 0;
    #id = -1;

    reset() {
        this.#usedBlocks = 0;
        this.#id = -1;
    }

    next() {
        if (++this.#id % BLOCK_SIZE === 0) {
            const index = this.#usedBlocks++;
            if (index === this.#blocks.length) {
                this.#blocks.push(nextBlock++);
            }
            this.#id = this.#blocks[index] * BLOCK_SIZE;
        }
        return this.#id;
    }
}
