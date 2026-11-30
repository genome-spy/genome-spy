import {
    ScaleBand,
    ScaleIdentity,
    ScaleLinear,
    ScaleLogarithmic,
    ScaleOrdinal,
    ScalePoint,
    ScalePower,
    ScaleQuantile,
    ScaleQuantize,
    ScaleSequential,
    ScaleSymLog,
    ScaleThreshold,
    ScaleTime,
    ScaleDiverging,
    ScaleContinuousNumeric,
} from "d3-scale";
import {
    Channel,
    ChannelDef,
    ChannelDefWithScale,
    ChannelWithScale,
} from "../spec/channel.js";
import { ScaleLocus } from "../genome/scaleLocus.js";
import { ScaleIndex } from "../genome/scaleIndex.js";
import { CategoricalGapScale } from "../scales/scaleBand.js";
import { Scalar } from "../spec/channel.js";
import { Datum } from "../data/dataReadout.js";

export interface Accessor<T = Scalar> {
    (datum: Datum): T;

    /**
     * Returns a new accessor that returns the same value as this accessor,
     * but typed as a number
     */
    asNumberAccessor(): Accessor<number>;

    /**
     * Returns true if this accessor appears to return the same value as the
     * other accessor for the same datum. Structural comparison based on the
     * data source (ignores channel/predicate/scale).
     */
    equals(other: Accessor): boolean;

    /**
     * True if the accessor returns the same value for all objects
     */
    constant: boolean;

    /**
     * The fields that the return value is based on (if any)
     */
    fields: string[];

    /** Raw, single-field input. Internal native readers apply the same normalization. */
    fieldBinding?: {
        field: string;
        normalize?: (value: Scalar) => Scalar;
        location?: import("./embedApi.js").SpecLocation;
    };

    /**
     * The channel that the accessor is based on
     */
    channel: Channel;

    /**
     * If the accessed data needs to be passed to a scale function
     * before visual encoding, indicates with channel has the scale.
     * If no scale is needed, this is undefined.
     */
    scaleChannel?: ChannelWithScale;

    /**
     * The ChannelDef that the accessor is based on
     */
    channelDef: ChannelDef;

    /**
     * A stable key derived from the accessor's data source. Used for equality.
     */
    sourceKey?: string;

    /**
     * A domain key base derived from the channel definition and scale channel.
     * Format: <scaleChannel>|<kind>|<value>
     */
    domainKeyBase?: string;

    /**
     * A domain key finalized with the resolved data type.
     * Format: <type>|<domainKeyBase>
     */
    domainKey?: string;
}

export interface ScaleAccessor<T = Scalar> extends Accessor<T> {
    scaleChannel: ChannelWithScale;
    channelDef: ChannelDefWithScale;
    domainKeyBase: string;
}

export interface Predicate {
    (datum: Datum): boolean;

    /** Selection metadata; absent for unconditional branches. */
    selection?: import("../selection/selectionPredicateTree.js").ResolvedSelectionPredicate;
}

export interface EncodingBranch {
    /**
     * The accessor used by this branch.
     */
    accessor: Accessor;

    /**
     * Predicate controlling whether this branch is active.
     */
    predicate: Predicate;
}

/**
 * Wraps one or more accessors, uses an optional scale to encode the data.
 */
export interface Encoder {
    /**
     * Returns an encoded value for the given datum.
     * If the encoder has a scale, the value is passed through the scale function.
     */
    (datum: Datum): Scalar;

    /**
     * True if the accessor returns the same value for all objects
     */
    constant: boolean;

    /**
     * Scale, if the encoder has one
     */
    scale?: VegaScale;

    /**
     * Ordered branches of this encoder. The last branch is the fallback branch.
     */
    branches: EncodingBranch[];

    /**
     * The ChannelDef that the encoder is based on
     */
    channelDef: ChannelDef;
}

export interface ScaleMetadata {
    /** Scale type */
    type: string;
    /** Resolved configuration when owned by a scale resolution. */
    props?: import("../spec/scale.js").Scale;
}

export type D3Scale =
    | ScaleContinuousNumeric<any, any, any>
    | ScaleLinear<any, any>
    | ScalePower<any, any>
    | ScaleLogarithmic<any, any>
    | ScaleSymLog<any, any>
    | ScaleIdentity
    | ScaleTime<any, any>
    | ScaleSequential<any>
    | ScaleDiverging<any>
    | ScaleQuantize<any>
    | ScaleQuantile<any>
    | ScaleThreshold<any, any>
    | ScaleOrdinal<any, any>
    | ScaleBand<any>
    | ScalePoint<any>;

export type GenericScale = any;

export type VegaScale = (
    D3Scale | ScaleIndex | ScaleLocus | CategoricalGapScale
) &
    ScaleMetadata;
