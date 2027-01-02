/*!
 * Adapted from vega-encode:
 * https://github.com/vega/vega/blob/master/packages/vega-encode/src/ticks.js
 *
 * Copyright (c) 2015-2018, University of Washington Interactive Data Lab
 * All rights reserved.
 *
 * BSD-3-Clause License: https://github.com/vega/vega-lite/blob/master/LICENSE
 */

/* eslint-disable */
// @ts-nocheck

// This file is a mess
// TODO: Fix types, etc.

import { isLogarithmic } from "vega-scale";
import { error, isNumber, isObject, isString, peek, span } from "vega-util";
import { format as numberFormat, formatSpecifier } from "d3-format";
import { getScalePositionAdjustment } from "../scales/scalePosition.js";

/**
 * Determine the tick count or interval function.
 *
 * @param {import("../encoder/encoder.js").VegaScale} scale - The scale for which to generate tick values.
 * @param {number | {step: number, interval: number}} count - The desired tick count or interval specifier.
 * @param {number} minStep - The desired minimum step between tick values.
 * @return {*} - The tick count or interval function.
 */
export function tickCount(scale, count, minStep) {
    var step;

    if (isNumber(count) && minStep != null) {
        count = Math.min(count, ~~(span(scale.domain()) / minStep) || 1);
    }

    if (isObject(count)) {
        step = count.step;
        count = count.interval;
    }

    return count;
}

/**
 * Filter a set of candidate tick values, ensuring that only tick values
 * that lie within the scale range are included.
 * @param {import("../encoder/encoder.js").VegaScale} scale - The scale for which to generate tick values.
 * @param {Array<*>} ticks - The candidate tick values.
 * @param {*} count - The tick count or interval function.
 * @return {Array<*>} - The filtered tick values.
 */
export function validTicks(scale, ticks, count) {
    const indexLike = scale.type === "index" || scale.type === "locus";
    const positionAdjustment = indexLike
        ? getScalePositionAdjustment(scale)
        : 0;
    var range = scale.range(),
        lo = indexLike ? range[0] : Math.floor(range[0]),
        hi = indexLike ? peek(range) : Math.ceil(peek(range));

    if (lo > hi) {
        range = hi;
        hi = lo;
        lo = range;
    }

    ticks = ticks.filter(function (v) {
        v = scale(v) + positionAdjustment;
        return lo <= v && v <= hi;
    });

    if (count > 0 && ticks.length > 1) {
        var endpoints = [ticks[0], peek(ticks)];
        while (ticks.length > count && ticks.length >= 3) {
            ticks = ticks.filter(function (_, i) {
                return !(i % 2);
            });
        }
        if (ticks.length < 3) {
            ticks = endpoints;
        }
    }

    return ticks;
}

/**
 * Generate tick values for the given scale and approximate tick count or
 * interval value. If the scale has a 'ticks' method, it will be used to
 * generate the ticks, with the count argument passed as a parameter. If the
 * scale lacks a 'ticks' method, the full scale domain will be returned.
 * @param {import("../encoder/encoder.js").VegaScale} scale - The scale for which to generate tick values.
 * @param {*} [count] - The approximate number of desired ticks.
 * @param {number[]} [minorTicks] - Collect subdivisions on index and locus scales.
 * @param {number} [divisions] - Requested intervals per major step.
 * @return {any[]} - The generated tick values.
 */
export function tickValues(scale, count, minorTicks, divisions) {
    return scale.bins
        ? validTicks(scale, binValues(scale.bins, count))
        : scale.ticks
          ? scale.ticks(count, minorTicks, divisions)
          : scale.domain();
}

/**
 * Generate tick values for an array of bin values.
 * @param {Array<*>} bins - An array of bin boundaries.
 * @param {Number} [count] - The approximate number of desired ticks.
 * @return {Array<*>} - The generated tick values.
 */
function binValues(bins, count) {
    var n = bins.length,
        stride = ~~(n / (count || n));

    return stride < 2
        ? bins.slice()
        : bins.filter(function (x, i) {
              return !(i % stride);
          });
}

/**
 * Generate a label format function for a scale. If the scale has a
 * 'tickFormat' method, it will be used to generate the formatter, with the
 * count and specifier arguments passed as parameters. If the scale lacks a
 * 'tickFormat' method, the returned formatter performs simple string coercion.
 * If the input scale is a logarithmic scale and the format specifier does not
 * indicate a desired decimal precision, a special variable precision formatter
 * that automatically trims trailing zeroes will be generated.
 * @param {import("../encoder/encoder.js").VegaScale} scale - The scale for which to generate the label formatter.
 * @param {*} [count] - The approximate number of desired ticks.
 * @param {string} [specifier] - The format specifier. Must be a legal d3
 *   specifier string (see https://github.com/d3/d3-format#formatSpecifier).
 * @param {boolean} [filterLogTicks=true] - Hide minor logarithmic tick labels.
 *   Disable for readouts that must display arbitrary numeric values.
 * @return {function(*):string} - The generated label formatter.
 */
export function tickFormat(scale, count, specifier, filterLogTicks = true) {
    // d3-format interprets a zero or invalid count as a request for six
    // fractional digits. Expression-based axis counts can temporarily be
    // zero while a view is waiting for its first layout pass, so use the
    // scale's normal default precision in that case.
    const formatCount =
        typeof count == "number" && (!Number.isFinite(count) || count <= 0)
            ? undefined
            : count;
    var format = scale.tickFormat
        ? scale.tickFormat(formatCount, specifier)
        : specifier
          ? numberFormat(specifier)
          : String;

    if (isLogarithmic(scale.type)) {
        var logfmt = variablePrecision(specifier);
        format =
            scale.bins || !filterLogTicks ? logfmt : filter(format, logfmt);
    }

    return format;
}

function filter(sourceFormat, targetFormat) {
    return function (_) {
        return sourceFormat(_) ? targetFormat(_) : "";
    };
}

function variablePrecision(specifier) {
    var s = formatSpecifier(specifier || ",");

    if (s.precision == null) {
        s.precision = 12;
        switch (s.type) {
            case "%":
                s.precision -= 2;
                break;
            case "e":
                s.precision -= 1;
                break;
        }
        return trimZeroes(
            numberFormat(s), // number format
            numberFormat(".1f")(1)[1] // decimal point character
        );
    } else {
        return numberFormat(s);
    }
}

function trimZeroes(format, decimalChar) {
    return function (x) {
        var str = format(x),
            dec = str.indexOf(decimalChar),
            idx,
            end;

        if (dec < 0) return str;

        idx = rightmostDigit(str, dec);
        end = idx < str.length ? str.slice(idx) : "";
        while (--idx > dec)
            if (str[idx] !== "0") {
                ++idx;
                break;
            }

        return str.slice(0, idx) + end;
    };
}

function rightmostDigit(str, dec) {
    var i = str.lastIndexOf("e"),
        c;
    if (i > 0) return i;
    for (i = str.length; --i > dec;) {
        c = str.charCodeAt(i);
        if (c >= 48 && c <= 57) return i + 1; // is digit
    }
}
