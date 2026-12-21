/*
 * mapNavigation synchronizes panning and zooming across independent scales.
 * For example, a genomic track and a matrix can show the same set of variants
 * even though one uses genomic positions and the other uses column indices.
 *
 * Each NavigationNode represents a scale resolution. Each NavigationEdge uses
 * the ordered pairs of positions in a connector's data to map intervals in
 * either direction between two nodes.
 *
 * A navigation request starts at the manipulated scale and propagates through
 * the tree of active mappings. Intermediate nodes apply their own limits
 * only for display and pass the original projection to the next node.
 * This prevents a minimum span of one matrix column from widening the
 * interval in another genomic track.
 *
 * Each tree has a stable reference scale for initialization, reset and
 * bookmarks, regardless of which scale was manipulated most recently.
 */
import { getOffsetProperty } from "../encoder/channels.js";
import { bisectLeft, bisectRight } from "d3-array";
import { collectConfiguredDomainExprRefs } from "./domainExpressions.js";
import { isViewportDomainRef } from "./domainPlanner.js";
import { clampRange } from "vega-util";
import { endpointDirection } from "../view/neighborScale.js";
import { lerpSmooth } from "../utils/animator.js";
import { shallowArrayEquals } from "../utils/arrayUtils.js";
import { createMapping } from "./navigationMapping.js";
import ViewError from "../view/viewError.js";
import { isLayerSpec } from "../view/viewSpecGuards.js";

/** @typedef {{duration:number,renderImmediately:boolean}} Interaction */
/** @typedef {import("./scaleResolution.js").default} Resolution */
/** @typedef {import("../view/unitView.js").default} Unit */
/** @typedef {import("../spec/view.js").NavigationMapping} Options */

/** @param {Unit} unit */
export function bindNavigation(unit) {
    if (!("mapNavigation" in unit.spec) || unit.spec.mapNavigation === false)
        return;
    const options = /** @type {true|Options} */ (unit.spec.mapNavigation);
    const edge = new NavigationEdge(unit, options === true ? {} : options);
    unit.navigationEdge = edge;
    unit.registerDisposer(() => edge.dispose());
    unit.registerDisposer(
        unit.getDataReadout().subscribeDomainChanges(() => edge.read())
    );
}

export class NavigationEdge {
    /** @type {Float64Array[]} */
    columns;

    /** @type {ReturnType<typeof createMapping>} */
    map;

    /** @param {Unit} unit @param {Options} options */
    constructor(unit, options) {
        this.unit = unit;
        // Neighbor binding already checked the concat, axis, and sibling slots.
        if (!unit.layoutParent || isLayerSpec(unit.layoutParent.spec))
            throw this.error(
                "Expected a direct unit child of vconcat or hconcat."
            );

        const { neighborScales, mark, context } = unit;

        /** @type {"x" | "y"} */
        this.axis = neighborScales.has("x") ? "x" : "y";

        /** @type {import("../spec/channel.js").PositionalChannel[]} */
        const channels = this.axis === "x" ? ["x", "x2"] : ["y", "y2"];
        const direction = endpointDirection(mark.encoding, channels[0]);
        if (direction === "below" || direction === "right") channels.reverse();
        this.channels = channels;
        this.nodes = channels.map((channel) => {
            const binding = neighborScales.get(channel);
            if (!binding) throw this.error("Borrow both neighboring scales.");
            const def = mark.encoding[channel];
            if (
                !("field" in def || "chrom" in def) ||
                "condition" in def ||
                "band" in def ||
                "offset" in def
            )
                throw this.error(
                    "Use unconditional fields at default band centers."
                );
            const r = binding.resolution;
            const { type, props } = r.getScale();
            if (
                !r.isZoomable() ||
                !["index", "locus", "linear"].includes(type) ||
                r.hasGroupingGaps() ||
                r.getLinkedSelectionDomainInfo() ||
                props.domainMid !== undefined ||
                r.domainSources.some(
                    ({ domain }) =>
                        isViewportDomainRef(domain) ||
                        collectConfiguredDomainExprRefs(domain).length ||
                        (Array.isArray(domain) && domain.length !== 2)
                ) ||
                props.padding ||
                props.paddingInner ||
                props.paddingOuter ||
                (props.align ?? 0.5) !== 0.5
            )
                throw this.error(
                    "Expected zoomable linear, index or locus scales without grouping, padding or domain expressions."
                );
            return r.navigation ?? new NavigationNode(r, context.animator);
        });
        const [left, right] = this.nodes;
        if (left.resolution === right.resolution || left.connected().has(right))
            throw this.error("Expected two independently navigable scales.");

        this.cubic = options.interpolate !== "linear";
        const { transition } = options;
        if (transition !== false) {
            const half = transition?.halfLife ?? { center: 28, span: 83 };
            this.timing =
                typeof half === "number" ? { center: half, span: half } : half;
            const { center, span } = this.timing;
            if (![center, span].every((v) => Number.isFinite(v) && v > 0))
                throw this.error("Half-lives must be positive finite numbers.");
        }

        const lazy = context.columnarBinding
            .sourceDependencies(unit)
            .some(({ view }) => view.spec.data && "lazy" in view.spec.data);
        if (lazy || unit.getDomainSensitiveScaleChannels().size)
            throw this.error(
                "Use a complete, viewport-independent correspondence table."
            );
        for (const node of this.nodes) {
            node.edges.add(this);
            node.resolution.navigation = node;
        }
        selectReference(left);
    }

    /** The control points of straight and diagonal links stay inside the endpoint
     * rectangle. Keep the entire interval between the two displayed slices, since
     * a link can cross the viewport with both ends outside it.
     * @param {number} count
     * @returns {[number,number] | undefined}
     */
    getRange(count) {
        const { unit, map, columns, channels, nodes } = this;
        if (
            !map ||
            columns[0].length !== count ||
            !unit.layoutCoords ||
            unit.getMarkType() !== "link"
        )
            return;
        const { encoding, properties } = unit.mark;
        const props = /** @type {import("../spec/mark.js").LinkProps} */ (
            properties
        );
        const size = constantValue(encoding.size);
        if (
            props.clip !== true ||
            props.clamp ||
            (props.linkShape !== "diagonal" && props.linkShape !== "line") ||
            typeof size !== "number" ||
            typeof props.minPickingSize !== "number" ||
            unit.usesSampleFacetRendering()
        )
            return;

        const length =
            unit.layoutCoords[this.axis === "x" ? "width" : "height"];
        if (!(length > 0)) return;
        const padding = (Math.max(size, props.minPickingSize) + 4) / length;
        let start = count,
            end = 0;
        for (let i = 0; i < 2; i++) {
            const scale = nodes[i].resolution.getScale();
            const offset = encoding[getOffsetProperty(channels[i])];
            if (
                (offset && constantValue(offset) !== 0) ||
                scale.props.clamp ||
                scale.props.reverse
            )
                return;
            const [lo, hi] = /** @type {number[]} */ (scale.domain());
            const margin = (hi - lo) * padding;
            start = Math.min(start, bisectLeft(columns[i], lo - margin));
            end = Math.max(end, bisectRight(columns[i], hi + margin));
        }
        return [start, end];
    }

    /** @param {import("../view/layout/point.js").default} point */
    getZoomResolution(point) {
        // Nodes follow physical order even when the channels are reversed.
        const p = this.unit.layoutCoords.normalizePoint(point.x, point.y);
        const side = this.axis === "x" ? p.y : p.x;
        return this.nodes[side < 0.5 ? 0 : 1].resolution;
    }

    /** @param {string} message */
    error(message) {
        const { unit } = this;
        const error = new ViewError(`Invalid mapNavigation. ${message}`, unit);
        return error.withSpecLocation(unit.spec, ["mapNavigation"]);
    }

    dispose() {
        this.suspend();
        for (const node of this.nodes) node.edges.delete(this);
        for (const node of this.nodes) {
            if (!node.edges.size) node.resolution.navigation = undefined;
            else selectReference(node);
        }
        this.unit.navigationEdge = undefined;
    }

    // Stop only the downstream branch. Other followers may still be easing
    // toward a driver on their side of the disconnected edge.
    suspend() {
        this.map = undefined;
        this.columns = undefined;
        for (const node of this.nodes) {
            if (!node.edges.values().some((edge) => edge.map))
                node.setExtent(undefined);
            if (node.incoming === this) {
                for (const other of node.connected(true)) {
                    other.stop();
                    other.incoming = undefined;
                }
            }
        }
    }

    read() {
        const { unit, channels, nodes } = this;
        const data = unit.getDataReadout();
        const count = data.getItemCount();
        if (!count) return this.suspend();
        const previous = this.map;
        this.map = undefined;
        try {
            for (const id of data.getFacetIds())
                if (id) throw this.error("Faceted connectors are unsupported.");
            const [a, b] = channels.map((c) => unit.getDataAccessor(c));
            const columns = channels.map(() => new Float64Array(count));
            let i = 0;
            /** @param {number} k @param {unknown} value */
            const put = (k, value) => {
                const column = columns[k];
                const channel = channels[k];
                if (typeof value !== "number" || !Number.isFinite(value))
                    throw this.error(
                        `Expected a finite ${channel} at row ${i + 1}.`
                    );
                column[i] = nodes[k].band ? Math.floor(value) + 0.5 : value;
                if (i && column[i] <= column[i - 1])
                    throw this.error(
                        `Expected increasing ${channel} positions at row ${i + 1}.`
                    );
            };
            // Returning no match skips row materialization.
            /** @type {(x:unknown,y:unknown)=>undefined} */
            const readPair = (x, y) => {
                put(0, x);
                put(1, y);
                i++;
            };
            data.visitMatchingFacetRows(undefined, a, b, readPair, () => {});
            if (count < 2) return this.suspend();
            this.columns = columns;
            if (this.refresh(previous)) nodes[0].align();
        } catch (error) {
            this.suspend();
            throw error;
        }
    }

    /** @param {ReturnType<typeof createMapping>} [previous] */
    refresh(previous = this.map) {
        const { nodes, columns } = this;
        // Explicit raster bounds are ready even without a collector domain.
        if (
            !columns ||
            nodes.some((n) => !n.resolution.getFullExtentRef().get().ready)
        )
            return false;

        const bounds = nodes.map(({ resolution, edges }, i) => {
            const extent = resolution.configuredZoomExtent;
            const finite = extent.every(Number.isFinite);
            if (finite && extent[0] < extent[1]) return extent;
            const column = columns[i];
            if (
                resolution.getResolvedScaleType() !== "index" ||
                finite ||
                (!this.map && !column.every((v, j) => v === j + 0.5))
            )
                throw this.error(
                    "Supply a finite zoom extent or complete dense index."
                );
            for (const edge of edges)
                if (
                    edge !== this &&
                    edge.map &&
                    edge.columns[0].length !== column.length
                )
                    throw this.error(
                        "Conflicting dense index extents on a shared scale."
                    );
            return [0, column.length];
        });

        this.map = undefined;
        const forward =
            previous && nodes[0].connected(true).has(nodes[0].reference);
        try {
            this.map = createMapping(columns, bounds, this.cubic);
        } catch (error) {
            throw this.error(error.message);
        }
        nodes.forEach((n, i) => n.setExtent(bounds[i]));
        // Preserve a moving window when its rank system changes.
        const changed = nodes[forward ? 1 : 0];
        if (previous && changed.motion) {
            const rebased = changed
                .domain()
                .map((x) => this.map(previous(x, forward), !forward));
            changed.resolution.applyMappedDomain(changed.fit(rebased));
        }
        return true;
    }
}

/** Choose a stable reference in authored plot order, independent of load order.
 * @param {NavigationNode} root */
function selectReference(root) {
    /** @type {Map<import("../view/view.js").default, NavigationNode>} */
    const plots = new Map();
    for (const node of root.connected()) {
        for (const edge of node.edges) {
            const channel = edge.channels[edge.nodes.indexOf(node)];
            plots.set(edge.unit.neighborScales.get(channel).target, node);
        }
    }
    const [plot] = plots.keys();
    /** @type {NavigationNode} */
    let reference;
    for (const view of plot.getLayoutAncestors().at(-1).getDescendants()) {
        const node = plots.get(view);
        if (node && (!reference || node.priority() < reference.priority()))
            reference = node;
    }
    for (const node of plots.values()) node.reference = reference;
}

export class NavigationNode {
    /** @type {Set<NavigationEdge>} */
    edges = new Set();

    /** @type {number[]} */
    extent;

    /** @type {NavigationNode} */
    reference;

    /** Projection before applying this plot's minimum span. @type {number[]} */
    raw;

    /** @type {number[]} */
    target;

    /** @type {NavigationEdge | undefined} */
    incoming;

    /** @type {{center:number,span:number}} */
    motion;

    /** @param {number[]} raw */
    setTarget(raw) {
        this.raw = raw;
        this.target = this.fit(raw);
    }

    get followerOf() {
        return this === this.reference ? undefined : this.reference.resolution;
    }

    getTargetDomain() {
        return this.resolution.toComplexDomain(this.target ?? this.domain());
    }

    /** Restore the saved target without easing followers.
     * @param {Parameters<Resolution["normalizeInterval"]>[0]} domain */
    restore(domain) {
        const { resolution } = this;
        return resolution.navigateMapped(resolution.normalizeInterval(domain));
    }

    reset() {
        const { resolution } = this.reference;
        const changed = resolution.isZoomed();
        void resolution.navigateMapped(resolution.navigationReset);
        return changed;
    }

    isZoomed() {
        if (!this.target) return this.resolution.isZoomed();
        const reset = this.fit(this.resolution.navigationReset);
        return !shallowArrayEquals(this.target, reset);
    }

    lastTime = 0;
    animated = false;

    /** @param {Resolution} resolution @param {import("../utils/animator.js").default} animator */
    constructor(resolution, animator) {
        this.resolution = resolution;
        this.animator = animator;
        this.band = resolution.getResolvedScaleType() !== "linear";
    }

    /** @param {number[]|undefined} extent */
    setExtent(extent) {
        if (!shallowArrayEquals(this.extent ?? [], extent ?? [])) {
            this.extent = extent;
            this.resolution.publishZoom();
        }
    }

    // All incident mappings must use the new extent before propagation.
    refresh() {
        const extent = this.resolution.configuredZoomExtent;
        const rebuild =
            this.extent &&
            extent.every(Number.isFinite) &&
            !shallowArrayEquals(extent, this.extent);
        let changed = false;
        for (const edge of this.edges)
            if ((rebuild || !edge.map) && edge.refresh()) changed = true;
        if (changed) this.align();
    }

    priority() {
        const { name, implicitName } = this.resolution;
        return !name ? 2 : name === implicitName ? 1 : 0;
    }

    domain() {
        return /** @type {number[]} */ (this.resolution.getDomain());
    }

    /** @param {boolean} [readyOnly] @returns {Set<NavigationNode>} */
    connected(readyOnly = false) {
        const nodes = new Set(/** @type {NavigationNode[]} */ ([this]));
        for (const node of nodes)
            for (const edge of node.edges) {
                if (readyOnly && !edge.map) continue;
                for (const other of edge.nodes) nodes.add(other);
            }
        return nodes;
    }

    /** @param {number[]} domain @param {boolean} [band] */
    fit(domain, band = this.band) {
        if (!this.extent) return domain;
        const [min, max] = this.extent;
        const [a, b] = domain;
        if (band && b - a < 1) {
            const center = (a + b) / 2;
            return clampRange([center - 0.5, center + 0.5], min, max);
        }
        return a >= min && b <= max ? domain : clampRange(domain, min, max);
    }

    /** Walk a tree once, passing the raw projection through intermediate plots.
     * @param {number[]} domain
     * @param {(node:NavigationNode,projection:number[],edge?:NavigationEdge)=>void} visit
     * @param {NavigationEdge} [incoming] */
    walk(domain, visit, incoming) {
        visit(this, domain, incoming);
        for (const edge of this.edges) {
            if (edge === incoming || !edge.map) continue;
            const reverse = edge.nodes[1] === this;
            edge.nodes[reverse ? 0 : 1].walk(
                domain.map((x) => edge.map(x, reverse)),
                visit,
                edge
            );
        }
    }

    /** @param {number[]} domain @param {Interaction} [interaction] */
    drive(domain, interaction) {
        const [lo, hi] = domain;
        if (domain.length !== 2 || !domain.every(Number.isFinite) || !(lo < hi))
            throw new Error(
                "Mapped navigation requires a finite, increasing interval."
            );
        const fitted = this.fit([lo, hi]);
        const animated = interaction?.duration > 0;
        const smooth = interaction && !interaction.renderImmediately;
        this.walk(fitted, (node, raw, edge) => {
            node.incoming = edge;
            node.setTarget(raw);
            if (node.animated && edge)
                node.resolution.applyMappedDomain(node.domain());
            node.animated = !edge && animated;
            if (!edge || animated) node.stop();
            else node.follow(smooth ? edge : undefined);
        });
        return this.resolution.applyMappedDomain(fitted, interaction);
    }

    /** @param {boolean} finished */
    frame(finished) {
        if (!this.animated) return;
        this.walk(this.domain(), (node, raw, edge) => {
            if (edge) node.resolution.applyMappedDomain(node.fit(raw));
        });
        if (finished) this.animated = false;
    }

    // A disconnected follower can navigate locally until the reference reaches it again.
    align() {
        const source = this.reference;
        if (this !== source && !this.connected(true).has(source)) return;
        // A shrinking extent may exclude the previous request completely.
        // Slide it into bounds without widening a sub-column raw projection.
        const interval = source.raw
            ? source.fit(source.raw, false)
            : source.fit(source.domain());
        source.walk(interval, (node, raw, edge) => {
            node.setTarget(raw);
            // Scheduled damping reads the new target on its next frame.
            if (node.motion || (node.animated && !edge)) return;
            node.incoming = edge;
            if (
                !node.animated &&
                shallowArrayEquals(node.domain(), node.target)
            )
                return;
            node.animated = false;
            node.follow();
        });
    }

    stop() {
        if (this.motion) this.animator.cancelTransition(this.tick);
        this.motion = undefined;
    }

    /** @param {NavigationEdge} [edge] */
    follow(edge) {
        if (
            !edge?.timing ||
            !this.animator.transitionsEnabled ||
            !(this.target[1] > this.target[0]) ||
            globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ) {
            this.stop();
            this.resolution.applyMappedDomain(this.target);
            return;
        }
        if (!this.motion) {
            this.lastTime = performance.now();
            this.animator.requestTransition(this.tick);
        }
        this.motion = edge.timing;
    }

    /** @param {number} now */
    tick = (now) => {
        if (!this.motion) return;
        const dt = Math.max(0, now - this.lastTime);
        this.lastTime = now;
        const [a, b] = this.domain(),
            [c, d] = this.target;
        if (!(b > a)) return this.follow();
        const goal = (c + d) / 2;
        const center = lerpSmooth((a + b) / 2, goal, dt, this.motion.center);
        const width = Math.exp(
            lerpSmooth(Math.log(b - a), Math.log(d - c), dt, this.motion.span)
        );
        if (
            Math.abs(width - (d - c)) + Math.abs(center - goal) <
            Math.max((d - c) * 0.0001, Math.abs(center) * Number.EPSILON * 4)
        ) {
            this.follow();
        } else {
            this.resolution.applyMappedDomain(
                this.fit([center - width / 2, center + width / 2])
            );
            this.animator.requestTransition(this.tick);
        }
    };
}

/** @param {import("../spec/channel.js").ChannelDef} def */
function constantValue(def) {
    if (def && "value" in def && !("condition" in def)) return def.value;
}
