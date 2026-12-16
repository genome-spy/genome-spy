import { mappedRange } from "../mappedRange.js";
import { normalizeLinkArcFade } from "../immediate/linkFading.js";
import { peek } from "../../utils/arrayUtils.js";
import {
    normalizeClipOptions,
    presentClip,
    prepareMarkClipOptionsFromClip,
} from "../../view/renderingContext/clipOptions.js";
import ViewRenderingContext from "../../view/renderingContext/viewRenderingContext.js";
import { isChromeView } from "../../view/viewSelectors.js";
import {
    createAnchorCullBounds,
    createVisibleBounds,
    hasVisibleArea,
} from "../immediate/bounds.js";
import {
    getMarkFacet,
    getMarkOccurrenceCoords,
    SampleFacetCoordsResolver,
} from "../immediate/markData.js";
import { getFacetRowArray } from "../facetRows.js";
import { renderMarkSvg } from "./renderers/index.js";
import RasterMark from "../../marks/raster.js";
import {
    getRasterTileBounds,
    visitRasterTiles,
} from "../immediate/marks/raster.js";
import { partitionOrderData } from "../immediate/order.js";
import { createSvgElement, SVG_NS } from "./svgElement.js";
import { formatSvgNumber, formatSvgUnitless } from "./svgNumber.js";
import { pointClipPath } from "./pointClipPath.js";
import { createRectHatchPattern } from "./rectHatchPattern.js";
import { createLinkArcFadeMask } from "./linkArcFadeMask.js";

/**
 * @typedef {object} SvgRenderingOptions
 * @prop {number} width Logical export width.
 * @prop {number} height Logical export height.
 * @prop {string | null} [background] Export background. Null is transparent.
 * @prop {number} [maxVectorInstances]
 * @prop {boolean} [embedRasterMarks]
 */

/**
 * @typedef {object} ViewStackEntry
 * @prop {import("../../view/view.js").default} view
 * @prop {SVGElement} node
 * @prop {import("../../view/layout/rectangle.js").default} coords
 * @prop {boolean} exportExcluded
 */

/**
 * @typedef {object} SvgSampleFacetBatch
 * @prop {WeakMap<import("../../view/view.js").default, SVGGElement>} viewGroups
 * @prop {WeakMap<import("../../marks/mark.js").default, Map<string, SVGGElement>>} markGroups
 * @prop {Set<SVGGElement>} markGroupElements
 * @prop {WeakMap<import("../../marks/mark.js").default, SvgRasterRun>} rasterRuns
 */

/**
 * @typedef {object} SvgRasterRun
 * @prop {Set<import("../../marks/mark.js").default>} marks
 * @prop {Set<SVGElement>} viewNodes
 * @prop {SVGElement} opacityScope
 * @prop {Comment} anchor
 * @prop {import("../immediate/bounds.js").RenderBounds} bounds
 * @prop {string} [inverseTransform] Canvas to local coordinates.
 * @prop {SVGImageElement | undefined} image
 */

/**
 * @typedef {object} SvgMarkRenderingOptions
 * @prop {import("../../view/layout/rectangle.js").default} coords
 * @prop {Iterable<object>} data
 * @prop {import("../../data/dataReadout.js").FacetId} [facetId]
 * @prop {SVGGElement} group
 * @prop {import("../immediate/bounds.js").RenderBounds} visibleBounds
 * @prop {import("../immediate/bounds.js").RenderBounds} anchorCullBounds
 * @prop {number} viewOpacity
 * @prop {import("../../fonts/textMetrics.js").TextMetricsProvider} [textMetrics]
 * @prop {boolean} [secondOrderPass]
 * @prop {boolean} [countOnly]
 * @prop {(fade: SvgViewportEdgeFade) => string | undefined} getViewportEdgeFadeMaskUrl
 * @prop {(shadow: SvgShadow) => string} getShadowFilterUrl
 * @prop {(shape: string) => string | undefined} getPointClipPathUrl
 * @prop {(cutoutPath: string) => string} getShadowClipPathUrl
 * @prop {(hatch: SvgRectHatch) => string} getRectHatchPatternUrl
 * @prop {(fade: SvgLinkArcFade) => string | undefined} getLinkArcFadeMaskUrl
 * @prop {(gradient: SvgLegendGradient) => string} getLegendGradientUrl
 * @prop {(path: string, length: number, radius: number, padding: number, inside?: boolean) => string} getRuleStrokeMaskUrl
 * @prop {(message: string) => void} warn
 */

/**
 * @typedef {{width: number, distance: number}} SvgViewportEdgeFadeSide
 * @typedef {{top: SvgViewportEdgeFadeSide, right: SvgViewportEdgeFadeSide, bottom: SvgViewportEdgeFadeSide, left: SvgViewportEdgeFadeSide}} SvgViewportEdgeFade
 * @typedef {{blur: number, offsetX: number, offsetY: number}} SvgShadow
 * @typedef {{type: string, fill: string, fillOpacity: number, stroke: string, strokeOpacity: number, strokeWidth: number}} SvgRectHatch
 * @typedef {{p1: [number, number], p4: [number, number], distances: [number, number]}} SvgLinkArcFade
 * @typedef {{offset: number, color: string}} SvgGradientStop
 * @typedef {{x1: number, y1: number, x2: number, y2: number, stops: SvgGradientStop[]}} SvgLegendGradient
 */

/**
 * Rendering context for constructing a hierarchical SVG document.
 */
export default class SvgViewRenderingContext extends ViewRenderingContext {
    /** @type {SVGSVGElement} */
    #svg;

    /** @type {SVGDefsElement} */
    #defs;

    /** @type {ViewStackEntry[]} */
    #viewStack = [];

    /** @type {Map<string, string>} */
    #clipPaths = new Map();

    /** @type {import("../../view/layout/rectangle.js").default} */
    #rotationFrame;

    /** @type {WeakMap<import("../../view/view.js").default, string>} */
    #edgeFadeMasks = new WeakMap();

    /** @type {Map<string, string>} */
    #shadowFilters = new Map();

    /** @type {Map<string, string>} */
    #shadowClipPaths = new Map();

    /** @type {Map<string, string>} */
    #pointClipPaths = new Map();

    /** @type {Map<string, string>} */
    #rectHatchPatterns = new Map();

    /** @type {Map<string, string>} */
    #linkArcFadeMasks = new Map();

    /** @type {Set<string>} */
    #warnings = new Set();

    #countingInstances = false;

    /** @type {Map<import("../../marks/mark.js").default, number>} */
    #instanceCounts = new Map();

    #sampleFacetCoords = new SampleFacetCoordsResolver();

    /** @type {SVGGElement} */
    #countingGroup = createSvgElement("g");

    /** @type {SvgSampleFacetBatch | undefined} */
    #sampleFacetBatch;

    /** @type {number | undefined} */
    #maxVectorInstances;

    #embedRasterMarks = false;

    /** @type {SvgRasterRun[]} */
    #rasterRuns = [];

    /** @type {SvgRasterRun | undefined} */
    #pendingRasterRun;

    #nextViewId = 0;
    #nextClipId = 0;
    #nextMaskId = 0;
    #nextFilterId = 0;
    #nextPatternId = 0;
    #nextGradientId = 0;
    #nextRasterRunId = 0;

    /**
     * @param {import("../../types/rendering.js").GlobalRenderingOptions} globalOptions
     * @param {SvgRenderingOptions & {textMetrics?: import("../../fonts/textMetrics.js").TextMetricsProvider}} options
     */
    constructor(globalOptions, options) {
        super(globalOptions);

        this.width = options.width;
        this.height = options.height;
        this.textMetrics = options.textMetrics;
        this.#maxVectorInstances = options.maxVectorInstances;
        this.#embedRasterMarks = options.embedRasterMarks ?? false;
        const width = formatSvgNumber(options.width);
        const height = formatSvgNumber(options.height);

        this.#svg = createSvgElement("svg", {
            xmlns: SVG_NS,
            width,
            height,
            viewBox: `0 0 ${width} ${height}`,
        });
        this.#defs = createSvgElement("defs");
        this.#svg.appendChild(this.#defs);

        if (options.background != null) {
            this.#svg.appendChild(
                createSvgElement("rect", {
                    width,
                    height,
                    fill: options.background,
                    "data-export-background": "",
                })
            );
        }
    }

    /**
     * Starts a DOM-free traversal that counts instances using the mark
     * renderers' normal geometry and culling paths.
     */
    beginInstanceCounting() {
        if (this.#viewStack.length || this.#countingInstances) {
            throw new Error(
                "Cannot start SVG instance counting during traversal."
            );
        }
        this.#instanceCounts = new Map();
        this.#countingInstances = true;
    }

    endInstanceCounting() {
        if (this.#viewStack.length || !this.#countingInstances) {
            throw new Error(
                "SVG instance counting is not active or traversal is incomplete."
            );
        }
        this.#countingInstances = false;
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     */
    getVisibleInstanceCount(mark) {
        return this.#instanceCounts.get(mark) ?? 0;
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     * @returns {mark is RasterMark}
     */
    requiresRasterization(mark) {
        return mark instanceof RasterMark;
    }

    /**
     * Returns marks in their first-seen traversal order.
     *
     * @returns {Map<import("../../marks/mark.js").default, number>}
     */
    getVisibleInstanceCounts() {
        return new Map(this.#instanceCounts);
    }

    /** @returns {SvgRasterRun[]} */
    getRasterRuns() {
        this.#flushRasterRun();
        for (const run of this.#rasterRuns) {
            if (!run.image) {
                this.#createRasterPlaceholder(run);
            }
        }
        return this.#rasterRuns;
    }

    /** @override */
    beginSampleFacetBatch() {
        if (this.#sampleFacetBatch) {
            throw new Error("Nested sample facet batches are not supported.");
        }
        this.#sampleFacetBatch = {
            viewGroups: new WeakMap(),
            markGroups: new WeakMap(),
            markGroupElements: new Set(),
            rasterRuns: new WeakMap(),
        };
    }

    /** @override */
    endSampleFacetBatch() {
        const batch = this.#sampleFacetBatch;
        if (!batch) {
            throw new Error("No sample facet batch is active.");
        }
        for (const group of batch.markGroupElements) {
            if (!group.childElementCount) {
                group.remove();
            }
        }
        this.#sampleFacetBatch = undefined;
    }

    /**
     * @param {import("../../view/view.js").default} view
     * @param {import("../../view/layout/rectangle.js").default} coords
     * @override
     */
    pushView(view, coords) {
        coords = coords.presented();
        if (view.options?.rotatedRoot) {
            this.#flushRasterRun();
            this.#rotationFrame = peek(this.#viewStack).coords;
        }
        const path = view.getPathString();
        const parentEntry = peek(this.#viewStack);
        const exportExcluded =
            parentEntry?.exportExcluded ||
            (isChromeView(view) && view.name.startsWith("scrollbar-"));
        if (exportExcluded) {
            this.#viewStack.push({
                view,
                node: this.currentNode,
                coords,
                exportExcluded: true,
            });
            return;
        }

        if (this.#countingInstances) {
            this.#viewStack.push({
                view,
                node: this.currentNode,
                coords,
                exportExcluded: false,
            });
            return;
        }

        const opacity = view.getOpacity();
        if (opacity !== 1) {
            this.#flushRasterRun();
        }

        const batch = this.#sampleFacetBatch;
        let group = batch?.viewGroups.get(view);
        if (group) {
            if (group.parentNode !== this.currentNode) {
                throw new Error(
                    `Sample-faceted view was rendered under multiple parents: ${path}`
                );
            }
        } else {
            group = createSvgElement("g", {
                id: createViewGroupId(view.name, this.#nextViewId++),
                "data-name": view.name,
                "data-view-path": path,
                ...(opacity !== 1
                    ? { opacity: formatSvgUnitless(opacity) }
                    : {}),
            });
            if (view.options?.rotatedRoot) {
                const frame = parentEntry.coords;
                group.setAttribute(
                    "transform",
                    `translate(${frame.x} ${frame.y2}) rotate(-90)`
                );
            }
            const title = createSvgElement("title");
            title.textContent = path;
            group.appendChild(title);
            this.currentNode.appendChild(group);
            batch?.viewGroups.set(view, group);
        }
        this.#viewStack.push({
            view,
            node: group,
            coords,
            exportExcluded: false,
        });
    }

    /**
     * @param {import("../../view/view.js").default} view
     * @override
     */
    popView(view) {
        if (view.options?.rotatedRoot) {
            this.#flushRasterRun();
            this.#rotationFrame = undefined;
        }
        const entry = this.#viewStack.pop();
        if (entry?.view !== view) {
            throw new Error("Unbalanced SVG view rendering context stack.");
        }
        if (
            !this.#countingInstances &&
            !entry.exportExcluded &&
            view.getOpacity() !== 1
        ) {
            this.#flushRasterRun();
        }
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     * @param {import("../../types/rendering.js").RenderingOptions} options
     * @override
     */
    renderMark(mark, options) {
        if (peek(this.#viewStack)?.exportExcluded) {
            return;
        }

        const sampleFacet = options.sampleFacetRenderingOptions;
        if (sampleFacet && sampleFacet.locSize.size <= 0) {
            return;
        }

        if (mark.unitView.getEffectiveOpacity() <= 0) {
            return;
        }

        const inheritedClip = presentClip(normalizeClipOptions(options));
        const markClip = prepareMarkClipOptionsFromClip(
            inheritedClip,
            mark.properties.clip,
            this.currentCoords
        );
        const visibleBounds = createVisibleBounds(
            this.#rotationFrame?.height ?? this.width,
            this.#rotationFrame?.width ?? this.height,
            markClip
        );
        if (!hasVisibleArea(visibleBounds)) {
            return;
        }

        if (this.requiresRasterization(mark)) {
            this.#visitRasterMark(mark, options, visibleBounds);
            return;
        }

        const visibleInstanceCount = this.getVisibleInstanceCount(mark);
        if (
            !this.#countingInstances &&
            this.#maxVectorInstances != null &&
            visibleInstanceCount == 0
        ) {
            return;
        }
        if (
            !this.#countingInstances &&
            this.#maxVectorInstances != null &&
            visibleInstanceCount > this.#maxVectorInstances
        ) {
            this.#recordRasterTarget(mark, visibleBounds);
            return;
        }

        const coords = getMarkOccurrenceCoords(
            mark,
            options,
            this.currentCoords,
            this.#sampleFacetCoords
        );
        if (!coords) return;

        const facet = getMarkFacet(mark, options);
        const anchorCullBounds = createAnchorCullBounds(
            this.currentCoords,
            inheritedClip,
            mark.properties.cullByVisibleRange
        );
        const batched =
            !this.#countingInstances && this.#sampleFacetBatch != null;
        const batchClipPathUrl = batched
            ? this.getClipPathUrl(markClip)
            : undefined;
        const existingBatchGroup = batched
            ? this.#sampleFacetBatch.markGroups
                  .get(mark)
                  ?.get(batchClipPathUrl ?? "")
            : undefined;
        if (!this.#countingInstances && !existingBatchGroup) {
            this.#flushRasterRun();
        }
        const group = this.#countingInstances
            ? this.#countingGroup
            : this.#getMarkGroup(mark, batchClipPathUrl);
        const order = mark.getOrder?.();
        const orderActive =
            !this.#countingInstances && order && order.isActive();

        /** @param {Iterable<object>} data */
        const renderPass = (data, secondOrderPass = false) => {
            const instanceCount = renderMarkSvg(mark, {
                coords,
                data,
                facetId: options.facetId,
                group,
                visibleBounds,
                anchorCullBounds,
                // View groups own fading; painters retain only per-paint alpha.
                viewOpacity: 1,
                textMetrics: this.textMetrics,
                secondOrderPass,
                countOnly: this.#countingInstances,
                getViewportEdgeFadeMaskUrl: (fade) =>
                    this.#countingInstances
                        ? undefined
                        : this.getViewportEdgeFadeMaskUrl(fade),
                getShadowFilterUrl: (shadow) =>
                    this.#countingInstances
                        ? ""
                        : this.getShadowFilterUrl(shadow),
                getRuleStrokeMaskUrl: (path, length, radius, padding, inside) =>
                    this.getRuleStrokeMaskUrl(
                        path,
                        length,
                        radius,
                        padding,
                        inside
                    ),
                getPointClipPathUrl: (shape) => this.getPointClipPathUrl(shape),
                getShadowClipPathUrl: (cutoutPath) =>
                    this.#countingInstances
                        ? ""
                        : this.getShadowClipPathUrl(cutoutPath),
                getRectHatchPatternUrl: (hatch) =>
                    this.#countingInstances
                        ? ""
                        : this.getRectHatchPatternUrl(hatch),
                getLinkArcFadeMaskUrl: (fade) =>
                    this.#countingInstances
                        ? undefined
                        : this.getLinkArcFadeMaskUrl(fade),
                getLegendGradientUrl: (gradient) =>
                    this.#countingInstances
                        ? ""
                        : this.getLegendGradientUrl(gradient),
                warn: (message) => {
                    if (!this.#countingInstances) {
                        this.#warnings.add(
                            `${message} View: ${mark.unitView.getPathString()}`
                        );
                    }
                },
            });
            if (this.#countingInstances) {
                this.#instanceCounts.set(
                    mark,
                    this.getVisibleInstanceCount(mark) + instanceCount
                );
            }
        };

        if (orderActive && facet) {
            const partitions = partitionOrderData(
                getFacetRowArray(facet),
                0,
                facet.length,
                order.predicate,
                order.passes
            );
            for (const [index, passData] of partitions.entries()) {
                if (passData.length === 0) {
                    continue;
                }
                renderPass(passData, index === 1);
            }
        } else {
            const range =
                facet &&
                mark.unitView.navigationEdge &&
                mappedRange(mark.unitView, facet.length);
            renderPass(
                range
                    ? getFacetRowArray(facet).slice(range[0], range[1])
                    : (facet ?? [])
            );
        }
        if (
            !this.#countingInstances &&
            !batched &&
            group.childElementCount > 0
        ) {
            const clipPathUrl = this.getClipPathUrl(markClip);
            if (clipPathUrl) {
                group.setAttribute("clip-path", clipPathUrl);
            }
            this.currentNode.appendChild(group);
        }
    }

    /**
     * @param {RasterMark} mark
     * @param {import("../../types/rendering.js").RenderingOptions} options
     * @param {import("../immediate/bounds.js").RenderBounds} visibleBounds
     */
    #visitRasterMark(mark, options, visibleBounds) {
        if (this.#countingInstances && this.#embedRasterMarks) return;
        const coords = getMarkOccurrenceCoords(
            mark,
            options,
            this.currentCoords,
            this.#sampleFacetCoords
        );
        if (!coords) return;

        const data = getMarkFacet(mark, options);
        if (!data?.length) return;

        let count = 0;
        const bounds = {
            x1: Infinity,
            y1: Infinity,
            x2: -Infinity,
            y2: -Infinity,
        };
        visitRasterTiles(
            mark,
            { coords, data, visibleBounds },
            (_datum, x, y, dx, dy, triangle) => {
                const tile = getRasterTileBounds(x, y, dx, dy, triangle);
                const clip = triangle?.clip ?? visibleBounds;
                tile.x1 = Math.max(clip.x1, tile.x1);
                tile.y1 = Math.max(clip.y1, tile.y1);
                tile.x2 = Math.min(clip.x2, tile.x2);
                tile.y2 = Math.min(clip.y2, tile.y2);
                if (tile.x2 > tile.x1 && tile.y2 > tile.y1) {
                    extendBounds(bounds, tile);
                    count++;
                }
            }
        );
        if (!count) return;
        this.#instanceCounts.set(
            mark,
            this.getVisibleInstanceCount(mark) + count
        );
        if (!this.#countingInstances) {
            if (!this.#embedRasterMarks) {
                throw new Error(
                    "Raster marks require asynchronous SVG export."
                );
            }
            this.#recordRasterTarget(mark, bounds);
        }
    }

    /**
     * @param {import("../../marks/mark.js").default} mark
     * @param {import("../immediate/bounds.js").RenderBounds} visibleBounds
     */
    #recordRasterTarget(mark, visibleBounds) {
        const opacityScope =
            this.#viewStack.findLast((entry) =>
                entry.node.hasAttribute("opacity")
            )?.node ?? this.#svg;
        const batchRun = this.#sampleFacetBatch?.rasterRuns.get(mark);
        if (batchRun) {
            if (batchRun.opacityScope !== opacityScope) {
                throw new Error(
                    "Sample-faceted raster mark crossed SVG opacity scopes."
                );
            }
            extendBounds(batchRun.bounds, visibleBounds);
            batchRun.viewNodes.add(this.currentNode);
            return;
        }

        let run = this.#pendingRasterRun;
        if (!run) {
            const anchor = document.createComment("raster-run");
            this.currentNode.appendChild(anchor);
            run = {
                marks: new Set(),
                viewNodes: new Set(),
                anchor,
                opacityScope,
                bounds: { ...visibleBounds },
                image: undefined,
            };
            this.#pendingRasterRun = run;
        } else {
            extendBounds(run.bounds, visibleBounds);
        }

        run.marks.add(mark);
        run.viewNodes.add(this.currentNode);
        this.#sampleFacetBatch?.rasterRuns.set(mark, run);
    }

    #flushRasterRun() {
        const run = this.#pendingRasterRun;
        if (!run) {
            return;
        }

        const frame = this.#rotationFrame;
        if (frame) {
            // Backends crop the already turned canvas. Undo the enclosing
            // SVG transform only for that image, preserving opacity and order.
            const { x1, x2, y1, y2 } = run.bounds;
            run.bounds = {
                x1: frame.x + y1,
                x2: frame.x + y2,
                y1: frame.y2 - x2,
                y2: frame.y2 - x1,
            };
            run.inverseTransform = `rotate(90) translate(${-frame.x} ${-frame.y2})`;
        }
        this.#rasterRuns.push(run);
        this.#pendingRasterRun = undefined;
    }

    /** @param {SvgRasterRun} run */
    #createRasterPlaceholder(run) {
        const commonParent = findNearestCommonParent(run.viewNodes);
        const rasterTypes = Array.from(run.marks, (mark) => mark.getType());
        const group = createSvgElement("g", {
            id: `rasterized-${rasterTypes.join("-")}-${this.#nextRasterRunId++}`,
            "data-name": `Rasterized ${rasterTypes.join(", ")}`,
            "data-rasterized": "",
        });
        const image = /** @type {SVGImageElement} */ (
            createSvgElement("image", { preserveAspectRatio: "none" })
        );
        if (run.inverseTransform)
            image.setAttribute("transform", run.inverseTransform);
        group.appendChild(image);

        const anchorParent = /** @type {SVGElement} */ (run.anchor.parentNode);
        if (commonParent == anchorParent) {
            commonParent.insertBefore(group, run.anchor);
        } else {
            commonParent.insertBefore(
                group,
                findChildUnderParent(anchorParent, commonParent)
            );
        }
        run.anchor.remove();

        for (const viewNode of run.viewNodes) {
            removeEmptyViewBranch(viewNode, commonParent);
        }

        run.image = image;
    }

    /**
     * Returns a shared mark group while a sample-facet batch is active. The
     * first occurrence establishes its position in the logical view hierarchy.
     *
     * @param {import("../../marks/mark.js").default} mark
     * @param {string | undefined} clipPathUrl
     */
    #getMarkGroup(mark, clipPathUrl) {
        const batch = this.#sampleFacetBatch;
        if (!batch) {
            return createSvgElement("g", {
                "data-mark-type": mark.getType(),
            });
        }

        let groupsByClip = batch.markGroups.get(mark);
        if (!groupsByClip) {
            groupsByClip = new Map();
            batch.markGroups.set(mark, groupsByClip);
        }

        const clipKey = clipPathUrl ?? "";
        let group = groupsByClip.get(clipKey);
        if (group) {
            if (group.parentNode !== this.currentNode) {
                throw new Error(
                    `Sample-faceted mark was rendered under multiple parents: ${mark.unitView.getPathString()}`
                );
            }
        } else {
            group = createSvgElement("g", {
                "data-mark-type": mark.getType(),
            });
            if (clipPathUrl) {
                group.setAttribute("clip-path", clipPathUrl);
            }
            this.currentNode.appendChild(group);
            groupsByClip.set(clipKey, group);
            batch.markGroupElements.add(group);
        }
        return group;
    }

    /**
     * @param {import("../../types/rendering.js").ClipOptions | undefined} clip
     * @returns {string | undefined}
     */
    getClipPathUrl(clip) {
        if (!clip) {
            return undefined;
        }

        const rect = clip.rect;
        const x = clip.clipX ? rect.x : 0;
        const y = clip.clipY ? rect.y : 0;
        const width = clip.clipX
            ? rect.width
            : (this.#rotationFrame?.height ?? this.width);
        const height = clip.clipY
            ? rect.height
            : (this.#rotationFrame?.width ?? this.height);
        const formatted = [x, y, width, height].map(formatSvgNumber);
        const key = formatted.join(",");
        let id = this.#clipPaths.get(key);

        if (!id) {
            id = "clip-" + this.#nextClipId++;
            const clipPath = createSvgElement("clipPath", {
                id,
                clipPathUnits: "userSpaceOnUse",
            });
            clipPath.appendChild(
                createSvgElement("rect", {
                    x: formatted[0],
                    y: formatted[1],
                    width: formatted[2],
                    height: formatted[3],
                })
            );
            this.#defs.appendChild(clipPath);
            this.#clipPaths.set(key, id);
        }

        return `url(#${id})`;
    }

    /**
     * @param {SvgShadow} shadow
     * @returns {string}
     */
    getShadowFilterUrl(shadow) {
        const stdDeviation = formatSvgNumber(Math.max(shadow.blur / 2.5, 0.25));
        const dx = formatSvgNumber(shadow.offsetX);
        const dy = formatSvgNumber(shadow.offsetY);
        const key = [stdDeviation, dx, dy].join(",");
        let id = this.#shadowFilters.get(key);
        if (!id) {
            id = "shadow-" + this.#nextFilterId++;
            const filter = createSvgElement("filter", {
                id,
                x: 0,
                y: 0,
                width: formatSvgNumber(this.width),
                height: formatSvgNumber(this.height),
                filterUnits: "userSpaceOnUse",
                primitiveUnits: "userSpaceOnUse",
                "color-interpolation-filters": "sRGB",
            });
            filter.appendChild(
                createSvgElement("feGaussianBlur", {
                    in: "SourceGraphic",
                    stdDeviation,
                    result: "blur",
                })
            );
            filter.appendChild(
                createSvgElement("feOffset", {
                    in: "blur",
                    dx,
                    dy,
                    result: "offsetBlur",
                })
            );
            this.#defs.appendChild(filter);
            this.#shadowFilters.set(key, id);
        }

        return `url(#${id})`;
    }

    /**
     * Select the inside or outside of the nominal ribbon union.
     * @param {string} path
     * @param {number} length
     * @param {number} radius
     * @param {number} padding
     * @param {boolean} [inside]
     */
    getRuleStrokeMaskUrl(path, length, radius, padding, inside = false) {
        const id = "rule-stroke-" + this.#nextClipId++;
        const bounds = {
            x: -radius - padding,
            y: -radius - padding,
            width: length + 2 * (radius + padding),
            height: 2 * (radius + padding),
        };
        const mask = createSvgElement("mask", {
            id,
            ...bounds,
            maskUnits: "userSpaceOnUse",
            maskContentUnits: "userSpaceOnUse",
            "mask-type": "luminance",
        });
        mask.append(
            createSvgElement("rect", {
                ...bounds,
                fill: inside ? "black" : "white",
            }),
            createSvgElement("path", {
                d: path,
                fill: inside ? "white" : "black",
                stroke: "none",
            })
        );
        this.#defs.appendChild(mask);
        return `url(#${id})`;
    }

    /**
     * @param {string} shape
     * @returns {string | undefined}
     */
    getPointClipPathUrl(shape) {
        let id = this.#pointClipPaths.get(shape);
        if (!id) {
            const d = pointClipPath(shape);
            if (d === undefined) {
                return undefined;
            }
            id = "point-clip-" + this.#nextClipId++;
            const clip = createSvgElement("clipPath", {
                id,
                clipPathUnits: "objectBoundingBox",
            });
            clip.appendChild(createSvgElement("path", { d }));
            this.#defs.appendChild(clip);
            this.#pointClipPaths.set(shape, id);
        }
        return `url(#${id})`;
    }

    /**
     * Clips a shadow to the area outside its source shape. The opposite winding
     * directions preserve the hole in importers that ignore `clip-rule`.
     *
     * @param {string} cutoutPath
     * @returns {string}
     */
    getShadowClipPathUrl(cutoutPath) {
        let id = this.#shadowClipPaths.get(cutoutPath);
        if (!id) {
            id = "shadow-clip-" + this.#nextClipId++;
            const clipPath = createSvgElement("clipPath", {
                id,
                clipPathUnits: "userSpaceOnUse",
            });
            clipPath.appendChild(
                createSvgElement("path", {
                    d: `M 0 0 V ${formatSvgNumber(this.height)} H ${formatSvgNumber(this.width)} V 0 Z ${cutoutPath}`,
                    "clip-rule": "evenodd",
                    "fill-rule": "evenodd",
                })
            );
            this.#defs.appendChild(clipPath);
            this.#shadowClipPaths.set(cutoutPath, id);
        }

        return `url(#${id})`;
    }

    /**
     * @param {SvgRectHatch} hatch
     * @returns {string}
     */
    getRectHatchPatternUrl(hatch) {
        const key = JSON.stringify([
            hatch.type,
            hatch.fill,
            formatSvgUnitless(hatch.fillOpacity),
            hatch.stroke,
            formatSvgUnitless(hatch.strokeOpacity),
            formatSvgUnitless(hatch.strokeWidth),
        ]);
        let id = this.#rectHatchPatterns.get(key);
        if (!id) {
            id = "rect-hatch-" + this.#nextPatternId++;
            this.#defs.appendChild(createRectHatchPattern(id, hatch));
            this.#rectHatchPatterns.set(key, id);
        }
        return `url(#${id})`;
    }

    /**
     * @param {SvgLegendGradient} options
     * @returns {string}
     */
    getLegendGradientUrl(options) {
        const id = "legend-gradient-" + this.#nextGradientId++;
        const gradient = createSvgElement("linearGradient", {
            id,
            gradientUnits: "userSpaceOnUse",
            x1: formatSvgNumber(options.x1),
            y1: formatSvgNumber(options.y1),
            x2: formatSvgNumber(options.x2),
            y2: formatSvgNumber(options.y2),
        });
        for (const stop of options.stops) {
            gradient.appendChild(
                createSvgElement("stop", {
                    offset: formatSvgUnitless(stop.offset),
                    "stop-color": stop.color,
                })
            );
        }
        this.#defs.appendChild(gradient);
        return `url(#${id})`;
    }

    /**
     * @param {SvgLinkArcFade} options
     * @returns {string | undefined}
     */
    getLinkArcFadeMaskUrl(options) {
        const fade = normalizeLinkArcFade(
            options.p1,
            options.p4,
            options.distances
        );
        if (!fade) {
            return undefined;
        }

        let id = this.#linkArcFadeMasks.get(fade.key);
        if (!id) {
            id = "link-arc-fade-" + this.#nextMaskId++;
            const { gradient, mask } = createLinkArcFadeMask(
                id,
                this.width,
                this.height,
                fade
            );
            this.#defs.appendChild(gradient);
            this.#defs.appendChild(mask);
            this.#linkArcFadeMasks.set(fade.key, id);
        }
        return `url(#${id})`;
    }

    /**
     * Returns a mask that applies the text mark's viewport-edge fades. The mask
     * is cached by view because its geometry is independent of mark instances.
     *
     * @param {SvgViewportEdgeFade} fade
     * @returns {string | undefined}
     */
    getViewportEdgeFadeMaskUrl(fade) {
        const activeEdges = Object.entries(fade).filter(
            ([, side]) => side.width > 0 && Number.isFinite(side.distance)
        );
        if (!activeEdges.length) {
            return undefined;
        }

        const entry = peek(this.#viewStack);
        if (!entry) {
            throw new Error("No current view in SVG rendering context.");
        }

        let id = this.#edgeFadeMasks.get(entry.view);
        if (!id) {
            id = "edge-fade-" + this.#nextMaskId++;
            const width = formatSvgNumber(this.width);
            const height = formatSvgNumber(this.height);
            const mask = createSvgElement("mask", {
                id,
                x: 0,
                y: 0,
                width,
                height,
                maskUnits: "userSpaceOnUse",
                maskContentUnits: "userSpaceOnUse",
                "mask-type": "luminance",
            });
            mask.appendChild(
                createSvgElement("rect", {
                    width,
                    height,
                    fill: "white",
                })
            );

            for (const [edge, side] of activeEdges) {
                const gradientId = id + "-" + edge;
                const gradient = createEdgeFadeGradient(
                    gradientId,
                    /** @type {"top" | "right" | "bottom" | "left"} */ (edge),
                    side,
                    entry.coords
                );
                this.#defs.appendChild(gradient);
                mask.appendChild(
                    createSvgElement("rect", {
                        width,
                        height,
                        fill: `url(#${gradientId})`,
                    })
                );
            }

            this.#defs.appendChild(mask);
            this.#edgeFadeMasks.set(entry.view, id);
        }

        return `url(#${id})`;
    }

    /** @returns {SVGSVGElement} */
    getSvg() {
        return this.#svg;
    }

    /** @returns {string[]} */
    getWarnings() {
        return Array.from(this.#warnings);
    }

    /** @returns {SVGElement} */
    get currentNode() {
        return peek(this.#viewStack)?.node ?? this.#svg;
    }

    /** @returns {import("../../view/layout/rectangle.js").default} */
    get currentCoords() {
        const entry = peek(this.#viewStack);
        if (!entry) {
            throw new Error("No current view in SVG rendering context.");
        }
        return entry.coords;
    }
}

/**
 * Produces unique XML-safe identifiers that vector editors can also use as
 * recognizable group names.
 *
 * @param {string} name
 * @param {number} index
 */
function createViewGroupId(name, index) {
    const slug = name
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^A-Za-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "");
    const safeName = /^[A-Za-z_]/.test(slug)
        ? slug
        : slug
          ? "view-" + slug
          : "view";
    return `${safeName}-${index}`;
}

/**
 * @param {import("../immediate/bounds.js").RenderBounds} target
 * @param {import("../immediate/bounds.js").RenderBounds} source
 */
function extendBounds(target, source) {
    target.x1 = Math.min(target.x1, source.x1);
    target.y1 = Math.min(target.y1, source.y1);
    target.x2 = Math.max(target.x2, source.x2);
    target.y2 = Math.max(target.y2, source.y2);
}

/**
 * @param {Set<SVGElement>} nodes
 * @returns {SVGElement}
 */
function findNearestCommonParent(nodes) {
    const [first, ...rest] = Array.from(nodes);
    let candidate = first;
    while (rest.some((node) => !candidate.contains(node))) {
        candidate = /** @type {SVGElement} */ (
            /** @type {unknown} */ (candidate.parentNode)
        );
    }
    return candidate;
}

/**
 * @param {SVGElement} node
 * @param {SVGElement} parent
 */
function findChildUnderParent(node, parent) {
    let child = node;
    while (child.parentNode != parent) {
        child = /** @type {SVGElement} */ (
            /** @type {unknown} */ (child.parentNode)
        );
    }
    return child;
}

/**
 * Removes view groups whose only child is their editor-facing title.
 *
 * @param {SVGElement} node
 * @param {SVGElement} stop
 */
function removeEmptyViewBranch(node, stop) {
    let current = node;
    while (
        current != stop &&
        current.matches("g[data-view-path]") &&
        Array.from(current.children).every((child) => child.tagName == "title")
    ) {
        const parent = /** @type {SVGElement} */ (
            /** @type {unknown} */ (current.parentNode)
        );
        current.remove();
        current = parent;
    }
}

/**
 * The opaque black end of the gradient erases the white mask, while the
 * transparent end leaves it unchanged. Gradient padding extends the fade
 * beyond the viewport edge when a negative distance is configured.
 *
 * @param {string} id
 * @param {"top" | "right" | "bottom" | "left"} edge
 * @param {SvgViewportEdgeFadeSide} side
 * @param {import("../../view/layout/rectangle.js").default} coords
 */
function createEdgeFadeGradient(id, edge, side, coords) {
    const zero =
        edge == "top"
            ? coords.y + side.distance
            : edge == "right"
              ? coords.x2 - side.distance
              : edge == "bottom"
                ? coords.y2 - side.distance
                : coords.x + side.distance;
    const horizontal = edge == "left" || edge == "right";
    const direction = edge == "top" || edge == "left" ? 1 : -1;
    const one = zero + direction * side.width;
    const gradient = createSvgElement("linearGradient", {
        id,
        gradientUnits: "userSpaceOnUse",
        x1: formatSvgNumber(horizontal ? zero : 0),
        y1: formatSvgNumber(horizontal ? 0 : zero),
        x2: formatSvgNumber(horizontal ? one : 0),
        y2: formatSvgNumber(horizontal ? 0 : one),
    });
    gradient.appendChild(
        createSvgElement("stop", {
            offset: 0,
            "stop-color": "black",
            "stop-opacity": 1,
        })
    );
    gradient.appendChild(
        createSvgElement("stop", {
            offset: 1,
            "stop-color": "black",
            "stop-opacity": 0,
        })
    );
    return gradient;
}
