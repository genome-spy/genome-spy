import { LitElement, css, html, nothing } from "lit";
import { formatValue } from "./formatters.js";
import { inspectorPanelStyles } from "./sharedStyles.js";

/**
 * @typedef {import("@genome-spy/core/debug/dataflowDebugSnapshot.js").DataflowDebugSnapshot} DataflowDebugSnapshot
 * @typedef {import("@genome-spy/core/debug/dataflowDebugSnapshot.js").DataflowDebugNode} DataflowDebugNode
 */

export class GsInspectorDataflowPanel extends LitElement {
    static properties = {
        snapshot: { attribute: false },
        selectedFlowNodeId: { attribute: false },
    };

    static styles = [
        inspectorPanelStyles,
        css`
            table {
                color: inherit;
                font: inherit;
            }
            td:first-child {
                overflow-wrap: anywhere;
            }
            td:last-child,
            th:last-child {
                text-align: right;
            }
        `,
    ];

    constructor() {
        super();
        /** @type {{ dataflow: DataflowDebugSnapshot }} */
        this.snapshot = {
            dataflow: {
                sourceIds: [],
                nodes: [],
                collectorCount: 0,
            },
        };
        /** @type {string | undefined} */
        this.selectedFlowNodeId = undefined;
    }

    render() {
        if (this.snapshot.dataflow.sourceIds.length === 0) {
            return html`
                <div class="single-panel">
                    <p class="empty">No dataflow has been built yet.</p>
                </div>
            `;
        }

        const selected = this.selectedFlowNodeId
            ? this.#getFlowNode(this.selectedFlowNodeId)
            : this.#getFlowNode(this.snapshot.dataflow.sourceIds[0]);

        return html`
            <div class="main">
                <div class="tree">
                    <p class="empty">
                        ${this.snapshot.dataflow.sourceIds.length} sources,
                        ${this.snapshot.dataflow.collectorCount} collectors
                    </p>
                    ${this.snapshot.dataflow.sourceIds.map((sourceId) =>
                        this.#renderFlowNode(this.#getFlowNode(sourceId), 0)
                    )}
                </div>
                <div class="details">
                    ${this.#renderFlowNodeDetails(selected)}
                </div>
            </div>
        `;
    }

    /**
     * @param {DataflowDebugNode} node
     * @param {number} depth
     * @returns {import("lit").TemplateResult}
     */
    #renderFlowNode(node, depth) {
        const selected = node.id === this.selectedFlowNodeId;
        let status;
        if (node.disposed) {
            status = "disposed";
        } else if (!node.initialized) {
            status = "new";
        } else if (!node.completed) {
            status = "incomplete";
        }

        return html`
            <button
                class=${[
                    "node",
                    selected ? "selected" : "",
                    status ? "warning" : "",
                ].join(" ")}
                style=${`padding-left: ${0.65 + depth * 1.1}rem`}
                @click=${() => this.#selectFlowNode(node.id)}
                @mouseenter=${() => this.#highlightView(node.viewId)}
                @mouseleave=${() => this.#highlightView(undefined)}
            >
                <span class="node-main">
                    ${node.childIds.length > 0 ? "v" : "-"} ${node.label}
                    ${
                        status
                            ? html`<span class="badge">${status}</span>`
                            : nothing
                    }
                </span>
                <span class="node-meta">out ${node.count}</span>
            </button>
            ${node.childIds.map(
                /**
                 * @param {string} childId
                 * @returns {import("lit").TemplateResult}
                 */
                (childId) =>
                    this.#renderFlowNode(this.#getFlowNode(childId), depth + 1)
            )}
        `;
    }

    /**
     * @param {DataflowDebugNode} node
     * @returns {import("lit").TemplateResult}
     */
    #renderFlowNodeDetails(node) {
        return html`
            <h2>${node.label}</h2>
            <dl>
                <dt>id</dt>
                <dd>${node.id}</dd>
                <dt>out count</dt>
                <dd>${node.count}</dd>
                <dt>children</dt>
                <dd>${node.childIds.length}</dd>
                <dt>completed</dt>
                <dd>${String(node.completed)}</dd>
                <dt>initialized</dt>
                <dd>${String(node.initialized)}</dd>
                <dt>disposed</dt>
                <dd>${String(node.disposed)}</dd>
                <dt>view</dt>
                <dd>
                    ${
                        node.viewId
                            ? html`<span
                                  class="linked"
                                  @click=${() => this.#selectView(node.viewId)}
                                  >${node.viewPath}</span
                              >`
                            : "-"
                    }
                </dd>
                <dt>domain-sensitive scales</dt>
                <dd>
                    ${
                        node.domainSensitiveScaleChannels.length
                            ? node.domainSensitiveScaleChannels.join(", ")
                            : "-"
                    }
                </dd>
            </dl>

            <h3>Params</h3>
            ${
                node.params
                    ? html`<pre>${formatValue(node.params)}</pre>`
                    : html`<p class="empty">No flow node parameters.</p>`
            }
            ${this.#renderFields(node.fields)}

            <h3>First Datum</h3>
            ${
                node.first
                    ? html`<pre class="flow-first">
${formatValue(node.first)}</pre>`
                    : html`<p class="empty">
                          ${
                              node.count > 0
                                  ? "No datum preview is available."
                                  : "No data was propagated."
                          }
                      </p>`
            }
        `;
    }

    /** @param {DataflowDebugNode["fields"]} fields */
    #renderFields(fields) {
        if (!fields) return nothing;
        const { available, loaded, complete, requested } = fields;
        const entries = [
            ["Schema", complete ? "Complete" : "Partial"],
            [
                "Available",
                available.join(", ") || (complete ? "None" : "Unknown"),
            ],
            ["Loaded", loaded.join(", ") || "None"],
        ];
        if (requested !== undefined) {
            entries.push([
                "Requested",
                requested === null
                    ? "Whole row"
                    : requested.map(formatFieldPath).join(", ") || "None",
            ]);
        }
        return html`
            <h3>Fields</h3>
            <dl>
                ${entries.map(
                    ([label, value]) =>
                        html`<dt>${label}</dt>
                            <dd>${value}</dd>`
                )}
            </dl>
            ${
                fields.storage?.length
                    ? html` <h3>Column storage</h3>
                          <table aria-label="Column storage">
                              <thead>
                                  <tr>
                                      <th>Field</th>
                                      <th>Type</th>
                                      <th>View bytes</th>
                                  </tr>
                              </thead>
                              <tbody>
                                  ${fields.storage.map(
                                      ({ field, type, bytes }) =>
                                          html` <tr>
                                              <td>${field}</td>
                                              <td>${type}</td>
                                              <td>
                                                  ${bytes?.toLocaleString() ?? "Unknown"}
                                              </td>
                                          </tr>`
                                  )}
                              </tbody>
                          </table>`
                    : nothing
            }
        `;
    }

    /**
     * @param {string} id
     * @returns {DataflowDebugNode}
     */
    #getFlowNode(id) {
        const node = this.snapshot.dataflow.nodes.find(
            (candidate) => candidate.id === id
        );
        if (!node) {
            throw new Error("Unknown inspector flow node: " + id);
        }
        return node;
    }

    /**
     * @param {string} flowNodeId
     */
    #selectFlowNode(flowNodeId) {
        this.selectedFlowNodeId = flowNodeId;
        this.dispatchEvent(
            new CustomEvent("select-flow-node", {
                detail: { flowNodeId },
                bubbles: true,
                composed: true,
            })
        );
    }

    /**
     * @param {string} viewId
     */
    #selectView(viewId) {
        this.dispatchEvent(
            new CustomEvent("select-view", {
                detail: { viewId },
                bubbles: true,
                composed: true,
            })
        );
    }

    /**
     * @param {string | undefined} viewId
     */
    #highlightView(viewId) {
        this.dispatchEvent(
            new CustomEvent("highlight-view", {
                detail: { viewId },
                bubbles: true,
                composed: true,
            })
        );
    }
}

/** @param {readonly string[]} path */
function formatFieldPath(path) {
    return path
        .map((key, index) =>
            /^[A-Za-z_$][\w$]*$/.test(key)
                ? (index ? "." : "") + key
                : "[" + JSON.stringify(key) + "]"
        )
        .join("");
}

customElements.define("gs-inspector-dataflow-panel", GsInspectorDataflowPanel);
