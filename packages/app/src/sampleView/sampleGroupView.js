import { updateViewDataset } from "@genome-spy/core/view/viewMutationApi.js";
import LayerView from "@genome-spy/core/view/layerView.js";
import { contextMenu } from "../utils/ui/contextMenu.js";
import { iterateGroupHierarchy } from "./state/sampleSlice.js";
import templateResultToString from "../utils/templateResultToString.js";
import { showRetainGroupsByRankDialog } from "./groupDialogs/retainGroupsByRankDialog.js";
import { showRetainGroupsBySizeDialog } from "./groupDialogs/retainGroupsBySizeDialog.js";
import { faFilter, faObjectGroup } from "@fortawesome/free-solid-svg-icons";

const GROUP_COLUMN_WIDTH = { step: 24 };

/**
 * @extends {LayerView<import("../spec/view.js").AppLayerSpec>}
 */
export default class SampleGroupView extends LayerView {
    // Keep the group view visible for initialization until the first update.
    #groupDepth = 1;

    /**
     * @param {import("./sampleView.js").default} sampleView
     * @param {import("@genome-spy/core/view/containerView.js").default} sidebarView
     */
    constructor(sampleView, sidebarView) {
        /** @type {import("../spec/view.js").AppLayerSpec["layer"]} */
        const marks = [
            {
                title: "Group",
                mark: {
                    type: "rect",
                    clip: true,
                    color: "#e8e8e8",
                    cornerRadiusBottomLeft: 14,
                    cornerRadiusTopLeft: 14,
                },
            },
            {
                mark: {
                    type: "text",
                    clip: true,
                    angle: -90,
                    paddingY: 5,
                    tooltip: null,
                },
                encoding: {
                    text: { expr: "datum.title || datum.name" },
                },
            },
        ];

        /** @type {import("../spec/view.js").AppLayerSpec} */
        const spec = {
            name: "sample-groups",
            title: {
                text: "Groups",
                orient: "none",
            },
            configurableVisibility: true,

            width: GROUP_COLUMN_WIDTH,
            // TODO: Make step size, colors, font size, etc. configurable.

            datasets: { groups: [] },
            data: { name: "groups" },

            encoding: {
                // Structural group intervals share the App row camera with
                // plots and summaries, including viewports entirely in a gap.
                // Scroll changes only the scalar anchor, retaining encoded offsets.
                y: { value: { expr: "_sampleRowAnchor" } },
                y2: { value: { expr: "_sampleRowAnchor" } },
                yOffset: {
                    expr: "datum.startRank * _sampleRowStep + datum.firstLeaf * _sampleRowGap - _sampleRowSummaryHeight",
                    type: "quantitative",
                    scale: null,
                },
                y2Offset: {
                    expr: "datum.endRank * _sampleRowStep + datum.lastLeaf * _sampleRowGap",
                },
                x: {
                    field: "_depth",
                    type: "ordinal",
                    scale: {
                        align: 0,
                        paddingInner: 0.2272727,
                        paddingOuter: 0,
                    },
                    /*
                    axis: {
                        title: null
                        domain: false
                    }
                    */
                    axis: null,
                },
            },
            layer: marks,
        };

        super(
            spec,
            sampleView.context,
            sidebarView,
            sidebarView,
            "sample-groups"
        );

        this.sampleView = sampleView;

        this.addInteractionListener(
            "contextmenu",
            this.#handleContextMenu.bind(this)
        );
    }

    /**
     * @param {import("@genome-spy/core/utils/interaction.js").default} event
     */
    #handleContextMenu(event) {
        const foundPath = this.#findHoveredGroupPath();
        const level =
            foundPath?.length ?? this.#getGroupLevelAtPoint(event.point);

        if (!level) {
            event.mouseEvent.preventDefault();
            return;
        }

        contextMenu(
            {
                items: this.#buildContextMenuItems(level, foundPath),
            },
            event.mouseEvent
        );
    }

    /**
     * @returns {import("./state/sampleState.js").Group[] | undefined}
     */
    #findHoveredGroupPath() {
        const hover = this.context.getCurrentHover();

        if (!hover?.datum._rawGroup) {
            return undefined;
        }

        /** @type {import("./state/sampleState.js").Group} */
        const group = hover.datum._rawGroup;

        for (const path of iterateGroupHierarchy(
            this.sampleView.sampleHierarchy.rootGroup
        )) {
            if (path.at(-1) === group) {
                return path.slice(1);
            }
        }

        return undefined;
    }

    /**
     * @param {{ x: number }} point
     * @returns {number | undefined}
     */
    #getGroupLevelAtPoint(point) {
        const levelCount = this.sampleView.sampleHierarchy.groupMetadata.length;
        return getGroupLevelAtPosition(
            point.x - this.coords.x,
            this.coords.width,
            levelCount
        );
    }

    /**
     * @param {number} level
     * @param {import("./state/sampleState.js").Group[] | undefined} foundPath
     * @returns {import("../utils/ui/contextMenu.js").MenuItem[]}
     */
    #buildContextMenuItems(level, foundPath) {
        const sampleView = this.sampleView;
        const store = sampleView.provenance.store;
        const levelCount = sampleView.sampleHierarchy.groupMetadata.length;
        const hasMultipleGroupLevels = levelCount > 1;

        /**
         * @param {import("@reduxjs/toolkit").PayloadAction<any>} action
         * @param {string} [label]
         * @returns {import("../utils/ui/contextMenu.js").MenuItem}
         */
        const actionToItem = (action, label) => {
            const info = sampleView.provenance.getActionInfo(action);
            return {
                label: label ?? info.title,
                icon: info.icon,
                callback: () => store.dispatch(action),
            };
        };

        /** @type {import("../utils/ui/contextMenu.js").MenuItem[]} */
        const items = [
            {
                label: formatGroupLevelHeader(
                    this.#getAttributeTitles()[level],
                    level,
                    levelCount
                ),
                type: "header",
            },
        ];

        if (foundPath) {
            const group = foundPath.at(-1);
            const removeGroupAction = sampleView.actions.removeGroup({
                path: foundPath.map((group) => group.name),
            });
            items.push(
                actionToItem(
                    removeGroupAction,
                    formatRemoveGroupLabel(group.title ?? group.name)
                )
            );
        }

        items.push(
            {
                icon: faFilter,
                label: "Retain groups",
                submenu: [
                    {
                        icon: faFilter,
                        label: hasMultipleGroupLevels
                            ? "Ranked groups by size at this level..."
                            : "Ranked groups by size...",
                        callback: () =>
                            showRetainGroupsByRankDialog(sampleView, level),
                    },
                    {
                        icon: faFilter,
                        label: hasMultipleGroupLevels
                            ? "Groups by size threshold at this level..."
                            : "Groups by size threshold...",
                        callback: () =>
                            showRetainGroupsBySizeDialog(sampleView, level),
                    },
                ],
            },
            {
                ...actionToItem(
                    sampleView.actions.ungroup({ level }),
                    formatUngroupLabel(levelCount)
                ),
                icon: faObjectGroup,
            }
        );

        return items;
    }

    /**
     * @override
     */
    async initializeChildren() {
        await super.initializeChildren();
        this.registerSizeExpressions();
    }

    /**
     * @override
     */
    isConfiguredVisible() {
        return this.#groupDepth > 0 && super.isConfiguredVisible();
    }

    updateGroups() {
        const groups = (
            this.sampleView.locationManager.getLocations()?.groups ?? []
        ).filter(({ key }) => key.depth > 0);
        // The location manager orders groups by depth.
        this.#setGroupDepth(groups.at(-1)?.key.depth ?? 0);

        const attributeTitles = this.#getAttributeTitles();

        const data = groups.map(({ key }) => ({
            startRank: key.startRank,
            endRank: key.endRank,
            firstLeaf: key.firstLeaf,
            lastLeaf: key.lastLeaf,
            _depth: key.depth,
            _rawGroup: key.group,
            attribute: attributeTitles[key.depth],
            name: key.group.name,
            title: key.group.title,
            ...(key.group.generatedTitle
                ? { interval: key.group.generatedTitle }
                : {}),
            n: key.n,
        }));

        updateViewDataset(this, "groups", data);
    }

    /**
     * @param {number} depth
     */
    #setGroupDepth(depth) {
        const previousDepth = this.#groupDepth;
        if (depth === previousDepth) {
            return;
        }

        this.#groupDepth = depth;
        if (!depth || !previousDepth) {
            this.context.requestVisibilityRefresh?.();
        } else if (this.context.layoutMotion) {
            this.context.layoutMotion.requested = true;
        }
    }

    #getAttributeTitles() {
        const { groupMetadata } = this.sampleView.sampleHierarchy;
        const titles = groupMetadata.map(({ attribute }) => {
            const { title } =
                this.sampleView.compositeAttributeInfoSource.getAttributeInfo(
                    attribute
                );
            if (!title) return "unknown";
            return typeof title === "string"
                ? title
                : templateResultToString(title);
        });

        // Group depths start at one.
        return ["unknown", ...titles];
    }
}

/**
 * @param {number} x Position relative to the group view's left edge
 * @param {number} width Group view width
 * @param {number} levelCount Number of visible grouping levels
 * @returns {number | undefined}
 */
export function getGroupLevelAtPosition(x, width, levelCount) {
    if (levelCount < 1 || width <= 0 || x < 0 || x >= width) {
        return undefined;
    }

    return Math.floor((x / width) * levelCount) + 1;
}

/**
 * @param {string} attributeTitle
 * @param {number} level
 * @param {number} levelCount
 * @returns {string}
 */
export function formatGroupLevelHeader(attributeTitle, level, levelCount) {
    return levelCount > 1
        ? `${attributeTitle} (level ${level})`
        : attributeTitle;
}

/**
 * @param {string} groupTitle
 * @returns {string}
 */
export function formatRemoveGroupLabel(groupTitle) {
    return `Remove group ${groupTitle}`;
}

/**
 * @param {number} levelCount
 * @returns {string}
 */
export function formatUngroupLabel(levelCount) {
    return levelCount > 1 ? "Ungroup from this level" : "Ungroup";
}
