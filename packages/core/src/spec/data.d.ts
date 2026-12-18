/*!
 * Adapted from
 * https://github.com/vega/vega-lite/blob/master/src/data.ts
 *
 * Copyright (c) 2015-2018, University of Washington Interactive Data Lab
 * All rights reserved.
 *
 * BSD-3-Clause License: https://github.com/vega/vega-lite/blob/master/LICENSE
 */

/*
 * Constants and utilities for data.
 */
import { Axis } from "./axis.js";
import {
    ChannelWithScale,
    FieldName,
    PrimaryPositionalChannel,
    Scalar,
    Type as ChannelType,
} from "./channel.js";
import { ExprRef } from "./parameter.js";

export type ParseValue =
    null | string | "string" | "boolean" | "date" | "number";

export interface Parse {
    [field: string]: ParseValue;
}

export interface DataFormatBase {
    /**
     * If set to `null`, disable type inference based on the spec and only use type inference based on the data.
     * Alternatively, a parsing directive object can be provided for explicit data types. Each property of the object corresponds to a field name, and the value to the desired data type (one of `"number"`, `"boolean"`, `"date"`, or null (do not parse the field)).
     * For example, `"parse": {"modified_on": "date"}` parses the `modified_on` field in each input record a Date value.
     *
     * For `"date"`, we parse data based using Javascript's [`Date.parse()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/parse).
     * Specific date formats can be provided (e.g., `{foo: "date:'%m%d%Y'"}`), using the [d3-time-format syntax](https://github.com/d3/d3-time-format#locale_format). UTC date format parsing is supported similarly (e.g., `{foo: "utc:'%m%d%Y'"}`). See more about UTC parsing in the [Vega-Lite UTC time documentation](https://vega.github.io/vega-lite/docs/timeunit.html#utc).
     */
    parse?: Parse | null;

    /**
     * Type of input data: `"json"`, `"csv"`, `"tsv"`, `"dsv"`.
     *
     * __Default value:__  The default format type is determined by the extension of the file URL.
     * Compression suffixes such as `.gz` are ignored during inference.
     * If no extension is detected, `"json"` will be used by default.
     */
    type?: DataFormatType;
}

export interface CsvDataFormat extends DataFormatBase {
    type?: "csv" | "tsv";

    /**
     * Optional ordered list of field names for headerless CSV or TSV input.
     * When provided, the first row is interpreted as data rather than a header row.
     */
    columns?: string[];
}

export interface DsvDataFormat extends DataFormatBase {
    type?: "dsv";

    /**
     * The delimiter between records. The delimiter must be a single character (i.e., a single 16-bit code unit); so, ASCII delimiters are fine, but emoji delimiters are not.
     *
     * @minLength 1
     * @maxLength 1
     */
    delimiter: string;

    /**
     * Optional ordered list of field names for headerless delimiter-separated input.
     * When provided, the first row is interpreted as data rather than a header row.
     */
    columns?: string[];
}

export interface JsonDataFormat extends DataFormatBase {
    type?: "json";

    /**
     * The JSON property containing the desired data.
     * This parameter can be used when the loaded JSON file may have surrounding structure or meta-data.
     * For example `"property": "values.features"` is equivalent to retrieving `json.values.features`
     * from the loaded JSON object.
     */
    property?: string;
}

export interface BedDataFormat extends DataFormatBase {
    type: "bed";
}

export interface BedpeDataFormat extends DataFormatBase {
    type: "bedpe";

    /**
     * Optional ordered list of field names for headerless BEDPE input.
     * If omitted, BEDPE fields are resolved from the default BEDPE column
     * order or from a matching header row when present.
     */
    columns?: string[];
}

export interface WigDataFormat extends DataFormatBase {
    /**
     * Parses fixedStep and variableStep WIG records into genomic intervals.
     */
    type: "wig";
}

export interface VcfDataFormat extends DataFormatBase {
    /**
     * Parses Variant Call Format records and materializes sample columns in
     * the `SAMPLES` object.
     */
    type: "vcf";
}

/**
 * Other data format, such as `"fasta"`
 */
export interface OtherDataFormat extends DataFormatBase {
    type: string;
}

export type DataFormat =
    | CsvDataFormat
    | DsvDataFormat
    | JsonDataFormat
    | BedDataFormat
    | BedpeDataFormat
    | WigDataFormat
    | VcfDataFormat
    | OtherDataFormat;

export type DataFormatType = "json" | "csv" | "tsv" | "dsv" | string;

export type DataSource =
    UrlData | InlineData | NamedData | DynamicCallbackData | LazyData;

export type Data = DataSource | Generator;

export type InlineDataset =
    number[] | string[] | boolean[] | object[] | string | object;

export interface DataBase {
    /**
     * A description of the data source. Can be used for documentation and to
     * explain the role of the data in the visualization.
     */
    description?: string;

    /**
     * An object that specifies the format for parsing the data.
     */
    format?: DataFormat;

    /**
     * Provide a placeholder name and bind data at runtime.
     */
    name?: string;
}

export interface UrlList {
    /**
     * A URL that returns a list of URLs to load the data set.
     * The URLs in the list can be absolute or relative to the URL of the list.
     */
    urlsFromFile: string;

    /**
     * The format of the data in the list.
     * If the type is `"json"`, the list is expected to be an array of strings.
     * If the type is `"csv"` or `"tsv"`, the list is expected to be a table with a single column named `url`.
     *
     * __Default value:__ `"txt"`
     */
    type?: "json" | "csv" | "tsv";
}

export interface UrlTemplate {
    /**
     * URL template. The value from `values` is substituted for the placeholder
     * named by `field`, for example `{sample}`.
     */
    template: string;

    /**
     * Values used for template expansion. Duplicate resolved URLs are loaded
     * once. An ExprRef can reference reactive parameters such as
     * `visibleSamples`.
     */
    values: Scalar[] | ExprRef;

    /**
     * Field name used as the template placeholder and as the datum field
     * attached to loaded rows.
     */
    field: FieldName;

    /**
     * Whether to attach the template value to each loaded datum using `field`
     * as the datum field name. Disable this when the expanded URL identifies
     * only a file partition and the loaded data already contains the relevant
     * identifiers.
     *
     * __Default value:__ `true`
     */
    attach?: boolean;

    /**
     * Maximum number of distinct resolved values to load. If the limit is
     * exceeded, the source loads no data.
     */
    maxValues?: number;

    /**
     * Behavior when loading an expanded URL fails. The default `"error"`
     * fails the data source. Use `"skip"` when some expanded URLs are expected
     * to be unavailable, for example when data files for some patients have
     * not been generated yet.
     *
     * __Default value:__ `"error"`
     */
    onLoadError?: "error" | "skip";
}

export interface IndexUrlTemplate {
    /**
     * URL template for index files. Uses the same values and field placeholder
     * as the `url` template.
     */
    template: string;
}

export type UrlSourceRef = string | string[] | ExprRef | UrlList | UrlTemplate;

export type SingleUrlSourceRef = string | ExprRef | UrlTemplate;

export type MultiUrlSourceRef = string | string[] | ExprRef | UrlTemplate;

export type IndexUrlSourceRef = string | ExprRef | IndexUrlTemplate;

export interface UrlData extends DataBase {
    /**
     * An URL, a list of URLs, or a URL expansion definition from which to load
     * the data set.
     *
     * A URL template can expand values from an ExprRef and attach the expanded
     * value as a field to loaded rows.
     *
     * Gzip-compressed resources are decompressed transparently when the URL,
     * MIME type, or payload indicates gzip content. Use the `format.type`
     * property to ensure the loaded data is correctly parsed.
     */
    url: UrlSourceRef;
}

export interface InlineData extends DataBase {
    /**
     * The full data set, included inline. This can be an array of objects or primitive values, an object, or a string.
     * Arrays of primitive values are ingested as objects with a `data` property. Strings are parsed according to the specified format type.
     */
    values: InlineDataset;
}

export interface NamedData extends DataBase {
    /**
     * Provide a placeholder name and bind data at runtime.
     */
    name: string;
}

export interface DynamicCallbackData extends DataBase {
    /**
     * The View class has `getDynamicData()` methods that provides the data.
     * This is intended for internal use.
     */
    dynamicCallbackSource: boolean;
}

export type Generator = SequenceGenerator;

export interface GeneratorBase {
    /**
     * A description of the data source. Can be used for documentation and to
     * explain the role of the generated data in the visualization.
     */
    description?: string;

    /**
     * Provide a placeholder name and bind data at runtime.
     */
    name?: string;
}

export interface SequenceGenerator extends GeneratorBase {
    /**
     * Generate a sequence of numbers.
     */
    sequence: SequenceParams;
}

export interface SequenceParams {
    /**
     * The starting value of the sequence (inclusive).
     */
    start: number | ExprRef;
    /**
     * The ending value of the sequence (exclusive).
     */
    stop: number | ExprRef;
    /**
     * The step value between sequence entries.
     *
     * __Default value:__ `1`
     */
    step?: number | ExprRef;

    /**
     * The name of the generated sequence field.
     *
     * __Default value:__ `"data"`
     */
    as?: FieldName | ExprRef;
}

export interface LazyData {
    /**
     * A description of the data source. Can be used for documentation and to
     * explain the role of the lazy data in the visualization.
     */
    description?: string;

    lazy: LazyDataParams;
}

export type LazyDataParams =
    | AxisTicksData
    | ScaleGroupsData
    | LegendEntriesData
    | LegendGradientData
    | LegendGradientTicksData
    | AxisGenomeData
    | HiGlassData
    | HicData
    | IndexedFastaData
    | TwoBitData
    | BigWigData
    | FigWigData
    | BigBedData
    | BamData
    | TabixTsvData
    | Gff3Data
    | VcfData;

/**
 * Fetches a HiGlass contact matrix as regular two-dimensional raster tiles.
 * During navigation, `debounce` delays requests for missing tiles until the
 * viewport settles. Cached windows appear on the next frame.
 */
export interface HiGlassData extends Pick<DebouncedData, "debounce"> {
    type: "higlass";

    /**
     * Name a read-only parameter reporting `binSize` in bp, `zoomLevel`,
     * `tileCount` and `cellCount` for the last published matrix window.
     * Counts include mirrored positions and missing values in the tiles.
     */
    metadataParam?: string;

    /** Base URL of the HiGlass API, for example `https://higlass.io/api/v1/`. */
    url: string;

    /** HiGlass tileset UID. */
    tileset: string;

    /**
     * Maximum memory for decoded tiles cached by this source, in MiB.
     * Set to zero to disable retaining tiles for later requests.
     *
     * __Default value:__ `64`
     * @minimum 0
     */
    cacheSizeMiB?: number;
}

/** Reads a Juicer .hic contact matrix as two-dimensional raster tiles. */
export interface HicData extends Pick<DebouncedData, "debounce"> {
    type: "hic";

    /**
     * Name a read-only parameter reporting `binSize` in bp, `normalization`,
     * `tileCount` and `cellCount` for the last published matrix window.
     * Cells include missing values in published tiles. Absent chromosome
     * pairs contribute no tiles. The initial normalization is an empty string.
     */
    metadataParam?: string;

    /** URL of the .hic file. The server must support HTTP byte-range requests. */
    url: string;

    /**
     * Stored normalization to apply, such as `"KR"` or `"SCALE"`.
     * The normalization must be available for the displayed chromosomes and bin size.
     *
     * __Default value:__ `"NONE"` (raw counts)
     */
    normalization?: string | ExprRef;

    /**
     * Maximum memory retained for decoded raster tiles, in MiB.
     * Set to zero to disable retaining tiles for later requests.
     *
     * __Default value:__ `32`
     * @minimum 0
     */
    cacheSizeMiB?: number;
}

/** Generates group endpoints from resolved positional band/point/index/locus scales. */
export interface ScaleGroupsData {
    type: "scaleGroups";

    /**
     * One or both positional channels, without duplicates. Each contributes
     * `xGroup`, `xStart`, `xEnd` or the corresponding `y` fields. Two channels
     * produce their Cartesian product. Index/locus endpoints are half-open
     * numeric intervals. Band/point endpoints are category values at the outer
     * edges of each group. Reversing the range swaps these categories. Use
     * `band: 0` for Start and `band: 1` for End. Point groups span their centers.
     * Guide views should share the data-bearing view's scales and set
     * `domainInert: true`.
     */
    channels: ("x" | "y")[];
}

export interface DebouncedData {
    /**
     * Debounce time for data updates, in milliseconds. Debouncing prevents
     * excessive data updates when the user is zooming or panning around.
     *
     * __Default value:__ `200`
     */
    debounce?: number | ExprRef;

    /**
     * Debounce time for scale-domain driven data updates, in milliseconds.
     *
     * __Default value:__ `200`
     */
    debounceDomainChange?: number | ExprRef;

    /**
     * The debounce mode for data updates. If set to `"domain"`, domain change
     * events (panning and zooming) will be debounced. If set to `"window"`,
     * the data fetches initiated by the changes to the visible window (or tile)
     * will be debounced.  If your data is small, the `"window"` is better as
     * it will start fetching data while the user is still panning around,
     * resulting in a shorter perceived latency.
     *
     * __Default value:__ `"window"`
     *
     */
    debounceMode?: "domain" | "window";
}

export interface AxisTicksData {
    type: "axisTicks";

    /** Optional axis properties */
    axis?: Axis;

    /** Which channel's scale domain to listen to */
    channel: PrimaryPositionalChannel;
}

/**
 * Internal data source for generated legend entries.
 *
 * @internal
 */
export interface LegendEntriesData {
    type: "legendEntries";

    /** Which channel's scale domain to use */
    channel: ChannelWithScale;

    /** The data type of the source channel */
    dataType?: ChannelType;

    /** D3 number format specifier for labels */
    format?: string;

    /** Explicit legend values */
    values?: Scalar[];

    /** Number of representative entries to generate for quantitative scales */
    count?: number;

    /**
     * Whether size entries should also include the scale output as a stroke
     * width for stroke-based legend symbols.
     *
     * @internal
     */
    sizeMode?: "area" | "strokeWidth";
}

/**
 * Internal data source for generated gradient legend ramp samples.
 *
 * @internal
 */
export interface LegendGradientData {
    type: "legendGradient";

    /** Which channel's scale domain to use */
    channel: ChannelWithScale;

    /** Number of ramp samples to generate */
    count?: number;

    /** D3 number format specifier for labels derived from this source */
    format?: string;

    /** Explicit tick values derived from this source */
    values?: Scalar[];
}

/**
 * Internal data source for generated gradient legend ticks.
 *
 * @internal
 */
export interface LegendGradientTicksData {
    type: "legendGradientTicks";

    /** Which channel's scale domain to use */
    channel: ChannelWithScale;

    /** Number of ticks to generate */
    count?: number | ExprRef;

    /** D3 number format specifier for tick labels */
    format?: string;

    /** Explicit tick values */
    values?: Scalar[];
}

export interface AxisGenomeData {
    type: "axisGenome";

    /** Which channel's scale domain to use */
    channel: PrimaryPositionalChannel;
}

export interface IndexedFastaData extends DebouncedData {
    type: "indexedFasta";

    /**
     * Which channel's scale domain to monitor.
     *
     * __Default value:__ `"x"`
     */
    channel?: PrimaryPositionalChannel;

    /**
     * URL of the fasta file. URL templates must resolve to one URL.
     */
    url: SingleUrlSourceRef;

    /**
     * URL of the index file.
     * When `url` is a template, this can be an index URL template using the
     * same placeholder and values.
     *
     * __Default value:__ `url` + `".fai"`.
     */
    indexUrl?: IndexUrlSourceRef;

    /**
     * Size of each chunk when fetching the fasta file. Data is only fetched
     * when the length of the visible domain smaller than the window size.
     *
     * __Default value:__ `7000`
     */
    windowSize?: number;
}

/** Reads reference sequence from an indexed UCSC .2bit file. */
export interface TwoBitData extends DebouncedData {
    type: "twobit";

    /**
     * Which channel's scale domain to monitor.
     *
     * __Default value:__ `"x"`.
     */
    channel?: PrimaryPositionalChannel;

    /**
     * URL of the .2bit file. The server must support HTTP byte-range requests.
     * URL templates must resolve to one URL.
     */
    url: SingleUrlSourceRef;

    /**
     * Size of each fetched window in base pairs. Sequence is fetched when the
     * visible domain spans at most this many base pairs.
     *
     * __Default value:__ `7000`.
     */
    windowSize?: number;
}

export interface BigWigData extends DebouncedData {
    type: "bigwig";

    /**
     * Name a read-only parameter reporting `rowCount` before transforms,
     * `fileCount`, `summaryFileCount` and `windowSpan` in bp including
     * prefetch for the last published window. Each loaded file can use a
     * different resolution. A positive `summaryFileCount` means at least
     * one reader selected precomputed summaries.
     *
     * `loadedDomain` is the linearized genomic interval `[start, end)` in
     * assembly-wide bp, including prefetch. It is `null` before the first
     * publication and after the source invalidates its data.
     */
    metadataParam?: string;

    /**
     * Which channel's scale domain to monitor.
     *
     * __Default value:__ `"x"`
     */
    channel?: PrimaryPositionalChannel;

    /**
     * URL of the BigWig file. URL templates load multiple BigWig files and
     * attach the template field to loaded rows.
     */
    url: MultiUrlSourceRef;

    /**
     * The approximate minimum width of each data bin, in pixels.
     *
     * __Default value:__ `2`
     */
    pixelsPerBin?: number | ExprRef;
}

/** Multitrack signal data from a single Figwig file. */
export interface FigWigData extends DebouncedData {
    type: "figwig";

    /**
     * Name a read-only parameter reporting the last published window's
     * `rowCount` (finite bins across tracks), `trackCount` (tracks returned
     * by the reader), `binSize` in bp, `useSummaries` (whether the selected
     * resolution uses summaries) and `windowSpan` in bp including prefetch.
     * Fast mode can switch between raw values and summaries as you zoom.
     *
     * `loadedDomain` is the linearized genomic interval `[start, end)` in
     * assembly-wide bp, including prefetch. It is `null` before the first
     * publication and after the source invalidates its data.
     */
    metadataParam?: string;

    /**
     * Which channel's scale domain to monitor.
     *
     * __Default value:__ `"x"`
     */
    channel?: PrimaryPositionalChannel;

    /**
     * URL of one Figwig file. URL templates must resolve to exactly one URL.
     * Loaded rows contain `chrom`, `start`, `end`, `score`, and `sampleId`.
     * Track names supply `sampleId`; conflicting URL-template fields are errors.
     */
    url: SingleUrlSourceRef;

    /**
     * Track names to load, or an expression returning an array of track names.
     * Omit to load all tracks. An empty array produces empty data.
     */
    tracks?: string[] | ExprRef;

    /**
     * Signal query mode. `"fast"` favors interactive browsing by using rounded
     * summaries when their resolution meets `pixelsPerBin` or the finest
     * summary fits within `maxSummaryPixels`. Summary bins can be coarser than
     * requested, smoothing narrow features. NaNs contribute zero: wholly
     * missing bins appear as zero, and partial coverage pulls means toward zero.
     * Values and statistics derived from summary rows, including brush
     * summaries, are approximate and can change with zoom level. If required
     * summaries are unavailable, loading fails without a raw-data fallback.
     * At finer zooms, fast mode uses the same raw queries and resolution as
     * exact mode.
     *
     * `"exact"` computes bin means from raw values while omitting NaNs. Use it
     * when missing-aware bin means are required; broad views can transfer and
     * decode substantial raw data. Both modes emit bins, so exact mode does
     * not make arbitrary brush-region statistics exact.
     *
     * __Default value:__ `"fast"`
     */
    mode?: "exact" | "fast" | ExprRef;

    /**
     * Approximate minimum bin width in pixels; must be positive. Fast mode
     * rounds coarse bin widths up to a power-of-two multiple of the file's
     * tile size. Finite values, including zero, are preserved. Unwritten
     * Figwig bases are zeros; encode gaps as NaNs to preserve missingness in
     * exact queries.
     *
     * __Default value:__ `2`
     */
    pixelsPerBin?: number | ExprRef;

    /**
     * Maximum screen width of the finest summary bin when fast mode would
     * otherwise request finer raw bins. Must be nonnegative. Larger values
     * keep summaries in use closer to the data, reducing reads while smoothing
     * smaller features. Set to zero to require summaries to meet the `pixelsPerBin`
     * target. Coarser requested bins still follow `pixelsPerBin`.
     * Does not change exact mode or raw-data binning.
     *
     * __Default value:__ `4`
     */
    maxSummaryPixels?: number | ExprRef;
}

export interface BigBedData extends DebouncedData {
    type: "bigbed";

    /**
     * Name a read-only parameter reporting the last published window's
     * `rowCount` before transforms, `fileCount` (loaded files) and
     * `windowSpan` in bp including prefetch. All counts start at zero.
     *
     * `loadedDomain` is the linearized genomic interval `[start, end)` in
     * assembly-wide bp, including prefetch. It is `null` before the first
     * publication and after the source invalidates its data.
     */
    metadataParam?: string;

    /**
     * Which channel's scale domain to monitor.
     *
     * __Default value:__ `"x"`
     */
    channel?: PrimaryPositionalChannel;

    /**
     * URL of the BigBed file. URL templates load multiple BigBed files and
     * attach the template field to loaded rows.
     */
    url: MultiUrlSourceRef;

    /**
     * Size of each chunk when fetching the BigBed file. Data is only fetched
     * when the length of the visible domain smaller than the window size.
     *
     * __Default value:__ `1000000`
     */
    windowSize?: number | ExprRef;
}

export interface BamData extends DebouncedData {
    type: "bam";

    /**
     * Name a read-only parameter in the view declaring this BAM source.
     * For example, with `"metadataParam": "bam"`, a filter before
     * `alignmentMismatches` can use `bam.totalBases < 2000000`.
     *
     * The last published window supplies `readCount` (alignment records),
     * `totalBases` (stored sequence lengths including soft clips),
     * `cigarOpCount` (CIGAR operations) and `windowSpan` (bp including
     * prefetch). Counts include whole reads before any transforms.
     * Counts and span start at zero. An empty window still reports its span.
     * Loading, cancellation and failed requests preserve the previous value.
     *
     * Use immediate expressions for workload limits. Transitions and debounce
     * retain their usual timing. Avoid feeding this parameter back into the
     * source's own loading settings. Only supported on the view's main data.
     *
     * `loadedDomain` is the linearized genomic interval `[start, end)` in
     * assembly-wide bp, including prefetch. It is `null` before the first
     * publication and after the source invalidates its data.
     */
    metadataParam?: string;

    /**
     * Which channel's scale domain to monitor.
     *
     * __Default value:__ `"x"`
     */
    channel?: PrimaryPositionalChannel;

    /**
     * URL of the BAM file. URL templates must resolve to one URL.
     */
    url: SingleUrlSourceRef;

    /**
     * URL of the index file.
     * When `url` is a template, this can be an index URL template using the
     * same placeholder and values.
     *
     * __Default value:__ `url` + `".bai"`.
     */
    indexUrl?: IndexUrlSourceRef;

    /**
     * Size of each chunk when fetching the BAM file. Data is only fetched
     * when the length of the visible domain smaller than the window size.
     *
     * __Default value:__ `10000`
     */
    windowSize?: number | ExprRef;

    /**
     * SAM auxiliary tags to expose on each read, for example `["HP", "CB"]`.
     * Each tag is available as a field named `tag_` followed by the tag name,
     * for example `tag_HP`. The field is `undefined` when a read lacks the tag.
     * Tags that are not listed are not decoded.
     */
    tags?: string[];
}

export interface TabixData extends DebouncedData {
    /**
     * Which channel's scale domain to monitor.
     *
     * __Default value:__ `"x"`
     */
    channel?: PrimaryPositionalChannel;

    /**
     * URL of the bgzip-compressed file. URL templates load multiple files and
     * attach the template field to loaded rows.
     */
    url: MultiUrlSourceRef;

    /**
     * URL of the tabix index file.
     * When `url` is a template, this can be an index URL template using the
     * same placeholder and values.
     *
     * __Default value:__ `url` + `".tbi"`.
     */
    indexUrl?: IndexUrlSourceRef;

    /**
     * Add a `chr` (boolean) or custom (string) prefix to the chromosome names
     * in the Tabix file.
     *
     * __Default value:__ `false`
     */
    addChrPrefix?: boolean | string;

    /**
     * Window size in bases. Fetch data when the visible span is at most
     * this size. An expression can adjust the window with the file URL.
     *
     * __Default value:__ `3000000`
     */
    windowSize?: number | ExprRef;
}

export interface TabixTsvData extends TabixData {
    type: "tabix";

    /**
     * Name a read-only parameter reporting the last published window's
     * `rowCount` before transforms, `fileCount` (loaded files) and
     * `windowSpan` in bp including prefetch.
     *
     * `loadedDomain` is the linearized genomic interval `[start, end)` in
     * assembly-wide bp, including prefetch. It is `null` before the first
     * publication and after the source invalidates its data.
     */
    metadataParam?: string;

    /**
     * Ordered list of field names for headerless tabix TSV input.
     * If omitted, the source tries to read a commented header line from the
     * tabix file header or the first row of a plain TSV header.
     */
    columns?: string[];

    /**
     * Optional type parsing for TSV fields. When omitted, field types are
     * inferred automatically. Set to `null` to disable spec-based type
     * inference and rely on data inference, or provide a field-to-type map to
     * override selected columns.
     *
     * __Default value:__ `"auto"`
     */
    parse?: Parse | null;
}

export interface Gff3Data extends TabixData {
    type: "gff3";

    /**
     * Name a read-only parameter reporting `rowCount` (top-level groups),
     * `featureLineCount` (indexed feature lines before nesting), `fileCount`
     * and `windowSpan` in bp including prefetch for the last published window.
     *
     * `loadedDomain` is the linearized genomic interval `[start, end)` in
     * assembly-wide bp, including prefetch. It is `null` before the first
     * publication and after the source invalidates its data.
     */
    metadataParam?: string;
}

export interface VcfData extends TabixData {
    type: "vcf";

    /**
     * Name a read-only parameter reporting `rowCount` (variants),
     * `fileCount`, `sampleCounts` (sample columns per loaded file in URL
     * order) and `windowSpan` in bp including prefetch for the last published
     * window. Sample counts come from headers even when no variants overlap.
     *
     * `loadedDomain` is the linearized genomic interval `[start, end)` in
     * assembly-wide bp, including prefetch. It is `null` before the first
     * publication and after the source invalidates its data.
     */
    metadataParam?: string;
}

/**
 * Testing-only lazy data source. Not intended for production use.
 */
