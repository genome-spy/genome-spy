import { lerpSmooth } from "../utils/animator.js";
import { shallowArrayEquals } from "../utils/arrayUtils.js";
import { createMapping } from "./navigationMapping.js";
import ViewError from "../view/viewError.js";
import { isHConcatSpec, isVConcatSpec } from "../view/viewSpecGuards.js";

/** @typedef {import("./scaleResolution.js").default} Resolution */
/** @typedef {import("../view/unitView.js").default} Unit */
/** @typedef {import("../spec/view.js").NavigationMapping} Options */

/** @param {Unit} unit @param {string} message */
function invalid(unit, message) {
    return new ViewError(
        "Invalid mapNavigation. " + message,
        unit
    ).withSpecLocation(unit.spec, ["mapNavigation"]);
}

/** @param {Unit} unit */
export function bindNavigation(unit) {
    if (!("mapNavigation" in unit.spec) || unit.spec.mapNavigation === false)
        return;
    const parent = unit.layoutParent;
    const vertical = parent && isVConcatSpec(parent.spec);
    if (!parent || (!vertical && !isHConcatSpec(parent.spec)))
        throw invalid(
            unit,
            "Expected a direct unit child of vconcat or hconcat."
        );
    const axis = vertical ? "x" : "y";
    const second = vertical ? "x2" : "y2";
    const a = unit.neighborScales.get(axis),
        b = unit.neighborScales.get(second);
    if (!a || !b || a.resolution === b.resolution)
        throw invalid(
            unit,
            "Borrow opposite neighbors on " + axis + " and " + second + "."
        );
    const channels = /** @type {("x"|"x2"|"y"|"y2")[]} */ ([axis, second]);
    const resolutions = [a.resolution, b.resolution];
    const children = /** @type {import("../view/concatView.js").default} */ (
        parent
    ).children;
    if (!children.includes(unit))
        throw invalid(unit, "A connector must occupy a concat slot.");
    if (children.indexOf(a.target) > children.indexOf(b.target)) {
        channels.reverse();
        resolutions.reverse();
    }
    for (const [i, r] of resolutions.entries()) {
        const def = unit.mark.encoding[channels[i]];
        if (
            !("field" in def || "chrom" in def) ||
            "condition" in def ||
            "band" in def ||
            "offset" in def
        )
            throw invalid(
                unit,
                "Expected unconditional fields at default band centers."
            );
        const scale = r.getScale();
        const props = scale.props;
        if (
            !r.isZoomable() ||
            !["index", "locus", "linear"].includes(scale.type) ||
            r.hasGroupingGaps() ||
            r.getLinkedSelectionDomainInfo() ||
            !r.hasMappableDomain() ||
            props.padding ||
            props.paddingInner ||
            props.paddingOuter ||
            (props.align != null && props.align !== 0.5)
        )
            throw invalid(
                unit,
                "Expected zoomable linear, index or locus scales without grouping, padding or domain expressions."
            );
    }
    const options = /** @type {Options} */ (
        unit.spec.mapNavigation === true ? {} : unit.spec.mapNavigation
    );
    if (
        !options ||
        typeof options !== "object" ||
        !["linear", "monotone"].includes(options.interpolate ?? "monotone") ||
        (options.transition && options.transition.type !== "lerp")
    )
        throw invalid(
            unit,
            "Expected linear or monotone interpolation and a lerp transition or false."
        );
    if (
        unit.getDomainSensitiveScaleChannels().size ||
        unit.context.columnarBinding.sourceDependencies(unit).some((source) => {
            const data = source.view.spec.data;
            return data && "lazy" in data;
        })
    )
        throw invalid(
            unit,
            "Use a complete, viewport-independent correspondence table."
        );
    const edge = new NavigationEdge(unit, resolutions, channels, options);
    unit.navigationEdge = edge;
    unit.registerDisposer(() => edge.dispose());
    unit.registerDisposer(
        unit.getDataReadout().subscribeDomainChanges(() => edge.read())
    );
}

/** @param {number[]} domain @param {number[]} extent @param {boolean} band */
function fit(domain, extent, band) {
    const [a, b] = domain;
    const width = Math.max(band ? 1 : 0, b - a);
    if (width === b - a && a >= extent[0] && b <= extent[1]) return domain;
    if (width >= extent[1] - extent[0]) return extent.slice();
    const start = Math.max(
        extent[0],
        Math.min(extent[1] - width, a + (b - a - width) / 2)
    );
    return [start, start + width];
}

export class NavigationEdge {
    /** @type {Float64Array[]} */
    columns;

    /** @type {ReturnType<typeof createMapping>} */
    map;

    /** Bounds used to build this edge, independent of other incident edges.
     * @type {number[][]} */
    bounds;

    /** @param {Unit} unit @param {Resolution[]} resolutions @param {("x"|"x2"|"y"|"y2")[]} channels @param {Options} options */
    constructor(unit, resolutions, channels, options) {
        this.unit = unit;
        this.channels = channels;
        this.options = options;
        const t = options.transition;
        const half = t && t.halfLife;
        this.timing =
            t === false
                ? undefined
                : typeof half === "number"
                  ? { center: half, span: half }
                  : (half ?? { center: 28, span: 83 });
        if (
            this.timing &&
            [this.timing.center, this.timing.span].some(
                (v) => !Number.isFinite(v) || v <= 0
            )
        )
            throw invalid(unit, "Half-lives must be positive finite numbers.");
        this.nodes = resolutions.map(
            (r) => r.navigation ?? new NavigationNode(r, unit.context.animator)
        );
        if (this.nodes[0].connected().has(this.nodes[1]))
            throw invalid(
                unit,
                "A navigation path already connects these scales."
            );
        for (const node of this.nodes) {
            node.edges.add(this);
            node.resolution.navigation = node;
        }
        selectReference(this.nodes[0]);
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
        this.bounds = undefined;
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
        try {
            this.readPairs();
        } catch (error) {
            this.suspend();
            throw error;
        }
    }

    readPairs() {
        const data = this.unit.getDataReadout();
        this.columns = undefined;
        const previous = this.map;
        this.map = undefined;
        const count = data.getItemCount();
        if (count < 2) this.suspend();
        if (!count) return;
        for (const id of data.getFacetIds())
            if (id)
                throw invalid(this.unit, "Faceted connectors are unsupported.");
        const [a, b] = this.channels.map((c) => this.unit.getDataAccessor(c));
        const values = [new Float64Array(count), new Float64Array(count)];
        let i = 0;
        data.visitMatchingFacetRows(
            undefined,
            a,
            b,
            (x, y) => {
                for (let k = 0; k < 2; k++) {
                    const v = k ? y : x;
                    const column = values[k];
                    if (typeof v !== "number" || !Number.isFinite(v))
                        throw invalid(
                            this.unit,
                            "Expected a finite " +
                                this.channels[k] +
                                " at row " +
                                (i + 1)
                        );
                    column[i] = this.nodes[k].band ? Math.floor(v) + 0.5 : v;
                    if (i && column[i] <= column[i - 1])
                        throw invalid(
                            this.unit,
                            `Expected increasing ${this.channels[k]} positions at rows ${i} and ${i + 1}.`
                        );
                }
                i++;
                return /** @type {undefined} */ (undefined);
            },
            () => {}
        );
        if (count < 2) return;
        this.columns = values;
        if (this.refresh(previous)) this.nodes[0].align();
    }
    /** @param {ReturnType<typeof createMapping>} [previous] */
    refresh(previous) {
        if (
            !this.columns ||
            this.nodes.some((n) => !n.resolution.navigationReady)
        )
            return;
        const bounds = this.nodes.map((n, i) => {
            const extent = n.resolution.configuredZoomExtent;
            if (extent.every(Number.isFinite) && extent[0] < extent[1])
                return extent;
            const column = this.columns[i];
            if (
                n.resolution.getResolvedScaleType() === "index" &&
                (!Number.isFinite(extent[0]) || !Number.isFinite(extent[1])) &&
                (this.map || column.every((v, j) => v === j + 0.5))
            ) {
                const limit = [0, column.length];
                for (const other of n.edges) {
                    if (
                        other !== this &&
                        other.map &&
                        !shallowArrayEquals(
                            other.bounds[other.nodes.indexOf(n)],
                            limit
                        )
                    )
                        throw invalid(
                            this.unit,
                            "Conflicting dense index extents on a shared scale."
                        );
                }
                return limit;
            }
            throw invalid(
                this.unit,
                "Supply a finite zoom extent or complete dense index."
            );
        });
        if (
            this.map &&
            bounds.every((extent, i) =>
                shallowArrayEquals(extent, this.bounds[i])
            )
        )
            return false;
        previous ??= this.map;
        this.map = undefined;
        const forward = this.nodes[0]
            .connected(true)
            .has(this.nodes[0].reference);
        const changed = this.nodes[forward ? 1 : 0];
        try {
            this.map = createMapping(
                this.columns[0],
                this.columns[1],
                bounds,
                this.options.interpolate !== "linear"
            );
        } catch (error) {
            throw invalid(this.unit, error.message);
        }
        this.bounds = bounds;
        this.nodes.forEach((n, i) => n.setExtent(bounds[i]));
        // Preserve a moving window when its rank system changes.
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
    const nodes = root.connected();
    const plot = root.edges.values().next().value.unit;
    const views = plot.getLayoutAncestors().at(-1).getDescendants();
    const order = Array.from(nodes).sort(
        (a, b) => a.priority() - b.priority() || a.order(views) - b.order(views)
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
        return this.target
            ? this.resolution.toComplexDomain(this.target)
            : this.resolution.getComplexDomain();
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
        let changed = false;
        for (const edge of this.edges) if (edge.refresh()) changed = true;
        if (changed) this.align();
    }

    priority() {
        return this.resolution.name
            ? this.resolution.implicitName === this.resolution.name
                ? 1
                : 0
            : 2;
    }

    /** @param {import("../view/view.js").default[]} views */
    order(views) {
        let first = Infinity;
        for (const edge of this.edges) {
            const channel = edge.channels[edge.nodes.indexOf(this)];
            first = Math.min(
                first,
                views.indexOf(edge.unit.neighborScales.get(channel).target)
            );
        }
        return first;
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

    /** @param {number[]} domain */
    fit(domain) {
        return this.extent ? fit(domain, this.extent, this.band) : domain;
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
            ? fit(source.raw, source.extent, false)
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
        const center = lerpSmooth(
            (a + b) / 2,
            (c + d) / 2,
            dt,
            this.motion.center
        );
        const width = Math.exp(
            lerpSmooth(Math.log(b - a), Math.log(d - c), dt, this.motion.span)
        );
        if (
            Math.abs(width - (d - c)) + Math.abs(center - (c + d) / 2) <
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
