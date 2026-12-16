import { isNumber } from "vega-util";

/** Unrolling appears to give a 20% performance boost on Chrome but compiling the
 * dynamically generated code takes time and is thus not great for small dynamic data.
 * Unrolling probably allows the JS engine to inline pusher calls.
 */
const UNROLL_LIMIT = 10000;

export default class ArrayBuilder {
    // TODO: Support strided layout. May yield better performance or not. No consensus in literature.

    #configured = false;

    /**
     *
     * @param {number} size Size if known, uses TypedArray
     */
    constructor(size) {
        this.size = size;

        /** @type {Record<string, {data: Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array, numComponents: number, divisor?: number, stride?: number}>} */
        this.arrays = {};

        /** @type {(function():void)[]} */
        this.pushers = [];

        this.vertexCount = 0;
    }

    /** @param {number} [verticesPerPush] Consecutive vertices sharing the current attribute values. */
    configure(verticesPerPush = 1) {
        if (this.#configured) {
            throw new Error("Already configured!");
        }
        this.#configurePushAll(verticesPerPush);
        this.#configured = true;
    }

    /**
     *
     * @param {string} attributeName
     * @param {number} numComponents
     * @param {typeof Uint16Array | typeof Int16Array | typeof Uint32Array | typeof Int32Array | typeof Float32Array} [targetArrayType]
     * @param {number[]} [arrayReference]
     * @return {function(number|number[])}
     */
    createUpdater(
        attributeName,
        numComponents,
        targetArrayType = Float32Array,
        arrayReference = undefined
    ) {
        if (!isNumber(this.size)) {
            throw new Error("The number of vertices must be defined!");
        }

        /** @type {function():void} */
        let pusher;
        let updater;
        let i = 0;

        const array = new targetArrayType(this.size * numComponents);

        this.arrays[attributeName] = {
            data: array,
            numComponents: numComponents,
        };

        if (numComponents == 1) {
            let pendingValue = 0;

            /** @param {number} value */
            const valueUpdater = (value) => {
                pendingValue = +value;
            };

            pusher = () => {
                array[i++] = pendingValue;
            };
            updater = valueUpdater;
        } else {
            let pendingArray = arrayReference ?? [0];

            /** @type {function(number[]):void} value */
            const arrayUpdater = arrayReference
                ? (value) => {
                      // Nop. Pending value is updated through the array reference.
                  }
                : (value) => {
                      pendingArray = value;
                  };

            switch (numComponents) {
                case 1:
                    break;
                case 2:
                    pusher = () => {
                        array[i++] = pendingArray[0];
                        array[i++] = pendingArray[1];
                    };
                    updater = arrayUpdater;
                    break;
                case 3:
                    pusher = () => {
                        array[i++] = pendingArray[0];
                        array[i++] = pendingArray[1];
                        array[i++] = pendingArray[2];
                    };
                    updater = arrayUpdater;
                    break;
                case 4:
                    pusher = () => {
                        array[i++] = pendingArray[0];
                        array[i++] = pendingArray[1];
                        array[i++] = pendingArray[2];
                        array[i++] = pendingArray[3];
                    };
                    updater = arrayUpdater;
                    break;
                default:
                    throw new Error("Invalid numComponents: " + numComponents);
            }
        }

        this.pushers.push(pusher);

        return updater;
    }

    pushAll() {
        throw new Error("Call configure() first!");
    }

    /** @param {number} verticesPerPush */
    #configurePushAll(verticesPerPush) {
        if (this.size > UNROLL_LIMIT) {
            const preps = this.pushers
                .map((_v, i) => `const p${i} = that.pushers[${i}];`)
                .join("\n");
            const writes = this.pushers
                .map((_v, i) => "  " + `p${i}();`.repeat(verticesPerPush))
                .join("\n");

            this.pushAll = new Function(
                "that",
                `${preps}
return function unrolledPushAll() {
${writes}
  that.vertexCount += ${verticesPerPush};
};`
            )(this);
        } else if (verticesPerPush === 1) {
            this.pushAll = () => {
                for (let i = 0; i < this.pushers.length; i++) {
                    this.pushers[i]();
                }
                this.vertexCount++;
            };
        } else {
            this.pushAll = () => {
                for (const push of this.pushers) {
                    for (let i = 0; i < verticesPerPush; i++) push();
                }
                this.vertexCount += verticesPerPush;
            };
        }
    }
}
