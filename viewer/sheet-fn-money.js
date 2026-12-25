// OpenRender sheets: functions for finance and databases. See sheet-values.js for what a function gets.

import { toSerial, fromSerial, roundTo } from "./sheet-format.js";
import { def, E, isErr, isRef, toArr, scalar, toNum, toStr, nums, lift, spread, finite, criterion, wild, day, addMonths } from "./sheet-values.js";

// ---------- arguments

// What each argument must be, one letter each, "=" and its default when it may be left out: n a number, i a whole number
// (cut off), z yes or no (1 or 0), d a date, b a day count basis (0 to 4), f coupons a year (1, 2 or 4).
const KIND = {
  n: (n) => n, i: Math.trunc, z: (n) => (n ? 1 : 0), d: (n) => day(Math.floor(n)),
  b: (n) => (n >= 0 && n < 5 ? Math.trunc(n) : E.NUM), f: (n) => ([1, 2, 4].includes(Math.trunc(n)) ? Math.trunc(n) : E.NUM),
};
// Defines a function of single values. strict: TRUE and FALSE are no numbers to it (Excel's bond and rate functions).
const maker = (strict) => (name, args, desc, kinds, fn, opts) => {
  const list = kinds.split(" ").map((k) => [k[0], k.length > 1 ? Number(k.slice(2)) : 0]);
  const one = lift((vals, X) => {
    const out = [];
    let bad = null;
    for (const [i, [kind, or]] of list.entries()) {
      const v = vals[i];
      const n = v === undefined ? or : strict && kind !== "z" && typeof v === "boolean" ? E.VALUE : toNum(v, X.locale);
      if (isErr(n)) return n;
      const x = KIND[kind](n);
      if (isErr(x)) bad ??= x;
      out.push(x);
    }
    const r = bad || fn(...out, X);
    return typeof r === "number" ? finite(r + 0) : r;
  }, list.length);
  // an argument left empty between commas takes its default; an empty cell is 0
  def(name, args, desc, (a, X) => one(list.map((_, i) => a[i] ?? undefined), X), opts);
};
const fin = maker(false), bond = maker(true);
const money = { shows: "currency" }, pct = { shows: "percent" };

// ---------- finding a rate

// The x above -1 nearest to x0 where f is 0: Newton's steps, and when they get nowhere, a walk out from x0 to the first
// change of sign and halving from there. At most some 400 calls of f; #NUM! when nothing is found.
function solve(f, x0) {
  if (!(x0 > -1)) return E.NUM;
  let x = x0, last = Infinity;
  for (let i = 0; i < 50; i++) {
    const y = f(x), h = 1e-6 * (1 + x);
    if (y === 0) return x;
    const to = x - (y * 2 * h) / (f(x + h) - f(x - h));
    if (!Number.isFinite(to)) break;
    if (to <= -1) { x = (x - 1) / 2; last = Infinity; continue; }
    const step = Math.abs(to - x) / (1 + x);
    if (step < 1e-14 || (step < 1e-9 && step >= last)) return Math.abs(to) < 1e-15 ? 0 : to;
    last = step; x = to;
  }
  // the walk goes over log(1 + x), evenly towards -1 and towards the very large
  const at = (u) => f(Math.expm1(u)), u0 = Math.log1p(x0), y0 = at(u0);
  const ends = [{ u: u0, y: y0, way: 1 }, { u: u0, y: y0, way: -1 }];
  for (let d = 0.01; d < 4; d *= 1.08) for (const e of ends) {
    const u = e.u + d * e.way, y = u > -30 && u < 60 ? at(u) : NaN;
    if (y * e.y < 0) {
      let a = e.u, b = u;
      for (let i = 0; i < 90; i++) { const m = (a + b) / 2; if (at(m) * e.y > 0) a = m; else b = m; }
      return Math.expm1((a + b) / 2);
    }
    if (!Number.isNaN(y)) { e.u = u; e.y = y; }
  }
  return E.NUM;
}

// ---------- loans and savings: pv, then pmt each period, then fv

const grow = (r, n) => Math.pow(1 + r, n);
// (1 + r)^n - 1, in full also where r is tiny
const gain = (r, n) => (Math.abs(r) < 1e-3 ? Math.expm1(n * Math.log1p(r)) : grow(r, n) - 1);
// What 1 paid each of n periods is worth after them and before them; due: paid at the start of each
const worthAfter = (r, n, due = 0) => (r === 0 ? n : (gain(r, n) / r) * (1 + r * due));
const worthBefore = (r, n, due = 0) => (r === 0 ? n : (-gain(r, -n) / r) * (1 + r * due));

const fv = (r, n, pmt, pv, due) => -(pv * grow(r, n) + pmt * worthAfter(r, n, due));
// The same sum two ways, so that neither a long loan nor a rate below 0 runs out of numbers
const pmt = (r, n, pv, fv, due) => (r < 0 ? -(pv * grow(r, n) + fv) / worthAfter(r, n, due) : -(pv + fv * grow(r, -n)) / worthBefore(r, n, due));
// fv after k of the n periods. At a high rate over many of them (12% where 1% a month was meant) that is a small difference
// of two huge numbers: there it is counted back from the payments still to come.
const owed = (r, k, n, p, pv, fv1) => (r > 0 && grow(r, k) > 1e4 ? fv1 * grow(r, k - n) + p * worthBefore(r, n - k) : fv(r, k, p, pv, 0));
const ipmt = (r, per, n, pv, fv1, due) => (per < 1 || per > n || n <= 0 ? E.NUM : due && per === 1 ? 0 : (r * owed(r, per - 1, n, pmt(r, n, pv, fv1, 0), pv, fv1)) / (due ? 1 + r : 1));

fin("PMT", "rate, nper, pv, [fv], [type]", "The payment each period for a loan or savings.", "n n n n=0 z=0", pmt, money);
fin("FV", "rate, nper, pmt, [pv], [type]", "What savings or a loan come to at the end.", "n n n n=0 z=0", fv, money);
fin("PV", "rate, nper, pmt, [fv], [type]", "What payments to come are worth today.", "n n n n=0 z=0", (r, n, p, fv, due) => -(fv * grow(r, -n) + p * worthBefore(r, n, due)), money);
fin("NPER", "rate, pmt, pv, [fv], [type]", "How many periods a loan or savings plan takes.", "n n n n=0 z=0", (r, p, pv, fv, due) => {
  if (r === 0) return p ? -(pv + fv) / p : E.NUM;
  const c = p * (1 + r * due);
  return Math.log((c - fv * r) / (c + pv * r)) / Math.log1p(r);
});
fin("RATE", "nper, pmt, pv, [fv], [type], [guess]", "The interest rate per period of a loan or savings.", "n n n n=0 z=0 n=0.1", (n, p, pv, fv1, due, guess) => {
  if (n <= 0) return E.NUM;
  const all = [p, pv, fv1];
  if (!all.some((x) => x > 0) || !all.some((x) => x < 0)) return E.NUM;
  return solve((r) => (r < 0 ? -fv(r, n, p, pv, due) + fv1 : pv + p * worthBefore(r, n, due) + fv1 * grow(r, -n)), guess);
}, pct);
fin("IPMT", "rate, per, nper, pv, [fv], [type]", "The interest part of one payment.", "n n n n n=0 z=0", ipmt, money);
fin("PPMT", "rate, per, nper, pv, [fv], [type]", "The part of one payment that pays off the loan.", "n n n n n=0 z=0", (r, per, n, pv, fv, due) => { const i = ipmt(r, per, n, pv, fv, due); return isErr(i) ? i : pmt(r, n, pv, fv, due) - i; }, money);
fin("ISPMT", "rate, per, nper, pv", "The interest of one period of a loan paid off in equal parts.", "n n n n", (r, per, n, pv) => (n === 0 ? E.DIV0 : pv * r * (per / n - 1)));
// Interest paid over periods s to e: what was paid less what came off the loan.
function cumulative(r, n, pv, from, to, type, interest) {
  const s = Math.ceil(from), e = Math.floor(to);
  if (r <= 0 || n <= 0 || pv <= 0 || from < 1 || to < 1 || from > to || to > n || (type !== 0 && type !== 1)) return E.NUM;
  const p = pmt(r, n, pv, 0, 0), k = type && s === 1 ? 2 : s, by = type ? 1 + r : 1;
  const int = k > e ? 0 : (p * (e - k + 1) - owed(r, k - 1, n, p, pv, 0) + owed(r, e, n, p, pv, 0)) / by;
  return interest ? int : s > e ? 0 : (p * (e - s + 1)) / by - int;
}
bond("CUMIPMT", "rate, nper, pv, start_period, end_period, type", "The interest paid between two periods.", "n n n n n i", (r, n, pv, s, e, t) => cumulative(r, n, pv, s, e, t, true), money);
bond("CUMPRINC", "rate, nper, pv, start_period, end_period, type", "The part of a loan paid off between two periods.", "n n n n n i", (r, n, pv, s, e, t) => cumulative(r, n, pv, s, e, t, false), money);

bond("EFFECT", "nominal_rate, npery", "The yearly rate with the interest on interest counted.", "n i", (r, n) => (r <= 0 || n < 1 ? E.NUM : gain(r / n, n)), pct);
bond("NOMINAL", "effect_rate, npery", "The yearly rate without the interest on interest.", "n i", (r, n) => (r <= 0 || n < 1 ? E.NUM : n * Math.expm1(Math.log1p(r) / n)), pct);
fin("PDURATION", "rate, pv, fv", "How many periods an amount needs to grow to another.", "n n n", (r, pv, fv) => (r <= 0 || pv <= 0 || fv <= 0 ? E.NUM : Math.log(fv / pv) / Math.log1p(r)));
fin("RRI", "nper, pv, fv", "The rate per period at which an amount grows to another.", "n n n", (n, pv, fv) => (n <= 0 ? E.NUM : fv === pv ? 0 : pv === 0 ? E.NUM : Math.pow(fv / pv, 1 / n) - 1), pct);

// $1.02 as 1 and 2/16, and back: the fraction's digits stand behind the point.
const inParts = (to) => (v, f) => {
  if (f < 0) return E.NUM;
  if (f === 0) return E.DIV0;
  const whole = Math.trunc(v), digits = 10 ** Math.ceil(Math.log10(f));
  return whole + (to ? ((v - whole) * f) / digits : ((v - whole) * digits) / f);
};
bond("DOLLARDE", "fractional_dollar, fraction", "A price in fractions (1.02 for 1 2/16) as a decimal number.", "n i", inParts(false));
bond("DOLLARFR", "decimal_dollar, fraction", "A decimal price in fractions (1.125 as 1.02 for 1 2/16).", "n i", inParts(true));

// ---------- cash flows

// The value of flows at rate r, up to a factor above 0: at the start, or at the end for a rate below 0 (so it stays finite).
function worth(flows, r) {
  let s = 0;
  if (r < 0) for (const x of flows) s = s * (1 + r) + x;
  else for (let i = flows.length - 1; i >= 0; i--) s = s / (1 + r) + flows[i];
  return s;
}
const bothSigns = (list) => list.some((x) => x > 0) && list.some((x) => x < 0);

def("NPV", "rate, value1, [value2, …]", "What cash flows at the end of each period are worth today.", spread((i) => i === 0, (a, X) => {
  const r = toNum(scalar(a[0], X), X.locale), list = isErr(r) ? r : nums(a.slice(1), X);
  if (isErr(list)) return list;
  if (r === -1) return E.DIV0;
  let s = 0;
  for (let i = list.length - 1; i >= 0; i--) s = (s + list[i]) / (1 + r);
  return finite(s);
}), { ...money, wide: true });
def("IRR", "values, [guess]", "The rate at which cash flows are worth nothing today.", spread((i) => i === 1, (a, X) => {
  const list = nums([a[0]], X), guess = a[1] == null ? 0.1 : toNum(scalar(a[1], X), X.locale);
  if (isErr(list)) return list;
  if (isErr(guess)) return guess;
  if (!bothSigns(list)) return E.NUM;
  const flows = list.slice(list.findIndex((x) => x !== 0));
  return solve((r) => { X.step(flows.length); return worth(flows, r); }, guess);
}), { ...pct, wide: true });
def("MIRR", "values, finance_rate, reinvest_rate", "The rate of return with a rate for what is borrowed and one for what is reinvested.", spread((i) => i > 0, (a, X) => {
  const list = nums([a[0]], X), [r, rr] = [a[1], a[2]].map((x) => toNum(scalar(x, X), X.locale)), n = list.length;
  for (const x of [list, r, rr]) if (isErr(x)) return x;
  if (!bothSigns(list) || r === -1 || rr === -1) return E.DIV0;
  let end = 0, start = 0;
  for (const x of list) end = end * (1 + rr) + Math.max(x, 0);
  for (let i = n - 1; i >= 0; i--) start = start / (1 + r) + Math.min(list[i], 0);
  return finite(Math.pow(end / -start, 1 / (n - 1)) - 1);
}), { ...pct, wide: true });

// The amounts and days XNPV and XIRR take: as many of each, text is no amount, a row empty in both is passed over.
function dated(values, dates, X) {
  const v = toArr(values, X).flat(), d = toArr(dates, X).flat(), out = [];
  X.step((v.length + d.length) * 5);
  const bad = v.find(isErr) || d.find(isErr);
  if (bad) return bad;
  if (v.length !== d.length) return E.NUM;
  for (let i = 0; i < v.length; i++) {
    if (v[i] == null && d[i] == null) continue;
    const x = v[i] ?? 0, on = typeof d[i] === "string" ? toNum(d[i], X.locale) : d[i] ?? 0;
    if (typeof x !== "number" || typeof on !== "number") return E.VALUE;
    out.push({ x, t: Math.floor(on) });
  }
  if (!out.length || out.some((o) => isErr(day(o.t)) || o.t < out[0].t)) return E.NUM;
  const first = out[0].t;
  for (const o of out) o.t = (o.t - first) / 365;
  return out;
}
def("XNPV", "rate, values, dates", "What cash flows on given days are worth on the first day.", spread((i) => i === 0, (a, X) => {
  const r = toNum(scalar(a[0], X), X.locale), list = isErr(r) ? r : dated(a[1], a[2], X);
  if (isErr(list)) return list;
  return r < 0 ? E.NUM : finite(list.reduce((s, { x, t }) => s + x * grow(r, -t), 0));
}), { ...money, wide: true });
def("XIRR", "values, dates, [guess]", "The yearly rate of return of cash flows on given days.", spread((i) => i === 2, (a, X) => {
  const list = dated(a[0], a[1], X), guess = a[2] == null ? 0.1 : toNum(scalar(a[2], X), X.locale);
  if (isErr(list)) return list;
  if (isErr(guess)) return guess;
  if (!bothSigns(list.map((o) => o.x))) return E.NUM;
  const end = list.reduce((m, o) => Math.max(m, o.t), 0);
  return solve((r) => { X.step(list.length); const L = Math.log1p(r); return list.reduce((s, { x, t }) => s + x * Math.exp((r < 0 ? end - t : -t) * L), 0); }, guess);
}), { ...pct, wide: true });
def("FVSCHEDULE", "principal, schedule", "What an amount grows to at a list of rates.", spread((i) => i === 0, (a, X) => {
  let s = toNum(scalar(a[0], X), X.locale);
  if (isErr(s)) return s;
  for (const row of toArr(a[1], X)) for (const v of row) {
    if (isErr(v)) return v;
    if (v != null && typeof v !== "number") return E.VALUE;
    s *= 1 + (v ?? 0);
  }
  return finite(s);
}), { wide: true });

// ---------- what a thing loses in value

fin("SLN", "cost, salvage, life", "The loss of value each period, the same every time.", "n n n", (cost, rest, life) => (life === 0 ? E.DIV0 : (cost - rest) / life), money);
fin("SYD", "cost, salvage, life, per", "The loss of value in one period, by the sum of the years' digits.", "n n n n", (cost, rest, life, per) => (rest < 0 || life <= 0 || per <= 0 || per > life ? E.NUM : ((cost - rest) * (life - per + 1) * 2) / (life * (life + 1))), money);
fin("DB", "cost, salvage, life, period, [month]", "The loss of value in one period at a fixed rate of what is left.", "n n n n n=12", (cost, rest, life, per, month) => {
  if (cost < 0 || rest < 0 || life <= 0 || per <= 0 || month <= 0 || month > 12 || per > (month < 12 ? life + 1 : life)) return E.NUM;
  if (cost === 0) return 0;
  const rate = roundTo(1 - Math.pow(rest / cost, 1 / life), 3, "half"), first = (cost * rate * month) / 12;
  if (per < 2) return first;
  return (cost - first) * Math.pow(1 - rate, Math.floor(per) - 2) * rate * (per > life ? (12 - month) / 12 : 1);
}, money);
// one period at factor times the even rate, never below the salvage value
function declining(cost, rest, life, per, factor) {
  const rate = Math.min(1, factor / life), left = cost * Math.pow(1 - rate, per - 1);
  return Math.max(0, Math.min(left * rate, left - rest));
}
fin("DDB", "cost, salvage, life, period, [factor]", "The loss of value in one period, double-declining or at another factor.", "n n n n n=2", (cost, rest, life, per, factor) => {
  if (cost < 0 || rest < 0 || life <= 0 || per <= 0 || per > life || factor <= 0) return E.NUM;
  return declining(cost, rest, life, Math.max(1, per), factor);
}, money);
// The loss over the first n periods (the last may be a part) of a thing with some life left; from the period where even
// parts of the rest are more, those.
function switching(cost, rest, life, lifeLeft, n, factor, X) {
  const rate = Math.min(1, factor / life);
  let left = cost;
  X.step(Math.ceil(n));
  for (let i = 0; i < n; i++) {
    const down = Math.max(0, Math.min(left * rate, left - rest)), even = (left - rest) / (lifeLeft - i);
    if (even > down) return cost - left + even * (n - i);
    left -= down * Math.min(1, n - i);
  }
  return cost - left;
}
fin("VDB", "cost, salvage, life, start_period, end_period, [factor], [no_switch]", "The loss of value between two periods, declining and then even.", "n n n n n n=2 z=0", (cost, rest, life, start, end, factor, only, X) => {
  if (cost < 0 || rest < 0 || life <= 0 || start < 0 || end < start || end > life || factor <= 0) return E.NUM;
  if (only) {
    // the loss up to a time: whole periods, and a part of the next
    const upTo = (t) => { const n = Math.floor(t), rate = Math.min(1, factor / life), left = Math.max(Math.min(cost, rest), cost * Math.pow(1 - rate, n)); return cost - left + (t > n ? (t - n) * Math.max(0, Math.min(left * rate, left - rest)) : 0); };
    return upTo(end) - upTo(start);
  }
  // as Excel: the periods are counted from the start, also when it falls inside one
  return switching(cost - switching(cost, rest, life, life, start, factor, X), rest, life, life - start, end - start, factor, X);
}, money);

// The French ones. The first period is the part of a year from the purchase on; a 29 February counts as the 28th.
function firstYear(cost, bought, until, rate, b) {
  const { y } = fromSerial(bought), feb = (n) => { const t = fromSerial(n); return (b === 1 || b === 3) && t.m === 2 && t.d === 29 ? n - 1 : n; };
  return (between(feb(bought), feb(until), b) / (b === 1 ? (leap(y) ? 366 : 365) : b === 3 ? 365 : 360)) * rate * cost;
}
const french = (fn) => (cost, bought, until, rest, per, rate, b, X) => (cost < 0 || rest < 0 || rest > cost || per < 0 || rate <= 0 || bought > until || b === 2 ? E.NUM : cost === rest || per > Math.ceil(1 / rate) ? 0 : fn(cost, bought, until, rest, per, rate, b, X));
bond("AMORLINC", "cost, date_purchased, first_period, salvage, period, rate, [basis]", "The loss of value in one accounting period, even, the French way.", "n d d n n n b=0", french((cost, bought, until, rest, per, rate, b) => {
  const first = Math.min(firstYear(cost, bought, until, rate, b) || cost * rate, cost - rest);
  return per === 0 ? first : per < 1 ? cost * rate : Math.max(0, Math.min(cost * rate, cost - rest - first - (Math.floor(per) - 1) * cost * rate));
}));
bond("AMORDEGRC", "cost, date_purchased, first_period, salvage, period, rate, [basis]", "The loss of value in one accounting period, declining, the French way.", "n d d n n n b=0", french((cost, bought, until, rest, per, rate, b, X) => {
  const years = 1 / rate;
  if (years < 3 || (years > 4 && years < 5)) return E.NUM;
  const whole = (n) => roundTo(roundTo(n, 13, "half"), 0, "half"), n = Math.ceil(years);
  const by = rate * (n <= 4 ? 1.5 : n <= 6 ? 2 : 2.5), part = firstYear(cost, bought, until, by, b), life = part ? n + 1 : n;
  let loss = whole(Math.min(part || cost * by, cost - rest)), left = cost - loss;
  X.step(per);
  if (per > 0 && per < 1) return 0;
  // half of what is left in the last year but one, all of it in the last
  for (let i = 1; i <= per; i++) { loss = left < rest ? 0 : i < life - 3 ? left * by : i === life - 3 ? left / 2 : left; left -= loss; }
  return whole(loss);
}));

// ---------- days and coupons

const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const isEnd = (n) => fromSerial(n + 1).d === 1;
// Days between two dates with months of 30 days, the American way. full: both days are ends of a coupon period.
function days30(a, b, full = false) {
  const s = fromSerial(a), e = fromSerial(b), sFeb = s.m === 2 && isEnd(a);
  let d1 = s.d, d2 = e.d;
  if (e.m === 2 && isEnd(b) && (sFeb || full)) d2 = 30;
  if (d2 === 31 && (d1 >= 30 || full)) d2 = 30;
  if (d1 === 31 || sFeb) d1 = 30;
  return (e.y - s.y) * 360 + (e.m - s.m) * 30 + d2 - d1;
}
function days30e(a, b) { const s = fromSerial(a), e = fromSerial(b); return (e.y - s.y) * 360 + (e.m - s.m) * 30 + Math.min(e.d, 30) - Math.min(s.d, 30); }
const between = (a, b, basis) => (basis === 0 ? days30(a, b) : basis === 4 ? days30e(a, b) : b - a);
// The days in the year that the days between two dates are measured by.
function yearDays(a, b, basis) {
  if (basis !== 1) return basis === 3 ? 365 : 360;
  const s = fromSerial(a), e = fromSerial(b);
  if (e.y > s.y + 1 || (e.y === s.y + 1 && (e.m > s.m || (e.m === s.m && e.d > s.d)))) return (toSerial(e.y + 1, 1, 1) - toSerial(s.y, 1, 1)) / (e.y - s.y + 1);
  if (s.y === e.y) return leap(s.y) ? 366 : 365;
  // within a year, over new year: is there a 29 February in it
  return (leap(s.y) && s.m <= 2) || (leap(e.y) && (e.m > 2 || (e.m === 2 && e.d === 29))) ? 366 : 365;
}
const years = (a, b, basis) => between(a, b, basis) / yearDays(a, b, basis);
bond("YEARFRAC", "start_date, end_date, [basis]", "The years between two dates, with a fraction.", "d d b=0", (a, b, basis) => (a === b ? 0 : years(Math.min(a, b), Math.max(a, b), basis)));

// k coupon periods from a date; from the last day of a month to the last day of another
function hop(from, months, end = isEnd(from)) { const n = addMonths(from, months); if (!end) return n; const t = fromSerial(n); return toSerial(t.y, t.m + 1, 0); }
// The coupon dates around a day, counted back from the last one: {prev (on or before the day), next, n (how many to come)}.
function coupons(on, last, f) {
  const a = fromSerial(on), b = fromSerial(last), m = 12 / f, at = (k) => hop(last, -k * m);
  let n = Math.max(1, Math.floor(((b.y - a.y) * 12 + b.m - a.m) / m));
  while (at(n) > on) n++;
  while (n > 1 && at(n - 1) <= on) n--;
  return { prev: at(n), next: at(n - 1), n };
}
const periodDays = (c, f, b) => (b === 1 ? c.next - c.prev : (b === 3 ? 365 : 360) / f);
const coup = (name, desc, fn, opts) => bond(name, "settlement, maturity, frequency, [basis]", desc, "d d f b=0", (s, m, f, b) => (s >= m ? E.NUM : fn(coupons(s, m, f), s, f, b)), opts);
coup("COUPPCD", "The last coupon date before the settlement date.", (c) => day(c.prev), { shows: "date" });
coup("COUPNCD", "The next coupon date after the settlement date.", (c) => c.next, { shows: "date" });
coup("COUPNUM", "How many coupons are paid between settlement and maturity.", (c) => c.n);
coup("COUPDAYS", "The days in the coupon period with the settlement date.", (c, s, f, b) => periodDays(c, f, b));
coup("COUPDAYBS", "The days from the start of the coupon period to the settlement date.", (c, s, f, b) => between(c.prev, s, b));
coup("COUPDAYSNC", "The days from the settlement date to the next coupon.", (c, s, f, b) => (b === 0 ? days30(c.prev, c.next, true) - days30(c.prev, s) : between(s, c.next, b)));

// ---------- bonds and bills

bond("ACCRINTM", "issue, settlement, rate, par, [basis]", "The interest so far of a bond that pays it at maturity.", "d d n n=1000 b=0", (issue, s, rate, par, b) => (rate <= 0 || par <= 0 || issue >= s ? E.NUM : par * rate * years(issue, s, b)));
bond("ACCRINT", "issue, first_interest, settlement, rate, par, frequency, [basis], [calc_method]", "The interest so far of a bond that pays it every period.", "d d d n n=1000 f b=0 z=1", (issue, first, s, rate, par, f, b, all, X) => {
  if (rate <= 0 || par <= 0 || issue >= s) return E.NUM;
  const m = 12 / f, at = (k) => hop(first, k * m);
  if (!all && s > first) issue = Math.max(issue, first);
  // the coupon period of the settlement date, or the one before the first coupon; then each one back to the issue
  let k = -1;
  if (s > first) k = Math.max(0, Math.floor((s - first) / (31 * m)));
  while (s > first && at(k + 1) <= s) k++;
  let from = at(k), n = between(Math.max(issue, from), s, b) / periodDays({ prev: from, next: at(k + 1) }, f, b);
  X.step(Math.max(0, ((from - issue) / 365) * f));
  for (; all && from > issue; from = at(--k)) {
    const prev = at(k - 1), begin = Math.max(issue, prev), whole = issue <= prev;
    n += whole ? 1 : b === 0 ? days30(begin, from) / days30(prev, from, true) : between(begin, from, b) / (b === 2 ? days30(prev, from) : b === 3 ? 365 / f : between(prev, from, b));
  }
  return ((par * rate) / f) * n;
});

const ahead = (fn) => (s, m, x, y, b) => (s >= m || x <= 0 || y <= 0 ? E.NUM : fn(x, y, years(s, m, b)));
bond("DISC", "settlement, maturity, pr, redemption, [basis]", "The discount rate of a security.", "d d n n b=0", ahead((pr, red, t) => (red - pr) / red / t));
bond("INTRATE", "settlement, maturity, investment, redemption, [basis]", "The interest rate of a fully invested security.", "d d n n b=0", ahead((paid, red, t) => (red - paid) / paid / t));
bond("RECEIVED", "settlement, maturity, investment, discount, [basis]", "What a fully invested security pays at maturity.", "d d n n b=0", ahead((paid, disc, t) => (disc * t >= 1 ? E.NUM : paid / (1 - disc * t))));
bond("PRICEDISC", "settlement, maturity, discount, redemption, [basis]", "The price per 100 of a discounted security.", "d d n n b=0", ahead((disc, red, t) => red - disc * red * t));
bond("YIELDDISC", "settlement, maturity, pr, redemption, [basis]", "The yearly yield of a discounted security.", "d d n n b=0", ahead((pr, red, t) => (red - pr) / pr / t));

// Interest paid at maturity: the parts of a year from issue to maturity and to settlement, both by the same year.
const atEnd = (low, fn) => (s, m, issue, rate, x, b) => {
  if (s >= m || issue >= s || rate < 0 || x < 0 || (low && x === 0)) return E.NUM;
  const y = yearDays(issue, s, b), whole = between(issue, m, b) / y, past = between(issue, s, b) / y;
  return fn(rate, x, whole, past);
};
bond("PRICEMAT", "settlement, maturity, issue, rate, yld, [basis]", "The price per 100 of a security that pays its interest at maturity.", "d d d n n b=0", atEnd(false, (rate, yld, whole, past) => (100 + 100 * rate * whole) / (1 + (whole - past) * yld) - 100 * rate * past));
bond("YIELDMAT", "settlement, maturity, issue, rate, pr, [basis]", "The yearly yield of a security that pays its interest at maturity.", "d d d n n b=0", atEnd(true, (rate, pr, whole, past) => ((1 + rate * whole) / (pr / 100 + rate * past) - 1) / (whole - past)));

// A bill runs a year at most.
const bill = (fn) => (s, m, x) => (s >= m || m > addMonths(s, 12) || x <= 0 ? E.NUM : fn(x, m - s));
bond("TBILLPRICE", "settlement, maturity, discount", "The price per 100 of a Treasury bill.", "d d n", bill((disc, n) => { const p = 100 * (1 - (disc * n) / 360); return p <= 0 ? E.NUM : p; }));
bond("TBILLYIELD", "settlement, maturity, pr", "The yield of a Treasury bill.", "d d n", bill((pr, n) => ((100 - pr) / pr) * (360 / n)));
bond("TBILLEQ", "settlement, maturity, discount", "The yield of a Treasury bill as a bond would state it.", "d d n", bill((disc, n) => {
  if (n <= 182) return disc * n >= 360 ? E.NUM : (365 * disc) / (360 - disc * n);
  // above half a year a bond would pay a coupon in between
  const p = 1 - (disc * n) / 360, t = n / (n === 366 ? 366 : 365);
  return p <= 0 ? E.NUM : (2 * (Math.sqrt(t * t - (2 * t - 1) * (1 - 1 / p)) - t)) / (2 * t - 1);
}));

// A price per 100 at g, the yield per coupon period. w: the part of the period still to go.
function priceAt(g, { n, w, cpn, red }) {
  const past = cpn * (1 - w);
  if (n === 1) return (red + cpn) / (1 + w * g) - past;
  return red * grow(g, 1 - n - w) + cpn * grow(g, 1 - w) * worthBefore(g, n) - past;
}
function terms(s, m, rate, red, f, b) {
  const c = coupons(s, m, f);
  return { n: c.n, w: 1 - between(c.prev, s, b) / periodDays(c, f, b), cpn: (100 * rate) / f, red };
}
const COUPON = "frequency, [basis]";
bond("PRICE", `settlement, maturity, rate, yld, redemption, ${COUPON}`, "The price per 100 of a bond with regular coupons.", "d d n n n f b=0", (s, m, rate, yld, red, f, b) => (s >= m || rate < 0 || yld < 0 || red <= 0 ? E.NUM : priceAt(yld / f, terms(s, m, rate, red, f, b))));
bond("YIELD", `settlement, maturity, rate, pr, redemption, ${COUPON}`, "The yearly yield of a bond with regular coupons.", "d d n n n f b=0", (s, m, rate, pr, red, f, b) => {
  if (s >= m || rate < 0 || pr <= 0 || red <= 0) return E.NUM;
  const t = terms(s, m, rate, red, f, b);
  const g = t.n === 1 ? ((red + t.cpn) / (pr + t.cpn * (1 - t.w)) - 1) / t.w : solve((x) => priceAt(x, t) - pr, 0.05 / f);
  return isErr(g) ? g : g * f;
});
function duration(s, m, rate, yld, f, b, X) {
  if (s >= m || rate < 0 || yld < 0) return E.NUM;
  const { n, w, cpn } = terms(s, m, rate, 100, f, b), v = 1 / (1 + yld / f);
  let sum = 0, all = 0, k = Math.pow(v, w);
  X.step(n);
  for (let i = 0; i < n; i++, k *= v) { const x = (cpn + (i === n - 1 ? 100 : 0)) * k; sum += x * (i + w); all += x; }
  return sum / all / f;
}
bond("DURATION", `settlement, maturity, coupon, yld, ${COUPON}`, "How long, on average, a bond takes to pay back, in years.", "d d n n f b=0", duration);
bond("MDURATION", `settlement, maturity, coupon, yld, ${COUPON}`, "How much a bond's price moves with its yield (modified duration).", "d d n n f b=0", (s, m, rate, yld, f, b, X) => { const d = duration(s, m, rate, yld, f, b, X); return isErr(d) ? d : d / (1 + yld / f); });

// The whole coupon periods from a day to a first coupon, as Excel counts them for a long first period: when the coupon
// falls on the last day of a month the count runs from the end of the day's month, with that piece as one more.
function wholePeriods(on, first, m) {
  const t = fromSerial(first), end = isEnd(first) || (t.m !== 2 && t.d > 28 && isEnd(on));
  let d = hop(on, 0, end), n = on < d ? 1 : 0;
  while ((d = hop(d, m, end)) < first) n++;
  return n;
}
// Bonds whose first period is shorter or longer than the others. As in Excel, the dates of an odd period are counted
// each from the one before: 31 May, 28 February, 28 November. Gives the price as a function of g.
function oddFirst(s, m, issue, first, rate, red, f, b, X) {
  if (!(m > first && first > s && s > issue) || rate < 0 || red <= 0 || coupons(first, m, f).prev !== first) return E.NUM;
  const cpn = (100 * rate) / f, c = coupons(s, first, f), E1 = periodDays(c, f, b), n = coupons(first, m, f).n;
  let paid = between(issue, first, b) / E1, past = between(issue, s, b) / E1, w = between(s, first, b) / E1;
  if (paid >= 1) {
    // longer: period by period, back from the first coupon to the issue
    const k = coupons(issue, first, f).n;
    paid = past = 0;
    X.step(k);
    for (let i = 0, to = first, from; i < k; i++, to = from) {
      from = addMonths(to, -12 / f);
      const len = b === 1 ? to - from : E1;
      paid += i < k - 1 ? 1 : between(issue, to, b) / len;
      past += Math.max(0, between(Math.max(issue, from), Math.min(s, to), b)) / len;
    }
    w = wholePeriods(s, first, 12 / f) + (b === 2 || b === 3 ? between(s, c.next, b) / E1 : 1 - between(c.prev, s, b) / E1);
  }
  return (g) => grow(g, -w) * (red * grow(g, -n) + cpn * (paid + worthBefore(g, n))) - cpn * past;
}
const ODDF = "settlement, maturity, issue, first_coupon, rate";
bond("ODDFPRICE", `${ODDF}, yld, redemption, ${COUPON}`, "The price per 100 of a bond with an odd first period.", "d d d d n n n f b=0", (s, m, issue, first, rate, yld, red, f, b, X) => {
  const at = yld < 0 ? E.NUM : oddFirst(s, m, issue, first, rate, red, f, b, X);
  return isErr(at) ? at : at(yld / f);
});
bond("ODDFYIELD", `${ODDF}, pr, redemption, ${COUPON}`, "The yield of a bond with an odd first period.", "d d d d n n n f b=0", (s, m, issue, first, rate, pr, red, f, b, X) => {
  const at = pr <= 0 ? E.NUM : oddFirst(s, m, issue, first, rate, red, f, b, X);
  const g = isErr(at) ? at : solve((x) => at(x) - pr, 0.05 / f);
  return isErr(g) ? g : g * f;
});

// An odd last period: in periods, the interest it pays, what of it is past, and what is to go, then fn gives the result.
const oddLast = (fn) => (s, m, last, rate, x, red, f, b, X) => {
  if (!(m > s && s > last) || rate < 0 || x < 0 || red <= 0) return E.NUM;
  const n = coupons(last, m, f).n;
  let all = 0, past = 0, left = 0;
  X.step(n);
  for (let i = 0, from = last, to; i < n; i++, from = to) {
    to = addMonths(from, 12 / f);
    const days = (p, q) => Math.max(0, b === 0 ? days30(p, q, true) : between(p, q, b)), len = days(from, to), part = i < n - 1 ? len : days(from, m);
    all += part / len;
    past += (to < s ? part : from < s ? between(from, s, b) : 0) / len;
    left += Math.max(0, between(Math.max(s, from), Math.min(m, to), b)) / len;
  }
  const cpn = (100 * rate) / f;
  return fn(red + cpn * all, cpn * past, left / f, x);
};
bond("ODDLPRICE", `settlement, maturity, last_interest, rate, yld, redemption, ${COUPON}`, "The price per 100 of a bond with an odd last period.", "d d d n n n f b=0", oddLast((end, past, t, yld) => end / (1 + t * yld) - past));
bond("ODDLYIELD", `settlement, maturity, last_interest, rate, pr, redemption, ${COUPON}`, "The yield of a bond with an odd last period.", "d d d n n n f b=0", oddLast((end, past, t, pr) => (end / (pr + past) - 1) / t));

// ---------- databases: a range with a header row, a field, and a range of criteria under headers of their own

const low = (v) => toStr(v).toString().trim().toLowerCase();
// Plain text asks for cells that begin with it; what reads as a number, a date or a condition is as in COUNTIF.
function dbTest(c, locale) {
  if (typeof c === "string" && !/^[<>=]/.test(c) && !/^(true|false|#.*)$/i.test(c) && isErr(toNum(c, locale))) { const re = wild(c + "*"); return (v) => typeof v === "string" && re.test(v); }
  return criterion(c, locale);
}
// The field's cells in the records that meet the criteria, or an error. No field: a 1 for each record.
function picked(a, X, noField) {
  const [head, ...rows] = toArr(a[0], X), heads = head.map(low), f = scalar(a[1], X), [names, ...asks] = toArr(a[2], X);
  let col = -1;
  if (isErr(f)) return f;
  if (typeof f === "number") col = Math.trunc(f) - 1;
  else if (typeof f === "string" && f !== "") col = heads.indexOf(low(f));
  if (f == null && noField) col = null;
  else if (!(col >= 0 && col < heads.length)) return E.VALUE;
  if (!asks.length) return E.VALUE;
  const any = [], under = new Map(heads.map((h, i) => [h, i]).reverse()), where = names.map((n) => (n == null ? -1 : under.get(low(n)) ?? -1));
  for (const [r, ask] of asks.entries()) {
    const all = [];
    for (const [i, c] of ask.entries()) {
      if (c == null || c === "") continue;
      const at = where[i];
      if (at >= 0) { const test = dbTest(c, X.locale); all.push((row) => test(row[at])); continue; }
      // under a header the database doesn't have: a condition, TRUE or FALSE for every record. One that looks at the
      // first record (=C7>10) Excel works out again for each; that can't be done here, so it is an error, not a guess
      if (isErr(c)) return c;
      const own = isRef(a[2]) && X.formulaAt(a[2].sheet, a[2].r1 + 1 + r, a[2].c1 + i);
      if (own && /(^|[^\w$.])\$?[A-Z]{1,3}\d+(?![\w(])/i.test(own.replace(/"[^"]*"/g, ""))) return E.VALUE;
      if (!c || typeof c === "string") all.push(() => false);
    }
    any.push(all);
  }
  X.step(rows.length * any.reduce((n, all) => n + all.length + 1, 0));
  const hit = any.some((all) => !all.length) ? rows : rows.filter((row) => any.some((all) => all.every((test) => test(row))));
  return hit.map((row) => (col === null ? 1 : row[col]));
}
const db = (name, desc, fn, kind = "numbers") => def(name, "database, field, criteria", desc, spread((i) => i === 1, (a, X) => {
  const list = picked(a, X, kind === "count");
  if (isErr(list)) return list;
  if (kind !== "numbers") return fn(list);
  const bad = list.find(isErr);
  if (bad) return bad;
  const r = fn(list.filter((v) => typeof v === "number"));
  return isErr(r) ? r : finite(r);
}), { wide: true });
const sum = (n) => n.reduce((s, x) => s + x, 0);
// the squared distances from the mean
const off = (n) => { const m = sum(n) / n.length; return n.reduce((s, x) => s + (x - m) ** 2, 0); };
db("DSUM", "Adds a field of the records that meet the criteria.", sum);
db("DAVERAGE", "The mean of a field in the records that meet the criteria.", (n) => (n.length ? sum(n) / n.length : E.DIV0));
db("DCOUNT", "Counts the numbers in a field of the records that meet the criteria.", (v) => v.filter((x) => typeof x === "number").length, "count");
db("DCOUNTA", "Counts the cells with something in a field of the records that meet the criteria.", (v) => v.filter((x) => x != null).length, "count");
db("DGET", "The one value of a field in the record that meets the criteria.", (v) => (v.length ? (v.length > 1 ? E.NUM : v[0]) : E.VALUE), "value");
db("DMAX", "The largest number of a field in the records that meet the criteria.", (n) => n.reduce((a, b) => Math.max(a, b), n[0] ?? 0));
db("DMIN", "The smallest number of a field in the records that meet the criteria.", (n) => n.reduce((a, b) => Math.min(a, b), n[0] ?? 0));
db("DPRODUCT", "Multiplies a field of the records that meet the criteria.", (n) => (n.length ? n.reduce((a, b) => a * b, 1) : 0));
db("DSTDEV", "The standard deviation of a field in the records, as a sample.", (n) => (n.length > 1 ? Math.sqrt(off(n) / (n.length - 1)) : E.DIV0));
db("DSTDEVP", "The standard deviation of a field in the records, as all there are.", (n) => (n.length ? Math.sqrt(off(n) / n.length) : E.DIV0));
db("DVAR", "The variance of a field in the records, as a sample.", (n) => (n.length > 1 ? off(n) / (n.length - 1) : E.DIV0));
db("DVARP", "The variance of a field in the records, as all there are.", (n) => (n.length ? off(n) / n.length : E.DIV0));
