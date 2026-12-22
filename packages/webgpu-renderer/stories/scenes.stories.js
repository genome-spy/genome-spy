import { renderScene } from "./sceneRunner.js";
import runOrientationScene from "../examples/orientationScene.js";
import runBasicScene from "../examples/basicScene.js";
import runHatchScene from "../examples/hatchScene.js";
import runBarScene from "../examples/barScene.js";
import runPointScene from "../examples/pointScene.js";
import runPathPointScene from "../examples/pathPointScene.js";
import runPathTextScene from "../examples/pathTextScene.js";
import runTextEffectsScene from "../examples/textEffectsScene.js";
import runThresholdScene from "../examples/thresholdScene.js";
import runPiecewiseScene from "../examples/piecewiseScene.js";
import runIndexGapScene from "../examples/indexGapScene.js";
import runBandGapScene from "../examples/bandGapScene.js";
import runRectClampingScene from "../examples/rectClampingScene.js";
import runIndexScene from "../examples/indexScene.js";
import runRuleScene, { ruleDefaults } from "../examples/ruleScene.js";
import runRibbonScene from "../examples/ribbonScene.js";
import runLinkScene from "../examples/linkScene.js";
import runOrthogonalLinkScene from "../examples/orthogonalLinkScene.js";
import runArrowScene from "../examples/arrowScene.js";
import runTextScene from "../examples/textScene.js";
import runRangedTextScene from "../examples/rangedTextScene.js";
import runSelectionPredicateScene from "../examples/selectionPredicateScene.js";
import runRasterScene from "../examples/rasterScene.js";
import runRasterImagesScene from "../examples/rasterImagesScene.js";
import runConditionalOrderScene from "../examples/conditionalOrderScene.js";
import runGroupScene from "../examples/groupScene.js";
import {
    runIndexedPlacementScene,
    runRepeatedPlacementScene,
} from "../examples/placementScene.js";

export default {
    title: "WebGPU Renderer/Scenes",
    parameters: {
        layout: "fullscreen",
    },
};

const formatArgs = (args) => {
    if (!args || Object.keys(args).length === 0) {
        return "";
    }
    return JSON.stringify(args, null, 2);
};

const withSource = (runnerName, args, story) => {
    const snippetArgs = formatArgs(args);
    const code = snippetArgs
        ? `renderScene(${runnerName}, ${snippetArgs});`
        : `renderScene(${runnerName});`;
    return {
        ...story,
        parameters: {
            ...story.parameters,
            docs: {
                ...story.parameters?.docs,
                source: {
                    code,
                },
            },
        },
    };
};

export const Basic = withSource("runBasicScene", null, {
    render: (args) => renderScene(runBasicScene, args),
});

export const Hatch = withSource("runHatchScene", null, {
    args: { opacity: 1, strokeAlign: 1, strokeOpacity: 1, cornerRadius: 0 },
    argTypes: {
        opacity: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
        strokeAlign: {
            control: {
                type: "select",
                labels: { 0: "inside", 1: "center", 2: "outside" },
            },
            options: [0, 1, 2],
        },
        strokeOpacity: {
            control: { type: "range", min: 0, max: 1, step: 0.05 },
        },
        cornerRadius: { control: { type: "range", min: 0, max: 20, step: 1 } },
    },
    render: (args) => renderScene(runHatchScene, args),
});

export const Bars = withSource("runBarScene", null, {
    name: "Bars prepared in a worker (click to reverse)",
    render: (args) => renderScene(runBarScene, args),
});

export const PositionClamping = withSource(
    "runRectClampingScene",
    { clamp: "both" },
    {
        args: { clamp: "both" },
        argTypes: {
            clamp: { control: "select", options: ["none", "x", "y", "both"] },
        },
        render: (args) => renderScene(runRectClampingScene, args),
    }
);

const pointStrokeControls = {
    opacity: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
    strokeAlign: {
        control: {
            type: "select",
            labels: { 0: "inside", 1: "center", 2: "outside" },
        },
        options: [0, 1, 2],
    },
    strokeOpacity: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
};

export const Points = withSource("runPointScene", null, {
    args: { opacity: 1, strokeAlign: 1, strokeOpacity: 1 },
    argTypes: pointStrokeControls,
    render: (args) => renderScene(runPointScene, args),
});

export const PathPoints = withSource(
    "runPathPointScene",
    { backend: "wgsl", opacity: 1 },
    {
        args: {
            backend: "wgsl",
            opacity: 1,
            strokeAlign: 1,
            strokeOpacity: 0.5,
        },
        argTypes: {
            ...pointStrokeControls,
            backend: {
                control: "select",
                options: ["wgsl", "msdfgen"],
                description:
                    "Atlas generator. msdfgen is a downloaded development oracle.",
            },
        },
        render: (args) => renderScene(runPathPointScene, args),
    }
);

export const PathText = withSource("runPathTextScene", null, {
    render: () => renderScene(runPathTextScene),
});

export const TextEffects = withSource(
    "runTextEffectsScene",
    {
        size: 64,
        angle: -6,
        fill: "#f7f8ff",
        fillOpacity: 1,
        outlineColor: "#14213d",
        outlineWidth: 4,
        outlineOpacity: 1,
        shadowColor: "#2457ff",
        shadowOpacity: 0.55,
        shadowBlur: 7,
        shadowOffsetX: 5,
        shadowOffsetY: 7,
        background: "#ffffff",
    },
    {
        args: {
            size: 64,
            angle: -6,
            fill: "#f7f8ff",
            fillOpacity: 1,
            outlineColor: "#14213d",
            outlineWidth: 4,
            outlineOpacity: 1,
            shadowColor: "#2457ff",
            shadowOpacity: 0.55,
            shadowBlur: 7,
            shadowOffsetX: 5,
            shadowOffsetY: 7,
            background: "#ffffff",
        },
        argTypes: {
            size: { control: { type: "range", min: 8, max: 140, step: 1 } },
            angle: {
                control: { type: "range", min: -180, max: 180, step: 1 },
            },
            fill: { control: "color" },
            fillOpacity: {
                control: { type: "range", min: 0, max: 1, step: 0.05 },
            },
            outlineColor: { control: "color" },
            outlineWidth: {
                control: { type: "range", min: 0, max: 24, step: 0.5 },
            },
            outlineOpacity: {
                control: { type: "range", min: 0, max: 1, step: 0.01 },
            },
            shadowColor: { control: "color" },
            shadowOpacity: {
                control: { type: "range", min: 0, max: 1, step: 0.01 },
            },
            shadowBlur: {
                control: { type: "range", min: 0, max: 24, step: 0.5 },
            },
            shadowOffsetX: {
                control: { type: "range", min: -24, max: 24, step: 1 },
            },
            shadowOffsetY: {
                control: { type: "range", min: -24, max: 24, step: 1 },
            },
            background: { control: "color" },
        },
        render: (args) => renderScene(runTextEffectsScene, args),
    }
);

export const Threshold = withSource("runThresholdScene", null, {
    render: (args) => renderScene(runThresholdScene, args),
});

export const Piecewise = withSource("runPiecewiseScene", null, {
    render: (args) => renderScene(runPiecewiseScene, args),
});

export const IndexScale = withSource("runIndexScene", null, {
    render: (args) => renderScene(runIndexScene, args),
});

export const Rules = withSource("runRuleScene", ruleDefaults, {
    args: ruleDefaults,
    argTypes: {
        size: { control: { type: "range", min: 0, max: 24, step: 0.25 } },
        strokeWidth: { control: { type: "range", min: 0, max: 8, step: 0.25 } },
        strokeOpacity: {
            control: { type: "range", min: 0, max: 1, step: 0.05 },
        },
        fillOpacity: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
        opacity: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
        stroke: { control: "color" },
        cap: { control: "select", options: ["butt", "square", "round"] },
        alignment: {
            control: "select",
            options: ["inside", "center", "outside"],
        },
        dashed: { control: "boolean" },
        dashPattern: { control: "select", options: [1, 2, 3] },
        dashOffset: {
            control: { type: "range", min: -24, max: 24, step: 0.25 },
        },
    },
    render: (args) => renderScene(runRuleScene, args),
});

export const Links = withSource("runLinkScene", null, {
    render: (args) => renderScene(runLinkScene, args),
});

export const Arrows = withSource(
    "runArrowScene",
    { opacity: 1 },
    {
        args: {
            opacity: 1,
            strokeAlign: 1,
            strokeWidth: 1,
            strokeOpacity: 0.5,
        },
        argTypes: {
            opacity: {
                control: { type: "range", min: 0, max: 1, step: 0.05 },
            },
            strokeAlign: {
                options: [0, 1, 2],
                control: {
                    type: "select",
                    labels: { 0: "Inside", 1: "Center", 2: "Outside" },
                },
            },
            strokeWidth: {
                control: { type: "range", min: 0, max: 12, step: 0.25 },
            },
            strokeOpacity: {
                control: { type: "range", min: 0, max: 1, step: 0.05 },
            },
        },
        render: (args) => renderScene(runArrowScene, args),
    }
);

export const Text = withSource(
    "runTextScene",
    { size: 32, opacity: 0.85 },
    {
        args: {
            size: 32,
            opacity: 0.85,
        },
        argTypes: {
            size: { control: { type: "range", min: 8, max: 120, step: 1 } },
            opacity: { control: { type: "range", min: 0, max: 1, step: 0.01 } },
        },
        render: (args) => renderScene(runTextScene, args),
    }
);

export const RangedText = withSource(
    "runRangedTextScene",
    { size: 250, opacity: 0.9 },
    {
        args: {
            size: 250,
            opacity: 0.9,
        },
        argTypes: {
            size: { control: { type: "range", min: 32, max: 320, step: 1 } },
            opacity: {
                control: { type: "range", min: 0, max: 1, step: 0.01 },
            },
        },
        render: (args) => renderScene(runRangedTextScene, args),
    }
);

const selectionPredicateArgs = {
    group: -1,
    pickEnabled: true,
    pickedX: 1,
    pickedY: 8,
    useXRange: true,
    xFrom: 3,
    xTo: 6,
    useYRange: true,
    yFrom: 3,
    yTo: 6,
};

export const SelectionPredicates = withSource(
    "runSelectionPredicateScene",
    selectionPredicateArgs,
    {
        args: selectionPredicateArgs,
        argTypes: {
            group: {
                name: "Integer input group",
                control: { type: "range", min: -1, max: 2, step: 1 },
                description:
                    "Highlights a retained group input; -1 clears it without changing point series.",
            },
            pickEnabled: {
                name: "Pick a point",
                control: "boolean",
            },
            pickedX: {
                name: "Picked X",
                control: { type: "range", min: 0, max: 9, step: 1 },
            },
            pickedY: {
                name: "Picked Y",
                control: { type: "range", min: 0, max: 9, step: 1 },
            },
            useXRange: {
                name: "Use X range",
                control: "boolean",
                description: "Clear X to leave that axis unconstrained.",
            },
            xFrom: {
                name: "X from",
                control: { type: "range", min: 0, max: 9, step: 1 },
            },
            xTo: {
                name: "X to",
                control: { type: "range", min: 0, max: 9, step: 1 },
            },
            useYRange: {
                name: "Use Y range",
                control: "boolean",
                description: "Clear Y to leave that axis unconstrained.",
            },
            yFrom: {
                name: "Y from",
                control: { type: "range", min: 0, max: 9, step: 1 },
            },
            yTo: {
                name: "Y to",
                control: { type: "range", min: 0, max: 9, step: 1 },
            },
        },
        parameters: {
            docs: {
                description: {
                    story: "Blue points match the picked point or the active ranges. The picked point is larger. Clear both ranges to show only the picked point.",
                },
            },
        },
        render: (args) => renderScene(runSelectionPredicateScene, args),
    }
);

export const ConditionalOrder = withSource("runConditionalOrderScene", null, {
    render: (args) => renderScene(runConditionalOrderScene, args),
});

export const RasterCells = withSource("runRasterScene", null, {
    parameters: {
        docs: {
            description: {
                story: "Click the raster to change tile resolution and paint selected cells last.",
            },
        },
    },
    render: (args) => renderScene(runRasterScene, args),
});

export const RasterImages = withSource("runRasterImagesScene", null, {
    parameters: {
        docs: {
            description: {
                story: "Six tiles share one 64 × 64 RGBA image of the GenomeSpy bowtie.",
            },
        },
    },
    render: (args) => renderScene(runRasterImagesScene, args),
});

export const IndexedPlacements = withSource("runIndexedPlacementScene", null, {
    render: (args) => renderScene(runIndexedPlacementScene, args),
});

export const RepeatedRangePlacements = withSource(
    "runRepeatedPlacementScene",
    null,
    {
        render: (args) => renderScene(runRepeatedPlacementScene, args),
    }
);

export const RenderScope = withSource(
    "runGroupScene",
    { opacity: 0.65 },
    {
        args: { opacity: 0.65 },
        argTypes: {
            opacity: { control: { type: "range", min: 0, max: 1, step: 0.01 } },
        },
        render: (args) => renderScene(runGroupScene, args),
    }
);

export const IndexGroupingGaps = withSource(
    "runIndexGapScene",
    { gapWidth: 10 },
    {
        args: { gapWidth: 10 },
        argTypes: { gapWidth: { control: { type: "range", min: 0, max: 30 } } },
        render: (args) => renderScene(runIndexGapScene, args),
    }
);

export const CategoricalGroupingGaps = withSource(
    "runBandGapScene",
    { gapWidth: 12, reverse: false, zoom: 1, pan: 0 },
    {
        args: { gapWidth: 12, reverse: false, zoom: 1, pan: 0 },
        argTypes: {
            gapWidth: { control: { type: "range", min: 0, max: 40 } },
            reverse: { control: "boolean" },
            zoom: { control: { type: "range", min: 1, max: 4, step: 0.1 } },
            pan: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
        },
        render: (args) => renderScene(runBandGapScene, args),
    }
);

export const Ribbons = withSource("runRibbonScene", null, {
    args: { linkShape: "diagonal", opacity: 0.65 },
    argTypes: {
        linkShape: { control: "select", options: ["diagonal", "line"] },
        opacity: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
    },
    render: (args) => renderScene(runRibbonScene, args),
});

export const OrthogonalLinks = withSource("runOrthogonalLinkScene", null, {
    args: { shape: "orthogonal", orient: "horizontal", size: 3, opacity: 0.5 },
    argTypes: {
        shape: {
            control: "select",
            options: ["orthogonal", "diagonal", "line"],
        },
        orient: { control: "select", options: ["horizontal", "vertical"] },
        size: { control: { type: "range", min: 0.5, max: 20, step: 0.5 } },
        opacity: { control: { type: "range", min: 0.1, max: 1, step: 0.1 } },
    },
    render: (args) => renderScene(runOrthogonalLinkScene, args),
});

export const DrawOrientation = withSource("runOrientationScene", null, {
    render: () => renderScene(runOrientationScene, {}),
});
