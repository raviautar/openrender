// OpenRender dashboards: a small d3-compatible module, written for OpenRender (no code from d3 itself). It
// sets the global `d3` with the parts dashboards use, with d3's names and behaviour:
//   selection   select, selectAll, create, selection, and on a selection: select, selectAll, filter, data (with a key),
//               enter, exit, join, merge, append, insert, remove, clone, attr, style, property, classed, text, html,
//               datum, each, call, on, dispatch, node, nodes, size, empty, sort, order, raise, lower, transition
//               (an immediate stand-in: duration, delay, ease, tweens and on() are kept quiet and the end values set)
//   scales      scaleLinear, scaleLog, scaleSqrt, scalePow, scaleTime, scaleUtc, scaleBand, scalePoint, scaleOrdinal,
//               scaleSequential (domain, range, rangeRound, clamp, nice, ticks, tickFormat, invert, padding,
//               paddingInner, paddingOuter, align, bandwidth, step, unknown, interpolator, copy)
//   axes        axisBottom, axisLeft, axisTop, axisRight (ticks, tickArguments, tickValues, tickFormat, tickSize,
//               tickSizeInner, tickSizeOuter, tickPadding, offset, scale)
//   shapes      line, area, arc, pie, stack (stackOrderNone, stackOffsetNone, stackOffsetExpand, stackOffsetDiverging), path,
//               curveLinear, curveMonotoneX, curveStep, curveStepBefore, curveStepAfter
//   arrays      min, max, sum, mean, median, extent, group, groups, rollup, rollups, index, bin, range, ticks, tickStep,
//               tickIncrement, ascending, descending, sort, cumsum, quantile, variance, deviation, bisector, bisectLeft,
//               bisectRight, bisect, least, greatest, count, InternMap
//   format      format, formatPrefix, formatSpecifier, precisionFixed, precisionPrefix, precisionRound
//   time        timeFormat, utcFormat, timeParse, utcParse, isoFormat, isoParse, and the intervals timeSecond, timeMinute,
//               timeHour, timeDay, timeWeek, timeMonth, timeYear and utcSecond … utcYear (floor, ceil, round, offset,
//               range, count, every)
//   color       color, rgb, hsl, interpolate, interpolateNumber, interpolateRound, interpolateRgb, interpolateString,
//               interpolateBlues, interpolateGreens, interpolateGreys, interpolateOranges, interpolatePurples,
//               interpolateReds, interpolateViridis, interpolateCool, schemeCategory10, schemeTableau10
//   pointer, pointers
// Anything else (zoom, drag, brush, geo, hierarchy, force) is undefined.

(function () {
  "use strict";
  const d3 = {};

  // ---------------------------------------------------------------- arrays

  const num = (v) => (v == null || v === "" ? NaN : +v);
  const acc = (values, f) => {
    const out = [];
    let i = -1;
    for (const v of values) { ++i; out.push(f ? f(v, i, values) : v); }
    return out;
  };
  function ascending(a, b) { return a == null || b == null ? NaN : a < b ? -1 : a > b ? 1 : a >= b ? 0 : NaN; }
  function descending(a, b) { return a == null || b == null ? NaN : b < a ? -1 : b > a ? 1 : b >= a ? 0 : NaN; }
  function min(values, f) { let m; for (const v of acc(values, f)) if (v != null && (m === undefined ? v >= v : m > v)) m = v; return m; }
  function max(values, f) { let m; for (const v of acc(values, f)) if (v != null && (m === undefined ? v >= v : m < v)) m = v; return m; }
  function extent(values, f) { let lo, hi; for (const v of acc(values, f)) if (v != null && v >= v) { if (lo === undefined) lo = hi = v; else { if (lo > v) lo = v; if (hi < v) hi = v; } } return [lo, hi]; }
  function sum(values, f) { let s = 0; for (const v of acc(values, f)) { const x = num(v); if (x === x) s += x; } return s; }
  function count(values, f) { let n = 0; for (const v of acc(values, f)) { const x = num(v); if (x === x) n++; } return n; }
  function mean(values, f) { let s = 0, n = 0; for (const v of acc(values, f)) { const x = num(v); if (x === x) { s += x; n++; } } return n ? s / n : undefined; }
  function numbers(values, f) { return acc(values, f).map(num).filter((x) => x === x); }
  function quantileSorted(s, p, f = (x) => +x) {
    const n = s.length, at = (i) => +f(s[i], i, s);
    if (!n || isNaN((p = +p))) return undefined;
    if (p <= 0 || n < 2) return at(0);
    if (p >= 1) return at(n - 1);
    const i = (n - 1) * p, i0 = Math.floor(i);
    return at(i0) + (at(i0 + 1) - at(i0)) * (i - i0);
  }
  function quantile(values, p, f) { return quantileSorted(numbers(values, f).sort((a, b) => a - b), +p); }
  function median(values, f) { return quantile(values, 0.5, f); }
  function variance(values, f) {
    let n = 0, m = 0, s = 0;
    for (const v of acc(values, f)) { const x = num(v); if (x === x) { const d = x - m; m += d / ++n; s += d * (x - m); } }
    return n > 1 ? s / (n - 1) : undefined;
  }
  function deviation(values, f) { const v = variance(values, f); return v === undefined ? v : Math.sqrt(v); }
  function cumsum(values, f) { let s = 0; return Float64Array.from(acc(values, f), (v) => (s += +v || 0)); }
  function range(start, stop, step) {
    start = +start; stop = +stop; step = (n = arguments.length) < 2 ? (stop = start, start = 0, 1) : n < 3 ? 1 : +step;
    var n;
    const len = Math.max(0, Math.ceil((stop - start) / step)) | 0, out = new Array(len);
    for (let i = 0; i < len; i++) out[i] = start + i * step;
    return out;
  }
  // Blanks (null, undefined, NaN) compare with nothing, so a sort puts them after everything else, whichever way it runs.
  const blank = (v) => v == null || !(v >= v);
  const blanksLast = (a, b) => blank(a) - blank(b) || (a < b ? -1 : a > b ? 1 : 0);
  function sortFn(values, ...F) {
    const arr = Array.from(values), [cmp = ascending] = F;
    if (cmp === ascending) return arr.sort(blanksLast);
    if (F.length === 1 && cmp.length === 2) return arr.sort((a, b) => { const c = cmp(a, b); return c || c === 0 ? c : (cmp(b, b) === 0) - (cmp(a, a) === 0); });
    const keys = arr.map((v, i) => F.map((f) => f(v, i, arr)));
    return arr.map((_, i) => i).sort((i, j) => { for (let k = 0; k < F.length; k++) { const c = blanksLast(keys[i][k], keys[j][k]); if (c) return c; } return 0; }).map((i) => arr[i]);
  }
  function least(values, cmp = ascending) {
    let m, mv, first = true;
    for (const v of values) {
      if (cmp.length === 1) { const k = cmp(v); if (first ? !blank(k) : ascending(k, mv) < 0) { m = v; mv = k; first = false; } }
      else if (first ? cmp(v, v) === 0 : cmp(v, m) < 0) { m = v; first = false; }
    }
    return m;
  }
  function greatest(values, cmp = ascending) {
    let m, mv, first = true;
    for (const v of values) {
      if (cmp.length === 1) { const k = cmp(v); if (first ? !blank(k) : ascending(k, mv) > 0) { m = v; mv = k; first = false; } }
      else if (first ? cmp(v, v) === 0 : cmp(v, m) > 0) { m = v; first = false; }
    }
    return m;
  }
  function bisector(f) {
    const cmp = f.length === 2 ? f : (d, x) => ascending(f(d), x);
    const by = f.length === 2 ? null : f;
    const left = (a, x, lo = 0, hi = a.length) => { while (lo < hi) { const m = (lo + hi) >>> 1; if (cmp(a[m], x) < 0) lo = m + 1; else hi = m; } return lo; };
    const right = (a, x, lo = 0, hi = a.length) => { while (lo < hi) { const m = (lo + hi) >>> 1; if (cmp(a[m], x) <= 0) lo = m + 1; else hi = m; } return lo; };
    const center = (a, x, lo = 0, hi = a.length) => { const i = left(a, x, lo, hi - 1); return i > lo && by && Math.abs(by(a[i - 1]) - x) <= Math.abs(by(a[i]) - x) ? i - 1 : i; };
    return { left, right, center };
  }
  const bisectNum = bisector(ascending);

  class InternMap extends Map {
    constructor(entries) { super(); this._k = new Map(); if (entries) for (const [k, v] of entries) this.set(k, v); }
    _key(k) { return k !== null && typeof k === "object" ? k.valueOf() : k; }
    get(k) { return super.get(this._key(k)); }
    has(k) { return super.has(this._key(k)); }
    set(k, v) { const kk = this._key(k); if (!this._k.has(kk)) this._k.set(kk, k); return super.set(kk, v); }
    delete(k) { const kk = this._key(k); this._k.delete(kk); return super.delete(kk); }
    *keys() { for (const k of super.keys()) yield this._k.get(k); }
    *entries() { for (const [k, v] of super.entries()) yield [this._k.get(k), v]; }
    [Symbol.iterator]() { return this.entries(); }
    forEach(fn, that) { for (const [k, v] of this.entries()) fn.call(that, v, k, this); }
  }
  function nest(values, map, reduce, keys) {
    return (function regroup(vals, i) {
      if (i >= keys.length) return reduce(vals);
      const groups = new InternMap();
      const key = keys[i++];
      let j = -1;
      for (const v of vals) { const k = key(v, ++j, vals); const g = groups.get(k); if (g) g.push(v); else groups.set(k, [v]); }
      for (const [k, vs] of groups) groups.set(k, regroup(vs, i));
      return map(groups);
    })(values, 0);
  }
  const identity = (x) => x;
  const unique = (vals) => { if (vals.length !== 1) throw new Error("duplicate key"); return vals[0]; };
  const toArrays = (m) => Array.from(m, ([k, v]) => [k, v instanceof Map ? toArrays(v) : v]);
  function group(values, ...keys) { return nest(values, identity, identity, keys); }
  function groups(values, ...keys) { return toArrays(group(values, ...keys)); }
  function rollup(values, reduce, ...keys) { return nest(values, identity, reduce, keys); }
  function rollups(values, reduce, ...keys) { return toArrays(rollup(values, reduce, ...keys)); }
  function index(values, ...keys) { return nest(values, identity, unique, keys); }

  // ticks
  const e10 = Math.sqrt(50), e5 = Math.sqrt(10), e2 = Math.sqrt(2);
  function tickSpec(start, stop, count) {
    const step = (stop - start) / Math.max(0, count), power = Math.floor(Math.log10(step)), error = step / Math.pow(10, power);
    const factor = error >= e10 ? 10 : error >= e5 ? 5 : error >= e2 ? 2 : 1;
    let i1, i2, inc;
    if (power < 0) {
      inc = Math.pow(10, -power) / factor;
      i1 = Math.round(start * inc); i2 = Math.round(stop * inc);
      if (i1 / inc < start) ++i1;
      if (i2 / inc > stop) --i2;
      inc = -inc;
    } else {
      inc = Math.pow(10, power) * factor;
      i1 = Math.round(start / inc); i2 = Math.round(stop / inc);
      if (i1 * inc < start) ++i1;
      if (i2 * inc > stop) --i2;
    }
    if (i2 < i1 && 0.5 <= count && count < 2) return tickSpec(start, stop, count * 2);
    return [i1, i2, inc];
  }
  function ticks(start, stop, count) {
    stop = +stop; start = +start; count = +count;
    if (!(count > 0)) return [];
    if (start === stop) return [start];
    const reverse = stop < start, [i1, i2, inc] = reverse ? tickSpec(stop, start, count) : tickSpec(start, stop, count);
    if (!(i2 >= i1)) return [];
    const n = i2 - i1 + 1, out = new Array(n);
    for (let i = 0; i < n; ++i) {
      const k = reverse ? i2 - i : i1 + i;
      out[i] = inc < 0 ? k / -inc : k * inc;
    }
    return out;
  }
  function tickIncrement(start, stop, count) { return tickSpec(+start, +stop, +count)[2]; }
  function tickStep(start, stop, count) {
    stop = +stop; start = +start; count = +count;
    const reverse = stop < start, inc = reverse ? tickIncrement(stop, start, count) : tickIncrement(start, stop, count);
    return (reverse ? -1 : 1) * (inc < 0 ? 1 / -inc : inc);
  }

  // The ends rounded out to whole steps, and again until the step stays the same; null when there is no step to round to.
  function niceEnds(start, stop, count) {
    for (let i = 0, step, before; i < 10; i++, before = step) {
      step = tickIncrement(start, stop, count);
      if (step === before) return [start, stop];
      if (!step || !isFinite(step)) return null;
      if (step > 0) { start = Math.floor(start / step) * step; stop = Math.ceil(stop / step) * step; }
      else { start = Math.ceil(start * step) / step; stop = Math.floor(stop * step) / step; }
    }
    return null;
  }

  function bin() {
    let value = identity, domain = extent, thresholds = (vals) => Math.max(1, Math.ceil(Math.log2(count(vals)) + 1));
    function b(data) {
      const arr = Array.from(data), vals = arr.map((d, i) => value(d, i, arr)).map(num);
      let [x0, x1] = typeof domain === "function" ? domain(vals) : domain;
      let tz = typeof thresholds === "function" ? thresholds(vals, x0, x1) : thresholds;
      if (!Array.isArray(tz)) {
        const n = +tz;
        if (x0 === undefined) return [];
        const top = x1;
        if (domain === extent) [x0, x1] = niceEnds(x0, x1, n) || [x0, x1];
        tz = ticks(x0, x1, n);
        // A bar holds its lower end and not its upper one, so a top value on the last threshold gets a bar of its own,
        // as wide as the others. A domain set by the page stays as it is, and its last bar holds the top value too.
        const step = tickIncrement(x0, x1, n);
        if (domain === extent && top >= x1 && step && isFinite(step)) x1 = step > 0 ? (Math.round(x1 / step) + 1) * step : (Math.round(x1 * -step) + 1) / -step;
      }
      tz = tz.filter((t) => t > x0 && t < x1);
      const bins = [];
      for (let i = 0; i <= tz.length; i++) { const bn = []; bn.x0 = i > 0 ? tz[i - 1] : x0; bn.x1 = i < tz.length ? tz[i] : x1; bins.push(bn); }
      arr.forEach((d, i) => { const x = vals[i]; if (x == null || !(x >= x0 && x <= x1)) return; bins[bisectNum.right(tz, x)].push(d); });
      return bins;
    }
    b.value = function (f) { return !arguments.length ? value : ((value = typeof f === "function" ? f : () => f), b); };
    b.domain = function (f) { return !arguments.length ? domain : ((domain = f), b); };
    b.thresholds = function (f) { return !arguments.length ? thresholds : ((thresholds = f), b); };
    return b;
  }

  Object.assign(d3, {
    ascending, descending, min, max, extent, sum, count, mean, median, quantile, quantileSorted, variance, deviation, cumsum, range,
    sort: sortFn, least, greatest, bisector, bisectLeft: bisectNum.left, bisectRight: bisectNum.right, bisect: bisectNum.right,
    InternMap, group, groups, rollup, rollups, index, ticks, tickIncrement, tickStep, bin, histogram: bin,
  });

  // ---------------------------------------------------------------- format

  const SPEC = /^(?:(.)?([<>=^]))?([+\-( ])?([$#])?(0)?(\d+)?(,)?(\.\d+)?(~)?([a-z%])?$/i;
  function FormatSpecifier(s) {
    this.fill = s.fill === undefined ? " " : s.fill + "";
    this.align = s.align === undefined ? ">" : s.align + "";
    this.sign = s.sign === undefined ? "-" : s.sign + "";
    this.symbol = s.symbol === undefined ? "" : s.symbol + "";
    this.zero = !!s.zero;
    this.width = s.width === undefined ? undefined : +s.width;
    this.comma = !!s.comma;
    this.precision = s.precision === undefined ? undefined : +s.precision;
    this.trim = !!s.trim;
    this.type = s.type === undefined ? "" : s.type + "";
  }
  FormatSpecifier.prototype.toString = function () {
    return this.fill + this.align + this.sign + this.symbol + (this.zero ? "0" : "") + (this.width === undefined ? "" : Math.max(1, this.width | 0))
      + (this.comma ? "," : "") + (this.precision === undefined ? "" : "." + Math.max(0, this.precision | 0)) + (this.trim ? "~" : "") + this.type;
  };
  function formatSpecifier(specifier) {
    if (specifier instanceof FormatSpecifier) return new FormatSpecifier(specifier);
    const m = SPEC.exec(specifier);
    if (!m) throw new Error("invalid format: " + specifier);
    return new FormatSpecifier({ fill: m[1], align: m[2], sign: m[3], symbol: m[4], zero: m[5], width: m[6], comma: m[7], precision: m[8] && m[8].slice(1), trim: m[9], type: m[10] });
  }
  function decimalParts(x, p) {
    const s = p ? x.toExponential(p - 1) : x.toExponential();
    const i = s.indexOf("e");
    if (i < 0) return null;
    const c = s.slice(0, i);
    return [c.length > 1 ? c[0] + c.slice(2) : c, +s.slice(i + 1)];
  }
  const exponentOf = (x) => { const d = decimalParts(Math.abs(x)); return d ? d[1] : NaN; };
  let prefixExponent;
  function prefixAuto(x, p) {
    const d = decimalParts(x, p);
    if (!d) return x + "";
    const [c, e] = d;
    const i = e - (prefixExponent = Math.max(-8, Math.min(8, Math.floor(e / 3))) * 3) + 1, n = c.length;
    return i === n ? c : i > n ? c + new Array(i - n + 1).join("0") : i > 0 ? c.slice(0, i) + "." + c.slice(i) : "0." + new Array(1 - i).join("0") + decimalParts(x, Math.max(0, p + i - 1))[0];
  }
  function rounded(x, p) {
    const d = decimalParts(x, p);
    if (!d) return x + "";
    const [c, e] = d;
    return e < 0 ? "0." + new Array(-e).join("0") + c : c.length > e + 1 ? c.slice(0, e + 1) + "." + c.slice(e + 1) : c + new Array(e - c.length + 2).join("0");
  }
  const TYPES = {
    "%": (x, p) => (x * 100).toFixed(p),
    b: (x) => Math.round(x).toString(2),
    c: (x) => x + "",
    d: (x) => (Math.abs((x = Math.round(x))) >= 1e21 ? x.toLocaleString("en").replace(/,/g, "") : x.toString(10)),
    e: (x, p) => x.toExponential(p),
    f: (x, p) => x.toFixed(p),
    g: (x, p) => x.toPrecision(p),
    o: (x) => Math.round(x).toString(8),
    p: (x, p) => rounded(x * 100, p),
    r: rounded,
    s: prefixAuto,
    X: (x) => Math.round(x).toString(16).toUpperCase(),
    x: (x) => Math.round(x).toString(16),
  };
  const PREFIXES = ["y", "z", "a", "f", "p", "n", "µ", "m", "", "k", "M", "G", "T", "P", "E", "Z", "Y"];
  const MINUS = "−";
  function trimZeros(s) {
    let i0 = -1, i1;
    out: for (let n = s.length, i = 1; i < n; ++i) {
      switch (s[i]) {
        case ".": i0 = i1 = i; break;
        case "0": if (i0 === 0) i0 = i; i1 = i; break;
        default: if (!+s[i]) break out; if (i0 > 0) i0 = 0; break;
      }
    }
    return i0 > 0 ? s.slice(0, i0) + s.slice(i1 + 1) : s;
  }
  function groupThousands(value, width) {
    let i = value.length, length = 0;
    const t = [];
    let g = 3;
    while (i > 0 && g > 0) {
      if (length + g + 1 > width) g = Math.max(1, width - length);
      t.push(value.substring((i -= g), i + g));
      if ((length += g + 1) > width) break;
      g = 3;
    }
    return t.reverse().join(",");
  }
  function format(specifier) {
    specifier = formatSpecifier(specifier);
    let { fill, align, sign, symbol, zero, width, comma, precision, trim, type } = specifier;
    if (type === "n") { comma = true; type = "g"; }
    else if (!TYPES[type]) { if (precision === undefined) precision = 12; trim = true; type = "g"; }
    if (zero || (fill === "0" && align === "=")) { zero = true; fill = "0"; align = "="; }
    const prefix = symbol === "$" ? "$" : symbol === "#" && /[boxX]/.test(type) ? "0" + type.toLowerCase() : "";
    const suffix = symbol === "$" ? "" : /[%p]/.test(type) ? "%" : "";
    const fmt = TYPES[type], maybeSuffix = /[defgprs%]/.test(type);
    precision = precision === undefined ? 6 : /[gprs]/.test(type) ? Math.max(1, Math.min(21, precision)) : Math.max(0, Math.min(20, precision));
    function f(value) {
      let vp = prefix, vs = suffix;
      if (type === "c") { vs = fmt(value) + vs; value = ""; }
      else {
        value = +value;
        let neg = value < 0 || 1 / value < 0;
        value = isNaN(value) ? "NaN" : fmt(Math.abs(value), precision);
        if (trim) value = trimZeros(value);
        if (neg && +value === 0 && sign !== "+") neg = false;
        vp = (neg ? (sign === "(" ? sign : MINUS) : sign === "-" || sign === "(" ? "" : sign) + vp;
        vs = (type === "s" && !isNaN(+value) ? PREFIXES[8 + prefixExponent / 3] : "") + vs + (neg && sign === "(" ? ")" : "");
        if (maybeSuffix) {
          for (let i = 0, n = value.length; i < n; i++) {
            const c = value.charCodeAt(i);
            if (c < 48 || c > 57) { vs = (c === 46 ? "." + value.slice(i + 1) : value.slice(i)) + vs; value = value.slice(0, i); break; }
          }
        }
      }
      if (comma && !zero) value = groupThousands(value, Infinity);
      let length = vp.length + value.length + vs.length;
      let padding = length < width ? new Array(width - length + 1).join(fill) : "";
      if (comma && zero) { value = groupThousands(padding + value, padding.length ? width - vs.length : Infinity); padding = ""; }
      switch (align) {
        case "<": return vp + value + vs + padding;
        case "=": return vp + padding + value + vs;
        case "^": return padding.slice(0, (length = padding.length >> 1)) + vp + value + vs + padding.slice(length);
        default: return padding + vp + value + vs;
      }
    }
    f.toString = () => specifier + "";
    return f;
  }
  function formatPrefix(specifier, value) {
    const s = formatSpecifier(specifier);
    s.type = "f";
    const f = format(s), e = Math.max(-8, Math.min(8, Math.floor(exponentOf(value) / 3))) * 3, k = Math.pow(10, -e), p = PREFIXES[8 + e / 3];
    return (v) => f(k * v) + p;
  }
  const precisionFixed = (step) => Math.max(0, -exponentOf(Math.abs(step)));
  const precisionPrefix = (step, value) => Math.max(0, Math.max(-8, Math.min(8, Math.floor(exponentOf(value) / 3))) * 3 - exponentOf(Math.abs(step)));
  const precisionRound = (step, mx) => { step = Math.abs(step); mx = Math.abs(mx) - step; return Math.max(0, exponentOf(mx) - exponentOf(step)) + 1; };
  function linearTickFormat(start, stop, count, specifier) {
    const step = tickStep(start, stop, count);
    let precision;
    specifier = formatSpecifier(specifier == null ? ",f" : specifier);
    switch (specifier.type) {
      case "s": {
        const value = Math.max(Math.abs(start), Math.abs(stop));
        if (specifier.precision == null && !isNaN((precision = precisionPrefix(step, value)))) specifier.precision = precision;
        return formatPrefix(specifier, value);
      }
      case "": case "e": case "g": case "p": case "r":
        if (specifier.precision == null && !isNaN((precision = precisionRound(step, Math.max(Math.abs(start), Math.abs(stop)))))) specifier.precision = precision - (specifier.type === "e");
        break;
      case "f": case "%":
        if (specifier.precision == null && !isNaN((precision = precisionFixed(step)))) specifier.precision = precision - (specifier.type === "%") * 2;
        break;
    }
    return format(specifier);
  }
  Object.assign(d3, { format, formatPrefix, formatSpecifier, FormatSpecifier, precisionFixed, precisionPrefix, precisionRound });

  // ---------------------------------------------------------------- time

  function interval(floori, offseti, countf, field) {
    function iv(date) { const d = new Date(+date); floori(d); return d; }
    iv.floor = (date) => { const d = new Date(+date); floori(d); return d; };
    iv.ceil = (date) => { const d = new Date(date - 1); floori(d); offseti(d, 1); floori(d); return d; };
    iv.round = (date) => { const d0 = iv.floor(date), d1 = iv.ceil(date); return date - d0 < d1 - date ? d0 : d1; };
    iv.offset = (date, step) => { const d = new Date(+date); offseti(d, step == null ? 1 : Math.floor(step)); return d; };
    iv.range = (start, stop, step) => {
      const out = [];
      start = iv.ceil(start);
      step = step == null ? 1 : Math.floor(step);
      if (!(start < stop) || !(step > 0)) return out;
      let prev;
      do { out.push((prev = new Date(+start))); offseti(start, step); floori(start); } while (prev < start && start < stop);
      return out;
    };
    iv.filter = (test) => interval((d) => { if (d >= d) while ((floori(d), !test(d))) d.setTime(d - 1); }, (d, step) => {
      if (d >= d) { if (step < 0) while (++step <= 0) { while ((offseti(d, -1), !test(d))) {} } else while (--step >= 0) { while ((offseti(d, 1), !test(d))) {} } }
    });
    if (countf) {
      iv.count = (start, end) => { const a = new Date(+start), b = new Date(+end); floori(a); floori(b); return Math.floor(countf(a, b)); };
      iv.every = (step) => {
        step = Math.floor(step);
        return !isFinite(step) || !(step > 0) ? null : !(step > 1) ? iv : iv.filter(field ? (d) => field(d) % step === 0 : (d) => iv.count(0, d) % step === 0);
      };
    }
    return iv;
  }
  const S = 1e3, M = S * 60, H = M * 60, D = H * 24, W = D * 7;
  const tzo = (d) => d.getTimezoneOffset() * M;
  const timeSecond = interval((d) => d.setTime(d - d.getMilliseconds()), (d, s) => d.setTime(+d + s * S), (a, b) => (b - a) / S, (d) => d.getUTCSeconds());
  const timeMinute = interval((d) => d.setTime(d - d.getMilliseconds() - d.getSeconds() * S), (d, s) => d.setTime(+d + s * M), (a, b) => (b - a) / M, (d) => d.getMinutes());
  const timeHour = interval((d) => d.setTime(d - d.getMilliseconds() - d.getSeconds() * S - d.getMinutes() * M), (d, s) => d.setTime(+d + s * H), (a, b) => (b - a) / H, (d) => d.getHours());
  const timeDay = interval((d) => d.setHours(0, 0, 0, 0), (d, s) => d.setDate(d.getDate() + s), (a, b) => (b - a - (tzo(b) - tzo(a))) / D, (d) => d.getDate() - 1);
  const weekday = (i) => interval((d) => { d.setDate(d.getDate() - ((d.getDay() + 7 - i) % 7)); d.setHours(0, 0, 0, 0); }, (d, s) => d.setDate(d.getDate() + s * 7), (a, b) => (b - a - (tzo(b) - tzo(a))) / W);
  const timeSunday = weekday(0), timeMonday = weekday(1);
  const timeMonth = interval((d) => { d.setDate(1); d.setHours(0, 0, 0, 0); }, (d, s) => d.setMonth(d.getMonth() + s), (a, b) => b.getMonth() - a.getMonth() + (b.getFullYear() - a.getFullYear()) * 12, (d) => d.getMonth());
  const timeYear = interval((d) => { d.setMonth(0, 1); d.setHours(0, 0, 0, 0); }, (d, s) => d.setFullYear(d.getFullYear() + s), (a, b) => b.getFullYear() - a.getFullYear(), (d) => d.getFullYear());
  const utcSecond = timeSecond;
  const utcMinute = interval((d) => d.setTime(d - d.getUTCMilliseconds() - d.getUTCSeconds() * S), (d, s) => d.setTime(+d + s * M), (a, b) => (b - a) / M, (d) => d.getUTCMinutes());
  const utcHour = interval((d) => d.setUTCMinutes(0, 0, 0), (d, s) => d.setTime(+d + s * H), (a, b) => (b - a) / H, (d) => d.getUTCHours());
  const utcDay = interval((d) => d.setUTCHours(0, 0, 0, 0), (d, s) => d.setUTCDate(d.getUTCDate() + s), (a, b) => (b - a) / D, (d) => d.getUTCDate() - 1);
  const utcWeekday = (i) => interval((d) => { d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 7 - i) % 7)); d.setUTCHours(0, 0, 0, 0); }, (d, s) => d.setUTCDate(d.getUTCDate() + s * 7), (a, b) => (b - a) / W);
  const utcSunday = utcWeekday(0), utcMonday = utcWeekday(1);
  const utcMonth = interval((d) => { d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); }, (d, s) => d.setUTCMonth(d.getUTCMonth() + s), (a, b) => b.getUTCMonth() - a.getUTCMonth() + (b.getUTCFullYear() - a.getUTCFullYear()) * 12, (d) => d.getUTCMonth());
  const utcYear = interval((d) => { d.setUTCMonth(0, 1); d.setUTCHours(0, 0, 0, 0); }, (d, s) => d.setUTCFullYear(d.getUTCFullYear() + s), (a, b) => b.getUTCFullYear() - a.getUTCFullYear(), (d) => d.getUTCFullYear());
  const millisecond = interval(() => {}, (d, s) => d.setTime(+d + s), (a, b) => b - a);
  Object.assign(d3, {
    timeMillisecond: millisecond, utcMillisecond: millisecond, timeSecond, timeMinute, timeHour, timeDay, timeWeek: timeSunday, timeSunday, timeMonday, timeMonth, timeYear,
    utcSecond, utcMinute, utcHour, utcDay, utcWeek: utcSunday, utcSunday, utcMonday, utcMonth, utcYear,
    timeSeconds: timeSecond.range, timeDays: timeDay.range, utcDays: utcDay.range, timeMonths: timeMonth.range, utcMonths: utcMonth.range,
  });

  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const pad = (v, fill, width) => { const s = String(Math.abs(v)), sign = v < 0 ? "-" : ""; return sign + (s.length < width ? new Array(width - s.length + 1).join(fill) + s : s); };
  // An ISO week belongs to the year its Thursday is in.
  function isoWeek(d, utc) { const day = utc ? utcDay : timeDay, t = day.offset(day(d), 3 - ((utc ? d.getUTCDay() : d.getDay()) + 6) % 7); return { year: utc ? t.getUTCFullYear() : t.getFullYear(), week: 1 + Math.floor(dayOfYear(t, utc) / 7) }; }
  function dayOfYear(d, utc) { const y = utc ? utcYear(d) : timeYear(d); return (utc ? utcDay : timeDay).count(y, d); }
  function makeFormat(spec, utc) {
    const g = (d, k) => d[(utc ? "getUTC" : "get") + k]();
    const F = {
      // a date that can't be read has no names and NaN for its numbers; it never throws
      a: (d) => (DAYS[g(d, "Day")] || "").slice(0, 3), A: (d) => DAYS[g(d, "Day")] || "", b: (d) => (MONTHS[g(d, "Month")] || "").slice(0, 3), B: (d) => MONTHS[g(d, "Month")] || "",
      d: (d, p) => pad(g(d, "Date"), p, 2), e: (d, p) => pad(g(d, "Date"), p, 2), H: (d, p) => pad(g(d, "Hours"), p, 2),
      I: (d, p) => pad(g(d, "Hours") % 12 || 12, p, 2), j: (d, p) => pad(1 + dayOfYear(d, utc), p, 3), L: (d, p) => pad(g(d, "Milliseconds"), p, 3),
      m: (d, p) => pad(g(d, "Month") + 1, p, 2), M: (d, p) => pad(g(d, "Minutes"), p, 2), p: (d) => (g(d, "Hours") >= 12 ? "PM" : "AM"),
      q: (d) => 1 + ~~(g(d, "Month") / 3), Q: (d) => +d, s: (d) => Math.floor(d / 1000), S: (d, p) => pad(g(d, "Seconds"), p, 2),
      u: (d) => g(d, "Day") || 7, U: (d, p) => pad((utc ? utcSunday : timeSunday).count((utc ? utcYear : timeYear)(d) - 1, d), p, 2),
      W: (d, p) => pad((utc ? utcMonday : timeMonday).count((utc ? utcYear : timeYear)(d) - 1, d), p, 2), V: (d, p) => pad(isoWeek(d, utc).week, p, 2),
      G: (d, p) => pad(isoWeek(d, utc).year % 10000, p, 4), g: (d, p) => pad(isoWeek(d, utc).year % 100, p, 2), f: (d, p) => pad(g(d, "Milliseconds"), p, 3) + "000",
      w: (d) => g(d, "Day"), y: (d, p) => pad(g(d, "FullYear") % 100, p, 2), Y: (d, p) => pad(g(d, "FullYear") % 10000, p, 4),
      Z: (d) => { if (utc) return "+0000"; let z = d.getTimezoneOffset(); const s = z > 0 ? "-" : "+"; z = Math.abs(z); return s + pad((z / 60) | 0, "0", 2) + pad(z % 60, "0", 2); },
      "%": () => "%",
    };
    F.c = (d) => fmt("%x, %X")(d);
    F.x = (d) => fmt("%-m/%-d/%Y")(d);
    F.X = (d) => fmt("%-I:%M:%S %p")(d);
    function fmt(sp) {
      return (date) => {
        if (!(date instanceof Date)) date = new Date(+date);
        let out = "";
        for (let i = 0; i < sp.length; i++) {
          if (sp[i] !== "%") { out += sp[i]; continue; }
          let c = sp[++i], p = c === "e" ? " " : "0";
          if (c === "-" || c === "_" || c === "0") { p = c === "-" ? "" : c === "_" ? " " : "0"; c = sp[++i]; }
          const f = F[c];
          out += f ? f(date, p) : c;
        }
        return out;
      };
    }
    const f = fmt(spec);
    f.toString = () => spec;
    return f;
  }
  const LOCALE = { c: "%-m/%-d/%Y, %-I:%M:%S %p", x: "%-m/%-d/%Y", X: "%-I:%M:%S %p" };
  // Strict: a text that isn't written as the pattern says is null, so the page can try the next pattern on it.
  function makeParse(pattern, utc) {
    const spec = String(pattern).replace(/%[-_0]?(.)/g, (all, c) => LOCALE[c] || all);
    return (text) => {
      const s = String(text);
      const t = { y: 1900, m: 0, d: 1, H: 0, M: 0, S: 0, L: 0, p: null, Z: null, u: null, week: null, at: null };
      let j = 0;
      for (let i = 0; i < spec.length; i++) {
        let c = spec[i];
        if (c !== "%") { if (s[j] !== c && !(/\s/.test(c) && /\s/.test(s[j] || ""))) return null; j++; continue; }
        c = spec[++i];
        if (c === "-" || c === "_" || c === "0") c = spec[++i];
        // only a moment counted from 1970 can be below zero; anywhere else a dash is a separator
        const numRe = (n, sign = "") => { const m = new RegExp(`^\\s*${sign}\\d{1,${n}}`).exec(s.slice(j)); if (!m) return null; j += m[0].length; return +m[0]; };
        const name = (list) => { const rest = s.slice(j).toLowerCase(); for (let k = 0; k < list.length; k++) for (const v of [list[k], list[k].slice(0, 3)]) if (rest.startsWith(v.toLowerCase())) { j += v.length; return k; } return null; };
        let v;
        switch (c) {
          case "Y": case "G": v = numRe(4); if (v == null) return null; t.y = v; break;
          case "y": case "g": v = numRe(2); if (v == null) return null; t.y = v + (v > 68 ? 1900 : 2000); break;
          case "m": v = numRe(2); if (v == null) return null; t.m = v - 1; break;
          case "d": case "e": v = numRe(2); if (v == null) return null; t.d = v; break;
          case "H": case "I": v = numRe(2); if (v == null) return null; t.H = v; break;
          case "M": v = numRe(2); if (v == null) return null; t.M = v; break;
          case "S": v = numRe(2); if (v == null) return null; t.S = v; break;
          case "L": v = numRe(3); if (v == null) return null; t.L = v; break;
          case "f": v = numRe(6); if (v == null) return null; t.L = Math.floor(v / 1000); break;
          case "q": v = numRe(1); if (v == null) return null; t.m = (v - 1) * 3; break;
          case "u": case "w": v = numRe(1); if (v == null) return null; t.u = v % 7; break;
          case "U": case "V": case "W": v = numRe(2); if (v == null || (c === "V" && (v < 1 || v > 53))) return null; t.week = [c, v]; break;
          case "j": v = numRe(3); if (v == null) return null; t.m = 0; t.d = v; break;
          case "b": case "B": v = name(MONTHS); if (v == null) return null; t.m = v; break;
          case "a": case "A": v = name(DAYS); if (v == null) return null; t.u = v; break;
          case "p": { const r = /^\s*([AaPp])\.?[Mm]\.?/.exec(s.slice(j)); if (!r) return null; t.p = /[Pp]/.test(r[1]); j += r[0].length; break; }
          case "Z": { const r = /^\s*(?:Z|([+-])(\d\d)(?::?(\d\d))?)/.exec(s.slice(j)); if (!r) return null; j += r[0].length; t.Z = r[1] ? (r[1] === "-" ? -1 : 1) * (+r[2] * 60 + +(r[3] || 0)) : 0; break; }
          case "s": v = numRe(13, "-?"); if (v == null) return null; t.at = v * 1000; break;
          case "Q": v = numRe(16, "-?"); if (v == null) return null; t.at = v; break;
          case "%": if (s[j] !== "%") return null; j++; break;
          default: return null;
        }
      }
      if (j < s.length) return null;
      if (t.at != null) return new Date(t.at + t.L);
      if (t.week) {
        // a week and its weekday (its first day when none is given) are a day of the year, counted from 1 January
        const [c, n] = t.week, jan1 = new Date(Date.UTC(t.y, 0, 1)).getUTCDay(), u = t.u == null ? (c === "U" ? 0 : 1) : t.u;
        t.m = 0;
        t.d = c === "U" ? u + n * 7 - ((jan1 + 6) % 7) : c === "W" ? ((u + 6) % 7) + n * 7 - ((jan1 + 5) % 7) : ((u + 6) % 7) + n * 7 - 3 - ((jan1 + 2) % 7);
      }
      if (t.p != null) { t.H = (t.H % 12) + (t.p ? 12 : 0); }
      if (t.Z != null || utc) { const ms = Date.UTC(t.y, t.m, t.d, t.H, t.M, t.S, t.L) - (t.Z || 0) * M; const d = new Date(ms); if (t.y >= 0 && t.y < 100) d.setUTCFullYear(t.y); return d; }
      const d = new Date(t.y, t.m, t.d, t.H, t.M, t.S, t.L);
      if (t.y >= 0 && t.y < 100) d.setFullYear(t.y);
      return d;
    };
  }
  const timeFormat = (s) => makeFormat(s, false), utcFormat = (s) => makeFormat(s, true);
  const timeParse = (s) => makeParse(s, false), utcParse = (s) => makeParse(s, true);
  Object.assign(d3, {
    timeFormat, utcFormat, timeParse, utcParse,
    isoFormat: (d) => new Date(+d).toISOString(), isoParse: (s) => { const d = new Date(s); return isNaN(d) ? null : d; },
    timeFormatLocale: undefined,
  });

  // ---------------------------------------------------------------- color

  const NAMED = {
    black: 0x000000, white: 0xffffff, red: 0xff0000, green: 0x008000, blue: 0x0000ff, yellow: 0xffff00, orange: 0xffa500, purple: 0x800080,
    gray: 0x808080, grey: 0x808080, silver: 0xc0c0c0, navy: 0x000080, teal: 0x008080, maroon: 0x800000, olive: 0x808000, lime: 0x00ff00,
    aqua: 0x00ffff, cyan: 0x00ffff, fuchsia: 0xff00ff, magenta: 0xff00ff, pink: 0xffc0cb, brown: 0xa52a2a, gold: 0xffd700, indigo: 0x4b0082,
    violet: 0xee82ee, coral: 0xff7f50, salmon: 0xfa8072, tomato: 0xff6347, crimson: 0xdc143c, steelblue: 0x4682b4, skyblue: 0x87ceeb,
    lightblue: 0xadd8e6, lightgray: 0xd3d3d3, lightgrey: 0xd3d3d3, darkgray: 0xa9a9a9, darkgrey: 0xa9a9a9, darkblue: 0x00008b, darkgreen: 0x006400,
    darkred: 0x8b0000, darkorange: 0xff8c00, royalblue: 0x4169e1, slategray: 0x708090, slategrey: 0x708090, whitesmoke: 0xf5f5f5,
    gainsboro: 0xdcdcdc, beige: 0xf5f5dc, tan: 0xd2b48c, khaki: 0xf0e68c, lavender: 0xe6e6fa, turquoise: 0x40e0d0, seagreen: 0x2e8b57,
    forestgreen: 0x228b22, firebrick: 0xb22222, midnightblue: 0x191970, dodgerblue: 0x1e90ff, cornflowerblue: 0x6495ed, orchid: 0xda70d6,
  };
  class Color {
    displayable() { return this.rgb().displayable(); }
    formatHex() { return this.rgb().formatHex(); }
    formatRgb() { return this.rgb().formatRgb(); }
    formatHsl() { return hslOf(this).formatHsl(); }
    toString() { return this.formatRgb(); }
    copy(o) { return Object.assign(Object.create(Object.getPrototypeOf(this)), this, o); }
  }
  const clampi = (v) => Math.max(0, Math.min(255, Math.round(v) || 0));
  const clampa = (a) => (isNaN(a) ? 1 : Math.max(0, Math.min(1, a)));
  class Rgb extends Color {
    constructor(r, g, b, opacity) { super(); this.r = +r; this.g = +g; this.b = +b; this.opacity = opacity == null ? 1 : +opacity; }
    rgb() { return this; }
    brighter(k) { k = k == null ? 1 / 0.7 : Math.pow(1 / 0.7, k); return new Rgb(this.r * k, this.g * k, this.b * k, this.opacity); }
    darker(k) { k = k == null ? 0.7 : Math.pow(0.7, k); return new Rgb(this.r * k, this.g * k, this.b * k, this.opacity); }
    clamp() { return new Rgb(clampi(this.r), clampi(this.g), clampi(this.b), clampa(this.opacity)); }
    displayable() { return -0.5 <= this.r && this.r < 255.5 && -0.5 <= this.g && this.g < 255.5 && -0.5 <= this.b && this.b < 255.5 && this.opacity >= 0 && this.opacity <= 1; }
    formatHex() { return "#" + [this.r, this.g, this.b].map((v) => clampi(v).toString(16).padStart(2, "0")).join(""); }
    formatHex8() { return this.formatHex() + clampi(clampa(this.opacity) * 255).toString(16).padStart(2, "0"); }
    formatRgb() { const a = clampa(this.opacity); return `${a === 1 ? "rgb(" : "rgba("}${clampi(this.r)}, ${clampi(this.g)}, ${clampi(this.b)}${a === 1 ? ")" : `, ${a})`}`; }
  }
  class Hsl extends Color {
    constructor(h, s, l, opacity) { super(); this.h = +h; this.s = +s; this.l = +l; this.opacity = opacity == null ? 1 : +opacity; }
    brighter(k) { k = k == null ? 1 / 0.7 : Math.pow(1 / 0.7, k); return new Hsl(this.h, this.s, this.l * k, this.opacity); }
    darker(k) { k = k == null ? 0.7 : Math.pow(0.7, k); return new Hsl(this.h, this.s, this.l * k, this.opacity); }
    rgb() {
      const h = (this.h % 360) + (this.h < 0) * 360, s = isNaN(h) || isNaN(this.s) ? 0 : this.s, l = this.l;
      const m2 = l + (l < 0.5 ? l : 1 - l) * s, m1 = 2 * l - m2;
      const v = (hh) => 255 * (hh < 60 ? m1 + (m2 - m1) * hh / 60 : hh < 180 ? m2 : hh < 240 ? m1 + (m2 - m1) * (240 - hh) / 60 : m1);
      return new Rgb(v(h >= 240 ? h - 240 : h + 120), v(h), v(h < 120 ? h + 240 : h - 120), this.opacity);
    }
    formatHsl() { const a = clampa(this.opacity); return `${a === 1 ? "hsl(" : "hsla("}${(this.h || 0) % 360}, ${Math.round((this.s || 0) * 100)}%, ${Math.round((this.l || 0) * 100)}%${a === 1 ? ")" : `, ${a})`}`; }
  }
  function hslOf(o) {
    if (o instanceof Hsl) return new Hsl(o.h, o.s, o.l, o.opacity);
    if (!(o instanceof Color)) o = color(o);
    if (!o) return new Hsl();
    o = o.rgb();
    const r = o.r / 255, g = o.g / 255, b = o.b / 255, mn = Math.min(r, g, b), mx = Math.max(r, g, b);
    let h = NaN, s = mx - mn;
    const l = (mx + mn) / 2;
    if (s) {
      h = r === mx ? (g - b) / s + (g < b) * 6 : g === mx ? (b - r) / s + 2 : (r - g) / s + 4;
      s /= l < 0.5 ? mx + mn : 2 - mx - mn;
      h *= 60;
    } else s = l > 0 && l < 1 ? 0 : h;
    return new Hsl(h, s, l, o.opacity);
  }
  function color(spec) {
    if (spec instanceof Color) return spec;
    const f = String(spec ?? "").trim().toLowerCase();
    let m;
    if ((m = /^#([0-9a-f]{3,8})$/.exec(f))) {
      const h = m[1], l = h.length;
      const x = (s) => parseInt(s, 16);
      if (l === 3) return new Rgb(x(h[0] + h[0]), x(h[1] + h[1]), x(h[2] + h[2]), 1);
      if (l === 4) return new Rgb(x(h[0] + h[0]), x(h[1] + h[1]), x(h[2] + h[2]), x(h[3] + h[3]) / 255);
      if (l === 6) return new Rgb(x(h.slice(0, 2)), x(h.slice(2, 4)), x(h.slice(4, 6)), 1);
      if (l === 8) return new Rgb(x(h.slice(0, 2)), x(h.slice(2, 4)), x(h.slice(4, 6)), x(h.slice(6, 8)) / 255);
      return null;
    }
    const parts = (s) => s.split(/\s*[,/\s]\s*/).filter(Boolean);
    const val = (p, scale) => (p.endsWith("%") ? (parseFloat(p) / 100) * scale : parseFloat(p));
    if ((m = /^rgba?\(([^)]*)\)$/.exec(f))) {
      const p = parts(m[1]);
      if (p.length < 3) return null;
      return new Rgb(val(p[0], 255), val(p[1], 255), val(p[2], 255), p[3] != null ? val(p[3], 1) : 1);
    }
    if ((m = /^hsla?\(([^)]*)\)$/.exec(f))) {
      const p = parts(m[1]);
      if (p.length < 3) return null;
      return new Hsl(parseFloat(p[0]), parseFloat(p[1]) / 100, parseFloat(p[2]) / 100, p[3] != null ? val(p[3], 1) : 1);
    }
    if (f === "transparent") return new Rgb(NaN, NaN, NaN, 0);
    if (Object.prototype.hasOwnProperty.call(NAMED, f)) { const n = NAMED[f]; return new Rgb((n >> 16) & 255, (n >> 8) & 255, n & 255, 1); }
    return null;
  }
  function rgb(r, g, b, opacity) {
    if (arguments.length === 1) { const c = r instanceof Color ? r : color(r); return c ? c.rgb() : new Rgb(NaN, NaN, NaN, NaN); }
    return new Rgb(r, g, b, opacity);
  }
  function hsl(h, s, l, opacity) { return arguments.length === 1 ? hslOf(h) : new Hsl(h, s, l, opacity); }
  color.prototype = Color.prototype;
  Object.assign(d3, { color, rgb, hsl });

  // interpolators
  const interpolateNumber = (a, b) => ((a = +a), (b = +b), (t) => a * (1 - t) + b * t);
  const interpolateRound = (a, b) => ((a = +a), (b = +b), (t) => Math.round(a * (1 - t) + b * t));
  function interpolateRgb(a, b) {
    const A = rgb(a), B = rgb(b);
    const ch = (x, y) => (isNaN(x) ? y : isNaN(y) ? x : null);
    return (t) => {
      const mix = (x, y) => { const c = ch(x, y); return c != null ? c : x + (y - x) * t; };
      return new Rgb(mix(A.r, B.r), mix(A.g, B.g), mix(A.b, B.b), mix(A.opacity, B.opacity)) + "";
    };
  }
  const NUMBER = /[-+]?(?:\d+\.?\d*|\.?\d+)(?:[eE][-+]?\d+)?/g;
  // The numbers in b count up from those in a; one that is the same in both stays as it is written, and the end is b itself.
  function interpolateString(a, b) {
    a = a + ""; b = b + "";
    const an = a.match(NUMBER) || [];
    let i = 0;
    const pieces = [];
    let last = 0;
    const re = new RegExp(NUMBER.source, "g");
    let m;
    while ((m = re.exec(b))) {
      pieces.push(b.slice(last, m.index));
      const x = an[i++];
      pieces.push(x == null || x === m[0] ? m[0] : interpolateNumber(x, m[0]));
      last = re.lastIndex;
    }
    pieces.push(b.slice(last));
    return (t) => (t === 1 ? b : pieces.map((p) => (typeof p === "function" ? p(t) : p)).join(""));
  }
  function interpolate(a, b) {
    const t = typeof b;
    if (b == null || t === "boolean") return () => b;
    if (t === "number") return interpolateNumber(a, b);
    if (t === "string") { const c = color(b); return c ? interpolateRgb(a, c) : interpolateString(a, b); }
    if (b instanceof Color) return interpolateRgb(a, b);
    if (b instanceof Date) { const x = +a, y = +b; return (u) => new Date(x * (1 - u) + y * u); }
    if (Array.isArray(b)) { const fs = b.map((v, i) => interpolate(a?.[i], v)); return (u) => fs.map((f) => f(u)); }
    if (typeof b.valueOf !== "function" || isNaN(b)) { const out = {}; const fs = Object.keys(b).map((k) => [k, interpolate(a?.[k], b[k])]); return (u) => { for (const [k, f] of fs) out[k] = f(u); return out; }; }
    return interpolateNumber(a, b);
  }
  const ramp = (hexes) => {
    const cs = hexes.map((h) => rgb(h)), n = cs.length - 1;
    return (t) => {
      t = Math.max(0, Math.min(1, +t || 0));
      const i = Math.min(n - 1, Math.floor(t * n)), u = t * n - i, a = cs[i], b = cs[i + 1];
      return new Rgb(a.r + (b.r - a.r) * u, a.g + (b.g - a.g) * u, a.b + (b.b - a.b) * u) + "";
    };
  };
  Object.assign(d3, {
    interpolate, interpolateNumber, interpolateRound, interpolateRgb, interpolateString,
    interpolateBlues: ramp(["#f7fbff", "#deebf7", "#c6dbef", "#9ecae1", "#6baed6", "#4292c6", "#2171b5", "#08519c", "#08306b"]),
    interpolateGreens: ramp(["#f7fcf5", "#e5f5e0", "#c7e9c0", "#a1d99b", "#74c476", "#41ab5d", "#238b45", "#006d2c", "#00441b"]),
    interpolateGreys: ramp(["#ffffff", "#f0f0f0", "#d9d9d9", "#bdbdbd", "#969696", "#737373", "#525252", "#252525", "#000000"]),
    interpolateOranges: ramp(["#fff5eb", "#fee6ce", "#fdd0a2", "#fdae6b", "#fd8d3c", "#f16913", "#d94801", "#a63603", "#7f2704"]),
    interpolatePurples: ramp(["#fcfbfd", "#efedf5", "#dadaeb", "#bcbddc", "#9e9ac8", "#807dba", "#6a51a3", "#54278f", "#3f007d"]),
    interpolateReds: ramp(["#fff5f0", "#fee0d2", "#fcbba1", "#fc9272", "#fb6a4a", "#ef3b2c", "#cb181d", "#a50f15", "#67000d"]),
    interpolateViridis: ramp(["#440154", "#482878", "#3e4989", "#31688e", "#26828e", "#1f9e89", "#35b779", "#6ece58", "#b5de2b", "#fde725"]),
    interpolateCool: ramp(["#6e40aa", "#4c6edb", "#24aad8", "#1ac7c2", "#1ddfa3", "#52f667", "#aff05b"]),
    schemeCategory10: ["#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd", "#8c564b", "#e377c2", "#7f7f7f", "#bcbd22", "#17becf"],
    schemeTableau10: ["#4e79a7", "#f28e2c", "#e15759", "#76b7b2", "#59a14f", "#edc949", "#af7aa1", "#ff9da7", "#9c755f", "#bab0ab"],
  });

  // ---------------------------------------------------------------- scales

  const isDate = (v) => v instanceof Date;
  const tenOr = (count) => (count == null ? 10 : count); // null is no count given, as undefined is
  // A setter given nothing answers with what is set. Given undefined it sets that, so a name this module lacks is an
  // error or a blank, never quietly the old value; only a curve it lacks is drawn straight.
  function continuous(transform, untransform, kind) {
    let domain = [0, 1], rangeV = [0, 1], clamp = false, unknown, interp = interpolate, round = false;
    function scale(x) {
      if (x == null || (x = +x) !== x) return unknown;
      const d = domain.map((v) => transform(+v)), n = Math.min(d.length, rangeV.length) - 1;
      let tx = transform(x);
      if (!(tx === tx)) return unknown;
      let i = 0;
      if (n > 1) { const asc = d[n] >= d[0]; i = Math.max(0, Math.min(n - 1, (asc ? bisectNum.right(d, tx) : d.length - bisectNum.left(d.slice().reverse(), tx)) - 1)); }
      const d0 = d[i], d1 = d[i + 1];
      let t = d1 === d0 ? 0.5 : (tx - d0) / (d1 - d0);
      if (clamp) t = Math.max(0, Math.min(1, t));
      const v = (round ? interpolateRound : interp)(rangeV[i], rangeV[i + 1])(t);
      return v;
    }
    scale.invert = (y) => {
      const n = Math.min(domain.length, rangeV.length) - 1;
      const r = rangeV.map(Number);
      let i = 0;
      if (n > 1) { const asc = r[n] >= r[0]; i = Math.max(0, Math.min(n - 1, (asc ? bisectNum.right(r, +y) : r.length - bisectNum.left(r.slice().reverse(), +y)) - 1)); }
      const r0 = r[i], r1 = r[i + 1];
      let t = r1 === r0 ? 0.5 : (y - r0) / (r1 - r0);
      if (clamp) t = Math.max(0, Math.min(1, t));
      const v = untransform(transform(+domain[i]) * (1 - t) + transform(+domain[i + 1]) * t);
      return kind === "time" ? new Date(v) : v;
    };
    scale.domain = function (d) { return !arguments.length ? domain.map((v) => (kind === "time" ? new Date(+v) : v)) : ((domain = Array.from(d, (v) => (kind === "time" ? (isDate(v) ? v : new Date(v)) : +v))), scale); };
    scale.range = function (r) { return !arguments.length ? rangeV.slice() : ((rangeV = Array.from(r)), (round = false), scale); };
    scale.rangeRound = (r) => ((rangeV = Array.from(r)), (round = true), scale);
    scale.clamp = function (c) { return !arguments.length ? clamp : ((clamp = !!c), scale); };
    scale.unknown = function (u) { return arguments.length ? ((unknown = u), scale) : unknown; };
    scale.interpolate = function (f) { return !arguments.length ? interp : ((interp = f), scale); };
    scale._raw = () => domain;
    scale._set = (d) => { domain = d; return scale; };
    scale._state = () => ({ domain: domain.slice(), rangeV: rangeV.slice(), clamp, unknown, interp, round });
    scale._load = (s) => { ({ clamp, unknown, interp, round } = s); domain = s.domain; rangeV = s.rangeV; return scale; };
    return scale;
  }
  function linearish(scale) {
    scale.ticks = (count) => { const d = scale._raw(); return ticks(+d[0], +d[d.length - 1], tenOr(count)); };
    scale.tickFormat = (count, specifier) => { const d = scale._raw(); return linearTickFormat(+d[0], +d[d.length - 1], tenOr(count), specifier); };
    scale.nice = (count) => {
      const d = scale._raw().slice();
      let i0 = 0, i1 = d.length - 1;
      if (+d[i1] < +d[i0]) [i0, i1] = [i1, i0];
      const ends = niceEnds(+d[i0], +d[i1], tenOr(count));
      if (ends) { [d[i0], d[i1]] = ends; scale._set(d); }
      return scale;
    };
    return scale;
  }
  const withCopy = (scale, make) => { scale.copy = () => make()._load(scale._state()); return scale; };
  function scaleLinear(...a) { const s = linearish(continuous((x) => x, (x) => x)); withCopy(s, scaleLinear); return init(s, a); }
  function scalePow(...a) {
    let exponent = 1;
    const tf = (x) => (x < 0 ? -Math.pow(-x, exponent) : Math.pow(x, exponent));
    const ut = (x) => (x < 0 ? -Math.pow(-x, 1 / exponent) : Math.pow(x, 1 / exponent));
    const s = linearish(continuous((x) => (exponent === 1 ? x : tf(x)), (x) => (exponent === 1 ? x : ut(x))));
    s.exponent = function (e) { return !arguments.length ? exponent : ((exponent = +e), s); };
    s.copy = () => scalePow()._load(s._state()).exponent(exponent);
    return init(s, a);
  }
  function scaleSqrt(...a) { return scalePow(...a).exponent(0.5); }
  function scaleLog(...a) {
    let base = 10;
    const neg = () => +scaleLogObj._raw()[0] < 0;
    const logs = (x) => (base === 10 ? Math.log10(x) : base === Math.E ? Math.log(x) : Math.log(x) / Math.log(base));
    // a whole power of ten is exact as text; Math.pow can be a hair off
    const pows = (x) => (base === 10 && Number.isInteger(x) ? +("1e" + x) : Math.pow(base, x));
    // a domain below zero is the mirror of the one above it
    const to = (x) => (neg() ? -logs(-x) : logs(x)), from = (x) => (neg() ? -pows(-x) : pows(x));
    const scaleLogObj = continuous(to, from);
    const s = scaleLogObj;
    s.base = function (b) { return !arguments.length ? base : ((base = +b), s); };
    s.ticks = (count) => {
      const d = s._raw();
      let u = +d[0], v = +d[d.length - 1];
      const r = v < u;
      if (r) [u, v] = [v, u];
      let i = to(u), j = to(v), z = [];
      const n = +tenOr(count);
      if (!(base % 1) && j - i < n) {
        i = Math.floor(i); j = Math.ceil(j);
        if (u > 0) { for (; i <= j; ++i) for (let k = 1; k < base; ++k) { const t = i < 0 ? k / from(-i) : k * from(i); if (t < u) continue; if (t > v) break; z.push(t); } }
        else for (; i <= j; ++i) for (let k = base - 1; k >= 1; --k) { const t = i > 0 ? k / from(-i) : k * from(i); if (t < u) continue; if (t > v) break; z.push(t); }
        if (z.length * 2 < n) z = ticks(u, v, n);
      } else z = ticks(i, j, Math.min(j - i, n)).map(from);
      return r ? z.reverse() : z;
    };
    s.tickFormat = (count, specifier) => {
      count = tenOr(count);
      let f = specifier;
      if (typeof f !== "function") {
        f = formatSpecifier(f == null ? (base === 10 ? "s" : ",") : f);
        if (!(base % 1) && f.precision === undefined) f.trim = true;
        f = format(f);
      }
      if (count === Infinity) return f;
      const k = Math.max(1, (base * count) / s.ticks().length);
      return (d) => { let i = d / from(Math.round(to(d))); if (i * base < base - 0.5) i *= base; return i <= k ? f(d) : ""; };
    };
    s.nice = () => {
      const d = s._raw().slice();
      let i0 = 0, i1 = d.length - 1;
      if (d[i1] < d[i0]) [i0, i1] = [i1, i0];
      d[i0] = from(Math.floor(to(d[i0])));
      d[i1] = from(Math.ceil(to(d[i1])));
      return s._set(d);
    };
    s.copy = () => scaleLog()._load(s._state()).base(base);
    s.domain([1, 10]);
    return init(s, a);
  }
  const TICK_INTERVALS = (utc) => {
    const [sec, min, hour, day, week, month, year] = utc ? [utcSecond, utcMinute, utcHour, utcDay, utcSunday, utcMonth, utcYear] : [timeSecond, timeMinute, timeHour, timeDay, timeSunday, timeMonth, timeYear];
    return [
      [sec, 1, S], [sec, 5, 5 * S], [sec, 15, 15 * S], [sec, 30, 30 * S], [min, 1, M], [min, 5, 5 * M], [min, 15, 15 * M], [min, 30, 30 * M],
      [hour, 1, H], [hour, 3, 3 * H], [hour, 6, 6 * H], [hour, 12, 12 * H], [day, 1, D], [day, 2, 2 * D], [week, 1, W], [month, 1, 30 * D], [month, 3, 90 * D], [year, 1, 365 * D],
    ];
  };
  function timeTickInterval(start, stop, count, utc) {
    const target = Math.abs(stop - start) / count;
    const list = TICK_INTERVALS(utc);
    const i = bisector((x) => x[2]).right(list, target);
    if (i === list.length) { const step = tickStep(start / (365 * D), stop / (365 * D), count); return (utc ? utcYear : timeYear).every(step); }
    if (i === 0) return millisecond.every(Math.max(tickStep(start, stop, count), 1));
    const [t, step] = list[target / list[i - 1][2] < list[i][2] / target ? i - 1 : i];
    return t.every(step);
  }
  function calendar(utc) {
    const s = continuous((x) => x, (x) => x, "time");
    const fmts = utc
      ? { ms: utcFormat(".%L"), sec: utcFormat(":%S"), min: utcFormat("%I:%M"), hour: utcFormat("%I %p"), day: utcFormat("%a %d"), week: utcFormat("%b %d"), month: utcFormat("%B"), year: utcFormat("%Y") }
      : { ms: timeFormat(".%L"), sec: timeFormat(":%S"), min: timeFormat("%I:%M"), hour: timeFormat("%I %p"), day: timeFormat("%a %d"), week: timeFormat("%b %d"), month: timeFormat("%B"), year: timeFormat("%Y") };
    const [sec, min, hour, day, week, month, year] = utc ? [utcSecond, utcMinute, utcHour, utcDay, utcSunday, utcMonth, utcYear] : [timeSecond, timeMinute, timeHour, timeDay, timeSunday, timeMonth, timeYear];
    const multi = (date) => (sec(date) < date ? fmts.ms : min(date) < date ? fmts.sec : hour(date) < date ? fmts.min : day(date) < date ? fmts.hour : month(date) < date ? (week(date) < date ? fmts.day : fmts.week) : year(date) < date ? fmts.month : fmts.year)(date);
    s.ticks = (c) => {
      const d = s._raw();
      let t0 = +d[0], t1 = +d[d.length - 1];
      const r = t1 < t0;
      if (r) [t0, t1] = [t1, t0];
      const iv = typeof c === "function" || (c && c.range) ? c : timeTickInterval(t0, t1, tenOr(c), utc);
      const out = iv ? iv.range(new Date(t0), new Date(t1 + 1)) : [];
      return r ? out.reverse() : out;
    };
    s.tickFormat = (count, specifier) => (specifier == null ? multi : (utc ? utcFormat : timeFormat)(specifier));
    s.nice = (c) => {
      const d = s._raw().slice();
      let i0 = 0, i1 = d.length - 1;
      if (d[i1] < d[i0]) [i0, i1] = [i1, i0];
      const iv = typeof c === "function" || (c && c.floor) ? c : timeTickInterval(+d[i0], +d[i1], tenOr(c), utc);
      if (iv) { d[i0] = iv.floor(d[i0]); d[i1] = iv.ceil(d[i1]); }
      return s._set(d);
    };
    s.copy = () => calendar(utc)._load(s._state());
    const now = utc ? [Date.UTC(2000, 0, 1), Date.UTC(2000, 0, 2)] : [new Date(2000, 0, 1), new Date(2000, 0, 2)];
    s.domain(now);
    return s;
  }
  function scaleTime(...a) { return init(calendar(false), a); }
  function scaleUtc(...a) { return init(calendar(true), a); }
  const implicit = { name: "implicit" };
  function scaleOrdinal(...a) {
    let index = new InternMap(), domain = [], rangeV = [], unknown = implicit;
    function scale(d) {
      let i = index.get(d);
      if (i === undefined) { if (unknown !== implicit) return unknown; index.set(d, (i = domain.push(d) - 1)); }
      return rangeV.length ? rangeV[i % rangeV.length] : undefined;
    }
    scale.domain = function (d) {
      if (!arguments.length) return domain.slice();
      domain = []; index = new InternMap();
      for (const v of d) if (!index.has(v)) index.set(v, domain.push(v) - 1);
      return scale;
    };
    scale.range = function (r) { return !arguments.length ? rangeV.slice() : ((rangeV = Array.from(r)), scale); };
    scale.unknown = function (u) { return arguments.length ? ((unknown = u), scale) : unknown; };
    scale.copy = () => scaleOrdinal(domain, rangeV).unknown(unknown);
    if (a.length === 1) scale.range(a[0]);
    else if (a.length > 1) { scale.domain(a[0]); scale.range(a[1]); }
    return scale;
  }
  function scaleBand(...a) {
    const ord = scaleOrdinal().unknown(undefined);
    let r0 = 0, r1 = 1, step, bandwidth, round = false, paddingInner = 0, paddingOuter = 0, align = 0.5;
    const scale = (d) => ord(d);
    function rescale() {
      const n = ord.domain().length, reverse = r1 < r0;
      let start = reverse ? r1 : r0;
      const stop = reverse ? r0 : r1;
      step = (stop - start) / Math.max(1, n - paddingInner + paddingOuter * 2);
      if (round) step = Math.floor(step);
      start += (stop - start - step * (n - paddingInner)) * align;
      bandwidth = step * (1 - paddingInner);
      if (round) { start = Math.round(start); bandwidth = Math.round(bandwidth); }
      const values = range(n).map((i) => start + step * i);
      ord.range(reverse ? values.reverse() : values);
      return scale;
    }
    scale.domain = function (d) { return !arguments.length ? ord.domain() : (ord.domain(d), rescale()); };
    scale.range = function (r) { return !arguments.length ? [r0, r1] : (([r0, r1] = Array.from(r, Number)), rescale()); };
    scale.rangeRound = (r) => (([r0, r1] = Array.from(r, Number)), (round = true), rescale());
    scale.bandwidth = () => bandwidth;
    scale.step = () => step;
    scale.round = function (v) { return !arguments.length ? round : ((round = !!v), rescale()); };
    scale.padding = function (p) { return !arguments.length ? paddingInner : ((paddingInner = Math.min(1, (paddingOuter = +p))), rescale()); };
    scale.paddingInner = function (p) { return !arguments.length ? paddingInner : ((paddingInner = Math.min(1, p)), rescale()); };
    scale.paddingOuter = function (p) { return !arguments.length ? paddingOuter : ((paddingOuter = +p), rescale()); };
    scale.align = function (v) { return !arguments.length ? align : ((align = Math.max(0, Math.min(1, v))), rescale()); };
    scale.unknown = function (u) { return arguments.length ? (ord.unknown(u), scale) : ord.unknown(); };
    scale.copy = () => scaleBand(ord.domain(), [r0, r1]).round(round).paddingInner(paddingInner).paddingOuter(paddingOuter).align(align);
    if (a.length === 1) scale.range(a[0]);
    else if (a.length > 1) { scale.domain(a[0]); scale.range(a[1]); }
    else rescale();
    return scale;
  }
  function pointish(s) {
    const copy = s.copy;
    s.padding = s.paddingOuter;
    delete s.paddingInner;
    delete s.paddingOuter;
    s.copy = () => pointish(copy());
    return s;
  }
  function scalePoint(...a) { return pointish(scaleBand(...a).paddingInner(1)); }
  function scaleSequential(...a) {
    let x0 = 0, x1 = 1, interpolator = (t) => t, clamp = false, unknown;
    function scale(x) {
      if (x == null || (x = +x) !== x) return unknown;
      let t = x1 === x0 ? 0.5 : (x - x0) / (x1 - x0);
      if (clamp) t = Math.max(0, Math.min(1, t));
      return interpolator(t);
    }
    scale.domain = function (d) { return !arguments.length ? [x0, x1] : (([x0, x1] = Array.from(d, Number)), scale); };
    scale.interpolator = function (f) { return !arguments.length ? interpolator : ((interpolator = f), scale); };
    scale.range = function (r) { return !arguments.length ? [interpolator(0), interpolator(1)] : ((interpolator = interpolate(r[0], r[1])), scale); };
    scale.clamp = function (c) { return !arguments.length ? clamp : ((clamp = !!c), scale); };
    scale.unknown = function (u) { return arguments.length ? ((unknown = u), scale) : unknown; };
    scale.ticks = (c) => ticks(x0, x1, tenOr(c));
    scale.tickFormat = (c, sp) => linearTickFormat(x0, x1, tenOr(c), sp);
    scale.nice = (c) => { const l = scaleLinear().domain([x0, x1]).nice(c); [x0, x1] = l.domain(); return scale; };
    scale.copy = () => scaleSequential([x0, x1], interpolator).clamp(clamp).unknown(unknown);
    if (a.length === 1) { if (typeof a[0] === "function") interpolator = a[0]; else scale.domain(a[0]); }
    else if (a.length > 1) { scale.domain(a[0]); interpolator = typeof a[1] === "function" ? a[1] : interpolate(a[1][0], a[1][1]); }
    return scale;
  }
  function init(s, a) {
    if (a.length === 1) s.range(a[0]);
    else if (a.length > 1) { s.domain(a[0]); s.range(a[1]); }
    return s;
  }
  Object.assign(d3, { scaleLinear, scalePow, scaleSqrt, scaleLog, scaleTime, scaleUtc, scaleOrdinal, scaleBand, scalePoint, scaleSequential, scaleImplicit: implicit });

  // ---------------------------------------------------------------- path and shapes

  function path() {
    let s = "", x0 = null, y0 = null, x1 = null, y1 = null;
    const r = (v) => Math.round(v * 1000) / 1000;
    const p = {
      moveTo(x, y) { s += `M${r((x0 = x1 = +x))},${r((y0 = y1 = +y))}`; },
      lineTo(x, y) { s += `L${r((x1 = +x))},${r((y1 = +y))}`; },
      closePath() { if (x1 !== null) { x1 = x0; y1 = y0; s += "Z"; } },
      bezierCurveTo(a, b, c, d, x, y) { s += `C${r(+a)},${r(+b)},${r(+c)},${r(+d)},${r((x1 = +x))},${r((y1 = +y))}`; },
      quadraticCurveTo(a, b, x, y) { s += `Q${r(+a)},${r(+b)},${r((x1 = +x))},${r((y1 = +y))}`; },
      rect(x, y, w, h) { s += `M${r((x0 = x1 = +x))},${r((y0 = y1 = +y))}h${r(+w)}v${r(+h)}h${r(-w)}Z`; },
      arc(x, y, rad, a0, a1, ccw) {
        x = +x; y = +y; rad = +rad;
        const dx = rad * Math.cos(a0), dy = rad * Math.sin(a0), sx = x + dx, sy = y + dy, cw = 1 ^ ccw;
        let da = ccw ? a0 - a1 : a1 - a0;
        if (x1 === null) s += `M${r(sx)},${r(sy)}`;
        else if (Math.abs(x1 - sx) > 1e-6 || Math.abs(y1 - sy) > 1e-6) s += `L${r(sx)},${r(sy)}`;
        if (!rad) return;
        if (da < 0) da = (da % (2 * Math.PI)) + 2 * Math.PI;
        if (da > 2 * Math.PI - 1e-6) {
          s += `A${r(rad)},${r(rad)},0,1,${cw},${r(x - dx)},${r(y - dy)}A${r(rad)},${r(rad)},0,1,${cw},${r((x1 = sx))},${r((y1 = sy))}`;
        } else if (da > 1e-6) {
          s += `A${r(rad)},${r(rad)},0,${+(da >= Math.PI)},${cw},${r((x1 = x + rad * Math.cos(a1)))},${r((y1 = y + rad * Math.sin(a1)))}`;
        }
      },
      toString() { return s; },
    };
    return p;
  }

  function curveLinear(ctx) {
    let pt = 0, line = NaN;
    return {
      areaStart() { line = 0; }, areaEnd() { line = NaN; },
      lineStart() { pt = 0; }, lineEnd() { if (line || (line !== 0 && pt === 1)) ctx.closePath(); line = 1 - line; },
      point(x, y) { if (pt === 0) { pt = 1; line ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } else { pt = 2; ctx.lineTo(x, y); } },
    };
  }
  function stepCurve(t) {
    return (ctx) => {
      let pt = 0, line = NaN, px, py;
      return {
        areaStart() { line = 0; }, areaEnd() { line = NaN; },
        lineStart() { px = py = NaN; pt = 0; },
        lineEnd() { if (0 < t && t < 1 && pt === 2) ctx.lineTo(px, py); if (line || (line !== 0 && pt === 1)) ctx.closePath(); if (line >= 0) { t = 1 - t; line = 1 - line; } },
        point(x, y) {
          x = +x; y = +y;
          if (pt === 0) { pt = 1; line ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
          else {
            if (pt === 1) pt = 2;
            if (t <= 0) { ctx.lineTo(px, y); ctx.lineTo(x, y); }
            else { const x1 = px * (1 - t) + x * t; ctx.lineTo(x1, py); ctx.lineTo(x1, y); }
          }
          px = x; py = y;
        },
      };
    };
  }
  const curveStep = (ctx) => stepCurve(0.5)(ctx);
  const curveStepBefore = (ctx) => stepCurve(0)(ctx);
  const curveStepAfter = (ctx) => stepCurve(1)(ctx);
  // monotone in x (Steffen's method), as d3's curveMonotoneX
  function curveMonotoneX(ctx) {
    let line = NaN, x0, y0, x1, y1, t0, pt = 0;
    const sign = (x) => (x < 0 ? -1 : 1);
    const slope3 = (x2, y2) => {
      const h0 = x1 - x0, h1 = x2 - x1, s0 = (y1 - y0) / (h0 || (h1 < 0 && -0)), s1 = (y2 - y1) / (h1 || (h0 < 0 && -0)), p = (s0 * h1 + s1 * h0) / (h0 + h1);
      return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
    };
    const slope2 = (t) => { const h = x1 - x0; return h ? ((3 * (y1 - y0)) / h - t) / 2 : t; };
    const seg = (a, b) => { const dx = (x1 - x0) / 3; ctx.bezierCurveTo(x0 + dx, y0 + dx * a, x1 - dx, y1 - dx * b, x1, y1); };
    return {
      areaStart() { line = 0; }, areaEnd() { line = NaN; },
      lineStart() { x0 = x1 = y0 = y1 = t0 = NaN; pt = 0; },
      lineEnd() {
        if (pt === 2) ctx.lineTo(x1, y1);
        else if (pt === 3) seg(t0, slope2(t0));
        if (line || (line !== 0 && pt === 1)) ctx.closePath();
        line = 1 - line;
      },
      point(x, y) {
        let t1 = NaN;
        x = +x; y = +y;
        if (x === x1 && y === y1) return;
        switch (pt) {
          case 0: pt = 1; line ? ctx.lineTo(x, y) : ctx.moveTo(x, y); break;
          case 1: pt = 2; break;
          case 2: pt = 3; t1 = slope3(x, y); seg(slope2(t1), t1); break;
          default: t1 = slope3(x, y); seg(t0, t1); break;
        }
        x0 = x1; x1 = x; y0 = y1; y1 = y; t0 = t1;
      },
    };
  }
  const constant = (v) => () => v;
  const fn = (v) => (typeof v === "function" ? v : constant(v));
  function line(x, y) {
    let X = x == null ? (d) => d[0] : fn(x), Y = y == null ? (d) => d[1] : fn(y), defined = constant(true), curve = curveLinear, context = null;
    function l(data) {
      const arr = Array.from(data), buf = context ? null : path(), out = curve(context || buf);
      let on = false;
      arr.forEach((d, i) => {
        const ok = !!defined(d, i, arr);
        if (ok !== on) { if ((on = ok)) out.lineStart(); else out.lineEnd(); }
        if (on) out.point(+X(d, i, arr), +Y(d, i, arr));
      });
      if (on) out.lineEnd();
      return buf ? buf.toString() || null : undefined;
    }
    l.x = function (v) { return !arguments.length ? X : ((X = fn(v)), l); };
    l.y = function (v) { return !arguments.length ? Y : ((Y = fn(v)), l); };
    l.defined = function (v) { return !arguments.length ? defined : ((defined = fn(v)), l); };
    l.curve = function (v) { return !arguments.length ? curve : ((curve = v || curveLinear), l); };
    l.context = function (v) { return !arguments.length ? context : ((context = v), l); };
    l.oaKind = "line";
    return l;
  }
  function area(x0, y0, y1) {
    let X0 = x0 == null ? (d) => d[0] : fn(x0), X1 = null, Y0 = y0 == null ? constant(0) : fn(y0), Y1 = y1 == null ? (d) => d[1] : fn(y1);
    let defined = constant(true), curve = curveLinear, context = null;
    function a(data) {
      const arr = Array.from(data), buf = context ? null : path(), out = curve(context || buf);
      let j = 0, on = false;
      const x0z = [], y0z = [];
      for (let i = 0; i <= arr.length; i++) {
        const ok = i < arr.length && !!defined(arr[i], i, arr);
        if (ok !== on) {
          if ((on = ok)) { j = i; out.areaStart(); out.lineStart(); }
          else {
            out.lineEnd(); out.lineStart();
            for (let k = i - 1; k >= j; --k) out.point(x0z[k], y0z[k]);
            out.lineEnd(); out.areaEnd();
          }
        }
        if (on) {
          const d = arr[i];
          x0z[i] = +X0(d, i, arr); y0z[i] = +Y0(d, i, arr);
          out.point(X1 ? +X1(d, i, arr) : x0z[i], Y1 ? +Y1(d, i, arr) : y0z[i]);
        }
      }
      return buf ? buf.toString() || null : undefined;
    }
    a.x = function (v) { return !arguments.length ? X0 : ((X0 = fn(v)), (X1 = null), a); };
    a.x0 = function (v) { return !arguments.length ? X0 : ((X0 = fn(v)), a); };
    a.x1 = function (v) { return !arguments.length ? X1 : ((X1 = v == null ? null : fn(v)), a); };
    a.y = function (v) { return !arguments.length ? Y0 : ((Y0 = fn(v)), (Y1 = null), a); };
    a.y0 = function (v) { return !arguments.length ? Y0 : ((Y0 = fn(v)), a); };
    a.y1 = function (v) { return !arguments.length ? Y1 : ((Y1 = v == null ? null : fn(v)), a); };
    a.defined = function (v) { return !arguments.length ? defined : ((defined = fn(v)), a); };
    a.curve = function (v) { return !arguments.length ? curve : ((curve = v || curveLinear), a); };
    a.context = function (v) { return !arguments.length ? context : ((context = v), a); };
    a.lineY0 = () => line().x(X0).y(Y0).curve(curve).defined(defined);
    a.lineY1 = () => line().x(X1 || X0).y(Y1 || Y0).curve(curve).defined(defined);
    a.oaKind = "area";
    return a;
  }
  function arc() {
    let inner = (d) => d.innerRadius, outer = (d) => d.outerRadius, start = (d) => d.startAngle, end = (d) => d.endAngle, pad = (d) => d && d.padAngle, corner = constant(0), context = null;
    const H = Math.PI / 2, TAU = Math.PI * 2;
    function a(...args) {
      const buf = context ? null : path(), ctx = context || buf;
      let r0 = +inner.apply(this, args) || 0, r1 = +outer.apply(this, args) || 0;
      let a0 = +start.apply(this, args) - H, a1 = +end.apply(this, args) - H;
      const p = +pad.apply(this, args) || 0;
      const cw = a1 > a0;
      if (r1 < r0) [r0, r1] = [r1, r0];
      let da = Math.abs(a1 - a0);
      if (!(r1 > 1e-12)) ctx.moveTo(0, 0);
      else if (da > TAU - 1e-12) {
        ctx.moveTo(r1 * Math.cos(a0), r1 * Math.sin(a0));
        ctx.arc(0, 0, r1, a0, a1, !cw);
        if (r0 > 1e-12) { ctx.moveTo(r0 * Math.cos(a1), r0 * Math.sin(a1)); ctx.arc(0, 0, r0, a1, a0, cw); }
      } else {
        let a00 = a0, a01 = a1, a10 = a0, a11 = a1;
        if (p > 1e-12) {
          const p1 = Math.min(da / 2, p / 2), p0 = r0 > 1e-12 ? Math.min(da / 2, Math.asin(Math.min(1, (r1 / r0) * Math.sin(p / 2)))) : 0;
          const s = cw ? 1 : -1;
          a10 += s * p1; a11 -= s * p1;
          if (r0 > 1e-12) { a00 += s * p0; a01 -= s * p0; }
        }
        ctx.moveTo(r1 * Math.cos(a10), r1 * Math.sin(a10));
        ctx.arc(0, 0, r1, a10, a11, !cw);
        if (r0 > 1e-12) { ctx.lineTo(r0 * Math.cos(a01), r0 * Math.sin(a01)); ctx.arc(0, 0, r0, a01, a00, cw); }
        else ctx.lineTo(0, 0);
      }
      ctx.closePath();
      return buf ? buf.toString() || null : undefined;
    }
    a.centroid = function (...args) {
      const r = (+inner.apply(this, args) + +outer.apply(this, args)) / 2, t = (+start.apply(this, args) + +end.apply(this, args)) / 2 - Math.PI / 2;
      return [Math.cos(t) * r, Math.sin(t) * r];
    };
    a.innerRadius = function (v) { return !arguments.length ? inner : ((inner = fn(v)), a); };
    a.outerRadius = function (v) { return !arguments.length ? outer : ((outer = fn(v)), a); };
    a.startAngle = function (v) { return !arguments.length ? start : ((start = fn(v)), a); };
    a.endAngle = function (v) { return !arguments.length ? end : ((end = fn(v)), a); };
    a.padAngle = function (v) { return !arguments.length ? pad : ((pad = fn(v)), a); };
    a.cornerRadius = function (v) { return !arguments.length ? corner : ((corner = fn(v)), a); };
    a.context = function (v) { return !arguments.length ? context : ((context = v), a); };
    a.oaKind = "arc";
    return a;
  }
  function pie() {
    let value = identity, sortValues = descending, sort = null, startAngle = constant(0), endAngle = constant(Math.PI * 2), padAngle = constant(0);
    function p(data) {
      const arr = Array.from(data), n = arr.length, v = arr.map((d, i) => +value(d, i, arr)), idx = range(n);
      const total = v.reduce((s, x) => (x > 0 ? s + x : s), 0);
      let a0 = +startAngle.apply(this, arguments);
      const da = Math.min(Math.PI * 2, Math.max(-Math.PI * 2, endAngle.apply(this, arguments) - a0)), pa = Math.min(Math.abs(da) / n, padAngle.apply(this, arguments));
      const pp = pa * (da < 0 ? -1 : 1);
      const k = total ? (da - n * pp) / total : 0;
      if (sortValues != null) idx.sort((i, j) => sortValues(v[i], v[j]));
      else if (sort != null) idx.sort((i, j) => sort(arr[i], arr[j]));
      const arcs = new Array(n);
      for (const i of idx) {
        const a1 = a0 + (v[i] > 0 ? v[i] * k : 0) + pp;
        arcs[i] = { data: arr[i], index: idx.indexOf(i), value: v[i], startAngle: a0, endAngle: a1, padAngle: pa };
        a0 = a1;
      }
      return arcs;
    }
    p.value = function (f) { return !arguments.length ? value : ((value = fn(f)), p); };
    p.sortValues = function (f) { return !arguments.length ? sortValues : ((sortValues = f), (sort = null), p); };
    p.sort = function (f) { return !arguments.length ? sort : ((sort = f), (sortValues = null), p); };
    p.startAngle = function (f) { return !arguments.length ? startAngle : ((startAngle = fn(f)), p); };
    p.endAngle = function (f) { return !arguments.length ? endAngle : ((endAngle = fn(f)), p); };
    p.padAngle = function (f) { return !arguments.length ? padAngle : ((padAngle = fn(f)), p); };
    return p;
  }
  const stackOrderNone = (series) => range(series.length);
  function stackOffsetNone(series, order) {
    for (let i = 1; i < order.length; i++) {
      const s0 = series[order[i - 1]], s1 = series[order[i]];
      for (let j = 0; j < s1.length; j++) s1[j][1] += s1[j][0] = isNaN(s0[j][1]) ? s0[j][0] : s0[j][1];
    }
  }
  function stackOffsetExpand(series, order) {
    const n = series[0] ? series[0].length : 0;
    for (let j = 0; j < n; j++) {
      let y = 0;
      for (let i = 0; i < series.length; i++) y += series[i][j][1] || 0;
      if (y) for (let i = 0; i < series.length; i++) series[i][j][1] /= y;
    }
    stackOffsetNone(series, order);
  }
  // What is above zero piles up from zero and what is below piles down from it, so a loss never lies inside a profit.
  function stackOffsetDiverging(series, order) {
    const n = series[0] ? series[0].length : 0;
    for (let j = 0; j < n; j++) {
      let up = 0, down = 0;
      for (const k of order) {
        const p = series[k][j], v = p[1] - p[0];
        if (v > 0) { p[0] = up; p[1] = up += v; }
        else if (v < 0) { p[1] = down; p[0] = down += v; }
        else { p[0] = 0; p[1] = v; }
      }
    }
  }
  function stack() {
    let keys = constant([]), order = stackOrderNone, offset = stackOffsetNone, value = (d, k) => d[k];
    function s(data) {
      const arr = Array.from(data), ks = Array.from(keys.apply(this, arguments));
      const series = ks.map((key, i) => { const sr = arr.map((d, j) => { const p = [0, +value(d, key, j, arr)]; p.data = d; return p; }); sr.key = key; sr.index = i; return sr; });
      const oz = order(series);
      oz.forEach((k, i) => (series[k].index = i));
      offset(series, oz);
      return series;
    }
    s.keys = function (f) { return !arguments.length ? keys : ((keys = fn(Array.isArray(f) ? Array.from(f) : f)), s); };
    s.value = function (f) { return !arguments.length ? value : ((value = fn(f)), s); };
    s.order = function (f) { return !arguments.length ? order : ((order = f === null ? stackOrderNone : typeof f === "function" ? f : constant(Array.from(f))), s); };
    s.offset = function (f) { return !arguments.length ? offset : ((offset = f === null ? stackOffsetNone : f), s); };
    return s;
  }
  Object.assign(d3, { path, line, area, arc, pie, stack, stackOrderNone, stackOffsetNone, stackOffsetExpand, stackOffsetDiverging, curveLinear, curveMonotoneX, curveStep, curveStepBefore, curveStepAfter });

  // ---------------------------------------------------------------- selection

  const NS = { svg: "http://www.w3.org/2000/svg", xhtml: "http://www.w3.org/1999/xhtml", xlink: "http://www.w3.org/1999/xlink", xml: "http://www.w3.org/XML/1998/namespace", xmlns: "http://www.w3.org/2000/xmlns/" };
  function namespace(name) {
    let prefix = (name += ""), i = prefix.indexOf(":");
    if (i >= 0 && (prefix = name.slice(0, i)) !== "xmlns") name = name.slice(i + 1);
    return Object.prototype.hasOwnProperty.call(NS, prefix) ? { space: NS[prefix], local: name } : name;
  }
  function creator(name) {
    const fullname = namespace(name);
    return function () {
      const doc = this.ownerDocument || document;
      if (fullname.local) return doc.createElementNS(fullname.space, fullname.local);
      const uri = this.namespaceURI;
      return uri === NS.xhtml && doc.documentElement.namespaceURI === NS.xhtml ? doc.createElement(fullname) : doc.createElementNS(uri, fullname);
    };
  }
  const selectorFn = (s) => (s == null ? () => null : typeof s === "function" ? s : function () { return this.querySelector(s); });
  const selectorAllFn = (s) => (s == null ? () => [] : typeof s === "function" ? function (...a) { const r = s.apply(this, a); return r == null ? [] : Array.from(r); } : function () { return Array.from(this.querySelectorAll(s)); });
  const matcher = (s) => function () { return this.matches(s); };

  function EnterNode(parent, datum) { this.ownerDocument = parent.ownerDocument; this.namespaceURI = parent.namespaceURI; this._next = null; this._parent = parent; this.__data__ = datum; }
  EnterNode.prototype = {
    appendChild(c) { return this._parent.insertBefore(c, this._next); },
    insertBefore(c, n) { return this._parent.insertBefore(c, n); },
    querySelector(s) { return this._parent.querySelector(s); },
    querySelectorAll(s) { return this._parent.querySelectorAll(s); },
  };

  function Selection(groups, parents) { this._groups = groups; this._parents = parents; }
  const root = [null];
  function selection() { return new Selection([[document.documentElement]], root); }
  Selection.prototype = selection.prototype = {
    constructor: Selection,
    select(s) {
      const f = selectorFn(s);
      const groups = this._groups.map((g) => {
        const sub = new Array(g.length);
        g.forEach((node, i) => { if (node) { const sn = f.call(node, node.__data__, i, g); if (sn) { if ("__data__" in node) sn.__data__ = node.__data__; sub[i] = sn; } } });
        return sub;
      });
      return new Selection(groups, this._parents);
    },
    selectAll(s) {
      const f = selectorAllFn(s);
      const groups = [], parents = [];
      for (const g of this._groups) g.forEach((node, i) => { if (node) { groups.push(f.call(node, node.__data__, i, g)); parents.push(node); } });
      return new Selection(groups, parents);
    },
    selectChild(s) { return this.select(s == null ? function () { return this.firstElementChild; } : function () { return Array.prototype.find.call(this.children, (c) => c.matches(s)); }); },
    selectChildren(s) { return this.selectAll(s == null ? function () { return this.children; } : function () { return Array.prototype.filter.call(this.children, (c) => c.matches(s)); }); },
    filter(m) {
      const f = typeof m === "function" ? m : matcher(m);
      return new Selection(this._groups.map((g) => g.filter((node, i) => node && f.call(node, node.__data__, i, g))), this._parents);
    },
    data(value, key) {
      if (value === undefined) return Array.from(this, (n) => n.__data__);
      const bind = key ? bindKey : bindIndex, parents = this._parents, groups = this._groups;
      if (typeof value !== "function") { const v = value; value = () => v; }
      const m = groups.length, update = new Array(m), enter = new Array(m), exit = new Array(m);
      for (let j = 0; j < m; ++j) {
        const parent = parents[j], group = groups[j];
        const data = Array.from(value.call(parent, parent && parent.__data__, j, parents) || []);
        const dl = data.length, eg = (enter[j] = new Array(dl)), ug = (update[j] = new Array(dl)), xg = (exit[j] = new Array(group.length));
        bind(parent, group, eg, ug, xg, data, key);
        for (let i0 = 0, i1 = 0, prev, next; i0 < dl; ++i0) {
          if ((prev = eg[i0])) {
            if (i0 >= i1) i1 = i0 + 1;
            while (!(next = ug[i1]) && ++i1 < dl);
            prev._next = next || null;
          }
        }
      }
      const u = new Selection(update, parents);
      u._enter = enter; u._exit = exit;
      return u;
    },
    enter() { return new Selection(this._enter || this._groups.map((g) => new Array(g.length)), this._parents); },
    exit() { return new Selection(this._exit || this._groups.map((g) => new Array(g.length)), this._parents); },
    join(onenter, onupdate, onexit) {
      let enter = this.enter(), update = this, exit = this.exit();
      if (typeof onenter === "function") { enter = onenter(enter); if (enter) enter = enter.selection ? enter.selection() : enter; }
      else enter = enter.append(onenter + "");
      if (onupdate != null) { update = onupdate(update); if (update) update = update.selection ? update.selection() : update; }
      if (onexit == null) exit.remove(); else onexit(exit);
      return enter && update ? enter.merge(update).order() : update;
    },
    merge(other) {
      const o = other.selection ? other.selection() : other;
      const groups = this._groups.map((g, j) => { const g2 = o._groups[j] || []; return Array.from({ length: Math.max(g.length, g2.length) }, (_, i) => g[i] || g2[i]); });
      return new Selection(groups, this._parents);
    },
    order() {
      for (const g of this._groups) for (let i = g.length - 1, next = g[i], node; --i >= 0;) {
        if ((node = g[i])) { if (next && node.compareDocumentPosition(next) ^ 4) next.parentNode.insertBefore(node, next); next = node; }
      }
      return this;
    },
    sort(compare = ascending) {
      const cmp = (a, b) => (a && b ? compare(a.__data__, b.__data__) : !a - !b);
      const s = new Selection(this._groups.map((g) => g.slice().sort(cmp)), this._parents);
      return s.order();
    },
    call(f, ...args) { f.apply(null, [this, ...args]); return this; },
    nodes() { return Array.from(this); },
    node() { for (const g of this._groups) for (const n of g) if (n) return n; return null; },
    size() { let n = 0; for (const _ of this) ++n; return n; },
    empty() { return !this.node(); },
    each(f) { for (const g of this._groups) g.forEach((n, i) => { if (n) f.call(n, n.__data__, i, g); }); return this; },
    attr(name, value) {
      const full = namespace(name);
      if (arguments.length < 2) { const n = this.node(); return full.local ? n.getAttributeNS(full.space, full.local) : n.getAttribute(full); }
      return this.each(function (d, i, g) {
        const v = typeof value === "function" ? value.call(this, d, i, g) : value;
        if (v == null) full.local ? this.removeAttributeNS(full.space, full.local) : this.removeAttribute(full);
        else full.local ? this.setAttributeNS(full.space, full.local, v) : this.setAttribute(full, v);
        if (value && value.oaKind) this.__oaKind = value.oaKind;      // a line, an area or a slice, for who can't see it (dash-read.js)
      });
    },
    style(name, value, priority) {
      if (arguments.length < 2) { const n = this.node(); return n.style.getPropertyValue(name) || (n.ownerDocument.defaultView || window).getComputedStyle(n, null).getPropertyValue(name); }
      return this.each(function (d, i, g) {
        const v = typeof value === "function" ? value.call(this, d, i, g) : value;
        if (v == null) this.style.removeProperty(name); else this.style.setProperty(name, v, priority == null ? "" : priority);
      });
    },
    property(name, value) {
      if (arguments.length < 2) return this.node()[name];
      return this.each(function (d, i, g) { const v = typeof value === "function" ? value.call(this, d, i, g) : value; if (v == null) delete this[name]; else this[name] = v; });
    },
    classed(name, value) {
      const names = (name + "").trim().split(/^|\s+/).filter(Boolean);
      if (arguments.length < 2) { const n = this.node(); return names.every((c) => n.classList.contains(c)); }
      return this.each(function (d, i, g) { const v = typeof value === "function" ? value.call(this, d, i, g) : value; for (const c of names) this.classList.toggle(c, !!v); });
    },
    text(value) {
      if (!arguments.length) return this.node().textContent;
      return this.each(function (d, i, g) { const v = typeof value === "function" ? value.call(this, d, i, g) : value; this.textContent = v == null ? "" : v; });
    },
    html(value) {
      if (!arguments.length) return this.node().innerHTML;
      return this.each(function (d, i, g) { const v = typeof value === "function" ? value.call(this, d, i, g) : value; this.innerHTML = v == null ? "" : v; });
    },
    raise() { return this.each(function () { if (this.nextSibling) this.parentNode.appendChild(this); }); },
    lower() { return this.each(function () { if (this.previousSibling) this.parentNode.insertBefore(this, this.parentNode.firstChild); }); },
    append(name) {
      const create = typeof name === "function" ? name : creator(name);
      return this.select(function (...a) { return this.appendChild(create.apply(this, a)); });
    },
    insert(name, before) {
      const create = typeof name === "function" ? name : creator(name), sel = before == null ? () => null : typeof before === "function" ? before : selectorFn(before);
      return this.select(function (...a) { return this.insertBefore(create.apply(this, a), sel.apply(this, a) || null); });
    },
    remove() { return this.each(function () { const p = this.parentNode; if (p) p.removeChild(this); }); },
    clone(deep) { return this.select(function () { const c = this.cloneNode(!!deep), p = this.parentNode; return p ? p.insertBefore(c, this.nextSibling) : c; }); },
    datum(value) {
      if (!arguments.length) return this.node().__data__;
      return this.each(function (d, i, g) { this.__data__ = typeof value === "function" ? value.call(this, d, i, g) : value; });
    },
    on(typename, listener, options) {
      const types = (typename + "").trim().split(/^|\s+/).filter(Boolean).map((t) => { const i = t.indexOf("."); return { type: i >= 0 ? t.slice(0, i) : t, name: i >= 0 ? t.slice(i + 1) : "" }; });
      if (arguments.length < 2) { const n = this.node(); const on = n && n.__on; if (on) for (const o of on) for (const t of types) if (o.type === t.type && o.name === t.name) return o.value; return undefined; }
      return this.each(function () {
        const on = this.__on || (this.__on = []);
        for (const t of types) {
          for (let k = on.length - 1; k >= 0; k--) {
            const o = on[k];
            if (o.type === t.type && o.name === t.name) { this.removeEventListener(o.type, o.listener, o.options); on.splice(k, 1); }
          }
          if (!t.type && !listener) { for (let k = on.length - 1; k >= 0; k--) if (on[k].name === t.name) { this.removeEventListener(on[k].type, on[k].listener, on[k].options); on.splice(k, 1); } continue; }
          if (listener) {
            const node = this;
            const wrapped = function (event) { return listener.call(node, event, node.__data__); };
            this.addEventListener(t.type, wrapped, options);
            on.push({ type: t.type, name: t.name, value: listener, listener: wrapped, options });
          }
        }
      });
    },
    dispatch(type, params) {
      return this.each(function (d, i, g) {
        const p = typeof params === "function" ? params.call(this, d, i, g) : params || {};
        const win = this.ownerDocument && this.ownerDocument.defaultView || window;
        const ev = new win.CustomEvent(type, { bubbles: !!p.bubbles, cancelable: !!p.cancelable, detail: p.detail });
        this.dispatchEvent(ev);
      });
    },
    interrupt() { return this; },
    transition() { return new Transition(this); },
    selection() { return this; },
    *[Symbol.iterator]() { for (const g of this._groups) for (const n of g) if (n) yield n; },
  };
  function bindIndex(parent, group, enter, update, exit, data) {
    let i = 0;
    const gl = group.length, dl = data.length;
    for (; i < dl; ++i) { const node = group[i]; if (node) { node.__data__ = data[i]; update[i] = node; } else enter[i] = new EnterNode(parent, data[i]); }
    for (; i < gl; ++i) if (group[i]) exit[i] = group[i];
  }
  function bindKey(parent, group, enter, update, exit, data, key) {
    const byKey = new Map(), gl = group.length, dl = data.length, keys = new Array(gl);
    for (let i = 0; i < gl; ++i) { const node = group[i]; if (node) { const k = (keys[i] = key.call(node, node.__data__, i, group) + ""); if (byKey.has(k)) exit[i] = node; else byKey.set(k, node); } }
    for (let i = 0; i < dl; ++i) {
      const k = key.call(parent, data[i], i, data) + "";
      const node = byKey.get(k);
      if (node) { update[i] = node; node.__data__ = data[i]; byKey.delete(k); } else enter[i] = new EnterNode(parent, data[i]);
    }
    for (let i = 0; i < gl; ++i) { const node = group[i]; if (node && byKey.get(keys[i]) === node) exit[i] = node; }
  }
  // An immediate transition: what it is told to end on is set at once.
  function Transition(sel) { this._sel = sel; }
  const passthrough = ["attr", "style", "text", "html", "classed", "property", "each", "call", "remove", "datum", "on"];
  Transition.prototype = {
    duration() { return arguments.length ? this : 0; }, delay() { return arguments.length ? this : 0; }, ease() { return arguments.length ? this : (t) => t; },
    easeVarying() { return this; },
    attrTween(name, factory) { if (!factory) return this; this._sel.each(function (d, i, g) { const f = factory.call(this, d, i, g); if (f) this.setAttribute(name, f(1)); }); return this; },
    styleTween(name, factory, priority) { if (!factory) return this; this._sel.each(function (d, i, g) { const f = factory.call(this, d, i, g); if (f) this.style.setProperty(name, f(1), priority || ""); }); return this; },
    textTween(factory) { if (!factory) return this; this._sel.each(function (d, i, g) { const f = factory.call(this, d, i, g); if (f) this.textContent = f(1); }); return this; },
    tween(name, factory) { if (!factory) return this; this._sel.each(function (d, i, g) { const f = factory.call(this, d, i, g); if (f) f.call(this, 1); }); return this; },
    select(s) { return new Transition(this._sel.select(s)); },
    selectAll(s) { return new Transition(this._sel.selectAll(s)); },
    filter(f) { return new Transition(this._sel.filter(f)); },
    merge(t) { return new Transition(this._sel.merge(t.selection ? t.selection() : t)); },
    transition() { return this; },
    selection() { return this._sel; },
    node() { return this._sel.node(); }, nodes() { return this._sel.nodes(); }, size() { return this._sel.size(); }, empty() { return this._sel.empty(); },
    end() { return Promise.resolve(); },
  };
  for (const k of passthrough) Transition.prototype[k] = function (...a) { if (k === "on" && a.length && /^(start|end|interrupt|cancel)/.test(a[0])) { if (/^end/.test(a[0]) && typeof a[1] === "function") this._sel.each(function (d, i, g) { a[1].call(this, d, i, g); }); return this; } const r = this._sel[k](...a); return r === this._sel ? this : r instanceof Selection ? new Transition(r) : r; };
  Transition.prototype.style = function (name, value, priority) { if (arguments.length < 2) return this._sel.style(name); this._sel.style(name, value, priority); return this; };
  function select(s) { return typeof s === "string" ? new Selection([[document.querySelector(s)]], [document.documentElement]) : new Selection([[s]], root); }
  function selectAll(s) {
    return typeof s === "string" ? new Selection([Array.from(document.querySelectorAll(s))], [document.documentElement])
      : new Selection([s == null ? [] : Array.from(s)], root);
  }
  function create(name) { return select(creator(name).call(document.documentElement)); }
  function pointer(event, target) {
    if (event && event.sourceEvent) event = event.sourceEvent;
    if (target === undefined) target = event.currentTarget;
    if (target) {
      const svg = target.ownerSVGElement || target;
      if (svg.createSVGPoint) {
        let p = svg.createSVGPoint();
        p.x = event.clientX; p.y = event.clientY;
        p = p.matrixTransform(target.getScreenCTM().inverse());
        return [p.x, p.y];
      }
      if (target.getBoundingClientRect) { const r = target.getBoundingClientRect(); return [event.clientX - r.left - target.clientLeft, event.clientY - r.top - target.clientTop]; }
    }
    return [event.pageX, event.pageY];
  }
  function pointers(event, target) { if (event.touches) return Array.from(event.touches, (t) => pointer(t, target)); return [pointer(event, target)]; }
  Object.assign(d3, { select, selectAll, selection, create, creator, namespace, namespaces: NS, matcher, selector: selectorFn, selectorAll: selectorAllFn, pointer, pointers, transition: (s) => new Transition(s ? select(s) : selection()), easeLinear: (t) => +t, easeCubic: (t) => ((t *= 2) <= 1 ? t * t * t : (t -= 2) * t * t + 2) / 2, easeCubicOut: (t) => --t * t * t + 1, easeQuadOut: (t) => t * (2 - t) });

  // ---------------------------------------------------------------- axes

  const TOP = 1, RIGHT = 2, BOTTOM = 3, LEFT = 4;
  function axis(orient, scale) {
    let tickArguments = [], tickValues = null, tickFormat = null, tickSizeInner = 6, tickSizeOuter = 6, tickPadding = 3;
    let offset = typeof window !== "undefined" && window.devicePixelRatio > 1 ? 0 : 0.5;
    const k = orient === TOP || orient === LEFT ? -1 : 1, x = orient === LEFT || orient === RIGHT ? "x" : "y";
    const transform = orient === TOP || orient === BOTTOM ? (xx) => `translate(${xx},0)` : (yy) => `translate(0,${yy})`;
    function ax(context) {
      const sel = context.selection ? context.selection() : context;
      const values = tickValues == null ? (scale.ticks ? scale.ticks.apply(scale, tickArguments) : scale.domain()) : tickValues;
      const fmt = tickFormat == null ? (scale.tickFormat ? scale.tickFormat.apply(scale, tickArguments) : identity) : tickFormat;
      const spacing = Math.max(tickSizeInner, 0) + tickPadding;
      const rng = scale.range(), r0 = +rng[0] + offset, r1 = +rng[rng.length - 1] + offset;
      const position = (scale.bandwidth ? (s, off) => { let o = Math.max(0, s.bandwidth() - off * 2) / 2; if (s.round()) o = Math.round(o); return (d) => +s(d) + o; } : (s) => (d) => +s(d))(scale.copy ? scale.copy() : scale, offset);
      sel.each(function () {
        const g = select(this);
        let p = g.selectAll(".domain").data([null]);
        p = p.merge(p.enter().insert("path", ".tick").attr("class", "domain").attr("stroke", "currentColor"));
        let tick = g.selectAll(".tick").data(values, scale).order();
        tick.exit().remove();
        const te = tick.enter().append("g").attr("class", "tick");
        te.append("line").attr("stroke", "currentColor");
        te.append("text").attr("fill", "currentColor");
        tick = tick.merge(te);
        tick.select("line").attr(x + "2", k * tickSizeInner);
        tick.select("text").attr(x, k * spacing).attr("dy", orient === TOP ? "0em" : orient === BOTTOM ? "0.71em" : "0.32em").text(fmt);
        p.attr("d", orient === LEFT || orient === RIGHT
          ? (tickSizeOuter ? `M${k * tickSizeOuter},${r0}H${offset}V${r1}H${k * tickSizeOuter}` : `M${offset},${r0}V${r1}`)
          : (tickSizeOuter ? `M${r0},${k * tickSizeOuter}V${offset}H${r1}V${k * tickSizeOuter}` : `M${r0},${offset}H${r1}`));
        tick.attr("opacity", 1).attr("transform", (d) => transform(position(d) + offset));
        g.attr("fill", "none").attr("font-size", 10).attr("font-family", "sans-serif").attr("text-anchor", orient === RIGHT ? "start" : orient === LEFT ? "end" : "middle");
      });
    }
    ax.scale = function (s) { return !arguments.length ? scale : ((scale = s), ax); };
    ax.ticks = (...a) => ((tickArguments = a), ax);
    ax.tickArguments = function (a) { return !arguments.length ? tickArguments.slice() : ((tickArguments = a == null ? [] : Array.from(a)), ax); };
    ax.tickValues = function (v) { return !arguments.length ? tickValues && tickValues.slice() : ((tickValues = v == null ? null : Array.from(v)), ax); };
    ax.tickFormat = function (f) { return !arguments.length ? tickFormat : ((tickFormat = f), ax); };
    ax.tickSize = function (v) { return !arguments.length ? tickSizeInner : ((tickSizeInner = tickSizeOuter = +v), ax); };
    ax.tickSizeInner = function (v) { return !arguments.length ? tickSizeInner : ((tickSizeInner = +v), ax); };
    ax.tickSizeOuter = function (v) { return !arguments.length ? tickSizeOuter : ((tickSizeOuter = +v), ax); };
    ax.tickPadding = function (v) { return !arguments.length ? tickPadding : ((tickPadding = +v), ax); };
    ax.offset = function (v) { return !arguments.length ? offset : ((offset = +v), ax); };
    return ax;
  }
  Object.assign(d3, {
    axisTop: (s) => axis(TOP, s), axisRight: (s) => axis(RIGHT, s), axisBottom: (s) => axis(BOTTOM, s), axisLeft: (s) => axis(LEFT, s),
  });

  d3.version = "openrender";
  globalThis.d3 = d3;
})();
