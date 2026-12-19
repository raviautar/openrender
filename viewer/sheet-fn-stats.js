// OpenRender sheets: functions for statistics. See sheet-values.js for what a function gets.
//
// First the arguments and the samples, then the maths of the distributions (no function in there knows about sheets), then
// the functions by family. A distribution is worked out as a pair [p, q], the part left of x and the part right of it, so
// that a small tail keeps its digits; its inverse takes the pair too.

import { def, E, isErr, isRef, toArr, scalar, toNum, toBool, each, nums, least, most, lift, spread, firstErr, finite, size, ifsCollect, matchAll } from "./sheet-values.js";

// ---------- arguments

const wide = { wide: true };
// Says the steps of the function being worked out; the maths below has loops whose length depends on the numbers.
let step = () => {};

// One value for an argument: n a number, i a whole number (cut off), b yes or no. undefined stays, for a default.
const KIND = { n: (v, X) => toNum(v, X.locale), i: (v, X) => { const n = toNum(v, X.locale); return isErr(n) ? n : Math.trunc(n); }, b: toBool };
const result = (v) => (typeof v === "number" ? finite(v) : v);
// kinds: a letter per argument, the ones after "?" may be left out (also left empty between commas).
function single(kinds, fn) {
  const must = kinds.indexOf("?"), list = [...kinds.replace("?", "")], need = must < 0 ? list.length : must;
  const one = lift((vals, X) => {
    step = X.step;
    const v = list.map((k, i) => (vals[i] === undefined && i >= need ? undefined : KIND[k](vals[i], X)));
    return firstErr(...v) || result(fn(...v));
  }, list.length);
  return (a, X) => one(list.map((_, i) => (i >= need ? a[i] ?? undefined : a[i])), X);
}
const num = (names, args, desc, kinds, fn) => { for (const name of names.split(" ")) def(name, args, desc, single(kinds, fn)); };
// The same with ranges before the single values: what the ranges give is worked out once, then one result per item.
// at: where the single values are; prep(args, X) -> what fn gets first, or an error.
function ranged(names, args, desc, at, kinds, prep, fn) {
  const go = (a, X) => {
    const p = prep(a, X);
    return single(kinds, (...v) => (isErr(p) ? p : fn(p, ...v)))(at.map((i) => a[i]), X);
  };
  for (const name of names.split(" ")) def(name, args, desc, go, wide);
}

// The numbers of a sample: as in SUM, but an argument left empty between commas is a 0.
const sample = (args, X) => nums(args.map((v) => (v === null ? 0 : v)), X);
const sorted = (args, X) => { const n = sample(args, X); if (isErr(n)) return n; X.step(n.length * 3); return Float64Array.from(n).sort(); };
// For the functions ending in A: in ranges text is 0, TRUE is 1 and FALSE 0.
function samplesA(args, X) {
  const out = [];
  for (const { v, ref } of each(args, X)) {
    if (isErr(v)) return v;
    if (ref && v == null) continue;
    const n = ref && typeof v === "string" ? 0 : toNum(v, X.locale);
    if (isErr(n)) return n;
    out.push(n);
  }
  return out;
}
const stat = (names, desc, fn, get = sample, args = "value1, [value2, …]") => {
  for (const name of names.split(" ")) def(name, args, desc, (a, X) => { const n = get(a, X); step = X.step; return isErr(n) ? n : result(fn(n)); }, wide);
};

// How many cells two ranges hold, and their values side by side where both are numbers; #N/A when the counts differ.
const cellsIn = (v) => (isRef(v) ? v.rows * v.cols : Array.isArray(v) ? v.length * (v[0]?.length || 0) : 1);
function pairs(a, b, X) {
  for (const v of [a, b]) if (isErr(v) || typeof v === "string") return isErr(v) ? v : E.VALUE;
  if (cellsIn(a) !== cellsIn(b)) return E.NA;
  const xs = toArr(a, X).flat(), ys = toArr(b, X).flat(), x = [], y = [];
  for (let i = 0; i < Math.max(xs.length, ys.length); i++) {
    const u = xs[i], v = ys[i];
    if (isErr(u) || isErr(v)) return isErr(u) ? u : v;
    if (typeof u === "number" && typeof v === "number") { x.push(u); y.push(v); }
  }
  return [x, y];
}

// ---------- means and spreads

// The mean and the squared deviations, measured from the first value: equal values have a spread of exactly 0, and large
// values close together keep their digits.
function spreadOf(n) {
  const from = n[0] ?? 0;
  let s = 0;
  for (const x of n) s += x - from;
  const off = s / n.length;
  let ss = 0, rest = 0;
  for (const x of n) { const d = x - from - off; ss += d * d; rest += d; }
  return { n: n.length, mean: from + off, dev: (x) => x - from - off, ss: Math.max(0, ss - rest * rest / n.length) };
}
const mean = (n) => spreadOf(n).mean;
const variance = (n, less) => (n.length > less ? spreadOf(n).ss / (n.length - less) : E.DIV0);
const root = (v) => (isErr(v) ? v : Math.sqrt(v));
function both(x, y) {
  const a = spreadOf(x), b = spreadOf(y);
  let xy = 0;
  for (let i = 0; i < x.length; i++) xy += a.dev(x[i]) * b.dev(y[i]);
  return { n: x.length, mx: a.mean, my: b.mean, xx: a.ss, yy: b.ss, xy };
}

// ---------- the gamma function

const HALF_LN_2PI = 0.918938533204672741780329736406;
// What Stirling's formula leaves over: ln gamma(x) = (x - 1/2) ln x - x + ln(2 pi)/2 + rest(x).
function rest(x) {
  let s = 0;
  for (; x < 15; x++) s += (x + 0.5) * Math.log1p(1 / x) - 1;
  const z = 1 / (x * x);
  return s + (1 / 12 - z * (1 / 360 - z * (1 / 1260 - z * (1 / 1680 - z * (1 / 1188 - z * (691 / 360360 - z / 156)))))) / x;
}
function factorial(n) { let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; }
const lnGamma = (x) => (x <= 23 && Number.isInteger(x) ? Math.log(factorial(x - 1)) : (x - 0.5) * Math.log(x) - x + HALF_LN_2PI + rest(x));
function gamma(x) {
  if (Number.isInteger(x)) return x < 1 ? NaN : x > 171 ? Infinity : factorial(x - 1);
  if (x < 0.5) {
    const near = Math.round(x), s = Math.sin(Math.PI * (x - near)) * (near % 2 ? -1 : 1);
    return Math.PI / (s * gamma(1 - x));
  }
  if (x > 172) return Infinity;
  const w = Math.pow(x, x / 2 - 0.25);
  return w * Math.exp(-x) * w * Math.sqrt(2 * Math.PI) * Math.exp(rest(x));
}

// ---------- densities, by Loader's method: exact also where the plain formula has huge numbers cancel out

// x ln(x / m) + m - x
function deviance(x, m) {
  if (Math.abs(x - m) >= 0.1 * (x + m)) return x * Math.log(x / m) + m - x;
  const v = (x - m) / (x + m);
  let s = (x - m) * v, e = 2 * x * v;
  for (let j = 1; j < 1000; j++) { e *= v * v; const t = s + e / (2 * j + 1); if (t === s) break; s = t; }
  return s;
}
// m^x e^-m / gamma(x + 1), for any x >= 0
const poisson = (x, m) => (m === 0 ? (x === 0 ? 1 : 0) : x === 0 ? Math.exp(-m) : Math.exp(-rest(x) - deviance(x, m)) / Math.sqrt(2 * Math.PI * x));
// n! / (x! (n - x)!) p^x q^(n - x), for any 0 <= x <= n, q = 1 - p; y = n - x where it is known better
function binomial(x, n, p, q, y = n - x) {
  if (p === 0) return x === 0 ? 1 : 0;
  if (q === 0) return x === n ? 1 : 0;
  if (x === 0) return Math.exp(p < q ? n * Math.log1p(-p) : n * Math.log(q));
  if (x === n) return Math.exp(q < p ? n * Math.log1p(-q) : n * Math.log(p));
  if (x < 0 || x > n) return 0;
  return Math.exp(rest(n) - rest(x) - rest(y) - deviance(x, n * p) - deviance(y, n * q)) * Math.sqrt(n / (2 * Math.PI * x * y));
}

// ---------- the incomplete gamma and beta functions

const LOOPS = 1e6, TINY = 1e-300, EPS = 1.1e-16;
// A continued fraction by Lentz's method: term(i) -> [a, b], the first b given. NaN when it does not settle.
function fraction(b, term) {
  let c = b || TINY, d = 0, f = c, i = 1;
  for (; i <= LOOPS; i++) {
    const [an, bn] = term(i);
    d = bn + an * d || TINY; c = bn + an / c || TINY; d = 1 / d;
    const t = c * d;
    f *= t;
    if (Math.abs(t - 1) < 4 * EPS) break;
  }
  step(Math.min(i, LOOPS));
  return i > LOOPS ? NaN : f;
}
function gammaParts(a, x) {
  if (x <= 0) return [0, 1];
  if (x === Infinity) return [1, 0];
  const top = poisson(a, x);
  if (x >= a + 1) { const q = top === 0 ? 0 : top * a / fraction(x + 1 - a, (i) => [-i * (i - a), x + 1 - a + 2 * i]); return [1 - q, q]; }
  let s = 1, t = 1, i = 1;
  for (; i <= LOOPS; i++) { t *= x / (a + i); s += t; if (t < s * EPS) break; }
  step(Math.min(i, LOOPS));
  const p = i > LOOPS ? NaN : top * s;
  return [p, 1 - p];
}
// x^a y^b / B(a, b), y = 1 - x
const betaTop = (a, b, x, y) => binomial(a, a + b, x, y, b) * a * (b / (a + b));
function betaParts(a, b, x, y) {
  if (x <= 0) return [0, 1];
  if (y <= 0) return [1, 0];
  const top = betaTop(a, b, x, y);
  // the usual fraction, two steps at a time, so that x stands next to 1 only as y
  const side = (a, b, x, y) => {
    if (top === 0) return 0;
    const over = 1 + (x < y ? a - (a + b) * x : (a + b) * y - b);
    return top / a / fraction(over / (a + 1), (m) => [
      (a + m - 1) * (a + b + m - 1) / (a + 2 * m - 2) / (a + 2 * m - 1) * x * (m * (b - m) / (a + 2 * m - 1) / (a + 2 * m) * x),
      (m + m * (b - m) * x / (a + 2 * m - 1) + (a + m) / (a + 2 * m + 1) * (over + m * (1 + y))) / (a + 2 * m),
    ]);
  };
  if (x < (a + 1) / (a + b + 2)) { const p = side(a, b, x, y); return [p, 1 - p]; }
  const q = side(b, a, y, x);
  return [1 - q, q];
}

// ---------- inverses

// Where f is 0 between lo and hi, f rising: Newton's steps from x, and halving when one leads out of what is known.
// f(x) -> [its value, its slope]. near: how small a last step may be, besides 1e-11 of x. NaN when a value can't be worked out.
function solve(f, x, lo, hi, near = 0) {
  for (let i = 0; i < 200; i++) {
    const [v, slope] = f(x);
    if (Number.isNaN(v)) return NaN;
    if (v === 0) return x;
    const move = v / slope;
    if (Math.abs(move) <= Math.max(near, 1e-11 * Math.abs(x))) return x - move;
    if (v < 0) lo = x; else hi = x;
    let to = x - move;
    if (!(to > lo && to < hi)) to = hi === Infinity ? 2 * Math.abs(lo) + 1 : (lo + hi) / 2;
    if (to === lo || to === hi) return to;
    x = to;
  }
  return x;
}
// Works on the logarithm of the smaller tail, which runs nearly straight: few steps, and tiny chances keep their digits.
const short = (parts, p, q, slope) => (p <= q ? [Math.log(parts[0] / p), slope / parts[0]] : [Math.log(q / parts[1]), slope / parts[1]]);
// The x with [p, q] at its sides.
function gammaInv(a, p, q) {
  if (p <= 0) return 0;
  if (q <= 0) return Infinity;
  const mid = a > 1 ? a - 1 / 3 : a * Math.exp(-0.577 / a) + a * a / 2;
  if (p > q) return solve((x) => short(gammaParts(a, x), p, q, poisson(a, x) * a / x), mid, 0, Infinity);
  const at = (t) => { const x = Math.exp(t); return short(gammaParts(a, x), p, q, poisson(a, x) * a); };
  return at(-700)[0] >= 0 ? 0 : Math.exp(solve(at, Math.max(-690, Math.log(mid)), -700, 710, 1e-12));
}
// The same for the beta function: ln(x / (1 - x)), which says both ends to the last digit.
function betaInv(a, b, p, q) {
  if (p <= 0) return -Infinity;
  if (q <= 0) return Infinity;
  const at = (t) => { const x = 1 / (1 + Math.exp(-t)), y = 1 / (1 + Math.exp(t)); return short(betaParts(a, b, x, y), p, q, betaTop(a, b, x, y)); };
  if (p <= q ? at(-700)[0] >= 0 : at(700)[0] <= 0) return p <= q ? -Infinity : Infinity;
  return solve(at, Math.log(a / b), -700, 700, 1e-12);
}

// ---------- normal, t, F

const phi = (z) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
function normal(z) {
  const [p, q] = gammaParts(0.5, z * z / 2);
  return z < 0 ? [q / 2, 0.5 + p / 2] : [0.5 + p / 2, q / 2];
}
// z with [p, q] at its sides: a close rational guess (Acklam's), then Halley's steps.
function normalInv(p, q = 1 - p) {
  if (p > q) return -normalInv(q, p);
  if (p <= 0) return -Infinity;
  if (p === q) return 0;
  const poly = (c, r) => c.reduce((s, x) => s * r + x, 0);
  let z;
  if (p < 0.02425) {
    const r = Math.sqrt(-2 * Math.log(p));
    z = poly([-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], r)
      / poly([7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416, 1], r);
  } else {
    const d = (p - q) / 2, r = d * d;
    z = d * poly([-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239], r)
      / poly([-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1, 1], r);
  }
  // near the middle the part between z and 0 is compared, which is small there
  const miss = () => (p > 0.25 ? (1 - 2 * p - gammaParts(0.5, z * z / 2)[0]) / 2 : normal(z)[0] - p);
  for (let i = 0; i < 2; i++) { const u = miss() / phi(z); z -= u / (1 + z * u / 2) || 0; }
  return z;
}
// The two outer tails of t together, and what is between them.
const tParts = (t, df) => { const s = t * t; return s === Infinity ? [0, 1] : betaParts(df / 2, 0.5, df / (df + s), s / (df + s)); };
const tLeft = (t, df) => { const [out, inner] = tParts(t, df); return t < 0 ? out / 2 : 0.5 + inner / 2; };
const tDensity = (t, df) => {
  const r = t * t / df;
  return Math.exp(rest((df + 1) / 2) - rest(df / 2) - deviance(df / 2, (df + 1) / 2) - Math.log1p(r) * df / 2) / Math.sqrt(2 * Math.PI) / Math.sqrt(1 + r);
};
// the t with out in its two tails together and inner between them
const tInv = (out, inner, df) => Math.sqrt(df) * Math.exp(-betaInv(df / 2, 0.5, out, inner) / 2);
// [left, right] of F
const fParts = (x, m, n) => { const d = m * x; return x === Infinity ? [1, 0] : betaParts(m / 2, n / 2, d / (n + d), n / (n + d)); };
const fInv = (p, q, m, n) => Math.exp(betaInv(m / 2, n / 2, p, q)) * n / m;
// How a density that has the shape x^(a - 1) starts at 0, where at is its value for a = 1.
const start = (a, at) => (a < 1 ? Infinity : a > 1 ? 0 : at);
const gammaDensity = (x, a) => (x === 0 ? start(a, 1) : poisson(a, x) * a / x);

// ---------- samples

stat("AVEDEV", "The mean distance of the numbers to their mean.", (n) => { if (!n.length) return E.NUM; const { dev } = spreadOf(n); return n.reduce((s, x) => s + Math.abs(dev(x)), 0) / n.length; });
stat("AVERAGEA", "The mean, with text as 0 and TRUE as 1.", (n) => (n.length ? mean(n) : E.DIV0), samplesA);
stat("MAXA", "The largest value, with text as 0 and TRUE as 1.", (n) => (n.length ? most(n) : 0), samplesA);
stat("MINA", "The smallest value, with text as 0 and TRUE as 1.", (n) => (n.length ? least(n) : 0), samplesA);
stat("DEVSQ", "The squared distances to the mean, added up.", (n) => (n.length ? spreadOf(n).ss : E.NUM));
stat("STDEV STDEV.S", "The standard deviation of a sample.", (n) => root(variance(n, 1)));
stat("STDEVP STDEV.P", "The standard deviation of a whole population.", (n) => root(variance(n, 0)));
stat("STDEVA", "The standard deviation of a sample, with text as 0 and TRUE as 1.", (n) => root(variance(n, 1)), samplesA);
stat("STDEVPA", "The standard deviation of a whole population, with text as 0 and TRUE as 1.", (n) => root(variance(n, 0)), samplesA);
stat("VAR VAR.S", "The variance of a sample.", (n) => variance(n, 1));
stat("VARP VAR.P", "The variance of a whole population.", (n) => variance(n, 0));
stat("VARA", "The variance of a sample, with text as 0 and TRUE as 1.", (n) => variance(n, 1), samplesA);
stat("VARPA", "The variance of a whole population, with text as 0 and TRUE as 1.", (n) => variance(n, 0), samplesA);
stat("GEOMEAN", "The geometric mean: the n-th root of the n numbers multiplied.", (n) => {
  if (!n.length || n.some((x) => x <= 0)) return E.NUM;
  const p = n.reduce((s, x) => s * x, 1);
  return p > 1e-290 && p < Infinity ? Math.pow(p, 1 / n.length) : Math.exp(mean(n.map(Math.log)));
});
stat("HARMEAN", "The harmonic mean: one divided by the mean of 1/x.", (n) => (!n.length ? E.NA : n.some((x) => x <= 0) ? E.NUM : n.length / n.reduce((s, x) => s + 1 / x, 0)));
// the mean of the deviations to a power, in standard deviations
const moment = (n, s, k) => { const { dev } = spreadOf(n); return n.reduce((t, x) => t + (dev(x) / s) ** k, 0); };
const skew = (less) => (n) => {
  const s = n.length < 3 ? 0 : Math.sqrt(variance(n, less)), k = n.length;
  return s === 0 ? E.DIV0 : moment(n, s, 3) * (less ? k / ((k - 1) * (k - 2)) : 1 / k);
};
stat("SKEW", "How lopsided a sample is around its mean.", skew(1));
stat("SKEW.P", "How lopsided a whole population is around its mean.", skew(0));
stat("KURT", "How heavy the tails of a sample are, 0 for a normal one.", (n) => {
  const k = n.length, s = k < 4 ? 0 : Math.sqrt(variance(n, 1));
  return s === 0 ? E.DIV0 : moment(n, s, 4) * (k * (k + 1) / ((k - 1) * (k - 2) * (k - 3))) - 3 * (k - 1) ** 2 / ((k - 2) * (k - 3));
});
// the numbers that come most often, in the order they first come; none when none comes twice
function modes(n) {
  const count = new Map();
  for (const x of n) count.set(x, (count.get(x) || 0) + 1);
  let top = 2;
  for (const k of count.values()) if (k > top) top = k;
  return [...count].filter(([, k]) => k === top).map(([x]) => x);
}
stat("MODE MODE.SNGL", "The number that comes most often.", (n) => modes(n)[0] ?? E.NA);
stat("MODE.MULT", "Every number that comes most often, in a column.", (n) => { const m = modes(n); return m.length ? m.map((x) => [x]) : E.NA; });

const overMatches = (name, args, desc, fn) => def(name, args, desc, spread((i) => i > 0 && i % 2 === 0, (a, X) => {
  const s = toArr(a[0], X), tests = ifsCollect(a, X, 1), n = [];
  if (isErr(tests)) return tests;
  for (let i = 0; i < s.length; i++) for (let j = 0; j < s[i].length; j++) if (matchAll(tests, i, j)) { const v = s[i][j]; if (isErr(v)) return v; if (typeof v === "number") n.push(v); }
  return fn(n);
}), wide);
overMatches("AVERAGEIFS", "average_range, range1, criterion1, [range2, criterion2, …]", "The mean of the cells that meet every condition.", (n) => (n.length ? result(n.reduce((s, x) => s + x, 0) / n.length) : E.DIV0));
overMatches("MAXIFS", "max_range, range1, criterion1, [range2, criterion2, …]", "The largest of the cells that meet every condition.", (n) => (n.length ? most(n) : 0));
overMatches("MINIFS", "min_range, range1, criterion1, [range2, criterion2, …]", "The smallest of the cells that meet every condition.", (n) => (n.length ? least(n) : 0));

// ---------- places in a sorted sample

// A number a hair off a whole one is that one: 0.29 * 100 is 28.999999999999996.
const snap = (x) => (Math.abs(x - Math.round(x)) <= 1e-13 * Math.max(1, Math.abs(x)) ? Math.round(x) : x);
const between = (s, at) => { const i = Math.floor(at), f = at - i; return f ? s[i] + (s[i + 1] - s[i]) * f : s[i]; };
// what stands at part k of the sample; exc: the parts 0 and 1 lie outside it
const inc = (s, k) => (!s.length || !(k >= 0 && k <= 1) ? E.NUM : between(s, snap(k * (s.length - 1))));
const exc = (s, k) => { const at = snap(k * (s.length + 1)); return k > 0 && k < 1 && at >= 1 && at <= s.length ? between(s, at - 1) : E.NUM; };
const arr0 = (a, X) => sorted([a[0]], X);
ranged("PERCENTILE PERCENTILE.INC", "array, k", "The value below which a part k of the numbers lies, k from 0 to 1.", [1], "n", arr0, inc);
ranged("PERCENTILE.EXC", "array, k", "The value below which a part k of the numbers lies, k between 0 and 1.", [1], "n", arr0, exc);
ranged("QUARTILE QUARTILE.INC", "array, quart", "The quartile of the numbers: 0 the smallest, 2 the middle, 4 the largest.", [1], "i", arr0, (s, q) => inc(s, q / 4));
ranged("QUARTILE.EXC", "array, quart", "The quartile of the numbers, 1 to 3, with the ends left out.", [1], "i", arr0, (s, q) => exc(s, q / 4));

// How many of a sorted list are below x, or up to x.
function below(s, x, with_ = false) {
  let lo = 0, hi = s.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (s[m] < x || (with_ && s[m] === x)) lo = m + 1; else hi = m; }
  return lo;
}
// the part of the numbers below x, cut off (not rounded) at so many digits
const percentRank = (out) => (s, x, digits = 3) => {
  if (!s.length || digits < 1) return E.NUM;
  if (!(x >= s[0] && x <= s.at(-1))) return E.NA;
  let at = below(s, x);
  if (s[at] !== x) at += (x - s[at - 1]) / (s[at] - s[at - 1]) - 1;
  const r = out ? (at + 1) / (s.length + 1) : s.length === 1 ? 1 : at / (s.length - 1);
  const p = 10 ** Math.min(digits, 15);
  return Math.floor(snap(r * p)) / p;
};
ranged("PERCENTRANK PERCENTRANK.INC", "array, x, [significance]", "Where x stands among the numbers, from 0 to 1.", [1, 2], "n?i", arr0, percentRank(false));
ranged("PERCENTRANK.EXC", "array, x, [significance]", "Where x stands among the numbers, between 0 and 1.", [1, 2], "n?i", arr0, percentRank(true));
const rank = (ties) => (s, x, up = false) => {
  const lo = below(s, x), hi = below(s, x, true);
  return lo === hi ? E.NA : (up ? lo : s.length - hi) + 1 + (ties ? (hi - lo - 1) / 2 : 0);
};
ranged("RANK RANK.EQ", "number, ref, [order]", "The place of a number in a list, the largest first; order 1 for the smallest first.", [0, 2], "n?n", (a, X) => sorted([a[1]], X), rank(false));
ranged("RANK.AVG", "number, ref, [order]", "The place of a number in a list; equal numbers share their mean place.", [0, 2], "n?n", (a, X) => sorted([a[1]], X), rank(true));
ranged("TRIMMEAN", "array, percent", "The mean without a part of the numbers, half of it taken at each end.", [1], "n", arr0, (s, part) => {
  if (!s.length || part < 0 || part >= 1) return E.NUM;
  const cut = Math.floor(snap(s.length * part) / 2);
  return mean(s.subarray(cut, s.length - cut));
});
def("FREQUENCY", "data_array, bins_array", "How many numbers fall in each bin, in a column; the last count is of what is above.", (a, X) => {
  const data = sample([a[0]], X), bins = sample([a[1]], X);
  if (firstErr(data, bins)) return firstErr(data, bins);
  // the bins by size; of equal ones the first gets the count
  const order = bins.map((_, i) => i).sort((i, j) => bins[i] - bins[j] || i - j), ends = order.map((i) => bins[i]);
  const out = Array.from({ length: bins.length + 1 }, () => [0]);
  for (const x of data) out[order[below(ends, x)] ?? bins.length][0]++;
  return out;
}, wide);
ranged("PROB", "x_range, prob_range, [lower_limit], [upper_limit]", "The chance that x is at a limit, or between two.", [2, 3], "?nn", (a, X) => {
  const p = pairs(a[0], a[1], X);
  return isErr(p) ? p : p[1].some((x) => x <= 0 || x > 1) || Math.abs(p[1].reduce((s, x) => s + x, 0) - 1) > 1e-9 ? E.NUM : p;
}, ([x, p], lo = 0, hi = lo) => p.reduce((s, v, i) => (x[i] >= lo && x[i] <= hi ? s + v : s), 0));

// ---------- two samples

const two = (names, args, desc, fn) => {
  for (const name of names.split(" ")) def(name, args, desc, (a, X) => { const p = pairs(a[0], a[1], X); step = X.step; return isErr(p) ? p : result(fn(...p)); }, wide);
};
const correl = (x, y) => { const s = both(x, y), sq = s.xx * s.yy, d = sq > 1e-290 && sq < Infinity ? Math.sqrt(sq) : Math.sqrt(s.xx) * Math.sqrt(s.yy); return d ? Math.max(-1, Math.min(1, s.xy / d)) : E.DIV0; };
two("CORREL PEARSON", "array1, array2", "How closely two sets of numbers go together, from -1 to 1.", correl);
two("RSQ", "known_ys, known_xs", "How much of y a straight line through the points explains, from 0 to 1.", (y, x) => { const r = correl(x, y); return isErr(r) ? r : r * r; });
two("COVAR COVARIANCE.P", "array1, array2", "How two whole populations vary together.", (x, y) => (x.length ? both(x, y).xy / x.length : E.DIV0));
two("COVARIANCE.S", "array1, array2", "How two samples vary together.", (x, y) => (x.length > 1 ? both(x, y).xy / (x.length - 1) : E.DIV0));
const line = (fn) => (y, x) => { const s = both(x, y); return s.xx ? fn(s, s.xy / s.xx) : E.DIV0; };
two("SLOPE", "known_ys, known_xs", "How steep the straight line through the points is.", line((s, m) => m));
two("INTERCEPT", "known_ys, known_xs", "Where the straight line through the points crosses x = 0.", line((s, m) => s.my - m * s.mx));
two("STEYX", "known_ys, known_xs", "How far the points lie from the straight line through them.", (y, x) => (x.length < 3 ? E.DIV0 : line((s, m) => Math.sqrt(Math.max(0, s.yy - m * s.xy) / (s.n - 2)))(y, x)));
ranged("FORECAST FORECAST.LINEAR", "x, known_ys, known_xs", "The y at x on the straight line through the points.", [0], "n", (a, X) => {
  const p = pairs(a[1], a[2], X);
  return isErr(p) ? p : !p[0].length ? E.NA : both(p[1], p[0]);
}, (s, x) => (s.xx ? s.my + s.xy / s.xx * (x - s.mx) : E.DIV0));

// ---------- tests

const FTEST = (a, X) => {
  const x = sample([a[0]], X), y = sample([a[1]], X);
  if (firstErr(x, y)) return firstErr(x, y);
  step = X.step;
  const u = variance(x, 1), v = variance(y, 1);
  return firstErr(u, v) || (u && v ? Math.min(1, 2 * Math.min(...fParts(u / v, x.length - 1, y.length - 1))) : E.DIV0);
};
for (const name of ["FTEST", "F.TEST"]) def(name, "array1, array2", "The chance that two samples with equal spreads differ this much in spread.", FTEST, wide);
const CHITEST = (a, X) => {
  const p = size(a[0]) === size(a[1]) ? pairs(a[0], a[1], X) : E.NA;
  if (isErr(p)) return p;
  const [r, c] = size(a[0]).split("x").map(Number);
  if (r * c < 2) return E.NA;
  if (p[1].includes(0) || !p[1].length) return E.DIV0;
  if (p[1].some((x) => x < 0)) return E.NUM;
  const chi = p[0].reduce((s, x, i) => s + (x - p[1][i]) ** 2 / p[1][i], 0);
  step = X.step;
  return result(gammaParts((r > 1 && c > 1 ? (r - 1) * (c - 1) : r * c - 1) / 2, chi / 2)[1]);
};
for (const name of ["CHITEST", "CHISQ.TEST"]) def(name, "actual_range, expected_range", "The chance that counts differ this much from the expected ones.", CHITEST, wide);
ranged("TTEST T.TEST", "array1, array2, tails, type", "The chance that two samples with equal means differ this much; type 1 paired, 2 equal spreads, 3 unequal.", [2, 3], "ii", (a, X) => {
  const x = sample([a[0]], X), y = sample([a[1]], X), p = pairs(a[0], a[1], X);
  return firstErr(x, y) || { x, y, p };
}, ({ x, y, p }, tails, type) => {
  if (tails !== 1 && tails !== 2 || type < 1 || type > 3) return E.NUM;
  let t, df;
  if (type === 1) {
    if (isErr(p)) return p;
    const d = spreadOf(p[0].map((v, i) => v - p[1][i]));
    df = d.n - 1;
    t = df < 1 || !d.ss ? NaN : d.mean / Math.sqrt(d.ss / df / d.n);
  } else {
    const a = spreadOf(x), b = spreadOf(y), u = a.ss / (a.n - 1) / a.n, v = b.ss / (b.n - 1) / b.n;
    df = type === 2 ? a.n + b.n - 2 : (u + v) ** 2 / (u * u / (a.n - 1) + v * v / (b.n - 1));
    t = (a.mean - b.mean) / Math.sqrt(type === 2 ? (a.ss + b.ss) / df * (1 / a.n + 1 / b.n) : u + v);
    if (a.n < 2 || b.n < 2 || !(a.ss + b.ss)) t = NaN;
  }
  return Number.isNaN(t) ? E.DIV0 : tParts(t, df)[0] * tails / 2;
});
ranged("ZTEST Z.TEST", "array, x, [sigma]", "The chance of a sample mean above this one when the true mean is x.", [1, 2], "n?n", (a, X) => { const n = sample([a[0]], X); return isErr(n) ? n : n.length ? spreadOf(n) : E.NA; }, (s, x, sigma) => {
  if (sigma !== undefined && sigma <= 0) return E.NUM;
  const sd = sigma ?? (s.n > 1 ? Math.sqrt(s.ss / (s.n - 1)) : 0);
  return sd ? normal((s.mean - x) / (sd / Math.sqrt(s.n)))[1] : E.DIV0;
});

// ---------- normal and its kin

num("NORMDIST NORM.DIST", "x, mean, standard_dev, cumulative", "The normal distribution: the chance up to x, or the density at x.", "nnnb", (x, m, s, sum) => (s <= 0 ? E.NUM : sum ? normal((x - m) / s)[0] : phi((x - m) / s) / s));
num("NORMINV NORM.INV", "probability, mean, standard_dev", "The x a normal distribution stays below with this chance.", "nnn", (p, m, s) => (p <= 0 || p >= 1 || s <= 0 ? E.NUM : m + s * normalInv(p)));
num("NORMSDIST", "z", "The chance that a standard normal value is at most z.", "n", (z) => normal(z)[0]);
num("NORM.S.DIST", "z, cumulative", "The standard normal distribution: the chance up to z, or the density at z.", "nb", (z, sum) => (sum ? normal(z)[0] : phi(z)));
num("NORMSINV NORM.S.INV", "probability", "The z a standard normal value stays below with this chance.", "n", (p) => (p <= 0 || p >= 1 ? E.NUM : normalInv(p)));
num("PHI", "x", "The density of the standard normal distribution at x.", "n", phi);
num("GAUSS", "z", "The chance that a standard normal value is between 0 and z.", "n", (z) => Math.sign(z) * gammaParts(0.5, z * z / 2)[0] / 2);
num("LOGNORMDIST", "x, mean, standard_dev", "The chance that a value with a normal logarithm is at most x.", "nnn", (x, m, s) => (x <= 0 || s <= 0 ? E.NUM : normal((Math.log(x) - m) / s)[0]));
num("LOGNORM.DIST", "x, mean, standard_dev, cumulative", "The lognormal distribution: the chance up to x, or the density at x.", "nnnb", (x, m, s, sum) => (x <= 0 || s <= 0 ? E.NUM : sum ? normal((Math.log(x) - m) / s)[0] : phi((Math.log(x) - m) / s) / s / x));
num("LOGINV LOGNORM.INV", "probability, mean, standard_dev", "The x a lognormal distribution stays below with this chance.", "nnn", (p, m, s) => (p <= 0 || p >= 1 || s <= 0 ? E.NUM : Math.exp(m + s * normalInv(p))));
num("CONFIDENCE CONFIDENCE.NORM", "alpha, standard_dev, size", "How far the true mean may lie from a sample's, the spread being known.", "nni", (a, s, n) => (a <= 0 || a >= 1 || s <= 0 || n < 1 ? E.NUM : -normalInv(a / 2) * s / Math.sqrt(n)));
num("CONFIDENCE.T", "alpha, standard_dev, size", "How far the true mean may lie from a sample's, by Student's t.", "nni", (a, s, n) => (a <= 0 || a >= 1 || s <= 0 || n < 1 ? E.NUM : n === 1 ? E.DIV0 : tInv(a, 1 - a, n - 1) * s / Math.sqrt(n)));
num("STANDARDIZE", "x, mean, standard_dev", "How many standard deviations x is from the mean.", "nnn", (x, m, s) => (s <= 0 ? E.NUM : (x - m) / s));
num("FISHER", "x", "The Fisher transformation of x, a number between -1 and 1.", "n", (x) => (x <= -1 || x >= 1 ? E.NUM : Math.atanh(x)));
num("FISHERINV", "y", "The inverse of the Fisher transformation.", "n", Math.tanh);

// ---------- t, F, chi-squared

const MAX_DF = 1e10, badDf = (...d) => d.some((x) => x < 1 || x > MAX_DF);
num("T.DIST", "x, deg_freedom, cumulative", "Student's t: the chance up to x, or the density at x.", "nib", (x, df, sum) => (badDf(df) ? E.NUM : sum ? tLeft(x, df) : tDensity(x, df)));
num("T.DIST.2T", "x, deg_freedom", "The chance that Student's t is further from 0 than x.", "ni", (x, df) => (x < 0 || badDf(df) ? E.NUM : tParts(x, df)[0]));
num("T.DIST.RT", "x, deg_freedom", "The chance that Student's t is above x.", "ni", (x, df) => (badDf(df) ? E.NUM : tLeft(-x, df)));
num("TDIST", "x, deg_freedom, tails", "The chance that Student's t is above x, at one side or at both.", "nii", (x, df, tails) => (x < 0 || badDf(df) || (tails !== 1 && tails !== 2) ? E.NUM : tParts(x, df)[0] * tails / 2));
num("T.INV", "probability, deg_freedom", "The value Student's t stays below with this chance.", "ni", (p, df) => (p <= 0 || p >= 1 || badDf(df) ? E.NUM : p === 0.5 ? 0 : p < 0.5 ? -tInv(2 * p, 1 - 2 * p, df) : tInv(2 * (1 - p), 2 * p - 1, df)));
num("TINV T.INV.2T", "probability, deg_freedom", "The distance from 0 that Student's t goes past with this chance.", "ni", (p, df) => (p <= 0 || p > 1 || badDf(df) ? E.NUM : tInv(p, 1 - p, df)));
num("F.DIST", "x, deg_freedom1, deg_freedom2, cumulative", "The F distribution: the chance up to x, or the density at x.", "niib", (x, m, n, sum) => {
  if (x < 0 || badDf(m, n)) return E.NUM;
  if (sum) return fParts(x, m, n)[0];
  return x === 0 ? start(m / 2, 1) : betaTop(m / 2, n / 2, m * x / (n + m * x), n / (n + m * x)) / x;
});
num("FDIST F.DIST.RT", "x, deg_freedom1, deg_freedom2", "The chance that F is above x.", "nii", (x, m, n) => (x < 0 || badDf(m, n) ? E.NUM : fParts(x, m, n)[1]));
num("F.INV", "probability, deg_freedom1, deg_freedom2", "The value F stays below with this chance.", "nii", (p, m, n) => (p < 0 || p > 1 || badDf(m, n) ? E.NUM : fInv(p, 1 - p, m, n)));
num("FINV F.INV.RT", "probability, deg_freedom1, deg_freedom2", "The value F goes above with this chance.", "nii", (p, m, n) => (p < 0 || p > 1 || badDf(m, n) ? E.NUM : fInv(1 - p, p, m, n)));
num("CHISQ.DIST", "x, deg_freedom, cumulative", "The chi-squared distribution: the chance up to x, or the density at x.", "nib", (x, df, sum) => (x < 0 || badDf(df) ? E.NUM : sum ? gammaParts(df / 2, x / 2)[0] : gammaDensity(x / 2, df / 2) / 2));
num("CHIDIST CHISQ.DIST.RT", "x, deg_freedom", "The chance that chi-squared is above x.", "ni", (x, df) => (x < 0 || badDf(df) ? E.NUM : gammaParts(df / 2, x / 2)[1]));
num("CHISQ.INV", "probability, deg_freedom", "The value chi-squared stays below with this chance.", "ni", (p, df) => (p < 0 || p > 1 || badDf(df) ? E.NUM : 2 * gammaInv(df / 2, p, 1 - p)));
num("CHIINV CHISQ.INV.RT", "probability, deg_freedom", "The value chi-squared goes above with this chance.", "ni", (p, df) => (p < 0 || p > 1 || badDf(df) ? E.NUM : 2 * gammaInv(df / 2, 1 - p, p)));

// ---------- gamma, beta, exponential, Weibull

num("GAMMA", "number", "The gamma function: the factorial of number - 1, for any number.", "n", gamma);
num("GAMMALN GAMMALN.PRECISE", "x", "The natural logarithm of the gamma function.", "n", (x) => (x <= 0 ? E.NUM : lnGamma(x)));
num("GAMMADIST GAMMA.DIST", "x, alpha, beta, cumulative", "The gamma distribution: the chance up to x, or the density at x.", "nnnb", (x, a, b, sum) => (x < 0 || a <= 0 || b <= 0 ? E.NUM : sum ? gammaParts(a, x / b)[0] : gammaDensity(x / b, a) / b));
num("GAMMAINV GAMMA.INV", "probability, alpha, beta", "The x a gamma distribution stays below with this chance.", "nnn", (p, a, b) => (p < 0 || p > 1 || a <= 0 || b <= 0 ? E.NUM : b * gammaInv(a, p, 1 - p)));
const outside = (x, a, b, lo, hi) => a <= 0 || b <= 0 || x < lo || x > hi || lo === hi;
num("BETADIST", "x, alpha, beta, [A], [B]", "The chance that a beta distribution, from A to B, is at most x.", "nnn?nn", (x, a, b, lo = 0, hi = 1) => (outside(x, a, b, lo, hi) ? E.NUM : betaParts(a, b, (x - lo) / (hi - lo), (hi - x) / (hi - lo))[0]));
num("BETA.DIST", "x, alpha, beta, cumulative, [A], [B]", "The beta distribution from A to B: the chance up to x, or the density at x.", "nnnb?nn", (x, a, b, sum, lo = 0, hi = 1) => {
  if (outside(x, a, b, lo, hi)) return E.NUM;
  const w = hi - lo, u = (x - lo) / w, v = (hi - x) / w;
  return sum ? betaParts(a, b, u, v)[0] : (u === 0 ? start(a, b) : v === 0 ? start(b, a) : betaTop(a, b, u, v) / u / v) / w;
});
num("BETAINV BETA.INV", "probability, alpha, beta, [A], [B]", "The x a beta distribution, from A to B, stays below with this chance.", "nnn?nn", (p, a, b, lo = 0, hi = 1) => (p <= 0 || p > 1 || a <= 0 || b <= 0 || lo >= hi ? E.NUM : lo + (hi - lo) / (1 + Math.exp(-betaInv(a, b, p, 1 - p)))));
num("EXPONDIST EXPON.DIST", "x, lambda, cumulative", "The exponential distribution: the chance up to x, or the density at x.", "nnb", (x, l, sum) => (x < 0 || l <= 0 ? E.NUM : sum ? -Math.expm1(-l * x) : l * Math.exp(-l * x)));
num("WEIBULL WEIBULL.DIST", "x, alpha, beta, cumulative", "The Weibull distribution: the chance up to x, or the density at x.", "nnnb", (x, a, b, sum) => {
  if (x < 0 || a <= 0 || b <= 0) return E.NUM;
  const u = x / b, r = u ** a;
  return sum ? -Math.expm1(-r) : u === 0 ? start(a, 1 / b) : r === Infinity ? 0 : a / x * r * Math.exp(-r);
});

// ---------- counts: binomial, Poisson, hypergeometric

// The chance of at most k successes in n tries, and of more.
const upTo = (k, n, p) => (k < 0 ? [0, 1] : k >= n ? [1, 0] : betaParts(n - k, k + 1, 1 - p, p));
const badTries = (k, n, p) => n < 0 || k < 0 || k > n || p < 0 || p > 1;
num("BINOMDIST BINOM.DIST", "number_s, trials, probability_s, cumulative", "The chance of so many successes in a number of tries, or of at most so many.", "iinb", (k, n, p, sum) => (badTries(k, n, p) ? E.NUM : sum ? upTo(k, n, p)[0] : binomial(k, n, p, 1 - p)));
num("BINOM.DIST.RANGE", "trials, probability_s, number_s, [number_s2]", "The chance that the number of successes is between two numbers.", "ini?i", (n, p, k, to = k) => {
  if (badTries(k, n, p) || to < k || to > n) return E.NUM;
  if (to - k < 1000) { let s = 0; step(10 * (to - k)); for (let i = k; i <= to; i++) s += binomial(i, n, p, 1 - p); return Math.min(1, s); }
  const a = upTo(k - 1, n, p), b = upTo(to, n, p);
  return k > n * p ? a[1] - b[1] : b[0] - a[0];
});
num("CRITBINOM BINOM.INV", "trials, probability_s, alpha", "The smallest number of successes whose chance, with fewer, reaches alpha.", "inn", (n, p, alpha) => {
  if (n < 0 || p <= 0 || p >= 1 || alpha <= 0 || alpha >= 1) return E.NUM;
  let lo = 0, hi = n;
  while (lo < hi) {
    const m = lo + Math.floor((hi - lo) / 2), [left, right] = upTo(m, n, p);
    if (Number.isNaN(left)) return E.NUM;
    if (alpha < 0.5 ? left >= alpha * (1 - 1e-13) : right <= (1 - alpha) * (1 + 1e-13)) hi = m; else lo = m + 1;
  }
  return lo;
});
const negbinom = (f, s, p, sum) => (f < 0 || s < 1 || p < 0 || p > 1 ? E.NUM : sum ? betaParts(s, f + 1, p, 1 - p)[0] : s / (f + s) * binomial(s, f + s, p, 1 - p));
num("NEGBINOMDIST", "number_f, number_s, probability_s", "The chance of so many failures before a number of successes.", "iin", (f, s, p) => negbinom(f, s, p, false));
num("NEGBINOM.DIST", "number_f, number_s, probability_s, cumulative", "The chance of so many failures before a number of successes, or of at most so many.", "iinb", negbinom);
num("POISSON POISSON.DIST", "x, mean, cumulative", "The chance of x events when there are mean of them on average, or of at most x.", "inb", (x, m, sum) => (x < 0 || m < 0 ? E.NUM : sum ? gammaParts(x + 1, m)[1] : poisson(x, m)));
// k of the M marked ones among n taken from N
const drawn = (k, n, M, N) => { const p = n / N, q = (N - n) / N; return binomial(k, M, p, q) * binomial(n - k, N - M, p, q) / binomial(n, N, p, q); };
const hypgeom = (k, n, M, N, sum) => {
  const low = Math.max(0, n - N + M), high = Math.min(n, M);
  if (N <= 0 || n <= 0 || n > N || M <= 0 || M > N || k < low || k > high) return E.NUM;
  if (!sum) return drawn(k, n, M, N);
  // the terms away from the middle, each from the one before, until they no longer count
  const up = k > n * M / N;
  let i = up ? k + 1 : k, t = up && k === high ? 0 : drawn(i, n, M, N), s = 0, turns = 0;
  for (; t > s * EPS / 4 && i >= low && i <= high && turns < LOOPS; turns++) {
    s += t;
    t *= up ? (M - i) / (i + 1) * (n - i) / (N - M - n + i + 1) : i / (M - i + 1) * (N - M - n + i) / (n - i + 1);
    i += up ? 1 : -1;
  }
  step(turns);
  return turns === LOOPS ? E.NUM : up ? 1 - s : Math.min(1, s);
};
num("HYPGEOMDIST", "sample_s, number_sample, population_s, number_pop", "The chance of so many successes in a sample taken without putting back.", "iiii", (k, n, M, N) => hypgeom(k, n, M, N, false));
num("HYPGEOM.DIST", "sample_s, number_sample, population_s, number_pop, cumulative", "The chance of so many successes in a sample taken without putting back, or of at most so many.", "iiiib", hypgeom);
num("PERMUT", "number, number_chosen", "In how many orders a number of things can be picked out of more.", "ii", (n, k) => {
  if (n <= 0 || k < 0 || k > n) return E.NUM;
  let p = 1;
  for (let i = 0; i < k && p < Infinity; i++) p *= n - i;
  return p;
});
num("PERMUTATIONA", "number, number_chosen", "In how many orders a number of things can be picked when each can be picked again.", "ii", (n, k) => (n < 0 || k < 0 || (n === 0 && k > 0) ? E.NUM : n ** k));

// ---------- lines and curves through points

const yes = (v, X, or) => (v == null ? or : toBool(scalar(v, X)));
// A block of numbers only, or the error it gives.
function numbers(v, X) {
  const a = toArr(v, X);
  for (const row of a) for (const x of row) if (typeof x !== "number") return isErr(x) ? x : E.VALUE;
  return a;
}
// The points of LINEST and the others: y one list, xs a list per variable. down: y stands in a column, a variable in each
// column of x; else in rows. alike: one variable, in a block R by C like y.
function points(a, X, log) {
  const ys = numbers(a[0], X);
  if (isErr(ys)) return ys;
  const R = ys.length, C = ys[0].length, y = ys.flat();
  if (log && y.some((v) => v <= 0)) return E.NUM;
  if (a[1] == null) return { y, xs: [y.map((_, i) => i + 1)], alike: true, R, C };
  const x = numbers(a[1], X);
  if (isErr(x)) return x;
  if (x.length === R && x[0].length === C) return { y, xs: [x.flat()], alike: true, R, C };
  if (C === 1 && x.length === R) return { y, xs: x[0].map((_, j) => x.map((row) => row[j])), down: true };
  if (R === 1 && x[0].length === C) return { y, xs: x, down: false };
  return E.REF;
}
// The least squares fit y = m1 x1 + m2 x2 + ... + b, each variable made square to the ones before it (twice, so nothing is
// left). One that the others already say everything about gets 0. ms: the slopes, se: their standard errors.
function fit({ y, xs }, con) {
  const n = y.length, k = xs.length;
  step(n * k * (k + 1) * 4 + k * k * k);
  const dot = (u, v) => { let s = 0; for (let i = 0; i < n; i++) s += u[i] * v[i]; return s; };
  const centred = (v) => { const s = con ? spreadOf(v) : null; return { c: s ? s.mean : 0, v: v.map((x) => (s ? s.dev(x) : x)) }; };
  const Y = centred(y), cols = xs.map(centred), Q = [], Rs = [], kept = [];
  cols.forEach((col, j) => {
    const v = col.v.slice(), r = [], size = Math.sqrt(dot(v, v)), raw = Math.sqrt(dot(xs[j], xs[j]));
    for (let turn = 0; turn < 2; turn++) Q.forEach((q, i) => { const s = dot(q, v); r[i] = (r[i] || 0) + s; for (let t = 0; t < n; t++) v[t] -= s * q[t]; });
    const left = Math.sqrt(dot(v, v));
    if (left <= 1e-12 * size || left <= 1e-15 * raw) return;
    r.push(left);
    Q.push(v.map((x) => x / left)); Rs.push(r); kept.push(j);
  });
  const e = Y.v.slice(), c = Q.map(() => 0);
  for (let turn = 0; turn < 2; turn++) Q.forEach((q, i) => { const s = dot(q, e); c[i] += s; for (let t = 0; t < n; t++) e[t] -= s * q[t]; });
  const p = kept.length, ms = Array(k).fill(0), se = Array(k).fill(0), g = Array(p).fill(0);
  for (let i = p - 1; i >= 0; i--) { let s = c[i]; for (let j = i + 1; j < p; j++) s -= Rs[j][i] * g[j]; g[i] = s / Rs[i][i]; }
  kept.forEach((j, i) => { ms[j] = g[i]; });
  // the rows of R turned around give the standard errors
  const inv = kept.map((_, j) => { const w = Array(p).fill(0); for (let i = j; i >= 0; i--) { let s = i === j ? 1 : 0; for (let t = i + 1; t <= j; t++) s -= Rs[t][i] * w[t]; w[i] = s / Rs[i][i]; } return w; });
  const total = dot(Y.v, Y.v), raw = dot(y, y), df = n - p - (con ? 1 : 0), reg = c.reduce((s, x) => s + x * x, 0);
  let res = dot(e, e);
  if (df <= 0 || res <= 1e-30 * n * raw) res = 0;       // only what rounding left over
  const s2 = df > 0 ? res / df : 0;
  kept.forEach((j, i) => { se[j] = Math.sqrt(s2 * inv.reduce((s, w) => s + w[i] * w[i], 0)); });
  const mid = inv.reduce((s, w) => s + kept.reduce((t, j, i) => t + cols[j].c * w[i], 0) ** 2, 0);
  return {
    ms, se, b: Y.c - ms.reduce((s, m, j) => s + m * cols[j].c, 0), seb: con ? Math.sqrt(s2 * (1 / n + mid)) : E.NA,
    r2: total ? reg / (reg + res) : 1, sey: Math.sqrt(s2), F: res && p ? (reg / p) / s2 : E.NUM, df: Math.max(0, df), reg, res,
    at: (x) => { let s = Y.c; for (let j = 0; j < k; j++) s += ms[j] * (x(j) - cols[j].c); return s; },
  };
}
const estimate = (log) => (a, X) => {
  const con = yes(a[2], X, true), all = yes(a[3], X, false), p = firstErr(con, all) || points(a, X, log);
  if (isErr(p)) return p;
  step = X.step;
  const f = fit(log ? { ...p, y: p.y.map(Math.log) } : p, con), back = (v) => finite(log ? Math.exp(v) : v);
  const top = [...f.ms.map(back).reverse(), back(f.b)];
  if (!all) return [top];
  const row = (u, v) => [u, v, ...Array(top.length - 2).fill(E.NA)];
  return [top, [...f.se.slice().reverse(), f.seb], row(f.r2, f.sey), row(f.F, f.df), row(f.reg, f.res)].map((r) => r.map(result));
};
def("LINEST", "known_ys, [known_xs], [const], [stats]", "The straight line through the points: its slopes and where it crosses 0; with stats how good it is.", estimate(false), wide);
def("LOGEST", "known_ys, [known_xs], [const], [stats]", "The curve y = b*m^x through the points: m and b; with stats how good it is.", estimate(true), wide);
const predict = (log) => (a, X) => {
  const con = yes(a[3], X, true), p = isErr(con) ? con : points(a, X, log);
  if (isErr(p)) return p;
  const to = a[2] == null ? null : numbers(a[2], X);
  if (isErr(to)) return to;
  const k = p.xs.length;
  if (to && k > 1 && (p.down ? to[0].length : to.length) !== k) return E.REF;
  step = X.step;
  const f = fit(log ? { ...p, y: p.y.map(Math.log) } : p, con), y = (x) => { const v = f.at(x); return finite(log ? Math.exp(v) : v); };
  const n = to ? (k === 1 ? to.length * to[0].length : p.down ? to.length : to[0].length) : p.y.length;
  step(n * k);
  if (to && k === 1) return to.map((row) => row.map((x) => y(() => x)));
  if (p.alike) return Array.from({ length: p.R }, (_, r) => Array.from({ length: p.C }, (_, c) => y(() => p.xs[0][r * p.C + c])));
  const out = Array.from({ length: n }, (_, i) => y((j) => (!to ? p.xs[j][i] : p.down ? to[i][j] : to[j][i])));
  return p.down ? out.map((v) => [v]) : [out];
};
def("TREND", "known_ys, [known_xs], [new_xs], [const]", "The values on the straight line through the points, at new_xs.", predict(false), wide);
def("GROWTH", "known_ys, [known_xs], [new_xs], [const]", "The values on the curve y = b*m^x through the points, at new_xs.", predict(true), wide);
