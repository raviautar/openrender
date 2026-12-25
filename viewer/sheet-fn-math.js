// OpenRender sheets: functions for math, trigonometry and engineering. See sheet-values.js for what a function gets.

import { roundTo } from "./sheet-format.js";
import { def, Sum, isErr, E, isRef, isArr, toArr, scalar, toNum, toStr, toBool, each, nums, least, most, lift, spread, firstErr, finite, asRead } from "./sheet-values.js";

const EPS = Number.EPSILON, MOST_CELLS = 1e6;

// A result as a cell holds it: no -0, no infinity.
const tidy = (n) => (typeof n !== "number" ? n : n === 0 ? 0 : finite(n));
// The engineering functions (and GCD, MROUND, QUOTIENT and their like) take no TRUE or FALSE for a number.
const strict = (v, locale) => (typeof v === "boolean" ? E.VALUE : toNum(v, locale));
// A function of numbers: fn gets them worked out, undefined where left out at the end (so its own defaults hold). steps:
// how many one result takes, where that is many.
const ofNums = (argc, fn, to = toNum, steps = 0) => lift((v, X) => {
  if (steps) X.step(steps);
  const n = v.map((x) => (x === undefined ? x : to(x, X.locale)));
  return firstErr(...n) || tidy(fn(...n));
}, argc);
const num = (name, args, desc, fn, opts, steps) => def(name, args, desc, ofNums(args.split(",").length, fn, toNum, steps), opts);
const eng = (name, args, desc, fn, opts, steps) => def(name, args, desc, ofNums(args.split(",").length, fn, strict, steps), opts);
// The same where an argument left empty between commas counts as left out.
const gaps = (fn) => (a, X) => fn(a.map((x) => (x === null ? undefined : x)), X);
// Drops what binary fractions add past the 15 digits a spreadsheet shows: 24 * 0.01 is 0.24. A number that goes on past
// them (a third, a time of day) keeps every digit it has, or it would no longer be the one it is compared with.
function clean(n) {
  if (Number.isInteger(n) || !Number.isFinite(n)) return n;
  const short = Number(n.toPrecision(15));
  return Number(n.toPrecision(12)) === short ? short : n;
}

// ---------- trigonometry

const trig = (fn) => (n) => (Math.abs(n) >= 2 ** 27 ? E.NUM : fn(n));      // past this an angle has no digits left
const over = (fn) => trig((n) => (n === 0 ? E.DIV0 : 1 / fn(n)));
num("SIN", "angle", "The sine of an angle in radians.", trig(Math.sin));
num("COS", "angle", "The cosine of an angle in radians.", trig(Math.cos));
num("TAN", "angle", "The tangent of an angle in radians.", trig(Math.tan));
num("COT", "angle", "The cotangent of an angle in radians.", over(Math.tan));
num("CSC", "angle", "The cosecant of an angle in radians.", over(Math.sin));
num("SEC", "angle", "The secant of an angle in radians.", trig((n) => 1 / Math.cos(n)));
num("SINH", "value", "The hyperbolic sine.", Math.sinh);
num("COSH", "value", "The hyperbolic cosine.", Math.cosh);
num("TANH", "value", "The hyperbolic tangent.", Math.tanh);
num("COTH", "value", "The hyperbolic cotangent.", over(Math.tanh));
num("CSCH", "value", "The hyperbolic cosecant.", over(Math.sinh));
num("SECH", "value", "The hyperbolic secant.", trig((n) => 1 / Math.cosh(n)));
num("ASIN", "value", "The angle in radians with this sine.", (n) => (Math.abs(n) > 1 ? E.NUM : Math.asin(n)));
num("ACOS", "value", "The angle in radians with this cosine.", (n) => (Math.abs(n) > 1 ? E.NUM : Math.acos(n)));
num("ATAN", "value", "The angle in radians with this tangent.", Math.atan);
num("ATAN2", "x, y", "The angle in radians from the x-axis to a point.", (x, y) => (x === 0 && y === 0 ? E.DIV0 : Math.atan2(y, x)));
num("ACOT", "value", "The angle in radians with this cotangent, 0 to π.", (n) => (n === 0 ? Math.PI / 2 : n > 0 ? Math.atan(1 / n) : Math.PI + Math.atan(1 / n)));
num("ASINH", "value", "The inverse hyperbolic sine.", Math.asinh);
num("ACOSH", "value", "The inverse hyperbolic cosine.", (n) => (n < 1 ? E.NUM : Math.acosh(n)));
num("ATANH", "value", "The inverse hyperbolic tangent.", (n) => (Math.abs(n) >= 1 ? E.NUM : Math.atanh(n)));
num("ACOTH", "value", "The inverse hyperbolic cotangent.", (n) => (Math.abs(n) <= 1 ? E.NUM : Math.atanh(1 / n)));
num("DEGREES", "angle", "Radians as degrees.", (n) => clean(n * (180 / Math.PI)));
num("RADIANS", "angle", "Degrees as radians.", (n) => n * (Math.PI / 180));

// ---------- rounding

// n to a whole number of steps s, by how (Math.ceil or Math.floor); a multiple of s that binary fractions put a hair off
// stays what it is.
function toStep(n, s, how) {
  const q = n / s, near = Math.round(q);
  return steps(Math.abs(q - near) <= 4 * EPS * Math.abs(q) ? near : how(q), s);
}
// k steps of s. A quarter of an hour repeats in binary, so 37 of them added up are a hair off the 9:15 somebody types,
// and a lookup of it finds nothing: a step that is one part of a whole, or some seconds of a day, is divided last.
function steps(k, s) {
  if (!Number.isInteger(s)) for (const parts of [Math.round(1 / s), 86400]) {
    const m = Math.round(s * parts);
    if (m && Math.abs(s * parts - m) <= 5e-15 * Math.abs(m) && Number.isSafeInteger(k * m)) return k * m / parts;
  }
  return clean(k * s);
}
const KEEPS = { shows: [0] };
num("CEILING", "value, [factor]", "Rounds up to a multiple of a factor (1 when left out).", (n, s = 1) => (n === 0 || s === 0 ? 0 : n > 0 && s < 0 ? E.NUM : toStep(n, s, Math.ceil)), KEEPS);
num("FLOOR", "value, [factor]", "Rounds down to a multiple of a factor (1 when left out).", (n, s = 1) => (n === 0 ? 0 : s === 0 ? E.DIV0 : n > 0 && s < 0 ? E.NUM : toStep(n, s, Math.floor)), KEEPS);
const upTo = (n, s = 1) => (s === 0 ? 0 : toStep(n, Math.abs(s), Math.ceil)), downTo = (n, s = 1) => (s === 0 ? 0 : toStep(n, Math.abs(s), Math.floor));
const stepped = (name, args, desc, fn) => def(name, args, desc, gaps(ofNums(args.split(",").length, fn)), KEEPS);
stepped("CEILING.MATH", "value, [factor], [mode]", "Rounds up to a multiple; with a mode, negative numbers go away from zero.", (n, s, m) => (m && n < 0 ? downTo(n, s) : upTo(n, s)));
stepped("FLOOR.MATH", "value, [factor], [mode]", "Rounds down to a multiple; with a mode, negative numbers go toward zero.", (n, s, m) => (m && n < 0 ? upTo(n, s) : downTo(n, s)));
stepped("CEILING.PRECISE", "value, [factor]", "Rounds up to a multiple, whatever the signs.", upTo);
stepped("ISO.CEILING", "value, [factor]", "Rounds up to a multiple, whatever the signs.", upTo);
stepped("FLOOR.PRECISE", "value, [factor]", "Rounds down to a multiple, whatever the signs.", downTo);
eng("MROUND", "value, factor", "Rounds to the nearest multiple of a factor.", (n, s) => {
  if (n === 0 || s === 0) return 0;
  if (n < 0 !== s < 0) return E.NUM;
  const q = n / s, twice = Math.round(2 * q);
  return steps(Math.abs(2 * q - twice) <= 8 * EPS * q ? Math.ceil(twice / 2) : Math.round(q), s);
}, KEEPS);
num("EVEN", "value", "Rounds away from zero to an even whole number.", (n) => Math.sign(n) * Math.ceil(asRead(Math.abs(n)) / 2) * 2);
num("ODD", "value", "Rounds away from zero to an odd whole number.", (n) => (n < 0 ? -1 : 1) * (Math.ceil((asRead(Math.abs(n)) - 1) / 2) * 2 + 1));
num("TRUNC", "value, [places]", "Cuts off the decimals past a number of places.", (n, d = 0) => roundTo(n, Math.trunc(d), "down"), KEEPS);
num("SIGN", "value", "1 for a positive number, -1 for a negative one, 0 for zero.", Math.sign);
eng("QUOTIENT", "dividend, divisor", "The whole part of a division.", (a, b) => (b === 0 ? E.DIV0 : Math.trunc(asRead(a / b))));

// ---------- logarithms, factorials, counting

num("LOG", "value, [base]", "The logarithm in a base, 10 when left out.", (n, b = 10) => {
  if (n <= 0 || b <= 0) return E.NUM;
  if (b === 1) return E.DIV0;
  const q = b === 10 ? Math.log10(n) : b === 2 ? Math.log2(n) : Math.log(n) / Math.log(b), whole = Math.round(q);
  return b ** whole === n ? whole : q;
});
eng("SQRTPI", "value", "The square root of a number times π.", (n) => (n < 0 ? E.NUM : Math.sqrt(n * Math.PI)));
// The product of n, n - by, n - 2 by, … down to 1, exact until it is made a number. Each is worked out once.
const made = new Map();
function falling(n, by) {
  const key = `${n} ${by}`;
  if (!made.has(key)) { let p = 1n; for (let i = BigInt(n); i > 1n; i -= by) p *= i; made.set(key, Number(p)); }
  return made.get(key);
}
num("FACT", "value", "The factorial: 1 × 2 × … up to the number.", (n) => { const k = Math.trunc(n); return n < 0 || k > 170 ? E.NUM : falling(k, 1n); });
eng("FACTDOUBLE", "value", "The double factorial: every second number multiplied.", (n) => { const k = Math.trunc(n); return n < 0 || k > 300 ? E.NUM : falling(k, 2n); });
function combin(n, k) {
  if (n < 0 || k < 0 || k > n) return E.NUM;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k && Number.isFinite(r); i++) { r = (r * (n - k + i)) / i; if (r < 2 ** 53) r = Math.round(r); }
  return r;
}
num("COMBIN", "n, k", "How many ways to choose k of n things.", (n, k) => combin(Math.trunc(n), Math.trunc(k)), null, 200);
num("COMBINA", "n, k", "How many ways to choose k of n things, each more than once.", (n, k) => {
  n = Math.trunc(n); k = Math.trunc(k);
  return n < 0 || k < 0 ? E.NUM : k === 0 ? 1 : combin(n + k - 1, k);
}, null, 200);
// The whole numbers in the arguments, for GCD, LCM and MULTINOMIAL: empty cells are passed over, anything else that is no
// number is #VALUE!.
function wholes(args, X) {
  const out = [];
  for (const { v } of each(args, X)) {
    if (v == null) continue;
    const n = strict(v, X.locale);
    if (isErr(n)) return n;
    if (n < 0 || n >= 2 ** 53) return E.NUM;
    out.push(Math.trunc(n));
  }
  X.step(out.length * 20);
  return out;
}
const ofWholes = (fn) => (a, X) => { const n = wholes(a, X); return isErr(n) ? n : tidy(fn(n)); };
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
def("GCD", "value1, [value2, …]", "The largest whole number that divides them all.", ofWholes((n) => n.reduce(gcd, 0)), { wide: true });
def("LCM", "value1, [value2, …]", "The smallest whole number they all divide.", ofWholes((n) => {
  if (!n.length || n.includes(0)) return 0;
  let m = 1;
  for (const x of n) { m *= x / gcd(m, x); if (m >= 2 ** 53) return E.NUM; }
  return m;
}), { wide: true });
def("MULTINOMIAL", "value1, [value2, …]", "The factorial of a sum over the product of the factorials.", ofWholes((n) => {
  let sum = 0, p = 1;
  for (const x of n) { sum += x; p *= combin(sum, x); if (!Number.isFinite(p)) return E.NUM; }
  return p;
}), { wide: true });

// ---------- numbers as text

num("BASE", "value, base, [min_length]", "A number as text in a base from 2 to 36.", (n, b, len = 0) => {
  n = Math.trunc(n); b = Math.trunc(b); len = Math.trunc(len);
  return n < 0 || n >= 2 ** 53 || b < 2 || b > 36 || len < 0 || len > 255 ? E.NUM : n.toString(b).toUpperCase().padStart(len, "0");
});
def("DECIMAL", "text, base", "The number a text stands for in a base from 2 to 36.", lift(([t, r], X) => {
  const s = toStr(t, X.locale), b = toNum(r, X.locale), base = Math.trunc(b);
  if (firstErr(s, b)) return firstErr(s, b);
  if (s.length > 255) return E.VALUE;
  if (base < 2 || base > 36) return E.NUM;
  let n = 0;
  for (const ch of s.trim()) { const d = /[0-9a-z]/i.test(ch) ? parseInt(ch, 36) : 99; if (d >= base) return E.NUM; n = n * base + d; }
  return tidy(n);
}, 2));
const ROMANS = [["M", 1000], ["D", 500], ["C", 100], ["L", 50], ["X", 10], ["V", 5], ["I", 1]];
// form 0 is the classic way; each step up to 4 lets a letter be taken from one further along (499: CDXCIX, LDVLIV, ID).
function roman(n, form) {
  let s = "";
  for (let i = 0; i < 7; i += 2) {
    const digit = Math.floor(n / ROMANS[i][1]);
    if (digit % 5 === 4) {
      const top = digit === 4 ? i - 1 : i - 2;
      let low = i;
      for (let k = 0; k < form && low < 6 && ROMANS[top][1] - ROMANS[low + 1][1] <= n; k++) low++;
      s += ROMANS[low][0] + ROMANS[top][0];
      n -= ROMANS[top][1] - ROMANS[low][1];
    } else {
      s += (digit > 4 ? ROMANS[i - 1][0] : "") + ROMANS[i][0].repeat(digit % 5);
      n %= ROMANS[i][1];
    }
  }
  return s;
}
def("ROMAN", "value, [form]", "A number from 0 to 3999 in Roman numerals.", lift(([v, f], X) => {
  const n = toNum(v, X.locale), form = typeof f === "boolean" ? (f ? 0 : 4) : toNum(f, X.locale);
  if (firstErr(n, form)) return firstErr(n, form);
  const k = Math.trunc(n), m = Math.trunc(form);
  return k < 0 || k > 3999 || m < 0 || m > 4 ? E.VALUE : roman(k, m);
}, 2));
def("ARABIC", "text", "The number Roman numerals stand for.", lift(([t], X) => {
  const s = toStr(t, X.locale);
  if (isErr(s)) return s;
  const m = /^(-?)([MDCLXVI]*)$/i.exec(s.trim());
  if (!m || s.length > 255 || (m[1] && !m[2])) return E.VALUE;
  const at = [...m[2].toUpperCase()].map((ch) => ROMANS.find((x) => x[0] === ch)[1]);
  const n = at.reduce((sum, x, i) => sum + (x < at[i + 1] ? -x : x), 0);
  return tidy(m[1] ? -n : n);
}));

// ---------- random numbers

def("RAND", "", "A random number from 0 up to 1.", (a, X) => X.rand(), { volatile: true });
const randInt = (lo, hi, X) => lo + Math.floor(X.rand() * (hi - lo + 1));
def("RANDBETWEEN", "low, high", "A random whole number between two numbers, both included.", lift(([a, b], X) => {
  const x = strict(a, X.locale), y = strict(b, X.locale);
  if (firstErr(x, y)) return firstErr(x, y);
  const lo = Math.ceil(x), hi = Math.floor(y);
  return lo > hi ? E.NUM : randInt(lo, hi, X);
}, 2), { volatile: true });
def("RANDARRAY", "[rows], [columns], [min], [max], [whole_numbers]", "A grid of random numbers.", gaps((a, X) => {
  const [R = 1, C = 1, lo = 0, hi = 1] = a.slice(0, 4).map((x) => (x === undefined ? x : toNum(scalar(x, X), X.locale))), whole = toBool(scalar(a[4], X));
  if (firstErr(R, C, lo, hi, whole)) return firstErr(R, C, lo, hi, whole);
  const rows = Math.trunc(R), cols = Math.trunc(C);
  if (rows < 0 || cols < 0 || rows * cols > MOST_CELLS || lo > hi || (whole && !(Number.isInteger(lo) && Number.isInteger(hi)))) return E.VALUE;
  if (!rows || !cols) return E.CALC;
  X.step(rows * (cols * 20 + 4));
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => (whole ? randInt(lo, hi, X) : lo + X.rand() * (hi - lo))));
}), { volatile: true });

// ---------- sums of squares, series

def("SUMSQ", "value1, [value2, …]", "Adds the squares of the numbers.", (a, X) => { const n = nums(a, X); return isErr(n) ? n : tidy(n.reduce((s, x) => s + x * x, 0)); }, { wide: true, keeps: true });
// Two arrays of one size, item by item; a pair that isn't two numbers is passed over.
const pairSum = (fn) => (a, X) => {
  const x = toArr(a[0], X).flat(), y = toArr(a[1], X).flat();
  if (x.length !== y.length) return E.NA;
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    if (firstErr(x[i], y[i])) return firstErr(x[i], y[i]);
    if (typeof x[i] === "number" && typeof y[i] === "number") s += fn(x[i], y[i]);
  }
  return tidy(s);
};
def("SUMX2MY2", "array_x, array_y", "Adds the differences of the squares of two arrays.", pairSum((x, y) => x * x - y * y), { wide: true });
def("SUMX2PY2", "array_x, array_y", "Adds the squares of two arrays.", pairSum((x, y) => x * x + y * y), { wide: true });
def("SUMXMY2", "array_x, array_y", "Adds the squares of the differences of two arrays.", pairSum((x, y) => (x - y) ** 2), { wide: true });
def("SERIESSUM", "x, first_power, power_step, coefficients", "Adds a power series: each coefficient times x to its power.", spread((i) => i < 3, (a, X) => {
  const [x, n, m] = a.slice(0, 3).map((v) => strict(scalar(v, X), X.locale)), list = toArr(a[3], X).flat();
  if (firstErr(x, n, m)) return firstErr(x, n, m);
  X.step(list.length);
  let s = 0;
  for (let i = 0; i < list.length; i++) { const k = strict(list[i], X.locale); if (isErr(k)) return k; if (k) s += k * x ** (n + i * m); }
  return tidy(s);
}), { wide: true });

// ---------- matrices

// The numbers of a matrix in rows of its own, or an error: an empty cell or text is #VALUE!.
function matrix(v, X) {
  const m = toArr(v, X);
  for (const row of m) for (const x of row) if (typeof x !== "number") return isErr(x) ? x : E.VALUE;
  return m.map((row) => [...row]);
}
function square(v, X) {
  const m = matrix(v, X);
  if (isErr(m)) return m;
  if (!m.length || m[0].length !== m.length) return E.VALUE;
  X.step(m.length ** 3 / 4);
  return m;
}
// Clears m below the diagonal (above it too when there is a right side to solve), the largest of a column first. Gives
// the determinant, 0 as soon as nothing but rounding is left in a column.
function eliminate(m, right = null) {
  const n = m.length, big = m.map((_, c) => most(m.map((row) => Math.abs(row[c]))));
  let d = 1;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) <= big[c] * n * EPS) return 0;
    if (p !== c) { [m[p], m[c]] = [m[c], m[p]]; if (right) [right[p], right[c]] = [right[c], right[p]]; d = -d; }
    d *= m[c][c];
    for (let r = right ? 0 : c + 1; r < n; r++) {
      const k = r === c ? 0 : m[r][c] / m[c][c];
      if (!k) continue;
      for (let i = c; i < n; i++) m[r][i] -= k * m[c][i];
      if (right) for (let i = 0; i < n; i++) right[r][i] -= k * right[c][i];
    }
  }
  return d;
}
const unit = (n) => Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (r === c ? 1 : 0)));
def("MMULT", "matrix1, matrix2", "The product of two matrices.", (a, X) => {
  const x = matrix(a[0], X), y = matrix(a[1], X);
  if (firstErr(x, y)) return firstErr(x, y);
  const R = x.length, K = y.length, C = y[0]?.length || 0;
  if (!R || !C || x[0].length !== K || R * C > MOST_CELLS) return E.VALUE;
  X.step((R * K * C) / 4);
  return x.map((row) => { const out = new Array(C).fill(0); for (let k = 0; k < K; k++) for (let c = 0; c < C; c++) out[c] += row[k] * y[k][c]; return out.map(tidy); });
}, { wide: true });
def("MDETERM", "matrix", "The determinant of a square matrix.", (a, X) => {
  const m = square(a[0], X);
  if (isErr(m)) return m;
  const exact = m.every((row) => row.every(Number.isInteger)), d = eliminate(m), whole = Math.round(d);
  return tidy(exact && Math.abs(d - whole) < 1e-6 && Math.abs(d) < 1e9 ? whole : d);      // of whole numbers it is whole
}, { wide: true });
def("MINVERSE", "matrix", "The inverse of a square matrix.", (a, X) => {
  const m = square(a[0], X);
  if (isErr(m)) return m;
  if (m.length ** 2 > MOST_CELLS) return E.VALUE;
  const out = unit(m.length);
  return eliminate(m, out) ? out.map((row, r) => row.map((v) => tidy(v / m[r][r]))) : E.NUM;
}, { wide: true });
def("MUNIT", "size", "A square matrix with ones on its diagonal.", (a, X) => {
  const v = toNum(scalar(a[0], X), X.locale), n = isErr(v) ? 0 : Math.trunc(v);
  if (isErr(v)) return v;
  if (n < 1 || n * n > MOST_CELLS) return E.VALUE;
  X.step(n * n * 10);
  return unit(n);
});

// ---------- SUBTOTAL and AGGREGATE

const sumOf = (n) => { const s = new Sum(); for (const x of n) s.add(x); return s.v; };
const variance = (n, less) => { if (n.length <= less) return E.DIV0; const mean = sumOf(n) / n.length; return n.reduce((s, x) => s + (x - mean) ** 2, 0) / (n.length - less); };
const root = (v) => (isErr(v) ? v : Math.sqrt(v));
// The value at a place (0 is the first) of a sorted list, in between two of them where it isn't whole.
const between = (n, at) => { const i = Math.floor(at), f = at - i; return f ? n[i] + f * (n[i + 1] - n[i]) : n[i]; };
const up = (n) => n.sort((a, b) => a - b);
const inc = (n, k) => (n.length && k >= 0 && k <= 1 ? between(up(n), k * (n.length - 1)) : E.NUM);
const exc = (n, k) => { const at = k * (n.length + 1); return at >= 1 && at <= n.length ? between(up(n), at - 1) : E.NUM; };
function mode(n) {
  const seen = new Map();
  for (const x of n) seen.set(x, (seen.get(x) || 0) + 1);
  let best = E.NA, times = 1;
  for (const [x, k] of seen) if (k > times) { best = x; times = k; }
  return best;
}
// By the numbers both functions use; 2 and 3 count, so they get every value.
const TOTALS = {
  1: (n) => (n.length ? sumOf(n) / n.length : E.DIV0), 4: (n) => (n.length ? most(n) : 0), 5: (n) => (n.length ? least(n) : 0),
  6: (n) => (n.length ? n.reduce((p, x) => p * x, 1) : 0), 7: (n) => root(variance(n, 1)), 8: (n) => root(variance(n, 0)), 9: sumOf,
  10: (n) => variance(n, 1), 11: (n) => variance(n, 0), 12: (n) => (n.length ? between(up(n), (n.length - 1) / 2) : E.NUM), 13: mode,
  14: (n, k) => (k >= 1 && k <= n.length ? up(n)[n.length - Math.ceil(k)] : E.NUM), 15: (n, k) => (k >= 1 && k <= n.length ? up(n)[Math.ceil(k) - 1] : E.NUM),
  16: inc, 17: (n, k) => inc(n, Math.trunc(k) / 4), 18: exc, 19: (n, k) => exc(n, Math.trunc(k) / 4),
};
function total(fn, vals, k) {
  if (fn === 2) return vals.filter((v) => typeof v === "number").length;
  if (fn === 3) return vals.length;
  return vals.find(isErr) || tidy(TOTALS[fn](vals.filter((v) => typeof v === "number"), k));
}
const isTotal = (f) => f != null && /\b(SUBTOTAL|AGGREGATE)\s*\(/i.test(f.replace(/"[^"]*"/g, ""));
// What is in the cells of a reference, without the empty ones, the rows hidden from a level on (3: none are left out), and
// the totals and errors when asked.
function cellsOf(ref, X, hides, noTotals, noErrors) {
  const out = [], t = X.read(ref);
  X.step(t.length * 4);
  t.forEach((row, i) => {
    if (hides(X.hidden(ref.sheet, ref.r1 + i))) return;
    row.forEach((v, j) => { if (v != null && !(noErrors && isErr(v)) && !(noTotals && isTotal(X.formulaAt(ref.sheet, ref.r1 + i, ref.c1 + j)))) out.push(v); });
  });
  return out;
}
def("SUBTOTAL", "function_number, range1, [range2, …]", "A total of the rows a filter shows: 9 sums, 1 averages, 2 counts; 109 also skips rows hidden by hand.", spread((i) => i === 0, (a, X) => {
  const n = toNum(scalar(a[0], X), X.locale);
  if (isErr(n)) return n;
  const k = Math.trunc(n), fn = k > 100 ? k - 100 : k;
  if (fn < 1 || fn > 11 || !a.slice(1).every(isRef)) return a.slice(1).find(isErr) || E.VALUE;
  const hides = k > 100 ? (h) => h > 0 : (h) => h === 1;
  return total(fn, a.slice(1).flatMap((ref) => cellsOf(ref, X, hides, true, false)));
}), { wide: true, keeps: true });
function aggregate(a, X) {
  const n = toNum(scalar(a[0], X), X.locale), o = toNum(scalar(a[1], X), X.locale);
  if (firstErr(n, o)) return firstErr(n, o);
  const fn = Math.trunc(n), opt = Math.trunc(o), noErrors = opt % 4 > 1;
  if (fn < 1 || fn > 19 || opt < 0 || opt > 7) return E.VALUE;
  const cells = (ref) => cellsOf(ref, X, opt % 2 ? (h) => h > 0 : () => false, opt < 4, noErrors);
  if (fn < 14) return a.slice(2).every(isRef) ? total(fn, a.slice(2).flatMap(cells)) : a.slice(2).find(isErr) || E.VALUE;
  if (a[3] === undefined) return E.VALUE;
  const k = toNum(scalar(a[3], X), X.locale);
  if (isErr(k)) return k;
  return total(fn, isRef(a[2]) ? cells(a[2]) : toArr(a[2], X).flat().filter((v) => !(noErrors && isErr(v))), k);
}
const aggregateOne = spread((i) => i < 2, aggregate), aggregateK = spread((i) => i < 2 || i === 3, aggregate);
def("AGGREGATE", "function_number, options, range1, [range2_or_k, …]", "A total that can skip hidden rows, errors and other totals.", (a, X) => (scalar(a[0], X) >= 14 ? aggregateK : aggregateOne)(a, X), { wide: true, keeps: true });

// ---------- number systems

// Binary, octal and hexadecimal texts have up to 10 digits; with all 10, the top half of them are negative numbers.
function fromBase(v, base, X) {
  if (typeof v === "boolean") return E.VALUE;
  const s = toStr(v, X.locale);
  if (isErr(s)) return s;
  if (s.length > 10 || !(base === 2 ? /^[01]*$/ : base === 8 ? /^[0-7]*$/ : /^[0-9a-f]*$/i).test(s)) return E.NUM;
  const n = s ? parseInt(s, base) : 0;
  return n >= base ** 10 / 2 ? n - base ** 10 : n;
}
function inBase(n, base, places, X) {
  const p = places == null ? null : strict(places, X.locale), half = base ** 10 / 2;
  if (firstErr(n, p)) return firstErr(n, p);
  n = Math.trunc(n);
  if (n < -half || n >= half) return E.NUM;
  if (n < 0) return (n + 2 * half).toString(base).toUpperCase();
  const s = n.toString(base).toUpperCase(), len = p == null ? s.length : Math.trunc(p);
  return len < s.length || len > 10 ? E.NUM : s.padStart(len, "0");
}
const SYSTEMS = { BIN: [2, "Binary", "binary"], OCT: [8, "Octal", "octal"], DEC: [10, "A number", "a number"], HEX: [16, "Hexadecimal", "hexadecimal"] };
for (const [from, [b1, name1]] of Object.entries(SYSTEMS)) for (const [to, [b2, , name2]] of Object.entries(SYSTEMS)) {
  if (from === to) continue;
  const read = b1 === 10 ? (v, X) => strict(v, X.locale) : (v, X) => fromBase(v, b1, X);
  if (b2 === 10) def(`${from}2${to}`, "text", `${name1} as ${name2}.`, lift(([v], X) => read(v, X)));
  else def(`${from}2${to}`, b1 === 10 ? "value, [places]" : "text, [places]", `${name1} as ${name2}.`, lift(([v, p], X) => inBase(read(v, X), b2, p, X), 2));
}
// Bits: whole numbers from 0 up to 2^48.
const isBits = (n) => Number.isInteger(n) && n >= 0 && n < 2 ** 48;
const bits = (name, desc, fn) => num(name, "value1, value2", desc, (a, b) => (isBits(a) && isBits(b) ? Number(fn(BigInt(a), BigInt(b))) : E.NUM));
bits("BITAND", "The bits that two numbers share.", (a, b) => a & b);
bits("BITOR", "The bits that either number has.", (a, b) => a | b);
bits("BITXOR", "The bits that only one of two numbers has.", (a, b) => a ^ b);
function shift(n, by) {
  by = Math.trunc(by);
  if (!isBits(n) || Math.abs(by) > 53) return E.NUM;
  const v = Math.floor(n * 2 ** by);
  return v < 2 ** 48 ? v : E.NUM;
}
num("BITLSHIFT", "value, shift", "A number with its bits moved to the left.", shift);
num("BITRSHIFT", "value, shift", "A number with its bits moved to the right.", (n, by) => shift(n, -by));
eng("DELTA", "value1, [value2]", "1 when two numbers are equal, 0 when not.", (a, b = 0) => (a === b ? 1 : 0));
eng("GESTEP", "value, [step]", "1 when a number is at least the step, 0 when not.", (n, s = 0) => (n >= s ? 1 : 0));

// ---------- the error function

// erfc for x >= 1.5, as a continued fraction worked out from its far end
function erfcTail(x) {
  let f = 0;
  for (let k = 120; k > 0; k--) f = k / 2 / (x + f);
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f);
}
function erf(x) {
  if (x < 0) return -erf(-x);
  if (x > 1.5) return 1 - erfcTail(x);
  let t = x, s = x;      // every term is positive, so nothing cancels
  for (let k = 1; t > s * EPS / 4; k++) { t *= (2 * x * x) / (2 * k + 1); s += t; }
  return (2 / Math.sqrt(Math.PI)) * Math.exp(-x * x) * s;
}
const erfc = (x) => (x > 1.5 ? erfcTail(x) : 1 - erf(x));
eng("ERF", "lower, [upper]", "The error function from 0 to a number, or between two.", (a, b) => (b === undefined ? erf(a) : a > 1 && b > 1 ? erfc(a) - erfc(b) : a < -1 && b < -1 ? erfc(-b) - erfc(-a) : erf(b) - erf(a)), null, 20);
eng("ERF.PRECISE", "value", "The error function from 0 to a number.", erf, null, 20);
eng("ERFC", "value", "What the error function leaves up to 1.", erfc, null, 20);
eng("ERFC.PRECISE", "value", "What the error function leaves up to 1.", erfc, null, 20);

// ---------- Bessel functions

const GAMMA = 0.5772156649015329;
// J0(x), J1(x), … for x under about 25, by the recurrence from far above down to 0, where it holds its digits.
function besselJs(x) {
  const from = 2 * Math.ceil((x + 60) / 2), j = new Array(from + 2).fill(0);
  j[from] = 1e-200;
  let sum = j[from];
  for (let k = from; k > 0; k--) {
    j[k - 1] = (2 * k / x) * j[k] - j[k + 1];
    if (Math.abs(j[k - 1]) > 1e200) { for (let i = k - 1; i <= from; i++) j[i] *= 1e-200; sum *= 1e-200; }
    if (k % 2) sum += j[k - 1];
  }
  const norm = 2 * sum - j[0];
  return j.map((v) => v / norm);
}
// [J, Y] of order 0 or 1 for x from 25 on, by the expansion for large x.
function besselFar(order, x) {
  let p = 1, q = 0, t = 1;
  for (let k = 1; k < 60; k++) {
    const next = (t * (4 * order * order - (2 * k - 1) ** 2)) / (k * 8 * x);
    if (Math.abs(next) >= Math.abs(t) || Math.abs(next) < 1e-18) break;
    t = next;
    if (k % 2) q += k % 4 === 1 ? t : -t; else p += k % 4 ? -t : t;
  }
  const s = Math.sin(x), c = Math.cos(x), cos = (order ? s - c : c + s) * Math.SQRT1_2, sin = (order ? -s - c : s - c) * Math.SQRT1_2, a = Math.sqrt(2 / (Math.PI * x));
  return [a * (p * cos - q * sin), a * (p * sin + q * cos)];
}
// (x/2)^n / n!, what the series of J and I start with
function firstTerm(x, n) { let p = 1; for (let k = 1; k <= n && p && Number.isFinite(p); k++) p *= x / 2 / k; return p; }
function besselJ(x, n) {
  if (x < 0) return (n % 2 ? -1 : 1) * besselJ(-x, n);
  if (x === 0) return n ? 0 : 1;
  const z = (x * x) / 4;
  if (z <= n + 1) {
    const first = firstTerm(x, n);
    let t = 1, s = 1;
    for (let k = 1; Math.abs(t) > 1e-18; k++) { t *= -z / (k * (n + k)); s += t; }
    return first * s;
  }
  if (x < 25 && n < x + 20) return besselJs(x)[n];
  if (n <= x) {
    let [a] = besselFar(0, x), [b] = besselFar(1, x);
    if (!n) return a;
    for (let k = 1; k < n; k++) [a, b] = [b, (2 * k / x) * b - a];
    return b;
  }
  let hi = 0, at = 1e-200, sum = 0, want = 0;
  for (let k = 2 * Math.ceil((n + 20 + Math.sqrt(200 * n)) / 2); k > 0; k--) {
    if (k === n) want = at;
    if (k % 2 === 0) sum += at;
    [hi, at] = [at, (2 * k / x) * at - hi];
    if (Math.abs(at) > 1e200) { hi *= 1e-200; at *= 1e-200; sum *= 1e-200; want *= 1e-200; }
  }
  return want / (2 * sum + at);
}
function besselY(x, n) {
  let a, b;
  if (x >= 25) { a = besselFar(0, x)[1]; b = besselFar(1, x)[1]; }
  else if (x < 1e-8) { a = (2 / Math.PI) * (Math.log(x / 2) + GAMMA); b = -2 / (Math.PI * x); }
  else {
    const j = besselJs(x), log = Math.log(x / 2) + GAMMA;
    let s0 = 0, s1 = 0;
    for (let k = 1; 2 * k + 1 < j.length; k++) { const sign = k % 2 ? -1 : 1; s0 += (sign * j[2 * k]) / k; s1 += (sign * (2 * k + 1) * j[2 * k + 1]) / (k * (k + 1)); }
    a = (2 / Math.PI) * (log * j[0] - 2 * s0);
    b = (2 / Math.PI) * ((log - 1) * j[1] - j[0] / x - s1);
  }
  if (!n) return a;
  for (let k = 1; k < n && Number.isFinite(b); k++) [a, b] = [b, (2 * k / x) * b - a];
  return Number.isFinite(b) ? b : E.NUM;
}
function besselI(x, n) {
  if (x < 0) return (n % 2 ? -1 : 1) * besselI(-x, n);
  const z = (x * x) / 4, first = firstTerm(x, n);
  let t = first, s = first;
  for (let k = 1; t > s * 1e-18 && Number.isFinite(s); k++) { t *= z / (k * (n + k)); s += t; }
  return s;
}
// K0 or K1: the integral of exp(-x cosh t) cosh(order t), which even steps add up to all its digits
function besselK01(order, x) {
  const h = Math.min(0.1, 0.5 / Math.sqrt(x));
  let s = 0.5;
  for (let t = h; ; t += h) { const e = 2 * x * Math.sinh(t / 2) ** 2; if (e - t > 45) break; s += Math.exp(-e) * (order ? Math.cosh(t) : 1); }
  return Math.exp(-x) * h * s;
}
function besselK(x, n) {
  let a = besselK01(0, x), b = besselK01(1, x);
  if (!n) return a;
  for (let k = 1; k < n && Number.isFinite(b); k++) [a, b] = [b, (2 * k / x) * b + a];
  return b;
}
const bessel = (name, desc, fn, positive) => def(name, "x, order", desc, lift(([v, o], X) => {
  const x = strict(v, X.locale), n = strict(o, X.locale), k = isErr(n) ? n : Math.trunc(n);
  if (firstErr(x, n)) return firstErr(x, n);
  if (k < 0 || k > 1e6 || (positive && x <= 0)) return E.NUM;
  X.step(k + 200);
  return tidy(fn(x, k));
}, 2));
bessel("BESSELJ", "The Bessel function Jn(x).", besselJ);
bessel("BESSELY", "The Bessel function Yn(x).", besselY, true);
bessel("BESSELI", "The modified Bessel function In(x).", besselI);
bessel("BESSELK", "The modified Bessel function Kn(x).", besselK, true);

// ---------- complex numbers: texts such as 3+4i, worked with as {re, im, u} (u: the letter, "" for a real number)

const NUMBER = String.raw`(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?`;
const REAL_RE = new RegExp(`^[+-]?${NUMBER}$`, "i"), COMPLEX_RE = new RegExp(String.raw`^([+-]?${NUMBER}(?=[+-]))?([+-]?)(${NUMBER})?([ij])$`);
const comma = (X) => toStr(0.5, X.locale)[1] === ",";
function complexOf(v, X) {
  if (isErr(v)) return v;
  if (v == null || typeof v === "number") return { re: v ?? 0, im: 0, u: "" };
  if (typeof v !== "string") return E.VALUE;
  const s = comma(X) ? v.replace(/,/g, ".") : v;
  if (REAL_RE.test(s)) return { re: Number(s), im: 0, u: "" };
  const m = COMPLEX_RE.exec(s.replace(/e(?=[+-]?\d)/g, "E"));
  return m ? { re: Number(m[1] || 0), im: Number(`${m[2]}${m[3] ?? 1}`), u: m[4] } : E.NUM;
}
function complexText(re, im, u, X) {
  if (!Number.isFinite(re) || !Number.isFinite(im)) return E.NUM;
  const show = (n) => toStr(n === 0 ? 0 : n, X.locale).replace(/E([+-])(\d)$/, (_, sign, d) => `E${sign}0${d}`);
  if (im === 0) return show(re);
  const part = Math.abs(im) === 1 ? (im < 0 ? "-" : "") : show(im);
  return (re === 0 ? "" : show(re) + (im > 0 ? "+" : "")) + part + (u || "i");
}
// fn(z) gives a number, an error, or [re, im]; a text that is no complex number is #NUM!
const im1 = (name, desc, fn) => def(name, "complex", desc, lift(([v], X) => {
  const z = complexOf(v, X);
  if (isErr(z)) return z;
  const r = fn(z);
  return isArr(r) ? complexText(r[0], r[1], z.u, X) : tidy(r);
}));
// fn gets complex numbers that must share their letter
const same = (list) => new Set(list.map((z) => z.u).filter(Boolean)).size < 2;
const im2 = (name, desc, fn) => def(name, "complex1, complex2", desc, lift(([v, w], X) => {
  const a = complexOf(v, X), b = complexOf(w, X);
  if (firstErr(a, b)) return firstErr(a, b);
  if (!same([a, b])) return E.VALUE;
  const r = fn([a.re, a.im], [b.re, b.im]);
  return isErr(r) ? r : complexText(r[0], r[1], a.u || b.u, X);
}, 2));
const imAll = (name, desc, start, fn) => def(name, "complex1, [complex2, …]", desc, (a, X) => {
  let at = start, u = "";
  for (const { v } of each(a, X)) {
    if (v == null) continue;
    const z = complexOf(v, X);
    if (isErr(z)) return z;
    if (z.u && u && z.u !== u) return E.VALUE;
    u ||= z.u;
    at = fn(at, [z.re, z.im]);
  }
  return complexText(at[0], at[1], u, X);
}, { wide: true });
const times = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c];
function divide([a, b], [c, d]) {
  if (!c && !d) return E.NUM;
  const big = Math.max(Math.abs(c), Math.abs(d));
  if (big > 1e150 || big < 1e-150) { a /= big; b /= big; c /= big; d /= big; }
  const n = c * c + d * d;
  return [(a * c + b * d) / n, (b * c - a * d) / n];
}
const inverse = (z) => divide([1, 0], z);
const cSin = (a, b) => [Math.sin(a) * Math.cosh(b), Math.cos(a) * Math.sinh(b)], cCos = (a, b) => [Math.cos(a) * Math.cosh(b), -Math.sin(a) * Math.sinh(b)];
const cSinh = (a, b) => [Math.sinh(a) * Math.cos(b), Math.cosh(a) * Math.sin(b)], cCosh = (a, b) => [Math.cosh(a) * Math.cos(b), Math.sinh(a) * Math.sin(b)];
// Past 350 the tangent is ±i to every digit, and its parts are too large to divide.
const cTan = (a, b) => { if (Math.abs(b) > 350) return [0, Math.sign(b)]; const n = Math.cos(a) ** 2 + Math.sinh(b) ** 2; return [(Math.sin(a) * Math.cos(a)) / n, (Math.sinh(b) * Math.cosh(b)) / n]; };
const cCot = (a, b) => { if (Math.abs(b) > 350) return [0, -Math.sign(b)]; const n = Math.sin(a) ** 2 + Math.sinh(b) ** 2; return n ? [(Math.sin(a) * Math.cos(a)) / n, -(Math.sinh(b) * Math.cosh(b)) / n] : E.NUM; };
const polar = (r, t) => [r * Math.cos(t), r * Math.sin(t)];
const cLog = (log, ln) => ({ re, im }) => (re || im ? [log(Math.hypot(re, im)), Math.atan2(im, re) / ln] : E.NUM);

def("COMPLEX", "real, imaginary, [suffix]", "A complex number from its two parts, written with i or j.", lift(([a, b, s], X) => {
  const x = strict(a, X.locale), y = strict(b, X.locale), u = s == null ? "i" : s;
  return firstErr(x, y, u) || (u === "i" || u === "j" ? complexText(x, y, u, X) : E.VALUE);
}, 3));
im1("IMREAL", "The real part of a complex number.", (z) => z.re);
im1("IMAGINARY", "The imaginary part of a complex number.", (z) => z.im);
im1("IMABS", "The distance of a complex number from zero.", (z) => Math.hypot(z.re, z.im));
im1("IMARGUMENT", "The angle of a complex number in radians.", (z) => (z.re || z.im ? Math.atan2(z.im, z.re) : E.DIV0));
im1("IMCONJUGATE", "A complex number with its imaginary part turned around.", (z) => [z.re, -z.im]);
im1("IMSQRT", "The square root of a complex number.", ({ re, im }) => {
  const r = Math.hypot(re, im), big = Math.sqrt((r + Math.abs(re)) / 2);
  if (!r) return [0, 0];
  return re >= 0 ? [big, im / (2 * big)] : [Math.abs(im) / (2 * big), im < 0 ? -big : big];
});
im1("IMEXP", "e raised to a complex number.", (z) => polar(Math.exp(z.re), z.im));
im1("IMLN", "The natural logarithm of a complex number.", cLog(Math.log, 1));
im1("IMLOG10", "The base-10 logarithm of a complex number.", cLog(Math.log10, Math.LN10));
im1("IMLOG2", "The base-2 logarithm of a complex number.", cLog(Math.log2, Math.LN2));
im1("IMSIN", "The sine of a complex number.", (z) => cSin(z.re, z.im));
im1("IMCOS", "The cosine of a complex number.", (z) => cCos(z.re, z.im));
im1("IMTAN", "The tangent of a complex number.", (z) => cTan(z.re, z.im));
im1("IMCOT", "The cotangent of a complex number.", (z) => cCot(z.re, z.im));
im1("IMSEC", "The secant of a complex number.", (z) => inverse(cCos(z.re, z.im)));
im1("IMCSC", "The cosecant of a complex number.", (z) => inverse(cSin(z.re, z.im)));
im1("IMSINH", "The hyperbolic sine of a complex number.", (z) => cSinh(z.re, z.im));
im1("IMCOSH", "The hyperbolic cosine of a complex number.", (z) => cCosh(z.re, z.im));
im1("IMSECH", "The hyperbolic secant of a complex number.", (z) => inverse(cCosh(z.re, z.im)));
im1("IMCSCH", "The hyperbolic cosecant of a complex number.", (z) => inverse(cSinh(z.re, z.im)));
im2("IMSUB", "The difference of two complex numbers.", (a, b) => [a[0] - b[0], a[1] - b[1]]);
im2("IMDIV", "One complex number divided by another.", divide);
imAll("IMSUM", "Adds complex numbers.", [0, 0], (a, b) => [a[0] + b[0], a[1] + b[1]]);
imAll("IMPRODUCT", "Multiplies complex numbers.", [1, 0], times);
def("IMPOWER", "complex, exponent", "A complex number raised to a power.", lift(([v, e], X) => {
  const z = complexOf(v, X), n = strict(e, X.locale);
  if (firstErr(z, n)) return firstErr(z, n);
  if (!z.re && !z.im) return n > 0 ? complexText(0, 0, "", X) : E.NUM;
  let out;
  if (Number.isInteger(n) && Math.abs(n) <= 1024) {      // multiplied out, so whole parts stay whole
    out = [1, 0];
    for (let k = Math.abs(n), p = [z.re, z.im]; k; k = Math.floor(k / 2), p = times(p, p)) if (k % 2) out = times(out, p);
    if (n < 0) out = inverse(out);
  } else out = polar(Math.hypot(z.re, z.im) ** n, Math.atan2(z.im, z.re) * n);
  return isErr(out) ? out : complexText(out[0], out[1], z.u, X);
}, 2));

// ---------- CONVERT

// Each kind of unit: names to how many of the kind's base unit one of them is. A * after a name says it takes prefixes (its
// power follows, for m2 and m3: a km2 is a million m2).
const IN = 0.0254, FT = 0.3048, YD = 0.9144, MI = 1609.344, NMI = 1852, LY = 9460730472580800, PT = IN / 72, LB = 453.59237, GAL = 231 * IN ** 3, UKGAL = 0.00454609, G = 9.80665, HP = 550 * FT * (LB / 1000) * G, SVMI = 5280 * (1200 / 3937);
const powers = (p, names) => Object.fromEntries(Object.entries(names).map(([k, v]) => [k.replace("*", p) + (k.includes("*") ? "*" + p : p), v ** p]));
const LENGTHS = { "m*": 1, mi: MI, Nmi: NMI, in: IN, ft: FT, yd: YD, "ang*": 1e-10, Picapt: PT, picapt: PT, Pica: PT, ly: LY };
const UNITS = {
  mass: { "g*": 1, sg: (LB * G) / FT, lbm: LB, "u*": 1.6605390666e-24, ozm: LB / 16, grain: LB / 7000, cwt: LB * 100, shweight: LB * 100, uk_cwt: LB * 112, lcwt: LB * 112, hweight: LB * 112, stone: LB * 14, ton: LB * 2000, uk_ton: LB * 2240, LTON: LB * 2240, brton: LB * 2240 },
  length: { ...LENGTHS, "ly*": LY, ell: 45 * IN, "parsec*": (648000 / Math.PI) * 149597870700, "pc*": (648000 / Math.PI) * 149597870700, pica: IN / 6, survey_mi: SVMI },
  time: { yr: 365.25 * 86400, day: 86400, d: 86400, hr: 3600, mn: 60, min: 60, "sec*": 1, "s*": 1 },
  pressure: { "Pa*": 1, "p*": 1, "atm*": 101325, "at*": 101325, "mmHg*": 133.322387415, psi: ((LB / 1000) * G) / IN ** 2, Torr: 101325 / 760 },
  force: { "N*": 1, "dyn*": 1e-5, "dy*": 1e-5, lbf: (LB / 1000) * G, "pond*": G / 1000 },
  energy: { "J*": 1, "e*": 1e-7, "c*": 4.184, "cal*": 4.1868, "eV*": 1.602176634e-19, "ev*": 1.602176634e-19, HPh: HP * 3600, hh: HP * 3600, "Wh*": 3600, "wh*": 3600, flb: FT * (LB / 1000) * G, BTU: 1055.05585262, btu: 1055.05585262 },
  power: { HP, h: HP, PS: 75 * G, "W*": 1, "w*": 1 },
  magnetism: { "T*": 1, "ga*": 1e-4 },
  volume: { tsp: GAL / 768, tspm: 5e-6, tbs: GAL / 256, oz: GAL / 128, cup: GAL / 16, pt: GAL / 8, us_pt: GAL / 8, uk_pt: UKGAL / 8, qt: GAL / 4, uk_qt: UKGAL / 4, gal: GAL, uk_gal: UKGAL, "l*": 0.001, "L*": 0.001, "lt*": 0.001, barrel: GAL * 42, bushel: 2150.42 * IN ** 3, GRT: 100 * FT ** 3, regton: 100 * FT ** 3, MTON: 40 * FT ** 3, ...powers(3, LENGTHS) },
  area: { uk_acre: 4840 * YD ** 2, us_acre: SVMI ** 2 / 640, "ar*": 100, ha: 10000, Morgen: 2500, ...powers(2, LENGTHS) },
  information: { "bit*": 1, "byte*": 8 },
  speed: { admkn: (6080 * FT) / 3600, kn: NMI / 3600, "m/h*": 1 / 3600, "m/hr*": 1 / 3600, "m/s*": 1, "m/sec*": 1, mph: MI / 3600 },
  // to degrees Celsius and back
  temperature: Object.fromEntries([[["C", "cel"], 1, 0], [["F", "fah"], 1.8, 32], [["K*", "kel*"], 1, 273.15], [["Rank"], 1.8, 491.67], [["Reau"], 0.8, 0]].flatMap(([names, per, zero]) => names.map((n) => [n, { per, zero }]))),
};
const PREFIXES = { Y: 24, Z: 21, E: 18, P: 15, T: 12, G: 9, M: 6, k: 3, h: 2, da: 1, e: 1, d: -1, c: -2, m: -3, u: -6, n: -9, p: -12, f: -15, a: -18, z: -21, y: -24 };
const BINARY = ["ki", "Mi", "Gi", "Ti", "Pi", "Ei", "Zi", "Yi"];
const unitNames = new Map();
for (const [kind, list] of Object.entries(UNITS)) for (const [key, size] of Object.entries(list)) { const [name, power] = key.split("*"); unitNames.set(name, { kind, size, power: power === undefined ? 0 : Number(power || 1) }); }
// {kind, size, scale: what its prefix multiplies by} or null. A name that is a unit as it stands is that unit.
const known = new Map();
function unitOf(text) {
  if (!known.has(text)) { const u = findUnit(text.replace(/\^([23])$/, "$1")); if (!u) return null; known.set(text, u); }
  return known.get(text);
}
function findUnit(name) {
  const own = unitNames.get(name);
  if (own) return { ...own, scale: 1 };
  for (const [p, ten] of Object.entries(PREFIXES)) { const u = name.startsWith(p) && unitNames.get(name.slice(p.length)); if (u && u.power) return { ...u, scale: Number(`1e${ten * u.power}`) }; }
  const i = BINARY.indexOf(name.slice(0, 2)), u = i >= 0 && unitNames.get(name.slice(2));
  return u && u.kind === "information" ? { ...u, scale: 1024 ** (i + 1) } : null;
}
def("CONVERT", "value, from_unit, to_unit", "A number in one unit of measure as another, such as \"km\" to \"mi\".", lift(([v, f, t], X) => {
  const n = strict(v, X.locale), s1 = toStr(f, X.locale), s2 = toStr(t, X.locale);
  if (firstErr(n, s1, s2)) return firstErr(n, s1, s2);
  const a = unitOf(s1), b = unitOf(s2);
  if (!a || !b || a.kind !== b.kind) return E.NA;
  if (s1 === s2) return n;
  if (a.kind !== "temperature") return tidy(clean((n * a.scale * a.size) / (b.scale * b.size)));
  const c = (n * a.scale - a.size.zero) / a.size.per;
  return tidy(clean((c * b.size.per + b.size.zero) / b.scale));
}, 3));
