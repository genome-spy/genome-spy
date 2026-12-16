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
            (typeof props.domain === "object" &&
                props.domain &&
                !Array.isArray(props.domain)) ||
            (Array.isArray(props.domain) && props.domain.length !== 2) ||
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
    const edge = new NavigationEdge(unit, resolutions, channels, options);
    unit.navigationEdge = edge;
    unit.registerDisposer(() => edge.dispose());
    unit.registerDisposer(unit.getDataReadout().observe(() => edge.read()));
}

/** @param {number[]} domain @param {number[]} extent @param {boolean} band */
function fit(domain, extent, band) {
    const [a, b] = domain;
    const width = Math.max(band ? 1 : 0, b - a);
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
    /** @param {Unit} unit @param {Resolution[]} resolutions @param {("x"|"x2"|"y"|"y2")[]} channels @param {Options} options */
    constructor(unit, resolutions, channels, options) {
        this.unit = unit;
        this.channels = channels;
        this.options = options;
        this.nodes = resolutions.map(
            (r) => r.navigation ?? new NavigationNode(r)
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
    }
    dispose() {
        for (const node of this.nodes) {
            node.edges.delete(this);
            if (!node.edges.size) node.resolution.navigation = undefined;
        }
    }
    read() {
        const data = this.unit.getDataReadout();
        this.columns = undefined;
        this.map = undefined;
        const count = data.getItemCount();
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
        this.refresh();
    }
    refresh() {
        if (
            !this.columns ||
            this.nodes.some((n) => !n.resolution.navigationReady)
        )
            return;
        const bounds = this.nodes.map((n, i) => {
            const extent = n.resolution.zoomExtent;
            if (extent.every(Number.isFinite) && extent[0] < extent[1])
                return extent;
            const column = this.columns[i];
            if (
                n.resolution.getResolvedScaleType() === "index" &&
                column.every((v, j) => v === j + 0.5)
            )
                return [0, column.length];
            throw invalid(
                this.unit,
                "Supply a finite zoom extent or complete dense index."
            );
        });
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
        this.nodes.forEach((n, i) => (n.extent = bounds[i]));
        const reference = this.nodes[0].reference();
        reference.drive(reference.domain());
    }
}

export class NavigationNode {
    /** @type {Set<NavigationEdge>} */
    edges = new Set();
    /** @type {number[]} */
    extent;
    /** @param {Resolution} resolution */
    constructor(resolution) {
        this.resolution = resolution;
        this.band = resolution.getResolvedScaleType() !== "linear";
    }
    domain() {
        return /** @type {number[]} */ (this.resolution.getDomain());
    }
    /** @returns {Set<NavigationNode>} */
    connected() {
        const nodes = new Set(/** @type {NavigationNode[]} */ ([this]));
        for (const node of nodes)
            for (const edge of node.edges)
                for (const other of edge.nodes) nodes.add(other);
        return nodes;
    }
    reference() {
        const nodes = Array.from(this.connected());
        return nodes.find((n) => n.resolution.name) ?? nodes[0];
    }
    /** @param {number[]} domain */
    fit(domain) {
        return this.extent ? fit(domain, this.extent, this.band) : domain;
    }
    /** @param {number[]} domain @param {NavigationEdge} [incoming] */
    drive(domain, incoming) {
        if (incoming) this.resolution.applyMappedDomain(this.fit(domain));
        for (const edge of this.edges) {
            if (edge === incoming || !edge.map) continue;
            const reverse = edge.nodes[1] === this;
            edge.nodes[reverse ? 0 : 1].drive(
                domain.map((x) => edge.map(x, reverse)),
                edge
            );
        }
    }
}
