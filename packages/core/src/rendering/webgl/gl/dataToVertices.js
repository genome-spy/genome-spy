import {
    textLines,
    extraHeight,
    firstLineOffset,
    LINE_ADVANCE,
} from "../../../fonts/textMetrics.js";
import { InternMap } from "internmap";
import facetKey from "../../../data/columnar/facetKey.js";
import { format } from "d3-format";
import { isString } from "vega-util";
import { SDF_PADDING } from "../fonts/bmFontMetrics.js";
import { getEncoderDataAccessor } from "../../../encoder/encoder.js";
import { getDiscreteRangeMapper } from "../../../encoder/channels.js";
import { isValueDef } from "../../../encoder/channelDef.js";
import {
    HIGH_PRECISION_SPLIT_BASE,
    createAttributeNameResolver,
    getAttributeAndArrayTypes,
    splitLargeHighPrecision,
} from "./glslScaleGenerator.js";
import { isContinuous } from "vega-scale";
import { createVertexRangeIndexer } from "./vertexRangeIndex.js";
import { packCssColor } from "../../color.js";
import { bindDictionaryIds } from "../../dictionaryIds.js";
import {
    fieldPath,
    getDenseFlatColumn,
} from "../../../data/columnar/fields.js";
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
/** @typedef {import("../../../data/columnar/table.js").Block} Block */
/** @typedef {{read: ReadValue, record: import("../../../data/columnar/accessors.js").ReadRecord}} BlockText */
/** @typedef {(value: any) => number | number[]} ConvertValue */
/** @typedef {{data: Float32Array | Uint32Array, numComponents: number, divisor?: number, stride?: number}} Attribute */
/** @typedef {(row: number, start: number, end: number) => void} WriteAttribute */

/** @typedef {import("../../../types/encoder.js").Accessor} Accessor */
/** @typedef {(data: Attribute["data"], offset: number, stride: 1 | 6, column: import("../../../data/columnar/table.js").Column, selection: Uint32Array | undefined, length: number, normalize: Accessor["fieldBinding"]["normalize"]) => void} DenseWriter */

/** @type {WeakMap<Accessor, DenseWriter>} */
const denseWriters = new WeakMap();
let nextWriterId = 0;

/**
 * Give each accessor independent JIT feedback for its input and output types.
 * Reuse the compiled loop across blocks, facets and data replacements.
 * @param {Accessor} accessor
 */
function getDenseWriter(accessor) {
    let write = denseWriters.get(accessor);
    if (!write) {
        write = /** @type {DenseWriter} */ (
            new Function(
                "data, offset, stride, column, selection, length, normalize",
                `
                // WebGL attribute ${nextWriterId++}
                for (let i = 0; i < length; i++) {
                    const raw = column[selection ? selection[i] : i];
                    const value = +(normalize ? normalize(raw) : raw);
                    data[offset++] = value;
                    if (stride === 6) {
                        ${"data[offset++] = value;".repeat(5)}
                    }
                }
                `
            )
        );
        denseWriters.set(accessor, write);
    }
    return write;
}

/**
 * Two triangles in the same order for local positions and texture coordinates.
 * @param {Float32Array} data
 * @param {number} offset
 * @param {number} left
 * @param {number} top
 * @param {number} right
 * @param {number} bottom
 */
function writeGlyphQuad(data, offset, left, top, right, bottom) {
    data[offset] = left;
    data[offset + 1] = top;
    data[offset + 2] = right;
    data[offset + 3] = top;
    data[offset + 4] = left;
    data[offset + 5] = bottom;
    data[offset + 6] = right;
    data[offset + 7] = top;
    data[offset + 8] = left;
    data[offset + 9] = bottom;
    data[offset + 10] = right;
    data[offset + 11] = bottom;
}

/**
 * @typedef {object} RangeEntry Represents a location of a vertex subset
 * @prop {number} offset in vertices
 * @prop {number} count in vertices
 * @prop {import("../../../utils/binnedIndex.js").Lookup} xIndex
 */
export class GeometryBuilder {
    /** @type {{accessor: Accessor, convert?: ConvertValue, indexer?: import("../../dictionaryIds.js").CategoryIndexer, attribute: Attribute, field?: string}[]} */
    #columnAttributes = [];

    /** @type {Record<string, Attribute>} */
    arrays = {};

    vertexCount = 0;

    /** @typedef {import("../../../types/encoder.js").Encoder} Encoder */

    /**
     * @param {object} object
     * @param {Record<import("../../../spec/channel.js").Channel, Encoder>} object.encoders
     * @param {string[]} [object.attributes]
     * @param {number} object.numVertices
     * @param {1 | 6} [object.verticesPerItem]
     */
    constructor({
        encoders,
        numVertices,
        attributes = [],
        verticesPerItem = 1,
    }) {
        this.verticesPerItem = verticesPerItem;
        this.encoders = encoders;

        this.variableEncoders =
            /** @type {Record<import("../../../spec/channel.js").Channel, Encoder>} */ (
                Object.fromEntries(
                    Object.entries(encoders).filter(
                        ([channel, e]) =>
                            attributes.includes(channel) && e && !e.constant
                    )
                )
            );

        const attributeNameFor = createAttributeNameResolver(encoders);
        this.allocatedVertices = numVertices;

        /** @type {Partial<Record<import("../../../spec/channel.js").Channel, string>>} */
        this.attributeNames = {};

        // Create converters and updaters for all variable channels.
        for (const [channel, ce] of Object.entries(this.variableEncoders)) {
            const accessor = getEncoderDataAccessor(ce);
            if (!accessor) {
                continue;
            }

            const attributeName = attributeNameFor(channel);
            this.attributeNames[channel] = attributeName;
            if (attributeName in this.arrays) continue;

            const scale = ce.scale;

            const {
                largeHp,
                arrayConstructor,
                discrete,
                numComponents,
                packedColor,
                unscaledEnum,
            } = getAttributeAndArrayTypes(scale, channel, !!ce.categoryIndexer);
            const largeHpArray = [0, 0];

            // Core owns categorical identity, including values encoded before
            // an asynchronous explicit domain becomes available.
            const indexer =
                ce.categoryIndexer ??
                (discrete
                    ? /** @type {ReturnType<import("../../../utils/indexer.js").default>} */ (
                          /** @type {any} */ (scale.props).domainIndexer
                      )
                    : undefined);

            /** @type {ConvertValue | undefined} */
            const convert =
                indexer ??
                (largeHp
                    ? (value) => splitLargeHighPrecision(value, largeHpArray)
                    : packedColor
                      ? packCssColor
                      : unscaledEnum
                        ? getDiscreteRangeMapper(channel)
                        : undefined);

            const attribute = {
                data: new arrayConstructor(numVertices * numComponents),
                numComponents,
            };
            this.arrays[attributeName] = attribute;

            const path =
                numVertices > 10_000 &&
                !convert &&
                accessor.fieldBinding &&
                fieldPath(accessor.fieldBinding.field);
            this.#columnAttributes.push({
                field: path?.length === 1 ? path[0] : undefined,
                accessor,
                convert,
                indexer,
                attribute,
            });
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
            (!this.encoders.x2 || this.encoders.x2.scale === xScale) &&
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

        /** @type {Map<any, RangeEntry>} keep track of facet locations within the vertex array */
        this.rangeMap = new InternMap([], facetKey);
    }

    /**
     * Consume one settled publication. The builder still owns facet vertex ranges.
     * @param {import("../../../data/dataReadout.js").DataReadout} readout
     * @param {ReadonlyMap<Block, BlockText>} [textByBlock]
     */
    addReadout(readout, textByBlock) {
        const snapshot = getGeometrySnapshot(readout);

        for (const { key, blocks } of snapshot.facets) {
            const offset = this.vertexCount;
            for (const block of blocks) {
                const length = rowCount(block);
                if (!length) continue;
                const text = textByBlock?.get(block);
                const record = text?.record ?? bindRecord(block);
                const readText =
                    text?.read ??
                    (this.encoders.text &&
                        bindGeometryText(block, this.encoders.text, record));

                /** @type {WriteAttribute[]} */
                const updaters = [];
                const selection = block.selection;
                for (const {
                    accessor,
                    convert,
                    indexer,
                    attribute,
                    field,
                } of this.#columnAttributes) {
                    const { data, numComponents } = attribute;

                    // Fixed-size geometry can expand each dense scalar column independently.
                    // Keep text and stateful conversions in logical row order.
                    const column =
                        !readText &&
                        field !== undefined &&
                        getDenseFlatColumn(block, field);
                    if (column) {
                        getDenseWriter(accessor)(
                            data,
                            this.vertexCount,
                            this.verticesPerItem,
                            column,
                            selection,
                            length,
                            accessor.fieldBinding.normalize
                        );
                        continue;
                    }

                    const readId = bindDictionaryIds(block, accessor, indexer);
                    const read =
                        readId ?? bindColumnarAccessor(block, accessor, record);
                    if (numComponents === 2) {
                        updaters.push((row, start, end) => {
                            const pair = /** @type {number[]} */ (
                                convert(read(row))
                            );
                            for (let j = start * 2; j < end * 2; j += 2) {
                                data[j] = pair[0];
                                data[j + 1] = pair[1];
                            }
                        });
                    } else {
                        updaters.push((row, start, end) => {
                            const value = read(row);
                            const scalar = +(convert && !readId
                                ? convert(value)
                                : value);
                            for (let j = start; j < end; j++) data[j] = scalar;
                        });
                    }
                }

                if (!updaters.length && !readText) {
                    this.vertexCount += length * this.verticesPerItem;
                    continue;
                }

                this.writeRange(
                    length,
                    (i, start, end) => {
                        const row = selection ? selection[i] : i;
                        for (let j = 0; j < updaters.length; j++)
                            updaters[j](row, start, end);
                    },
                    readText &&
                        (selection ? (i) => readText(selection[i]) : readText)
                );
            }
            const count = this.vertexCount - offset;
            if (count)
                this.rangeMap.set(key ?? undefined, {
                    offset,
                    count,
                    xIndex: this.createXIndex(offset, this.vertexCount),
                });
        }
    }

    /** @param {number} length @param {WriteAttribute} update @param {ReadValue} [_readText] */
    writeRange(length, update, _readText) {
        for (let i = 0; i < length; i++) {
            const start = this.vertexCount;
            this.vertexCount += this.verticesPerItem;
            update(i, start, this.vertexCount);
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
            const attribute = this.arrays[attributeName];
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
            endVertexIndex,
            this.verticesPerItem
        );
    }

    toArrays() {
        return {
            arrays: this.arrays,
            /** Number of vertices used */
            vertexCount: this.vertexCount,
            /** Number of vertices allocated in buffers */
            allocatedVertices: this.allocatedVertices,
            rangeMap: this.rangeMap,
        };
    }
}

export class QuadVertexBuilder extends GeometryBuilder {
    /**
     *
     * @param {Object} object
     * @param {Record<string, Encoder>} object.encoders
     * @param {string[]} object.attributes
     * @param {number} object.numItems Number of data items
     */
    constructor({ encoders, attributes, numItems }) {
        super({
            encoders,
            attributes,
            numVertices: numItems * 6,
            verticesPerItem: 6,
        });
    }
}

export class PointVertexBuilder extends GeometryBuilder {
    /**
     *
     * @param {object} object
     * @param {Record<string, Encoder>} object.encoders
     * @param {string[]} object.attributes
     * @param {number} object.numItems
     */
    constructor({ encoders, attributes, numItems }) {
        super({
            encoders,
            attributes,
            numVertices: numItems,
        });
    }
}

export class InstancedStripVertexBuilder extends PointVertexBuilder {
    toArrays() {
        // The WebGL2 fallback advances each buffer by its per-instance stride.
        for (const attr of Object.values(this.arrays)) {
            attr.divisor = 1;
            attr.stride = attr.numComponents * attr.data.BYTES_PER_ELEMENT;
        }
        return super.toArrays();
    }
}

export class TextVertexBuilder extends QuadVertexBuilder {
    /**
     *
     * @param {object} object
     * @param {Record<string, Encoder>} object.encoders
     * @param {string[]} object.attributes
     * @param {import("../fonts/bmFontMetrics.js").BMFontMetrics} object.fontMetrics
     * @param {Record<string, any>} object.properties
     * @param {number} object.numCharacters number of characters
     */
    constructor({
        encoders,
        attributes,
        fontMetrics,
        properties,
        numCharacters,
    }) {
        super({ encoders, attributes, numItems: numCharacters });

        this.metrics = fontMetrics;
        this.properties = properties;

        const channelDef =
            /** @type {import("../../../spec/channel.js").TextDef} */ (
                encoders.text.channelDef
            );
        /** @type {(value: any) => string} */
        this.numberFormat =
            !isValueDef(channelDef) &&
            "format" in channelDef &&
            channelDef.format
                ? format(channelDef.format)
                : (d) => d;

        this.vertexCoord = new Float32Array(this.allocatedVertices * 2);
        this.textureCoord = new Float32Array(this.allocatedVertices * 2);
        const numComponents = properties.multiline && properties.ranged ? 2 : 1;
        this.width = new Float32Array(this.allocatedVertices * numComponents);
        this.arrays.vertexCoord = { data: this.vertexCoord, numComponents: 2 };
        this.arrays.textureCoord = {
            data: this.textureCoord,
            numComponents: 2,
        };
        this.arrays.width = { data: this.width, numComponents };
    }

    /** @type {GeometryBuilder["writeRange"]} */
    writeRange(length, update, readText) {
        const align = this.properties.align || "left";
        const logoLetters = this.properties.logoLetters ?? false;

        const base = this.metrics.common.base;
        const scale = this.metrics.common.scaleH; // Assume square textures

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

        /** @param {string} line @param {number} lineY */
        const writeLine = (line, lineY) => {
            const textWidth = logoLetters
                ? line.length
                : this.metrics.measureWidth(line);

            let x =
                align == "right"
                    ? -textWidth
                    : align == "center"
                      ? -textWidth / 2
                      : 0;

            if (!logoLetters) {
                const firstChar = this.metrics.getCharByCode(
                    line.charCodeAt(0)
                );
                x -= (firstChar.width - firstChar.xadvance) / base / 2; // TODO: Fix, this is a bit off..
            }

            let bottom;
            let height;
            let normalWidth;

            for (let i = 0; i < line.length; i++) {
                const c = this.metrics.getCharByCode(line.charCodeAt(i));

                const advance = logoLetters ? 1 : c.xadvance / base;

                if (c.id == 32) {
                    x += advance;
                    continue;
                }

                if (!logoLetters) {
                    height = c.height / base;
                    bottom = -(c.height + c.yoffset + lineY) / base;
                    normalWidth = c.width / base;
                } else {
                    normalWidth = (c.width + SDF_PADDING * 2) / c.width;
                    x = -normalWidth / 2;
                    height = (c.height + SDF_PADDING * 2) / c.height;
                    bottom = -0.5 - SDF_PADDING / c.height;
                }

                const offset = this.vertexCount * 2;
                writeGlyphQuad(
                    this.vertexCoord,
                    offset,
                    x,
                    bottom + height,
                    x + normalWidth,
                    bottom
                );
                writeGlyphQuad(
                    this.textureCoord,
                    offset,
                    c.x / scale,
                    c.y / scale,
                    (c.x + c.width) / scale,
                    (c.y + c.height) / scale
                );
                this.vertexCount += 6;
                x += advance;
            }
            return textWidth;
        };

        for (let i = 0; i < length; i++) {
            const value = this.numberFormat(readText(i));
            const str = isString(value)
                ? value
                : value === null
                  ? ""
                  : "" + value;
            if (str.length == 0) continue;

            const start = this.vertexCount;

            const lines =
                this.properties.multiline && textLines(str, logoLetters);
            let blockWidth = 0;
            let span = 0;
            if (lines) {
                span = extraHeight(lines, 1);
                let y =
                    baseline +
                    firstLineOffset(this.properties.baseline, span) * base;
                for (const line of lines) {
                    if (line)
                        blockWidth = Math.max(blockWidth, writeLine(line, y));
                    y += LINE_ADVANCE * base;
                }
            } else {
                blockWidth = writeLine(str, baseline);
            }
            update(i, start, this.vertexCount);
            if (this.arrays.width.numComponents === 2) {
                for (let j = start; j < this.vertexCount; j++) {
                    this.width[2 * j] = blockWidth;
                    this.width[2 * j + 1] = span;
                }
            } else {
                for (let j = start; j < this.vertexCount; j++)
                    this.width[j] = blockWidth;
            }
        }
    }
}
