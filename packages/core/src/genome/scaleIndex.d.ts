export default function scaleIndex(): ScaleIndex;

export interface ScaleIndex {
    /** Optional resolution-owned configuration; raw standalone scales omit it. */
    props?: import("../spec/scale.js").Scale;
    (value: number): number;

    invert(x: number): number;

    gapMapping(
        extent?: number
    ):
        | ReturnType<
              typeof import("../scales/bandMapping.js").createBandMapping
          >
        | undefined;

    navigationMapping(
        extent?: number
    ): ReturnType<typeof import("../scales/bandMapping.js").createBandMapping>;

    gapPositions(): readonly number[];
    gapPositions(positions: readonly number[] | null): this;

    gapWidth(): number;
    gapWidth(width: number | null): this;

    axisLength(): number;
    axisLength(extent: number | (() => number)): this;

    gapDomain(): readonly number[] | undefined;

    /** Preferred CSS-pixel extent for a base step, including displayed gaps. */
    sizeForStep(step: number): number;

    domain(): number[];
    domain(_: Iterable<number>, ranks?: readonly number[]): this;

    range(): number[];
    range(_: Iterable<number>): this;

    numberingOffset(): number;
    numberingOffset(_: number): this;

    padding(): number;
    padding(_: number): this;

    paddingInner(): number;
    paddingInner(_: number): this;

    paddingOuter(): number;
    paddingOuter(_: number): this;

    align(): number;
    align(_: number): this;

    step(): number;

    bandwidth(): number;

    /** Optionally collect the intervening minor ticks in the supplied array. */
    ticks(count: number, minorTicks?: number[], divisions?: number): number[];

    tickFormat(count?: number, specifier?: string): (x: number) => string;

    copy(): this;
}
