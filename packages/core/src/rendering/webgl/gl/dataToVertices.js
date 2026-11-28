import { InternMap } from "internmap";
import { format } from "d3-format";
import { isString } from "vega-util";
import ArrayBuilder from "./arrayBuilder.js";
import { SDF_PADDING } from "../fonts/bmFontMetrics.js";
import {
    getEncoderDataAccessor,
    isValueDef,
} from "../../../encoder/encoder.js";
import {
    HIGH_PRECISION_SPLIT_BASE,
    dedupeEncodingFields,
    getAttributeAndArrayTypes,
    makeAttributeName,
    splitLargeHighPrecision,
} from "./glslScaleGenerator.js";
import { isContinuous } from "vega-scale";
import { createVertexRangeIndexer } from "./vertexRangeIndex.js";
import { packCssColor } from "../../color.js";
import { getFacetRowArray } from "../../facetRows.js";
import { rowCount } from "../../../data/columnar/block.js";
import {
    bindColumnarAccessor,
    bindRecord,
} from "../../../data/columnar/accessors.js";
import {
    bindGeometryText,
    getGeometrySnapshot,
} from "./columnarGeometryInput.js";

/** @typedef {import("../../../data/columnar/accessors.js").ReadValue} ReadValue */
/** @typedef {import("../../../data/columnar/block.js").Block} Block */
/** @typedef {{read: ReadValue, record: import("../../../data/columnar/accessors.js").ReadRecord}} BlockText */
/** @typedef {(value: any) => number | number[]} ConvertValue */

/**
 * @typedef {object} RangeEntry Represents a location of a vertex subset
 * @prop {number} offset in vertices
 * @prop {number} count in vertices
 * @prop {import("../../../utils/binnedIndex.js").Lookup} xIndex
 */
export class GeometryBuilder {
    /** @type {{accessor: import("../../../types/encoder.js").Accessor, convert?: ConvertValue, update: (value: any) => void}[]} */
    #columnAttributes = [];

    /**
     * @typedef {import("./arrayBuilder.js").ConverterMetadata} Converter
     * @typedef {import("../../../types/encoder.js").Encoder} Encoder
     */

    /**
     * @param {object} object
     * @param {Record<import("../../../spec/channel.js").Channel, Encoder>} object.encoders
     * @param {string[]} [object.attributes]
     * @param {number} [object.numVertices] If the number of data items is known, a
     *      preallocated TypedArray is used
     */
    constructor({ encoders, numVertices = undefined, attributes = [] }) {
        this.encoders = encoders;

        // Encoders for variable channels

        this.variableEncoders =
            /** @type {Record<import("../../../spec/channel.js").Channel, Encoder>} */ (
                Object.fromEntries(
                    Object.entries(encoders).filter(
                        ([channel, e]) =>
                            attributes.includes(channel) && e && !e.constant
                    )
                )
            );

        const dedupedEncodingFields = [
            ...dedupeEncodingFields(encoders).entries(),
        ]
            .filter(([key, channels]) => key[1] && channels.length > 1)
            .map(([_key, channels]) => channels);

        this.allocatedVertices = numVertices;

        this.variableBuilder = new ArrayBuilder(numVertices);
        /** @type {Partial<Record<import("../../../spec/channel.js").Channel, string>>} */
        this.attributeNames = {};

        // Create converters and updaters for all variable channels.
        for (const [channel, ce] of Object.entries(this.variableEncoders)) {
            const accessor = getEncoderDataAccessor(ce);
            if (!accessor) {
                continue;
            }

            // Only add the first of the shared channels as all the rest are same
            // For example, if both x and x2 are using the same field, only x is
            // added to the array builder with the name "x_x2".
            const sharedChannels = dedupedEncodingFields.find((channels) =>
                channels.find((c) => c == channel)
            );

            const numberAccessor = accessor.asNumberAccessor();
            const scale = ce.scale;

            const {
                largeHp,
                arrayConstructor,
                discrete,
                numComponents,
                packedColor,
            } = getAttributeAndArrayTypes(scale, channel);
            const largeHpArray = [0, 0];

            // Core owns categorical identity, including values encoded before
            // an asynchronous explicit domain becomes available.
            const indexer = discrete
                ? /** @type {ReturnType<import("../../../utils/indexer.js").default>} */ (
                      /** @type {any} */ (scale.props).domainIndexer
                  )
                : undefined;

            /** @type {ConvertValue | undefined} */
            const convert = indexer
                ? indexer
                : largeHp
                  ? (value) => splitLargeHighPrecision(value, largeHpArray)
                  : packedColor
                    ? packCssColor
                    : undefined;

            const attributeName = makeAttributeName(sharedChannels ?? channel);
            for (const sharedChannel of sharedChannels ?? [channel]) {
                this.attributeNames[sharedChannel] = attributeName;
            }

            if (sharedChannels && channel != sharedChannels[0]) {
                continue;
            }

            const update = this.variableBuilder.addConverter(attributeName, {
                f: convert
                    ? (datum) => convert(accessor(datum))
                    : numberAccessor,
                numComponents,
                arrayReference: largeHp ? largeHpArray : undefined,
                targetArrayType: arrayConstructor,
            });
            this.#columnAttributes.push({ accessor, convert, update });
        }

        const xEncoder = this.variableEncoders.x;
        const x2Encoder = this.variableEncoders.x2;
        const xChannelDef =
            /** @type {import("../../../spec/channel.js").Encoding["x"] | undefined} */ (
                this.encoders.x?.channelDef
            );
        const xScale = xEncoder?.scale;
        if (
            xChannelDef?.buildIndex &&
            xEncoder &&
            xScale &&
            isContinuous(xScale.type)
        ) {
            const xAttributeName = this.attributeNames.x;
            if (!xAttributeName) {
                throw new Error("Missing x attribute for x indexing.");
            }

            const x2AttributeName =
                x2Encoder?.scale && isContinuous(x2Encoder.scale.type)
                    ? (this.attributeNames.x2 ?? xAttributeName)
                    : xAttributeName;

            this.xIndexConfig = {
                domain: /** @type {[number, number]} */ ([
                    xScale.domain()[0],
                    xScale.domain()[1],
                ]),
                xAttributeName,
                x2AttributeName,
            };
        } else {
            this.xIndexConfig = undefined;
        }

        this.lastOffset = 0;

        /** @type {Map<any, RangeEntry>} keep track of facet locations within the vertex array */
        this.rangeMap = new InternMap([], JSON.stringify);
    }

    /**
     * Must be called at the end of `addBatch`
     *
     * @param {any} key
     */
    registerBatch(key) {
        const offset = this.lastOffset;
        const index = this.variableBuilder.vertexCount;
        const size = index - offset;
        if (size) {
            this.rangeMap.set(key, {
                offset,
                count: size,
                xIndex: this.createXIndex(offset, index),
            });
        }
        this.lastOffset = index;
    }

    /**
     * @param {Iterable<[any, import("../../../data/dataReadout.js").FacetRows]>} batches
     */
    addBatches(batches) {
        for (const [key, data] of batches) {
            this.addBatch(key, getFacetRowArray(data));
        }
    }

    /**
     * @param {any} key The facet id, for example
     * @param {object[]} data
     */
    addBatch(key, data, lo = 0, hi = data.length) {
        const text = this.encoders.text;
        this.writeRange(
            lo,
            hi,
            (i) => this.variableBuilder.updateFromDatum(data[i]),
            text && ((i) => text(data[i]))
        );
        this.registerBatch(key);
    }

    /**
     * Consume one settled publication. The builder still owns facet vertex ranges.
     * @param {import("../../../data/dataReadout.js").DataReadout} readout
     * @param {ReadonlyMap<Block, BlockText>} [textByBlock]
     */
    addReadout(readout, textByBlock) {
        const snapshot = getGeometrySnapshot(readout);
        if (!snapshot) {
            this.addBatches(readout.getFacetBatches());
            return;
        }

        for (const { key, blocks } of snapshot.facets) {
            for (const block of blocks) {
                const length = rowCount(block);
                if (!length) continue;
                const text = textByBlock?.get(block);
                const record = text?.record ?? bindRecord(block);
                const readText =
                    text?.read ??
                    (this.encoders.text &&
                        bindGeometryText(block, this.encoders.text, record));
                const updaters = this.#columnAttributes.map(
                    ({ accessor, convert, update }) => {
                        const read = bindColumnarAccessor(
                            block,
                            accessor,
                            record
                        );
                        return convert
                            ? (/** @type {number} */ i) =>
                                  update(convert(read(i)))
                            : (/** @type {number} */ i) => update(read(i));
                    }
                );
                const selection = block.selection;
                this.writeRange(
                    0,
                    length,
                    (i) => {
                        const row = selection ? selection[i] : i;
                        for (let j = 0; j < updaters.length; j++)
                            updaters[j](row);
                    },
                    readText &&
                        (selection ? (i) => readText(selection[i]) : readText)
                );
            }
            this.registerBatch(key ?? undefined);
        }
    }

    /** @param {number} lo @param {number} hi @param {(index: number) => void} update @param {ReadValue} [_readText] */
    writeRange(lo, hi, update, _readText) {
        for (let i = lo; i < hi; i++) {
            update(i);
            this.variableBuilder.pushAll();
        }
    }

    /**
     * Builds the x-domain lookup for the current batch if x indexing is enabled.
     *
     * @param {number} startVertexIndex
     * @param {number} endVertexIndex
     * @returns {import("../../../utils/binnedIndex.js").Lookup | undefined}
     */
    createXIndex(startVertexIndex, endVertexIndex) {
        const config = this.xIndexConfig;
        if (!config) {
            return undefined;
        }

        /**
         * @param {string} attributeName
         */
        const createReader = (attributeName) => {
            const attribute = this.variableBuilder.arrays[attributeName];
            const { data, numComponents } = attribute;

            if (numComponents == 2) {
                /** @type {(vertexIndex: number) => number} */
                return (vertexIndex) => {
                    const base = vertexIndex * numComponents;
                    return (
                        data[base] * HIGH_PRECISION_SPLIT_BASE + data[base + 1]
                    );
                };
            }

            /** @type {(vertexIndex: number) => number} */
            return (vertexIndex) => data[vertexIndex * numComponents];
        };

        const xReader = createReader(config.xAttributeName);
        const x2Reader =
            config.x2AttributeName == config.xAttributeName
                ? xReader
                : createReader(config.x2AttributeName);

        return createVertexRangeIndexer(
            50,
            config.domain,
            xReader,
            x2Reader,
            startVertexIndex,
            endVertexIndex
        );
    }

    toArrays() {
        return {
            /** @type {Record<string, {data: Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array, numComponents: number, divisor?: number}>} */
            arrays: this.variableBuilder.arrays,
            /** Number of vertices used */
            vertexCount: this.variableBuilder.vertexCount,
            /** Number of vertices allocated in buffers */
            allocatedVertices: this.allocatedVertices,
            rangeMap: this.rangeMap,
        };
    }
}

export class RectVertexBuilder extends GeometryBuilder {
    /**
     *
     * @param {Object} object
     * @param {Record<string, Encoder>} object.encoders
     * @param {string[]} object.attributes
     * @param {number} [object.numItems] Number of data items
     */
    constructor({ encoders, attributes, numItems }) {
        super({
            encoders,
            attributes,
            numVertices: numItems * 6,
        });
        this.variableBuilder.configure();

        const pushAll = this.variableBuilder.pushAll;

        this.pushAllSixTimes =
            // TODO: Don't do this stupid comparison. Instead, reuse the previous GeometryBuilder.
            numItems > 500
                ? // Make a new function instance where the JS engine can inline
                  // all pushAll calls to avoid the function call overhead.
                  new Function(
                      "pushAll",
                      `return function unrolledPushAllSixTimes() {
  pushAll(); pushAll(); pushAll(); pushAll(); pushAll(); pushAll();
};`
                  )(pushAll)
                : function pushAllSixTimes() {
                      pushAll();
                      pushAll();
                      pushAll();
                      pushAll();
                      pushAll();
                      pushAll();
                  };
    }

    /** @type {GeometryBuilder["writeRange"]} */
    writeRange(lo, hi, update) {
        for (let i = lo; i < hi; i++) {
            // Start a new segment.
            update(i);

            // Six vertices per rect. The vertex shader is using gl_VertexID to
            // determine the vertex position within the rect.
            this.pushAllSixTimes();
        }
    }
}

export class RuleVertexBuilder extends GeometryBuilder {
    /**
     *
     * @param {Object} object
     * @param {Record<string, Encoder>} object.encoders
     * @param {string[]} object.attributes
     * @param {number} [object.tessellationThreshold]
     *     If the rule is wider than the threshold, tessellate it into pieces
     * @param {number[]} [object.visibleRange]
     * @param {number} [object.numItems] Number of data items
     */
    constructor({
        encoders,
        attributes,
        tessellationThreshold = Infinity,
        visibleRange = [-Infinity, Infinity],
        numItems,
    }) {
        super({
            encoders,
            attributes,
            numVertices:
                tessellationThreshold == Infinity ? numItems * 6 : undefined,
        });

        this.visibleRange = visibleRange;

        this.tessellationThreshold = tessellationThreshold || Infinity;

        this.updateSide = this.variableBuilder.createUpdater("side", 1);
        this.updatePos = this.variableBuilder.createUpdater("pos", 1);

        this.variableBuilder.configure();
    }

    /** @type {GeometryBuilder["writeRange"]} */
    writeRange(lo, hi, update) {
        //const [lower, upper] = this.visibleRange; // TODO

        for (let i = lo; i < hi; i++) {
            // Start a new rule. Duplicate the first vertex to produce degenerate triangles
            update(i);
            this.updateSide(-0.5);
            this.updatePos(0);
            this.variableBuilder.pushAll();

            // Tesselate segments
            const tileCount = 1;
            //    width < Infinity
            //        ? Math.ceil(width / this.tessellationThreshold)
            //        : 1;
            for (let i = 0; i <= tileCount; i++) {
                this.updatePos(i / tileCount);
                this.updateSide(-0.5);
                this.variableBuilder.pushAll();
                this.updateSide(0.5);
                this.variableBuilder.pushAll();
            }

            // Duplicate the last vertex to produce a degenerate triangle between the rules
            this.variableBuilder.pushAll();
        }
    }
}

export class PointVertexBuilder extends GeometryBuilder {
    /**
     *
     * @param {object} object
     * @param {Record<string, Encoder>} object.encoders
     * @param {string[]} object.attributes
     * @param {number} [object.numItems] Number of points if known, uses TypedArray
     */
    constructor({ encoders, attributes, numItems = undefined }) {
        super({
            encoders,
            attributes,
            numVertices: numItems,
        });
        this.variableBuilder.configure();
    }
}

export class LinkVertexBuilder extends GeometryBuilder {
    /**
     * @param {object} object
     * @param {Record<string, Encoder>} object.encoders
     * @param {string[]} object.attributes
     * @param {number} [object.numItems ] Number of points if known, uses TypedArray
     */
    constructor({ encoders, attributes, numItems = undefined }) {
        super({
            encoders,
            attributes,
            numVertices: numItems,
        });
        this.variableBuilder.configure();
    }

    toArrays() {
        const arrays = this.variableBuilder.arrays;

        // Prepare for instanced rendering
        for (let a of Object.values(arrays)) {
            a.divisor = 1;
        }

        return super.toArrays();
    }
}

export class TextVertexBuilder extends GeometryBuilder {
    /**
     *
     * @param {object} object
     * @param {Record<string, Encoder>} object.encoders
     * @param {string[]} object.attributes
     * @param {import("../fonts/bmFontMetrics.js").BMFontMetrics} object.fontMetrics
     * @param {Record<string, any>} object.properties
     * @param {number} [object.numCharacters] number of characters
     * @param {boolean} [object.logoLetters]
     */
    constructor({
        encoders,
        attributes,
        fontMetrics,
        properties,
        numCharacters = undefined,
    }) {
        super({
            encoders,
            attributes,
            numVertices: numCharacters * 6, // six vertices per quad (character)
        });

        this.metadata = fontMetrics;
        this.metrics = fontMetrics;

        this.properties = properties;

        const e = encoders;

        const channelDef =
            /** @type {import("../../../spec/channel.js").TextDef} */ (
                e.text.channelDef
            );
        /** @type {(value: any) => string} */
        this.numberFormat =
            !isValueDef(channelDef) &&
            "format" in channelDef &&
            channelDef.format
                ? format(channelDef.format)
                : (d) => d;

        this.updateVertexCoord = this.variableBuilder.createUpdater(
            "vertexCoord",
            2
        );
        this.updateTextureCoord = this.variableBuilder.createUpdater(
            "textureCoord",
            2
        );

        this.updateWidth = this.variableBuilder.createUpdater("width", 1);

        this.variableBuilder.configure();
    }

    /** @type {GeometryBuilder["writeRange"]} */
    writeRange(lo, hi, update, readText) {
        const align = this.properties.align || "left";
        const logoLetters = this.properties.logoLetters ?? false;

        const base = this.metadata.common.base;
        const scale = this.metadata.common.scaleH; // Assume square textures

        let baseline = -SDF_PADDING;
        switch (this.properties.baseline) {
            case "top":
                baseline += this.metrics.capHeight;
                break;
            case "middle":
                baseline += this.metrics.capHeight / 2;
                break;
            case "bottom":
                baseline -= this.metrics.descent;
                break;
            default:
            // alphabetic
        }

        const vertexCoord = [0, 0];
        this.updateVertexCoord(vertexCoord);
        const textureCoord = [0, 0];
        this.updateTextureCoord(textureCoord);

        for (let i = lo; i < hi; i++) {
            const value = this.numberFormat(readText(i));
            const str = isString(value)
                ? value
                : value === null
                  ? ""
                  : "" + value;
            if (str.length == 0) continue;

            update(i);

            const textWidth = logoLetters
                ? str.length
                : this.metrics.measureWidth(str);

            this.updateWidth(textWidth); // TODO: Check if one letter space should be reduced

            let x =
                align == "right"
                    ? -textWidth
                    : align == "center"
                      ? -textWidth / 2
                      : 0;

            if (!logoLetters) {
                const firstChar = this.metrics.getCharByCode(str.charCodeAt(0));
                x -= (firstChar.width - firstChar.xadvance) / base / 2; // TODO: Fix, this is a bit off..
            }

            let bottom;
            let height;
            let normalWidth;

            for (let i = 0; i < str.length; i++) {
                const c = this.metrics.getCharByCode(str.charCodeAt(i));

                const advance = logoLetters ? 1 : c.xadvance / base;

                if (c.id == 32) {
                    x += advance;
                    continue;
                }

                if (!logoLetters) {
                    height = c.height / base;
                    bottom = -(c.height + c.yoffset + baseline) / base;
                    normalWidth = c.width / base;
                } else {
                    normalWidth = (c.width + SDF_PADDING * 2) / c.width;
                    x = -normalWidth / 2;
                    height = (c.height + SDF_PADDING * 2) / c.height;
                    bottom = -0.5 - SDF_PADDING / c.height;
                }

                const tx = c.x;
                const ty = c.y;

                vertexCoord[0] = x;
                vertexCoord[1] = bottom + height;
                textureCoord[0] = tx / scale;
                textureCoord[1] = ty / scale;
                this.variableBuilder.pushAll();

                vertexCoord[0] = x + normalWidth;
                vertexCoord[1] = bottom + height;
                textureCoord[0] = (tx + c.width) / scale;
                textureCoord[1] = ty / scale;
                this.variableBuilder.pushAll();

                vertexCoord[0] = x;
                vertexCoord[1] = bottom;
                textureCoord[0] = tx / scale;
                textureCoord[1] = (ty + c.height) / scale;
                this.variableBuilder.pushAll();

                vertexCoord[0] = x + normalWidth;
                vertexCoord[1] = bottom + height;
                textureCoord[0] = (tx + c.width) / scale;
                textureCoord[1] = ty / scale;
                this.variableBuilder.pushAll();

                vertexCoord[0] = x;
                vertexCoord[1] = bottom;
                textureCoord[0] = tx / scale;
                textureCoord[1] = (ty + c.height) / scale;
                this.variableBuilder.pushAll();

                vertexCoord[0] = x + normalWidth;
                vertexCoord[1] = bottom;
                textureCoord[0] = (tx + c.width) / scale;
                textureCoord[1] = (ty + c.height) / scale;
                this.variableBuilder.pushAll();

                x += advance;
            }
        }
    }
}
