import { series, prepareSeries } from "@genome-spy/webgpu-renderer/series";
import {
    createRenderer,
    type ExtraValueMarkOptions,
    type MarkDefinition,
    type NumericValue,
} from "@genome-spy/webgpu-renderer";
import { setDebugResourcesEnabled } from "@genome-spy/webgpu-renderer/debug";
import { packHighPrecisionU32Array } from "@genome-spy/webgpu-renderer/high-precision";
import {
    emitScalePipeline,
    type ScalePipeline,
} from "@genome-spy/webgpu-renderer/scale-authoring";
import { arrowMark } from "@genome-spy/webgpu-renderer/marks/arrow";
import { pointMark } from "@genome-spy/webgpu-renderer/marks/point";
import { linkMark } from "@genome-spy/webgpu-renderer/marks/link";
import { rectMark } from "@genome-spy/webgpu-renderer/marks/rect";
import { ruleMark } from "@genome-spy/webgpu-renderer/marks/rule";
import { textMark } from "@genome-spy/webgpu-renderer/marks/text";
import { bandScale } from "@genome-spy/webgpu-renderer/scales/band";
import { identityScale } from "@genome-spy/webgpu-renderer/scales/identity";
import { indexScale } from "@genome-spy/webgpu-renderer/scales/index";
import { linearScale } from "@genome-spy/webgpu-renderer/scales/linear";
import { logScale } from "@genome-spy/webgpu-renderer/scales/log";
import { ordinalScale } from "@genome-spy/webgpu-renderer/scales/ordinal";
import { powScale } from "@genome-spy/webgpu-renderer/scales/pow";
import { quantizeScale } from "@genome-spy/webgpu-renderer/scales/quantize";
import { sqrtScale } from "@genome-spy/webgpu-renderer/scales/sqrt";
import { symlogScale } from "@genome-spy/webgpu-renderer/scales/symlog";
import { thresholdScale } from "@genome-spy/webgpu-renderer/scales/threshold";

export const builtInMarks = [
    pointMark,
    rectMark,
    ruleMark,
    linkMark,
    arrowMark,
    textMark,
] as const;

export const configuredScales = [
    linearScale(),
    identityScale(),
    bandScale(),
    indexScale(),
    ordinalScale(),
    thresholdScale(),
    logScale(),
    powScale(),
    sqrtScale(),
    symlogScale(),
    quantizeScale(),
] as const;

const readonlyRgba = [1, 0, 0, 1] as const;

export const numericValues = [
    1,
    readonlyRgba,
    new Float32Array(4),
    new Float64Array(4),
    new Int8Array(4),
    new Uint8Array(4),
    new Uint8ClampedArray(4),
    new Int16Array(4),
    new Uint16Array(4),
    new Int32Array(4),
    new Uint32Array(4),
] satisfies NumericValue[];

export const invalidNumericValues: NumericValue[] = [
    // @ts-expect-error DataView does not provide numeric elements.
    new DataView(new ArrayBuffer(16)),
    // @ts-expect-error BigInt elements cannot be encoded as numeric uniforms.
    new BigInt64Array(4),
    // @ts-expect-error BigInt elements cannot be encoded as numeric uniforms.
    new BigUint64Array(4),
];

export async function createPointExample(
    canvas: HTMLCanvasElement
): Promise<void> {
    const renderer = await createRenderer(canvas);
    const points = renderer.createMark(pointMark, {
        channels: {
            x: {
                data: new Float32Array([0, 1]),
                type: "f32",
                scale: linearScale({ domain: [0, 1], range: [0, 100] }),
            },
            strokeAlign: { value: 1, type: "u32", dynamic: true },
            y: {
                data: new Float32Array([1, 0]),
                type: "f32",
                scale: linearScale({ domain: [0, 1], range: [100, 0] }),
            },
            fill: {
                value: new Float32Array([1, 0, 0, 1]),
                default: new Float64Array([1, 0, 0, 1]),
                dynamic: true,
                conditions: [
                    {
                        when: { selection: "chosen", type: "single" },
                        value: new Float64Array([0, 1, 0, 1]),
                    },
                    {
                        when: { selection: "other", type: "single" },
                        channel: { value: readonlyRgba, dynamic: true },
                    },
                ],
            },
        },
    });
    points.values.strokeAlign.set(2);
    points.values.fill.set(readonlyRgba);
    points.values.fill.set(new Float32Array([0, 0, 1, 1]));
    points.values.fill.conditions?.[1].set(new Uint8Array([1, 1, 1, 1]));
    points.series.replace({
        x: new Float32Array([0.25, 0.75]),
        y: new Float32Array([0.75, 0.25]),
    });

    const rules = renderer.createMark(ruleMark, {
        count: 1,
        channels: {
            x: { value: 10 },
            x2: { value: 90 },
            y: { value: 50 },
            y2: { value: 50 },
            fill: { value: [1, 0, 0, 1] },
            opacity: { value: 0.6 },
            fillOpacity: { value: 0.5 },
            stroke: { value: [0, 0, 0, 1] },
            strokeOpacity: { value: 0.8 },
            strokeWidth: { value: 2, dynamic: true },
            strokeAlign: { value: 2, type: "u32", dynamic: true },
        },
    });
    rules.values.strokeAlign.set(0);
    rules.values.strokeWidth.set(4);

    const labels = renderer.createMark(textMark, {
        channels: {
            text: { data: ["0.00000"] },
            x: { data: new Float32Array([0]), scale: identityScale() },
            y: { data: new Float32Array([0]), scale: identityScale() },
        },
        logoLetters: false,
        viewport: [0, 0, 100, 100],
    });
    labels.series.replace({
        text: ["-1.0", "1.0"],
        x: new Float32Array([0, 100]),
        y: new Float32Array([50, 50]),
    });
    labels.properties.viewport.set([0, 0, 120, 100]);
    labels.properties.logoLetters.set(true);

    renderer.render({
        clearColor: [1, 1, 1, 1],
        draws: [
            {
                mark: points,
                viewport: { x: 0, y: 0, width: 100, height: 100 },
                scissor: { x: 10, y: 10, width: 80, height: 80 },
                firstInstance: 0,
                instanceCount: 2,
            },
            { mark: labels },
        ],
    });

    const arrows = renderer.createMark(arrowMark, {
        channels: {},
        headAngle: 45,
        headNotchAngle: 90,
        minSize: 1,
        headWidth: 3,
        startNotch: false,
        minStemLength: 0,
        headSpacing: null,
        stem: true,
        headShape: "triangle",
        headPlacement: "inside",
    });
    arrows.properties.headAngle.set(30);
    arrows.properties.headShape.set("open");
    renderer.destroy();
}

type CustomConfig = { radius: number } & ExtraValueMarkOptions;

declare const customMark: MarkDefinition<CustomConfig>;

export async function createCustomExample(
    canvas: HTMLCanvasElement
): Promise<void> {
    const renderer = await createRenderer(canvas);
    const custom = renderer.createMark(customMark, {
        radius: 4,
        dynamicValues: {
            uRadius: { value: new Float64Array([4]) },
            uColor: { value: readonlyRgba },
        },
    });
    custom.extraValues.uColor.set(readonlyRgba);
    custom.extraValues.uColor.set(new Float32Array([0, 1, 0, 1]));
    renderer.destroy();
}

export const publicApiSmokeValues = {
    debug: setDebugResourcesEnabled,
    packed: packHighPrecisionU32Array([1, 2]),
    emit: emitScalePipeline,
} satisfies {
    debug: (enabled: boolean) => void;
    packed: Uint32Array;
    emit: (pipeline: ScalePipeline) => string;
};

export function prepareIntervals(
    renderer: import("@genome-spy/webgpu-renderer").Renderer,
    variableWidth: boolean
) {
    const xScale = linearScale({ domain: [0, 1] });
    const config = {
        channels: {
            x: { data: series(), scale: xScale },
            x2: { data: series(), scale: xScale },
            y: { value: 0, scale: identityScale() },
            y2: { value: 1, scale: identityScale() },
            uniqueId: { data: series() },
        },
    };
    const layout = renderer.seriesLayout(rectMark, config);
    const x = new Float32Array(2);
    const columns = { x, x2: x, uniqueId: new Uint32Array(2) };
    const packet = prepareSeries(layout, columns);
    const mark = renderer.createMark(rectMark, config, { series: packet });
    if (mark.series.canReplace(packet)) mark.series.replace(packet);
    mark.series.replace(columns);
    const dynamic: Record<
        string,
        typeof config.channels.x | typeof config.channels.y
    > = { x: config.channels.x, y: config.channels.y };
    const layoutByName = renderer.seriesLayout(rectMark, { channels: dynamic });
    const byName = prepareSeries(layoutByName, { x });
    renderer.createMark(rectMark, { channels: dynamic }, { series: byName });
    // @ts-expect-error A dynamic packet cannot satisfy a known set of names.
    mark.series.replace(byName);
    const raw: Record<string, { data: Float32Array }> = { x: { data: x } };
    // @ts-expect-error Dynamic entries still require markers.
    renderer.seriesLayout(rectMark, { channels: raw });
    const xOnly = renderer.seriesLayout(rectMark, {
        channels: { x: config.channels.x },
    });
    const incomplete = prepareSeries(xOnly, { x });
    // @ts-expect-error A packet for just x cannot initialize all three columns.
    renderer.createMark(rectMark, config, { series: incomplete });
    // @ts-expect-error Prepared replacements also require the original columns.
    mark.series.replace(incomplete);
    const when = { selection: "selected", type: "single" } as const;
    const conditional = renderer.seriesLayout(rectMark, {
        channels: {
            ...config.channels,
            opacity: {
                value: 1,
                conditions: [
                    { when, value: 0 },
                    {
                        when: { ...when, selection: "hover" },
                        channel: { data: series(), type: "f32" },
                    },
                ],
            },
        },
    });
    prepareSeries(conditional, { ...columns, opacity: x });
    // @ts-expect-error Conditional columns use their logical channel name.
    prepareSeries(conditional, columns);
    renderer.seriesLayout(rectMark, {
        channels: {
            fill: {
                conditions: [
                    // @ts-expect-error Conditional series require an explicit type.
                    { when, channel: { data: series() } },
                    {
                        when,
                        // @ts-expect-error Conditional data and value are exclusive.
                        channel: { data: series(), type: "f32", value: 1 },
                    },
                ],
            },
        },
    });
    // @ts-expect-error All logical inputs are required.
    prepareSeries(layout, { x, x2: x });
    // @ts-expect-error Constants do not supply columns.
    prepareSeries(layout, { ...columns, y: x });
    // @ts-expect-error Deferred creation requires a packet.
    renderer.createMark(rectMark, config);
    const x2 = variableWidth ? config.channels.x2 : { value: 1 };
    renderer.seriesLayout(rectMark, {
        // @ts-expect-error The layout must know whether x2 needs a column.
        channels: { x: config.channels.x, x2 },
    });
    renderer.seriesLayout(rectMark, {
        // @ts-expect-error A deferred input cannot have a constant value.
        channels: { x: { data: series(), value: 1 } },
    });
    renderer.seriesLayout(rectMark, {
        // @ts-expect-error A misspelled channel is not a new input.
        channels: { x: { data: series() }, xy: { data: series() } },
    });
    // @ts-expect-error The packet supplies the row count.
    mark.series.replace(packet, 2);
}
