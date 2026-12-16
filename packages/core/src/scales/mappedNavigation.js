import { clampRange } from "vega-util";
import { endpointDirection } from "../view/neighborScale.js";
import { lerpSmooth } from "../utils/animator.js";
import { shallowArrayEquals } from "../utils/arrayUtils.js";
import { createMapping } from "./navigationMapping.js";
import ViewError from "../view/viewError.js";
import { isLayerSpec } from "../view/viewSpecGuards.js";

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
        const channels =
            /** @type {import("../spec/channel.js").PositionalChannel[]} */ (
                neighborScales.has("x") ? ["x", "x2"] : ["y", "y2"]
            );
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
                !r.hasMappableDomain() ||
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

        if (
            !options ||
            typeof options !== "object" ||
            !["linear", "monotone"].includes(options.interpolate ?? "monotone")
        )
            throw this.error("Expected linear or monotone interpolation.");
        this.cubic = options.interpolate !== "linear";
        const transition = options.transition;
        if (transition !== false) {
            if (transition && transition.type !== "lerp")
                throw this.error("Expected a lerp transition or false.");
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

    /** @param {string} message */
    error(message) {
        const error = new ViewError(
            "Invalid mapNavigation. " + message,
            this.unit
        );
        return error.withSpecLocation(this.unit.spec, ["mapNavigation"]);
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
    /** @type {Set<NavigationNode>} */
    const ordered = new Set();
    for (const view of plot.getLayoutAncestors().at(-1).getDescendants()) {
        if (plots.has(view)) ordered.add(plots.get(view));
    }
    const order = Array.from(ordered).sort(
        (a, b) => a.priority() - b.priority()
    );
    for (const [rank, node] of order.entries()) {
        node.reference = order[0];
        node.rank = rank;
    }
}

// Sequence only compares commands within the same connected component.
let sequence = 0;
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

    rank = 0;

    /** @type {Set<()=>void>} */
    #listeners = new Set();

    /** @param {()=>void} listener */
    subscribeTarget(listener) {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /** @param {number[]} raw */
    setTarget(raw) {
        this.raw = raw;
        const next = this.fit(raw);
        if (this.target && shallowArrayEquals(next, this.target)) return;
        this.target = next;
        if (this === this.reference)
            for (const listener of this.#listeners) listener();
    }

    get referenceScale() {
        return this.reference.resolution;
    }

    getTargetDomain() {
        return this.resolution.toComplexDomain(this.target ?? this.domain());
    }

    isZoomed() {
        return this.target
            ? !shallowArrayEquals(
                  this.target,
                  this.fit(this.resolution.navigationReset)
              )
            : this.resolution.isZoomed();
    }

    stamp = 0;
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

    /** @param {number[]} domain @param {boolean} snap @param {boolean} animated */
    drive(domain, snap, animated) {
        const stamp = ++sequence;
        this.walk(domain, (node, raw, edge) => {
            node.incoming = edge;
            node.stamp = stamp;
            node.setTarget(raw);
            if (node.animated && edge)
                node.resolution.applyMappedDomain(node.domain());
            node.animated = !edge && animated;
            if (!edge || animated) node.stop();
            else node.follow(snap ? undefined : edge);
        });
    }

    /** @param {boolean} finished */
    frame(finished) {
        if (!this.animated) return;
        this.walk(this.domain(), (node, raw, edge) => {
            if (edge) node.resolution.applyMappedDomain(node.fit(raw));
        });
        if (finished) this.animated = false;
    }

    /** Rejoin ready paths using the latest command. Equal stamps prefer the reference. */
    align() {
        let source = /** @type {NavigationNode} */ (this);
        for (const node of this.connected(true)) {
            if (
                node.stamp > source.stamp ||
                (node.stamp === source.stamp && node === this.reference)
            )
                source = node;
        }
        if (!source.stamp && source !== this.reference) return;
        // A shrinking extent may exclude the previous request completely.
        // Slide it into bounds without widening a sub-column raw projection.
        const interval = source.raw
            ? source.fit(source.raw, false)
            : source.fit(source.domain());
        source.walk(interval, (node, raw, edge) => {
            if (!node.motion) node.incoming = edge;
            node.stamp = source.stamp;
            node.setTarget(raw);
            if (node.motion && edge) node.follow(edge);
            else if (node.motion) return;
            else if (!shallowArrayEquals(node.domain(), node.target))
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
