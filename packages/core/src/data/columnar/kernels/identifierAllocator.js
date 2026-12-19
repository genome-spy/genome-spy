export const UNIQUE_ID_KEY = "__uniqueId";
export const BLOCK_SIZE = 10000;

// Block zero is reserved for "none".
let nextBlock = 1;

/**
 * Reserve whole blocks on the host. A worker cannot consult the host's
 * counter synchronously when it runs an authored identifier transform.
 * @param {number} count
 */
export function reserveIdentifierBlocks(count) {
    const start = nextBlock;
    const end = start + count;
    if (end * BLOCK_SIZE > 2 ** 31) throw Error("Picking ID space exhausted.");
    nextBlock = end;
    return { start, end };
}

/**
 * Reserves disjoint blocks of picking IDs and reuses them in encounter order on
 * reset. An allocator belongs to one identifier operation.
 */
export default class IdentifierAllocator {
    /** @type {number[]} */
    #blocks = [];

    #usedBlocks = 0;
    #id = -1;

    /** @param {ReturnType<typeof reserveIdentifierBlocks>} [range] */
    constructor(range) {
        this.reserve = range
            ? () => {
                  const block = range.start + this.#blocks.length;
                  if (block >= range.end)
                      throw Error(
                          "Worker identifier exceeds its reserved picking IDs."
                      );
                  return block;
              }
            : () => reserveIdentifierBlocks(1).start;
    }

    reset() {
        this.#usedBlocks = 0;
        this.#id = -1;
    }

    next() {
        if (++this.#id % BLOCK_SIZE === 0) {
            const index = this.#usedBlocks++;
            if (index === this.#blocks.length) {
                this.#blocks.push(this.reserve());
            }
            this.#id = this.#blocks[index] * BLOCK_SIZE;
        }
        return this.#id;
    }
}
