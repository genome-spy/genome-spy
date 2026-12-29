import {
    PrimaryPositionalChannel,
    SecondaryPositionalChannel,
    Scalar,
} from "./channel.js";
import {
    AxisGenomeData,
    DataSource,
    Generator,
    InlineData,
    LazyData,
    NamedData,
    UrlData,
} from "./data.js";
import { Baseline, FontStyle, FontWeight } from "./font.js";
import { ExprRef, CategorySelectionChannel } from "./parameter.js";

/**
 * The name of the field or a JavaScript expression for accessing nested properties.
 * Dots and brackets in the field name must be escaped.
 */
export type Field = string;

export interface TransformParamsBase {
    /** The type of the transform to be applied */
    type: string;

    /**
     * A description of the transform step. Can be used for documentation
     * and agent context.
     */
    description?: string;
}

/** Assign numeric values to equal-width bins and append their edges. */
export interface BinParams extends TransformParamsBase {
    type: "bin";

    /** Numeric field to bin. */
    field: Field;

    /**
     * Minimum and maximum values to cover. The bin grid rounds these bounds
     * outward. When omitted, the finite values in each facet determine its extent.
     */
    extent?: [number, number] | ExprRef;

    /**
     * Target maximum bin count when choosing a rounded bin width automatically.
     * Rounding the extent outward can add a bin.
     *
     * __Default value:__ 20
     * @minimum 1
     * @maximum 9007199254740991
     * @multipleOf 1
     */
    maxbins?: number | ExprRef;

    /**
     * Exact positive bin width. Takes precedence over `maxbins`.
     *
     * @exclusiveMinimum 0
     */
    step?: number | ExprRef;

    /**
     * Distinct, nonempty output field names for the lower and upper edges.
     *
     * __Default value:__ ["bin0", "bin1"]
     */
    as?: [string, string];
}

/** Lay out one tree per facet and emit one parent-child edge per non-root node. */
interface DendrogramParamsBase extends TransformParamsBase {
    type: "dendrogram";

    /** Unique string or finite numeric node identifier. */
    key: Field;

    /** Parent node identifier. Exactly one root must contain null. */
    parentKey: Field;

    /** Finite, nonnegative merge height, including leaf heights. */
    height: Field;

    /**
     * Output field names for source/target IDs, heights, anchors, and
     * fractional offsets. Generated values overwrite copied child metadata.
     * Names must be distinct and cannot use the reserved internal __uniqueId.
     * Categorical mode defaults to sourceValue/targetValue for its anchor fields.
     *
     * __Default value:__ ["sourceId", "targetId", "sourceHeight", "targetHeight", "sourceIndex", "targetIndex", "sourceOffset", "targetOffset"]
     */
    as?: [string, string, string, string, string, string, string, string];
}

export interface IndexDendrogramParams extends DendrogramParamsBase {
    /**
     * Integer row position for each leaf, matching the heatmap order. Indices
     * must be distinct and in [0, 2^44); each subtree's leaves must be contiguous
     * in the ordered leaf sequence. Internal nodes need no value in this field.
     */
    leafIndex: Field;

    leaf?: never;
    siblingOrder?: never;
    leafOrder?: never;
    domainParam?: never;
}

interface CategoricalDendrogramParamsBase extends DendrogramParamsBase {
    /** Leaf category field. Values must be distinct strings, finite numbers, or booleans. */
    leaf: Field;
    leafIndex?: never;

    /**
     * Publishes the ordered band domain as a read-only array parameter.
     *
     * A string such as `"sampleOrder"` creates the output in this view.
     * Use `{ "name": "sampleOrder", "push": "outer" }` to publish into the nearest
     * ancestor that declares `{ "name": "sampleOrder" }` in its `params`.
     */
    domainParam?: TransformOutput;
}

export interface SiblingOrderedDendrogramParams extends CategoricalDendrogramParamsBase {
    /** Finite numeric order on each non-root node, unique among its siblings. */
    siblingOrder: Field;
    leafOrder?: never;
}

export interface ExplicitlyOrderedDendrogramParams extends CategoricalDendrogramParamsBase {
    /**
     * Complete ordered band domain. Include every leaf category exactly once;
     * extra categories reserve slots.
     */
    leafOrder: Scalar[] | ExprRef;
    siblingOrder?: never;
}

/** Numeric index layout or categorical layout with exactly one ordering input. */
export type DendrogramParams =
    | IndexDendrogramParams
    | SiblingOrderedDendrogramParams
    | ExplicitlyOrderedDendrogramParams;

/** Options for transforms whose predicates or expressions can trigger replay. */
export interface ReactiveTransformParams {
    /**
     * Trailing-edge delay in milliseconds before requesting dataflow replay
     * after a reactive expression dependency changes. Repeated changes restart
     * the delay.
     *
     * Parameter updates and incoming data are not delayed. Incoming batches use
     * current parameter values, and a completed batch satisfies any pending
     * reactive replay. The delay does not wait for independently scheduled lazy
     * data loads.
     *
     * __Default value:__ no delay
     *
     * @minimum 0
     */
    debounce?: number;
}

/** Common exact-match and output options for lookup transforms. */
interface LookupMatchParams {
    /**
     * The key field or fields in the lookup table. When multiple fields are
     * provided, they form a composite key.
     */
    key: Field | Field[];

    /**
     * The fields in the input data to match against the lookup-table key.
     * This array must have the same length and order as `key`. Defaults to
     * `key`.
     */
    fields?: Field | Field[] | null;

    /**
     * Fields to copy from a matching side-input row. Defaults to all fields
     * except `key`.
     */
    values?: Field[] | null;

    /**
     * Output field names. Defaults to `values`. Requires an explicit `values`
     * array.
     */
    as?: string[];

    /**
     * Value written when no side-input row matches.
     *
     * __Default value:__ `null`
     */
    default?: any;
}

/** Assign each row a unique identifier in the fixed field `__uniqueId`. */
export interface IdentifierParams extends TransformParamsBase {
    type: "identifier";
}

export interface ExprFilterParams
    extends TransformParamsBase, ReactiveTransformParams {
    type: "filter";

    /** An expression string. The row is removed if the expression evaluates to false. */
    expr: string;
}

export interface SelectionFilterParams
    extends TransformParamsBase, ReactiveTransformParams {
    type: "filter";

    /**
     * A selection parameter. The row is removed if it is not part of the selection.
     */
    param: string;

    /**
     * If true, the filter retains all rows when the selection is empty.

     * **Default:** `true`
     */
    empty?: boolean;

    /**
     * Maps selection components to fields. Required for category and interval
     * filters, which have no implicit visual encoding. Category mappings must
     * cover exactly the declared component.
     */
    fields?: Partial<
        Record<
            | PrimaryPositionalChannel
            | SecondaryPositionalChannel
            | CategorySelectionChannel,
            Field
        >
    >;
}

export type FilterParams = ExprFilterParams | SelectionFilterParams;

/** Keep rows in aligned windows covering an independently defined index or locus domain. */
export interface FilterViewportParams extends TransformParamsBase {
    type: "filterViewport";

    /**
     * Positional scale to follow.
     *
     * __Default value:__ `"x"`
     */
    channel?: PrimaryPositionalChannel;

    /** Field containing a point position or the inclusive start of an interval. */
    start: Field;

    /** Exclusive end field. Omit for points. */
    end?: Field;

    /** Chromosome field for zero-based positions relative to a chromosome on a locus scale. */
    chrom?: Field;

    /** Window size in scale units. A wider visible domain produces no rows. */
    windowSize: number | ExprRef;
}

export interface FormulaParams
    extends TransformParamsBase, ReactiveTransformParams {
    type: "formula";

    /** An expression string */
    expr: string;

    /** The (new) field where the computed value is written to */
    as: string;
}

export type CrossData = UrlData | InlineData | NamedData | Generator;

export interface CrossInput {
    /**
     * Finite eager data crossed with the primary input.
     */
    data: CrossData;

    /**
     * Unary transforms applied to the foreign data before crossing.
     */
    transform?: TransformParams[];
}

export interface CrossParams extends TransformParamsBase {
    type: "cross";

    /**
     * The finite eager foreign data and its optional preprocessing transforms.
     */
    from: CrossInput;
}

export interface LookupAxisGenomeInput extends Omit<LazyData, "lazy"> {
    /** Selects the locus scale that supplies the chromosome table. */
    lazy: AxisGenomeData;
}

export interface LookupSelfInput {
    /**
     * Use the current input as the lookup table. Keys must be unique within
     * each facet.
     */
    source: "input";
}

export interface LookupParams extends TransformParamsBase, LookupMatchParams {
    type: "lookup";

    /**
     * The lookup table can use eager data, the full assembly from
     * `axisGenome`, or the current input data.
     */
    from:
        Exclude<DataSource, LazyData> | LookupAxisGenomeInput | LookupSelfInput;
}

export interface CoordinateLookupInput {
    /** The lazy side data source. */
    data: LazyData;

    /** Transforms applied to the side data before lookup. */
    transform?: TransformParams[];
}

export interface CoordinateLookupParams
    extends TransformParamsBase, LookupMatchParams {
    type: "coordinateLookup";

    /**
     * The lazy side input and its optional transforms. Rows outside the loaded
     * side-input domain are not passed through.
     */
    from: CoordinateLookupInput;

    /**
     * The positional channel shared with the lazy side input.
     *
     * __Default value:__ `"x"`
     */
    channel?: PrimaryPositionalChannel;

    /**
     * Coordinate field or `[chrom, pos]` fields in the lazy side input. The
     * same fields in the primary data determine both the exact match and
     * whether a row is within the loaded side-input interval.
     */
    key: Field | [Field, Field];

    /**
     * Coordinate field or `[chrom, pos]` fields in the primary data. Defaults
     * to `key`.
     */
    fields?: Field | [Field, Field] | null;
}

interface ProjectFieldsParams extends TransformParamsBase {
    type: "project";

    /**
     * The fields to be projected.
     */
    fields: Field[];

    /**
     * New names for the projected fields. If omitted, the names of the source fields are used.
     */
    as?: string[];

    exclude?: never;
}

interface ProjectExcludeParams extends TransformParamsBase {
    type: "project";

    /**
     * Top-level column names to remove. Names are literal, and names absent
     * from the input are ignored.
     */
    exclude: string[];

    fields?: never;

    as?: never;
}

export type ProjectParams = ProjectFieldsParams | ProjectExcludeParams;

export interface RegexExtractParams extends TransformParamsBase {
    type: "regexExtract";

    /**
     * A valid JavaScript regular expression with at least one group. For example: `"^Sample(\\d+)$"`.
     *
     * Read more at: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_Expressions
     **/
    regex: string;

    /**
     * The source field
     */
    field: Field;

    /**
     * The new field or an array of fields where the extracted values are written.
     */
    as: string | string[];

    /**
     * Do not complain about invalid input. Just skip it and leave the new fields undefined on the affected row.
     *
     * **Default:** `false`
     **/
    skipInvalidInput?: boolean;
}

/** Emits a key-value pair for each listed column and retains the original fields. */
export interface FoldParams extends TransformParamsBase {
    type: "fold";

    /**
     * Field paths in output order. Repeating a field emits another row.
     * For example, `"sample.score"` reads a nested property and
     * `"sample\\.score"` reads a literal dot in a JSON specification.
     * Missing leaf values yield `undefined` and nulls remain null.
     * Intermediate properties must exist and be non-null.
     * @minItems 1
     */
    fields: Field[];

    /**
     * Names for the key and value columns. They overwrite existing columns
     * after reading the inputs. If both names match, the value wins.
     *
     * __Default value:__ `["key", "value"]`
     */
    as?: [string, string];
}

export interface RegexFoldParams extends TransformParamsBase {
    type: "regexFold";

    /**
     * A regular expression that matches to column names. The regex must have one
     * capturing group that is used for extracting the key (e.g., a sample id)
     * from the column name.
     */
    columnRegex: string[] | string;

    /**
     * A new column name for the extracted values.
     */
    asValue: string[] | string;

    /**
     * An optional regex that matches to fields that should not be included
     * in the new folded rows.
     */
    skipRegex?: string;

    /**
     * **Default:** `"sample"`
     */
    asKey?: string;
}

/**
 * Computes exact set-intersection profiles from element-to-set memberships.
 * The transform emits one row for every observed profile and observed set.
 *
 * Each output row contains `profileKey` (a bit string in first-observed set
 * order), `profileSize` (the number of distinct elements with the exact
 * profile), `profileDegree` (the number of active sets), `set`, `setIndex`
 * (the zero-based first-observed set index), and `member` (Boolean membership
 * of the profile in the set).
 */
export interface SetIntersectionParams extends TransformParamsBase {
    type: "setIntersection";

    /**
     * Field identifying an element. Multiple fields form a compound identifier.
     */
    element: Field | Field[];

    /** Field identifying a set. */
    set: Field;

    /**
     * Optional field containing a Boolean membership value. The values `0` and
     * `1` are also accepted. When omitted, every input row denotes membership.
     */
    membership?: Field;
}

export type SortOrder = "ascending" | "descending";

export interface CompareParams {
    /**
     * The field(s) to sort by
     */
    field: Field[] | Field;

    /**
     * The order(s) to use: `"ascending"` (default), `"descending"`.
     */
    order?: SortOrder[] | SortOrder;
}

export interface StackParams extends TransformParamsBase {
    type: "stack";

    /**
     * The field to stack. If no field is defined, a constant value of one is assumed.
     */
    field?: Field;

    /**
     * The fields to be used for forming groups for different stacks.
     */
    groupby: Field[];

    /**
     * The sort order of data in each stack.
     */
    sort?: CompareParams;

    /**
     * How to offset the values in a stack.
     * `"zero"` (default) starts stacking at 0.
     * `"center"` centers the values around zero.
     * `"diverging"` stacks positive values above zero and negative values below it.
     * `"normalize"` computes intra-stack percentages and normalizes the values to the range of `[0, 1]`.
     * `"information"` computes a layout for a sequence logo. The total height of the stack reflects
     * the group's information content.
     */
    offset?: "zero" | "center" | "diverging" | "normalize" | "information";

    /**
     * Fields to write the stacked values.
     *
     * **Default:** `["y0", "y1"]`
     */
    as?: string[];

    /**
     * Cardinality, e.g., the number if distinct bases or amino acids. Used for
     * information content calculation when the offset is `"information"`.
     *
     * **Default:** `4`
     */
    cardinality?: number;

    /**
     * The field that contains the base or amino acid. Used for
     * information content calculation when the offset is `"information"`.
     * Rows that have `null` in the baseField are considered gaps
     * and they are taken into account when scaling the the locus' information
     * content.
     */
    baseField?: Field;
}

export type AggregateOp =
    | "count"
    | "valid"
    | "sum"
    | "min"
    | "max"
    | "mean"
    | "q1"
    | "median"
    | "q3"
    | "variance";

export interface AggregateParams extends TransformParamsBase {
    type: "aggregate";

    /**
     * The fields by which to group the data. If these are not defined, all rows
     * will be grouped into a single category.
     */
    groupby?: Field[];

    /**
     * The data fields to apply aggregate functions to. This array should
     * correspond with the `ops` and `as` arrays. If no fields or operations
     * are specified, a count aggregation will be applied by default.
     */
    fields?: Field[];

    /**
     * The aggregation operations to be performed on the fields, such as `"sum"`,
     * `"q1"`, `"median"`, `"q3"`, or `"count"`. Use `"values"` to collect
     * each field in input order, including duplicates and missing values.
     * With one aligned vector per row, `"pearsonRMatrix"` and
     * `"pearsonR2Matrix"` compute signed and squared correlations, respectively.
     * The number of pairs grows quadratically with the group size.
     */
    ops?: (AggregateOp | "values" | "pearsonRMatrix" | "pearsonR2Matrix")[];

    /**
     * The names for the output fields corresponding to each aggregated field.
     * If not provided, names will be automatically created using the operation
     * and field names (e.g., `sum_field`, `average_field`).
     */
    as?: string[];
}

/** Operations that calculate a value from rows in the current window. */
export type WindowOnlyOp =
    | "row_number"
    | "rank"
    | "dense_rank"
    | "percent_rank"
    | "cume_dist"
    | "ntile"
    | "lag"
    | "lead"
    | "first_value"
    | "last_value"
    | "nth_value"
    | "prev_value"
    | "next_value";

export type WindowOp = WindowOnlyOp | AggregateOp;

/**
 * Computes window functions over partitions of the input data. Results are
 * written to each input row while preserving the input row order.
 */
export interface WindowParams extends TransformParamsBase {
    type: "window";

    /**
     * Fields used to sort rows before window functions are calculated. Without
     * sorting, rows retain their input order and no rows are peers.
     */
    sort?: CompareParams;

    /**
     * Fields that divide the input into independent window partitions.
     */
    groupby?: Field[];

    /**
     * Window and aggregate operations to calculate. Entries align with
     * `fields`, `params`, and `as`.
     */
    ops: WindowOp[];

    /**
     * Input fields for operations that use a field. Use `null` for operations
     * such as `count` that do not use one.
     */
    fields?: (Field | null)[];

    /**
     * Optional operation parameters. `lag` and `lead` use an offset, while
     * `ntile` and `nth_value` use a positive integer.
     */
    params?: (number | null)[];

    /**
     * Output field names. A missing or `null` entry uses the operation and
     * field name joined with an underscore, such as `sum_score`. Operations
     * without a field use only the operation name, such as `count`.
     */
    as?: (string | null)[];

    /**
     * Inclusive offsets from the current sorted row that define the window.
     * `null` leaves the corresponding side unbounded.
     *
     * __Default value:__ `[null, 0]`
     */
    frame?: [number | null, number | null];

    /**
     * Use row offsets without expanding frame boundaries to include sorted
     * rows with equal values.
     *
     * __Default value:__ `false`
     */
    ignorePeers?: boolean;
}

/** Adds full-group aggregate values to every input row. */
export interface JoinAggregateParams
    extends
        TransformParamsBase,
        Pick<WindowParams, "groupby" | "fields" | "as"> {
    type: "joinaggregate";

    /**
     * Aggregate operations to calculate. Entries align with `fields` and `as`.
     * @minItems 1
     */
    ops: AggregateOp[];
}

export interface FlattenParams extends TransformParamsBase {
    type: "flatten";

    /**
     * The field(s) to flatten. If no field is defined, the input row itself is
     * treated as an array to be flattened.
     */
    fields?: Field[] | Field;

    /**
     * The output field name for the zero-based index of the array values. If unspecified, an index field is not added.
     */
    index?: string;

    /**
     * The output field name(s) for the flattened field.
     *
     * **Default:** the input fields.
     */
    as?: string[] | string;
}

export interface FlattenDelimitedParams extends TransformParamsBase {
    type: "flattenDelimited";

    /**
     * The field(s) to split and flatten
     */
    // TODO: Rename to prular to make it consistent with the other flatten transforms
    field: Field[] | Field;

    /**
     * Separator(s) used on the field(s)
     * TODO: Rename to delimiter
     */
    separator: string[] | string;

    /**
     * The output field name(s) for the flattened field.
     *
     * **Default:** the input fields.
     */
    as?: string[] | string;
}

export interface FlattenSequenceParams extends TransformParamsBase {
    type: "flattenSequence";

    /**
     * The field to flatten.
     *
     * **Default:** `"sequence"`
     */
    field?: Field;

    /**
     * Numeric field containing the zero-based start position of each sequence.
     * Without this field, positions start at zero for each sequence.
     */
    start?: Field;

    /**
     * Output field names for the position and the original character, in that order.
     *
     * **Default:** `["pos", "sequence"]`
     */
    // TODO: Introduce "index" property to make it consistent with the other flatten transforms
    as?: [string, string];
}

/**
 * Expands a read alignment into one row per CIGAR operation.
 *
 * The output rows preserve the input row fields, or only the fields listed
 * in `copyFields` when it is defined, and add fixed CIGAR fields: `cigarOp`,
 * `cigarLength`, `cigarStart`, `cigarEnd`, `readStart`, `readEnd`, and
 * `cigarType`. Reference coordinates are 0-based, half-open.
 */
export interface FlattenCigarParams extends TransformParamsBase {
    type: "flattenCigar";

    /**
     * The read's reference start coordinate.
     *
     * __Default value:__ `"start"`
     */
    start?: Field;

    /**
     * The CIGAR string.
     *
     * __Default value:__ `"cigar"`
     */
    cigar?: Field;

    /**
     * Top-level input fields copied to the emitted CIGAR operation rows.
     *
     * If omitted, all input fields are copied. This can be used to avoid
     * copying bulky fields such as read sequence or base quality arrays while
     * still allowing the transform to read its input fields.
     */
    copyFields?: string[];
}

/**
 * Emits one row per mismatching aligned base in a read alignment.
 *
 * The transform uses the read sequence, CIGAR string, and MD tag. The MD tag is
 * required because ordinary `M` CIGAR operations do not distinguish matches
 * from mismatches. The output rows preserve the input row fields, or only
 * the fields listed in `copyFields` when it is defined, and add fixed mismatch
 * fields: `mismatchStart`, `mismatchEnd`, `readOffset`, `base`, `refBase`, and
 * optionally `baseQuality`. Reference coordinates are 0-based, half-open.
 */
export interface AlignmentMismatchesParams extends TransformParamsBase {
    type: "alignmentMismatches";

    /**
     * The read's reference start coordinate.
     *
     * __Default value:__ `"start"`
     */
    start?: Field;

    /**
     * The CIGAR string.
     *
     * __Default value:__ `"cigar"`
     */
    cigar?: Field;

    /**
     * Read sequence field.
     *
     * __Default value:__ `"seq"`
     */
    sequence?: Field;

    /**
     * Base quality field.
     *
     * __Default value:__ `"qual"`
     */
    quality?: Field;

    /**
     * MD tag field.
     *
     * __Default value:__ `"md"`
     */
    md?: Field;

    /**
     * Top-level input fields copied to the emitted mismatch rows.
     *
     * If omitted, all input fields are copied. This can be used to avoid
     * copying bulky fields such as read sequence or base quality arrays while
     * still allowing the transform to read its input fields.
     */
    copyFields?: string[];
}

export interface PileupParams extends TransformParamsBase {
    type: "pileup";

    /**
     * The field representing the start coordinate of the segment (inclusive).
     */
    start: Field;

    /**
     * The field representing the end coordinate of the segment (exclusive).
     */
    end: Field;

    /**
     * The output field name for the computed lane.
     *
     * **Default:** `"lane"`.
     */
    as?: string;

    /**
     * The spacing between adjacent segments on the same lane in coordinate units.
     *
     * **Default:** `1`.
     */
    spacing?: number;

    /**
     * An optional field indicating the preferred lane. Use together with the
     * `preferredOrder` property.
     */
    preference?: Field;

    /**
     * The order of the lane preferences. The first element contains the value that
     * should place the segment on the first lane and so forth.
     * If the preferred lane is occupied, the first available lane is taken.
     */
    preferredOrder?: string[] | number[] | boolean[];
}

interface CoverageCoordinateParams extends TransformParamsBase {
    /**
     * The optional chromosome field for grouping intervals by chromosome.
     */
    chrom?: Field;

    /**
     * The field representing the start coordinate of the segment (inclusive).
     */
    start: Field;

    /**
     * The field representing the end coordinate of the segment (exclusive).
     */
    end: Field;

    /**
     * The output field for the chromosome.
     *
     * **Default:** Same as `chrom`
     */
    asChrom?: string;

    /**
     * The output field for the start coordinate.
     *
     * **Default:** Same as `start`
     */
    asStart?: string;

    /**
     * The output field for the end coordinate.
     *
     * **Default:** Same as `end`
     */
    asEnd?: string;
}

/**
 * Count overlapping intervals by category. Sort called intervals by start
 * within each facet or chromosome. If `chrom` is specified, supply each
 * chromosome in a single block within the facet.
 *
 * Emits one row per present category in each span. The total counts all
 * called intervals in the span.
 */
export interface CategoricalCoverageParams extends CoverageCoordinateParams {
    type: "categoricalCoverage";

    /** The input field containing a string, boolean, or finite numeric category. Use null for uncalled intervals. */
    category: Field;

    /**
     * Output names for the category, count, and total, in that order.
     * All output names must be distinct and nonempty. `__uniqueId` is reserved.
     *
     * __Default value:__ `["category", "count", "total"]`
     */
    as?: [string, string, string];
}

/**
 * Supply finite numeric coordinates with `start < end`.
 * Sort intervals by start. With `chrom`, keep each chromosome together and
 * sort by start within each chromosome.
 */
export interface CoverageParams extends CoverageCoordinateParams {
    type: "coverage";

    /** A finite numeric weight field, such as a copy ratio. */
    weight?: Field;

    /**
     * The output field for the computed coverage.
     */
    as?: string;
}

/** A local output name, or a push to the nearest ancestor's bare parameter. */
export type TransformOutput = string | { name: string; push: "outer" };

/** Projects a completed row stream into a read-only parameter array. */
export interface ValuesParams extends TransformParamsBase {
    type: "values";

    /** Field whose scalar values form the output array, preserving order and duplicates. */
    field: Field;

    /**
     * Publishes the array as a read-only parameter.
     *
     * A string such as `"categories"` creates the output in this view.
     * Use `{ "name": "categories", "push": "outer" }` to publish into the nearest
     * ancestor that declares `{ "name": "categories" }` in its `params`.
     * The ancestor declaration accepts only `name` and an optional `description`.
     *
     * Claimed outputs are read-only and start with an empty array when the
     * producer view is constructed. Each output has exactly one producer.
     */
    param: TransformOutput;
}

/** Forks the current input while the main pipeline continues unchanged. */
export interface BranchParams extends TransformParamsBase {
    type: "branch";

    /** Side transforms in the same parameter scope as the owning view. */
    transform: TransformParams[];
}

/** Publishes the current table while passing its rows onward. */
export interface PublishParams extends TransformParamsBase {
    type: "publish";

    /**
     * Names the current rows as a read-only dataset in this view. Later lookups
     * and descendant views can read the table by name.
     * The input must be an eager, unpartitioned table.
     */
    dataset: string;
}

export interface CollectParams extends TransformParamsBase {
    type: "collect";

    /**
     * Arranges the data into consecutive batches based on the groups.
     * This is mainly intended for internal use so that faceted data can
     * be handled as batches.
     */
    groupby?: Field[];

    /**
     * The sort order.
     */
    sort?: CompareParams;
}

export interface SampleParams extends TransformParamsBase {
    type: "sample";

    /**
     * The maximum number of rows per facet. An expression can update the limit
     * as parameters change. The limit must be a positive integer.
     *
     * **Default:** `500`
     */
    size?: number | ExprRef;
}

interface TextTransformParams {
    /**
     * The input field must exist. The transform treats `null` and `undefined`
     * as empty strings.
     */
    field: Field;

    /**
     * The font typeface. Uses the same asynchronously loaded SDF fonts as the
     * `"text"` mark.
     *
     * **Default without `style`:** `"Lato"`
     */
    font?: string;

    /**
     * The font style. Valid values: `"normal"` and `"italic"`.
     *
     * **Default without `style`:** `"normal"`
     */
    fontStyle?: FontStyle;

    /**
     * The font weight. The following strings and numbers are valid values:
     * `"thin"` (`100`), `"light"` (`300`), `"regular"` (`400`),
     * `"normal"` (`400`), `"medium"` (`500`), `"bold"` (`700`),
     * `"black"` (`900`)
     *
     * **Default without `style`:** `"regular"`
     */
    fontWeight?: FontWeight;
}

interface SizedTextParams extends TextTransformParams {
    style?: never;

    /** Font size in pixels. */
    fontSize: number | ExprRef;
}

interface StyledTextParams extends TextTransformParams {
    /**
     * One or more named styles from `config.style`. The transform resolves
     * font settings like a text mark in the same view. Explicit font settings
     * on the transform override the style. A mark's size encoding has no effect.
     */
    style: string | string[];

    /** Override the text mark's configured `size` in pixels. */
    fontSize?: number | ExprRef;
}

interface MeasureTextParamsBase extends TransformParamsBase {
    type: "measureText";

    /**
     * The output field where the measured width is written.
     */
    as: string;
}

export interface SizedMeasureTextParams
    extends MeasureTextParamsBase, SizedTextParams {}
export interface StyledMeasureTextParams
    extends MeasureTextParamsBase, StyledTextParams {}

export type MeasureTextParams =
    SizedMeasureTextParams | StyledMeasureTextParams;

interface TruncateTextParamsBase extends TransformParamsBase {
    type: "truncateText";

    /**
     * Maximum width per line in pixels, including the ellipsis. Specify a
     * number, a field name for a finite width per row, or an expression
     * shared by all rows. Zero or negative widths produce an empty string.
     * Omit to keep the original text.
     */
    limit?: number | Field | ExprRef;

    /**
     * Text appended after truncation.
     *
     * __Default value:__ `"..."`
     */
    ellipsis?: string;

    /**
     * Output field for the truncated text. Choose a different name to keep
     * the original text for tooltips. For nested input, use a flat output name.
     *
     * __Default value:__ Same as `field`.
     */
    as?: string;
}

export interface SizedTruncateTextParams
    extends TruncateTextParamsBase, SizedTextParams {}
export interface StyledTruncateTextParams
    extends TruncateTextParamsBase, StyledTextParams {}

export type TruncateTextParams =
    SizedTruncateTextParams | StyledTruncateTextParams;

interface WrapTextParamsBase extends TransformParamsBase {
    type: "wrapText";

    /**
     * Target width in pixels. Specify a number, a field name for a width
     * per row, or an expression shared by all rows. Widths must be finite.
     * Zero or negative widths produce an empty string.
     */
    limit: number | Field | ExprRef;

    /**
     * Output field for the wrapped text. Choose a different name to keep
     * the original text for tooltips. For nested input, use a flat output name.
     *
     * __Default value:__ Same as `field`.
     */
    as?: string;
}

export interface SizedWrapTextParams
    extends WrapTextParamsBase, SizedTextParams {}
export interface StyledWrapTextParams
    extends WrapTextParamsBase, StyledTextParams {}

export type WrapTextParams = SizedWrapTextParams | StyledWrapTextParams;

export interface PackLegendLabelsParams extends TransformParamsBase {
    type: "packLegendLabels";

    /** Field containing the displayed text. Supply it to reserve space for explicit line breaks
     * and emit the additional height in pixels as `labelSpan`. */
    label?: Field;

    /**
     * The field that contains measured label width in pixels.
     */
    labelWidth: Field;

    /**
     * The direction in which entries are laid out.
     *
     * **Default:** `"vertical"`
     */
    direction?: "vertical" | "horizontal";

    /**
     * The number of columns in which to arrange entries.
     */
    columns?: number;

    /**
     * Symbol size in pixels squared, or a field containing per-entry symbol
     * sizes in pixels squared.
     *
     * **Default:** `100`
     */
    symbolSize?: number | Field;

    /**
     * Symbol stroke width in pixels, or a field containing per-entry stroke
     * widths in pixels.
     *
     * **Default:** `0`
     */
    symbolStrokeWidth?: number | Field;

    /**
     * Offset between the symbol and label in pixels.
     *
     * **Default:** `0`
     */
    labelOffset?: number;

    /**
     * Label font size in pixels.
     *
     * **Default:** `10`
     */
    fontSize?: number;

    /**
     * Padding between rows in pixels.
     *
     * **Default:** `0`
     */
    rowPadding?: number;

    /**
     * Padding between columns in pixels.
     *
     * **Default:** `0`
     */
    columnPadding?: number;

    /**
     * Horizontal offset for all generated entry coordinates in pixels.
     *
     * **Default:** `0`
     */
    xOffset?: number;

    /**
     * Horizontal offset for generated symbol coordinates in pixels.
     *
     * **Default:** `0`
     */
    symbolOffset?: number;

    /**
     * Vertical offset for all generated entry coordinates in pixels.
     *
     * **Default:** `0`
     */
    yOffset?: number;

    /**
     * Height of the pixel-space layout area. When provided, the transform also
     * emits inverted y coordinates for GenomeSpy's unit y range.
     */
    yExtent?: number | ExprRef;
}

export interface MergeFacetsParams extends TransformParamsBase {
    type: "mergeFacets";
}

export interface LinearizeGenomicCoordinateParams extends TransformParamsBase {
    type: "linearizeGenomicCoordinate";

    /**
     * Get the genome assembly from the scale of the channel.
     *
     * **Default:** `"x"`
     */
    channel?: "x" | "y";

    /**
     * The chromosome/contig field
     */
    chrom: Field;

    /**
     * The field or fields that contain intra-chromosomal positions
     */
    pos: Field | Field[];

    /**
     * An offset or offsets that allow for adjusting the numbering base. The offset
     * is subtracted from the positions.
     *
     * GenomeSpy uses internally zero-based indexing with half-open intervals.
     * UCSC-based formats (BED, etc.) generally use this scheme. However, for example,
     * VCF files use one-based indexing and must be adjusted by setting the offset to
     * `1`.
     *
     * **Default:** `0`
     */
    offset?: number | number[];

    /**
     * The output field or fields for linearized coordinates.
     */
    as: string | string[];
}

export interface FilterScoredLabelsParams extends TransformParamsBase {
    type: "filterScoredLabels";

    /**
     * The field representing the score used for prioritization.
     */
    score: Field;

    /**
     * The field representing element's width in pixels.
     */
    width: Field;

    /**
     * The field representing element's start position on the domain.
     */
    pos: Field;

    /**
     * The field representing element's end position on the domain.
     * If not specified, the `pos` field is used.
     */
    pos2?: Field;

    /**
     * Outputs the average of pos and pos2 as the midpoint of the element.
     * This is useful for elements that have a width, such as transcripts.
     * The midpoint is clamped to the visible region of the element.
     */
    asMidpoint?: string;

    /**
     * An optional field representing element's lane, e.g., if transcripts
     * are shown using a piled up layout. Each line is processed separately.
     */
    lane?: Field;

    /**
     * Padding (in pixels) around the element.
     *
     * **Default:** `0`
     */
    padding?: number;

    /**
     * **Default:** `"x"`
     */
    channel?: "x" | "y";
}

/** Parameters for GenomeSpy's generated axis-label layout pipeline. */
export interface AxisLabelLayoutParams extends TransformParamsBase {
    type: "axisLabelLayout";
    channel: PrimaryPositionalChannel;
    labelWidth: Field;
    labelFontSize: number;
    labelAngle: number;
    labelAlign: "left" | "center" | "right";
    labelBaseline: Baseline;
    labelFlush: false | number;
    labelFlushZoomExtent: boolean;
    labelFlushOffset: number;
    labelOffset: string;
    labelOverlap: false | "auto" | "parity" | "greedy";
    labelSeparation: number;
    labelVisible: string;
    chromLabelWidth?: Field;
    chromLabelAlign?: "left" | "center" | "right";
    chromLabelPadding?: number;
    chromLabelSpacing?: number;
}

export interface Displace1DParams extends TransformParamsBase {
    type: "displace1d";

    /**
     * The field containing the original position. Input rows must be ordered by
     * ascending `pos * positionFactor`.
     */
    pos: Field;

    /**
     * The full collision length, including any desired spacing, or a field
     * containing that length. The value uses the same units as the scaled
     * positions and output displacement. An expression provides a reactive
     * scalar length shared by all rows.
     */
    length: number | Field | ExprRef;

    /**
     * A multiplier applied to `pos` before placement. An expression can
     * convert position units to logical pixels and react to zoom or layout
     * changes. Use an ascending `pos` sort for a positive factor and a
     * descending sort for a negative factor. Place a `collect` transform before
     * this transform to buffer input for expression-driven updates.
     *
     * __Default value:__ `1`
     */
    positionFactor?: number | ExprRef;

    /**
     * Preferred outer bounds for the placed collision intervals, expressed in
     * the original `pos` coordinate system. The bounds are multiplied by
     * `positionFactor` together with the item positions. When all items cannot
     * fit, they remain non-overlapping and extend beyond the bounds by the
     * minimum necessary amount. An expression can update the bounds reactively.
     */
    extent?: [number, number] | ExprRef;

    /**
     * The output field for signed displacement.
     *
     * __Default value:__ `"displacement"`
     */
    as?: string;
}

/**
 * Progressively displaces axis-aligned rectangles to reduce overlap while
 * keeping them close to positions mapped through the view's positional scales
 * and projection.
 * Every input row receives signed pixel offsets. Earlier rows have higher
 * placement priority.
 */
export interface Displace2DParams extends TransformParamsBase {
    type: "displace2d";

    /**
     * Field containing a unique string or finite numeric identifier. Matching
     * keys retain progressive placement across upstream data updates.
     */
    key?: Field;

    /** Field containing the x anchor, or the column in a triangle projection. */
    x: Field;

    /** Field containing the y anchor, or the row in a triangle projection. */
    y: Field;

    /**
     * Collision width in logical pixels, including any desired horizontal
     * spacing. A number or expression supplies one value for all rows; a field
     * supplies per-row values. Values must be non-negative. Setting either
     * collision dimension to zero disables displacement for that row.
     */
    width: number | Field | ExprRef;

    /**
     * Collision height in logical pixels, including any desired vertical
     * spacing. A number or expression supplies one value for all rows; a field
     * supplies per-row values. Values must be non-negative. Setting either
     * collision dimension to zero disables displacement for that row.
     */
    height: number | Field | ExprRef;

    /**
     * Width in logical pixels of an obstacle centered on the anchor. A number
     * or expression supplies one value for all rows; a field supplies per-row
     * values. Setting either anchor dimension to zero disables the obstacle for
     * that row.
     *
     * __Default value:__ `0`
     */
    anchorWidth?: number | Field | ExprRef;

    /**
     * Height in logical pixels of an obstacle centered on the anchor. A number
     * or expression supplies one value for all rows; a field supplies per-row
     * values. Setting either anchor dimension to zero disables the obstacle for
     * that row.
     *
     * __Default value:__ `0`
     */
    anchorHeight?: number | Field | ExprRef;

    /**
     * Easing half-life in milliseconds for displayed offsets as they approach
     * their solved positions. Larger values make label motion slower without
     * changing the placement. An expression can adjust the speed while the
     * visualization is running. Must be positive and finite.
     *
     * __Default value:__ `120`
     */
    animationHalfLife?: number | ExprRef;

    /**
     * Names of the output fields for signed horizontal and vertical pixel
     * offsets. Positive values move right and down, respectively. Neither name
     * may overwrite `key`.
     *
     * __Default value:__ `["xDisplacement", "yDisplacement"]`
     */
    as?: [string, string];
}

export interface FlattenCompressedExonsParams extends TransformParamsBase {
    type: "flattenCompressedExons";

    /**
     * The field containing the exons.
     *
     * **Default:** `"exons"`
     */
    exons?: Field;

    /**
     * Start coordinate of the gene body.
     *
     * **Default:** `"start"`
     */
    start?: Field;

    /**
     * Field names for the flattened exons.
     *
     * **Default:** `["exonStart", "exonEnd"]`
     */
    as?: [string, string];
}

export type TransformParams =
    | DendrogramParams
    | AlignmentMismatchesParams
    | AggregateParams
    | BinParams
    | CollectParams
    | ValuesParams
    | BranchParams
    | PublishParams
    | CoverageParams
    | CategoricalCoverageParams
    | CoordinateLookupParams
    | CrossParams
    | Displace1DParams
    | Displace2DParams
    | FlattenDelimitedParams
    | FormulaParams
    | LookupParams
    | FilterViewportParams
    | FilterParams
    | AxisLabelLayoutParams
    | FilterScoredLabelsParams
    | FlattenParams
    | FlattenCompressedExonsParams
    | FlattenCigarParams
    | FlattenSequenceParams
    | IdentifierParams
    | JoinAggregateParams
    | LinearizeGenomicCoordinateParams
    | MeasureTextParams
    | TruncateTextParams
    | WrapTextParams
    | PackLegendLabelsParams
    | MergeFacetsParams
    | PileupParams
    | ProjectParams
    | RegexExtractParams
    | FoldParams
    | RegexFoldParams
    | SampleParams
    | SetIntersectionParams
    | StackParams
    | WindowParams;
