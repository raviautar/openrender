// OpenRender sheets: functions that make and call functions (LET, LAMBDA, MAP), that find cells (OFFSET, INDIRECT), and
// for logic and information. See sheet-values.js for what a function gets.

import { colName, MAX_ROWS, MAX_COLS, sheetRef } from "./sheet-formula.js";
import { dateKind, isPercentFormat } from "./sheet-format.js";
import { F, def, E, isErr, isRef, isArr, Ref, Lambda, toArr, scalar, toNum, toStr, toBool, many, lift, firstErr, compareValues, pick } from "./sheet-values.js";

const whole = (v, X) => { const n = toNum(scalar(v, X), X.locale); return isErr(n) ? n : Math.trunc(n); };
// What a LAMBDA gives for one item: one value.
const one = (v, X) => { if (isRef(v)) return v.single ? X.cellOf(v) : E.CALC; if (isArr(v)) return v.length === 1 && v[0].length === 1 ? v[0][0] : E.CALC; return v instanceof Lambda ? E.CALC : v; };
const fnOf = (f) => (isErr(f) ? f : f instanceof Lambda ? null : E.VALUE);

// ---------- functions made of functions

// The engine works these three out itself: they make names.
def("LET", "name1, value1, calculation, [name2, value2, …]", "Gives names to values, then uses them in a calculation.", () => E.VALUE, { count: [3, Infinity] });
def("LAMBDA", "[parameter1, parameter2, …], calculation", "Makes a function of your own: =LAMBDA(x, x*2)(5) is 10.", () => E.VALUE, { count: [1, Infinity] });
def("ISOMITTED", "argument", "TRUE when a LAMBDA was called without this argument.", () => false);

def("MAP", "array1, [array2, …], lambda", "Each value put through a LAMBDA.", (a, X) => {
  const fn = a.at(-1), bad = fnOf(fn); if (bad) return bad;
  const arrs = a.slice(0, -1).map((x) => toArr(x, X)), R = Math.max(...arrs.map((x) => x.length)), C = Math.max(...arrs.map((x) => x[0]?.length || 0));
  X.step(R * C);
  return Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => one(X.call(fn, arrs.map((x) => pick(x, r, c))), X)));
}, { count: [2, Infinity] });
const fold = (keep) => (a, X) => {
  const fn = a.at(-1), bad = fnOf(fn); if (bad) return bad;
  const t = toArr(a.length > 2 ? a[1] : a[0], X);
  let acc = a.length > 2 && a[0] !== null ? a[0] : undefined;
  const out = [];
  for (const row of t) {
    const line = [];
    for (const v of row) {
      if (acc === undefined) acc = v; else acc = X.call(fn, [acc, v]);
      if (keep) line.push((acc = one(acc, X)));
    }
    out.push(line);
  }
  return keep ? out : acc ?? null;
};
def("REDUCE", "[initial_value], array, lambda", "One value from many: a LAMBDA takes the result so far and the next value.", fold(false), { wide: true, count: [2, 3] });
def("SCAN", "[initial_value], array, lambda", "The results so far, one for each value.", fold(true), { wide: true, count: [2, 3] });
def("BYROW", "array, lambda", "Each row put through a LAMBDA, one result per row.", (a, X) => {
  const bad = fnOf(a[1]); if (bad) return bad;
  return toArr(a[0], X).map((row, r) => [one(X.call(a[1], [isRef(a[0]) ? new Ref(a[0].sheet, a[0].r1 + r, a[0].c1, a[0].r1 + r, a[0].c2) : [row]]), X)]);
});
def("BYCOL", "array, lambda", "Each column put through a LAMBDA, one result per column.", (a, X) => {
  const bad = fnOf(a[1]); if (bad) return bad;
  const t = toArr(a[0], X);
  return [(t[0] || []).map((_, c) => one(X.call(a[1], [isRef(a[0]) ? new Ref(a[0].sheet, a[0].r1, a[0].c1 + c, a[0].r2, a[0].c1 + c) : t.map((row) => [row[c]])]), X))];
});
def("MAKEARRAY", "rows, columns, lambda", "A grid made by a LAMBDA that gets each row and column number.", (a, X) => {
  const R = whole(a[0], X), C = whole(a[1], X), bad = firstErr(R, C) || fnOf(a[2]); if (bad) return bad;
  if (R < 1 || C < 1 || R * C > 1e6) return E.VALUE;
  X.step(R * C);
  return Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => one(X.call(a[2], [r + 1, c + 1]), X)));
});

// GROUPBY and PIVOTBY: a summary of values by the rows (and columns) they belong to.
const keyOf = (row) => JSON.stringify(row.map((v) => (typeof v === "string" ? v.toLowerCase() : isErr(v) ? v.error : v)));
function grouped(t) {
  const at = new Map(), list = [];
  t.forEach((row, i) => { const k = keyOf(row); let g = at.get(k); if (!g) { at.set(k, (g = { key: row, rows: [] })); list.push(g); } g.rows.push(i); });
  return list;
}
// [1, 2] or -2 -> [[0, 1], [1, -1]...]
const ordersOf = (v, X) => (v == null ? [] : toArr(v, X).flat().map((x) => toNum(x)).filter((k) => !isErr(k) && k).map((k) => [Math.abs(Math.trunc(k)) - 1, k < 0 ? -1 : 1]));
// The groups in order, with their totals between them: [{key, idx, out, deep}], deep: of how many fields
// a total is (the grand total of 0). Each field sorts inside the one before
// it, so a group's rows stay together: a group goes by its name, or by its own totals where a value column is asked for.
// depth: 0 no totals, 1 a grand total, 2 the groups' of the first field as well, 3 of the second too; below 0 above them.
// flat: the fields have no hierarchy, the rows sort as rows.
function arranged(groups, n, order, depth, work, rows, flat) {
  const out = (g) => (g.out ||= work(g.idx)), levels = Math.min(Math.abs(depth) - 1, n - 1);
  const by = (cols) => (x, y) => {
    for (const [c, dir] of order) if (c >= n || cols.includes(c)) { const k = dir * (c < n ? compareValues(x.key[c], y.key[c]) : compareValues(out(x)[c - n], out(y)[c - n])); if (k) return k; }
    for (const c of cols) { const k = compareValues(x.key[c], y.key[c]); if (k) return k; }
    return 0;
  };
  const total = (label, idx) => ({ key: [...label, ...Array(n - label.length).fill("")], idx, deep: label.length });
  const level = (list, l) => {
    if (l === n - 1) return list.sort(by([l]));
    const inner = grouped(list.map((g) => [g.key[l]])).map((g) => { const own = g.rows.map((i) => list[i]); return { key: own[0].key, own, idx: own.length > 1 ? own.flatMap((x) => x.idx) : own[0].idx }; });
    return inner.sort(by([l])).flatMap((g) => {
      const lines = level(g.own, l + 1);
      if (l >= levels) return lines;
      const sub = { ...total(g.key.slice(0, l + 1), g.idx), out: g.out };
      return depth < 0 ? [sub, ...lines] : [...lines, sub];
    });
  };
  const lines = flat ? groups.sort(by(Array.from({ length: n }, (_, c) => c))) : level(groups, 0);
  const all = depth ? { ...total([levels > 0 && !flat ? "Grand Total" : "Total"], rows), deep: 0 } : null;
  return !all ? lines : depth < 0 ? [all, ...lines] : [...lines, all];
}
// how deep the totals go: where nothing is asked, as deep as the groups of the first field
const depthOf = (v, n, flat, X) => (v == null ? (n > 1 && !flat ? 2 : 1) : whole(v, X));
const anyText = (t) => t[0]?.some((v) => typeof v === "string") && t.slice(1).some((row) => row.some((v) => typeof v === "number"));
// What is worked out for each group: one function, or several beside each other (HSTACK) or under each other (VSTACK, down),
// with their names; a second row or column of texts gives them other names.
function functionsOf(fn) {
  if (fn instanceof Lambda) return { fns: [fn] };
  const t = isArr(fn) ? fn : [], made = (list) => list.length > 0 && list.every((f) => f instanceof Lambda), said = (list) => list.every((x) => typeof x === "string");
  const first = t.map((row) => row[0]), across = made(t[0] || []) && (t.length === 1 || t.length === 2 && said(t[1])), down = !across && made(first) && t.every((row) => row.length === 1 || row.length === 2 && said(row.slice(1)));
  if (!across && !down) return null;
  const fns = across ? t[0] : first, own = across ? t[1] : t[0].length > 1 && t.map((row) => row[1]);
  return { fns, down, names: own || (fns.length > 1 ? fns.map((f) => f.native || "CUSTOM") : null) };
}
function summaryParts(values, fn, headersAsked, X) {
  const vals = toArr(values, X), made = functionsOf(fn); if (!made) return null;
  const h = headersAsked == null ? (anyText(vals) ? 1 : 0) : whole(headersAsked, X);
  return { vals, m: vals[0].length, ...made, has: h === 1 || h === 3, show: h === 2 || h === 3 };
}
// The rows on top that say what is below: the names of the fields and values where they are shown, and of the functions where
// there are several. times: how often the values stand beside each other, once for each column of a PIVOTBY.
function namesOnTop(P, keys, shown, times = 1) {
  const n = keys[0].length, called = (list, word) => (P.has ? list : list.map((_, c) => `${word} ${c + 1}`)), repeated = (row) => Array.from({ length: times }, () => row).flat();
  const fields = shown ? called(keys[0], "Row Field") : Array(n).fill(""), values = shown && called(P.vals[0], "Value");
  if (P.down) return shown ? [[...fields, "", ...repeated(values)]] : [];
  const rows = [];
  if (shown && (P.m > 1 || !P.names)) rows.push(P.fns.flatMap(() => values));
  if (P.names) rows.push(P.names.flatMap((x) => Array(P.m).fill(x)));
  return rows.map((row, i) => [...(i === rows.length - 1 ? fields : Array(n).fill("")), ...repeated(row)]);
}
// One line for a group's results, or one for each function: results: for each column its values, function after function.
const linesOf = (P, key, results) => (!P.down ? [[...key, ...results.flat()]] : P.fns.map((_, f) => [...key, P.names?.[f] ?? "", ...results.flatMap((r) => r.slice(f * P.m, (f + 1) * P.m))]));
def("GROUPBY", "row_fields, values, function, [field_headers], [total_depth], [sort_order], [filter_array], [field_relationship]", "Groups rows and sums up the values of each group.", (a, X) => {
  const P = summaryParts(a[1], a[2], a[3], X); if (!P) return isErr(a[2]) ? a[2] : E.VALUE;
  const keys = toArr(a[0], X); if (keys.length !== P.vals.length) return E.VALUE;
  const from = P.has ? 1 : 0, keep = a[6] == null ? null : toArr(a[6], X).flat();
  const rows = []; for (let i = from; i < keys.length; i++) if (!keep || toBool(keep[keep.length === keys.length ? i : i - from] ?? false) === true) rows.push(i);
  if (!rows.length) return E.CALC;
  const n = keys[0].length, m = P.m, flat = a[7] == null ? 0 : whole(a[7], X), depth = depthOf(a[4], n, flat === 1, X); if (firstErr(flat, depth)) return firstErr(flat, depth);
  if ((flat !== 0 && flat !== 1) || (flat && Math.abs(depth) > 1)) return E.VALUE;
  X.step(rows.length * (n + m * P.fns.length) * 2);
  const work = (idx) => results(P, idx, () => rows, X);
  const list = grouped(rows.map((i) => keys[i])).map((g) => ({ key: g.key, idx: g.rows.map((k) => rows[k]) }));
  const lines = arranged(list, n, ordersOf(a[5], X), depth, work, rows, flat === 1).flatMap((g) => linesOf(P, g.key, [g.out || work(g.idx)]));
  // names found, not asked for, show only where there are several to tell apart, as in Excel
  return [...namesOnTop(P, keys, P.show || (a[3] == null && P.has && n > 1)), ...lines];
}, { wide: true });
// The rows idx put through each function, for each column of values. PERCENTOF, or a LAMBDA of two, is asked with the rows they are a part of too.
const results = (P, idx, all, X) => P.fns.flatMap((f) => Array.from({ length: P.m }, (_, c) => {
  const of = (list) => list.map((i) => [P.vals[i][c]]);
  return idx.length ? one(X.call(f, f.native === "PERCENTOF" || f.params?.length === 2 ? [of(idx), of(all())] : [of(idx)]), X) : "";
}));
def("PIVOTBY", "row_fields, col_fields, values, function, [field_headers], [row_total_depth], [row_sort_order], [col_total_depth], [col_sort_order], [filter_array], [relative_to]", "Sums up values by rows and by columns.", (a, X) => {
  if (a[1] == null) return F.GROUPBY.fn([a[0], a[2], a[3], a[4], a[5], a[6], a[9]], X);
  const P = summaryParts(a[2], a[3], a[4], X); if (!P) return isErr(a[3]) ? a[3] : E.VALUE;
  const rk = toArr(a[0], X), ck = toArr(a[1], X); if (rk.length !== P.vals.length || ck.length !== rk.length) return E.VALUE;
  const from = P.has ? 1 : 0, keep = a[9] == null ? null : toArr(a[9], X).flat();
  const rows = []; for (let i = from; i < rk.length; i++) if (!keep || toBool(keep[keep.length === rk.length ? i : i - from] ?? false) === true) rows.push(i);
  if (!rows.length) return E.CALC;
  const n = rk[0].length, q = ck[0].length, rd = depthOf(a[5], n, false, X), cd = depthOf(a[7], q, false, X), rel = a[10] == null ? 0 : whole(a[10], X);
  if (firstErr(rd, cd, rel)) return firstErr(rd, cd, rel);
  if (![0, 1, 2, 3, 4].includes(rel)) return E.VALUE;
  const work = (idx) => results(P, idx, () => rows, X);
  const group = (t) => grouped(rows.map((i) => t[i])).map((g) => ({ key: g.key, idx: g.rows.map((k) => rows[k]) }));
  const rl = arranged(group(rk), n, ordersOf(a[6], X), rd, work, rows), cl = arranged(group(ck), q, ordersOf(a[8], X), cd, work, rows);
  X.step(((rl.length + 1) * (cl.length + 1) * 4 + rl.length * rows.length * 2) * P.fns.length * P.m + rows.length * 8);
  const sets = new Map(), both = (x, y) => { if (x === rows) return y; if (y === rows) return x; if (!sets.has(y)) sets.set(y, new Set(y)); return x.filter((i) => sets.get(y).has(i)); };
  // the group a line stands in: that of East for East, Pen; all rows for East
  const parents = (t, size, seen = new Map()) => (g) => {
    const up = (g.deep ?? size) - 1, k = keyOf(g.key.slice(0, Math.max(0, up)));
    if (up < 1) return rows;
    if (!seen.has(k)) seen.set(k, rows.filter((i) => keyOf(t[i].slice(0, up)) === k));
    return seen.get(k);
  };
  const above = parents(rk, n), over = parents(ck, q);
  // what a part is a part of: its column (0), its row (1), everything (2), its row's group of columns (3) or its column's group of rows (4)
  const base = (g, h) => (rel === 0 ? h.idx : rel === 1 ? g.idx : rel === 2 ? rows : rel === 3 ? both(over(h), g.idx) : both(h.idx, above(g)));
  const body = rl.flatMap((g) => linesOf(P, g.key, cl.map((h) => { let all = null; return results(P, both(h.idx, g.idx), () => (all ||= base(g, h)), X); })));
  const each = P.down ? P.m : P.fns.length * P.m, left = Array(P.down ? n + 1 : n).fill("");
  const heads = Array.from({ length: q }, (_, k) => [...left, ...cl.flatMap((h) => Array(each).fill(h.key[k]))]);
  return [...heads, ...namesOnTop(P, rk, P.show || (a[4] == null && P.has && (n > 1 || q > 1)), cl.length), ...body];
}, { wide: true });

// ---------- finding cells

const away = lift(([rows, columns, height, width, g], X) => {
  const dr = whole(rows, X), dc = whole(columns, X), h = whole(height, X), w = whole(width, X);
  const bad = firstErr(dr, dc, h, w); if (bad) return bad;
  if (!h || !w) return E.REF;
  // a height or width below zero counts up or to the left
  const r = g.r1 + dr, c = g.c1 + dc, r1 = h < 0 ? r + h + 1 : r, c1 = w < 0 ? c + w + 1 : c, r2 = r1 + Math.abs(h) - 1, c2 = c1 + Math.abs(w) - 1;
  return r1 < 0 || c1 < 0 || r2 >= MAX_ROWS || c2 >= MAX_COLS ? E.REF : new Ref(g.sheet, r1, c1, r2, c2);
}, 4);
// What a list of references reads, told in few pieces: 10,000 rows, one under the other, are one.
function usesAll(list, X) {
  let at = null;
  for (const g of list.flat().filter(isRef).sort((a, b) => a.c1 - b.c1 || a.c2 - b.c2 || a.r1 - b.r1)) {
    if (at && g.c1 === at.c1 && g.c2 === at.c2 && g.r1 <= at.r2 + 1) { at.r2 = Math.max(at.r2, g.r2); continue; }
    if (at) X.uses(at);
    at = new Ref(g.sheet, g.r1, g.c1, g.r2, g.c2);
  }
  if (at) X.uses(at);
}
def("OFFSET", "reference, rows, columns, [height], [width]", "The cells a number of rows and columns away from others.", (a, X) => {
  const g = a[0]; if (isErr(g)) return g; if (!isRef(g)) return E.VALUE;
  const out = away([a[1] ?? 0, a[2] ?? 0, a[3] ?? g.rows, a[4] ?? g.cols, g], X);
  // several places: a list of references, as INDIRECT gives (one row at a time, =SUBTOTAL(103,OFFSET(A2,ROW(A2:A99)-ROW(A2),0)),
  // is how the rows a filter leaves are counted by a condition; it used to be the first row alone)
  if (isErr(out)) return out;
  if (isRef(out) || out.length * out[0].length === 1) { const to = isRef(out) ? out : out[0][0]; return isRef(to) ? X.uses(to) : to; }
  usesAll(out, X);
  return Object.assign(out, { refs: true });
});
const R1C1 = /^(?:(?:'((?:[^']|'')+)'|([^!']+))!)?R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?(?::R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?)?$/i;
def("INDIRECT", "reference_text, [a1]", "The cells a text names: =INDIRECT(\"B\"&5) is B5.", (a, X) => {
  // several texts: a list of references, one per text (SUMIF and the like give one result for each; it used to be the first alone)
  if (many(a[0]) && a[1] == null) {
    const list = toArr(a[0], X).map((row) => row.map((x) => { if (isErr(x)) return x; const g = x == null || x === "" ? null : X.refOf(toStr(x, X.locale), X.here.sheet); return g ? X.uses(g) : E.REF; }));
    if (list.length * (list[0]?.length || 0) > 1) return Object.assign(list, { refs: true });
  }
  const t = toStr(scalar(a[0], X), X.locale), a1 = a[1] == null ? true : toBool(scalar(a[1], X)); if (firstErr(t, a1)) return firstErr(t, a1);
  let ref = null;
  if (a1 || a[1] === undefined) ref = X.refOf(t, X.here.sheet);
  else {
    const m = R1C1.exec(t.trim()); if (!m) return E.REF;
    const at = (p, here) => (p == null ? here : p[0] === "[" ? here + Number(p.slice(1, -1)) : Number(p) - 1);
    const name = m[1] != null ? m[1].replace(/''/g, "'") : m[2], sid = name == null ? X.here.sheet : X.sheets().find((s) => s.name.toLowerCase() === name.toLowerCase())?.id;
    const r1 = at(m[3], X.here.r), c1 = at(m[4], X.here.c), two = t.includes(":"), r2 = two ? at(m[5], X.here.r) : r1, c2 = two ? at(m[6], X.here.c) : c1;
    if (!sid || Math.min(r1, r2, c1, c2) < 0 || Math.max(r1, r2) >= MAX_ROWS || Math.max(c1, c2) >= MAX_COLS) return E.REF;
    ref = new Ref(sid, Math.min(r1, r2), Math.min(c1, c2), Math.max(r1, r2), Math.max(c1, c2));
  }
  return ref ? X.uses(ref) : E.REF;
});
// Google Sheets' own two that people bring along. ARRAYFORMULA: every formula here works on whole ranges already, so it gives
// back what it is given (=ARRAYFORMULA(C2:C5*2) spills four numbers).
def("ARRAYFORMULA", "array_formula", "Works a formula out over whole ranges (every formula here does that already).", (a) => a[0]);
// SPARKLINE: a small chart in the cell, written in block letters: a line or columns of the numbers (▁▃▅█), or a bar of the
// first number out of max ({"charttype","bar";"max",500}: ███████░░░, how much of a budget is gone).
const BLOCKS = "▁▂▃▄▅▆▇█";
def("SPARKLINE", "data, [options]", "A small chart in the cell, in block letters: the numbers as columns, or {\"charttype\",\"bar\";\"max\",n} a bar out of n.", (a, X) => {
  if (isErr(a[0])) return a[0];
  const nums = toArr(a[0], X).flat().filter((v) => typeof v === "number" && Number.isFinite(v));
  const opt = {};
  if (a[1] != null) for (const row of toArr(a[1], X)) if (row.length >= 2 && typeof row[0] === "string") opt[row[0].toLowerCase()] = row[1];
  const kind = String(opt.charttype ?? "line").toLowerCase();
  if (!["line", "column", "bar", "winloss"].includes(kind)) return E.VALUE;
  if (!nums.length) return "";
  if (kind === "bar") {
    const max = typeof opt.max === "number" && opt.max > 0 ? opt.max : nums.reduce((s, v) => s + Math.max(0, v), 0) || 1;
    const k = Math.max(0, Math.min(10, Math.round((Math.max(0, nums[0]) / max) * 10)));
    return "█".repeat(k) + "░".repeat(10 - k);
  }
  if (kind === "winloss") return nums.map((v) => (v > 0 ? "▀" : v < 0 ? "▄" : "·")).join("");
  const lo = typeof opt.ymin === "number" ? opt.ymin : Math.min(...nums), hi = typeof opt.ymax === "number" ? opt.ymax : Math.max(...nums);
  return nums.slice(-60).map((v) => BLOCKS[hi === lo ? 3 : Math.max(0, Math.min(7, Math.round(((v - lo) / (hi - lo)) * 7)))]).join("");
});
def("FORMULATEXT", "reference", "The formula in a cell, as text.", (a, X) => (isRef(a[0]) ? X.formulaAt(a[0].sheet, a[0].r1, a[0].c1) ?? E.NA : isErr(a[0]) ? a[0] : E.VALUE));
def("ISFORMULA", "reference", "TRUE when the cell holds a formula.", (a, X) => {
  const g = a[0]; if (!isRef(g)) return isErr(g) ? g : E.VALUE;
  if (g.single) return !!X.formulaAt(g.sheet, g.r1, g.c1);
  const t = X.read(g);
  return t.map((row, r) => row.map((_, c) => !!X.formulaAt(g.sheet, g.r1 + r, g.c1 + c)));
});
def("ISREF", "value", "TRUE for a reference to cells.", (a) => isRef(a[0]));
def("SHEET", "[value]", "The number of a sheet, counted from the left.", (a, X) => {
  const list = X.sheets(), n = (id) => list.findIndex((s) => s.id === id) + 1;
  if (a[0] === undefined) return n(X.here.sheet);
  if (isRef(a[0])) return n(a[0].sheet);
  const name = scalar(a[0], X); if (isErr(name)) return name;
  return list.findIndex((s) => s.name.toLowerCase() === String(name).toLowerCase()) + 1 || E.NA;
});
def("SHEETS", "[reference]", "How many sheets there are.", (a, X) => (a[0] === undefined ? X.sheets().length : isRef(a[0]) ? 1 : isErr(a[0]) ? a[0] : E.REF));
def("CELL", "info_type, [reference]", "What is known of a cell: \"address\", \"row\", \"col\", \"contents\", \"type\", \"format\".", (a, X) => {
  const what = toStr(scalar(a[0], X), X.locale), g = a[1] === undefined ? new Ref(X.here.sheet, X.here.r, X.here.c) : a[1];
  if (firstErr(what, g)) return firstErr(what, g); if (!isRef(g)) return E.VALUE;
  const name = () => X.sheets().find((s) => s.id === g.sheet)?.name ?? "", fmt = () => X.fmtOf(g.sheet, g.r1, g.c1);
  switch (what.toLowerCase()) {
    case "address": return `${g.sheet === X.here.sheet ? "" : sheetRef(name()) + "!"}$${colName(g.c1)}$${g.r1 + 1}`;
    case "row": return g.r1 + 1;
    case "col": return g.c1 + 1;
    case "contents": return a[1] === undefined ? 0 : X.cellOf(g);
    case "type": { const v = X.cellOf(g); return v == null ? "b" : typeof v === "string" ? "l" : "v"; }
    case "sheet": return X.sheets().findIndex((s) => s.id === g.sheet) + 1;
    case "filename": return `[${"Workbook"}]${name()}`;
    case "format": { const f = fmt(), k = dateKind(f), d = (/\.(0+)/.exec(f || "") || ["", ""])[1].length; return !f || f === "General" || f === "@" ? "G" : k === "date" ? "D1" : k === "time" ? "D9" : isPercentFormat(f) ? `P${d}` : /[$€£¥]/.test(f) ? `C${d}` : /E[+-]/i.test(f) ? `S${d}` : /,/.test(f) ? `,${d}` : `F${d}`; }
    case "color": return /\[(red|blue|green)/i.test(fmt() || "") ? 1 : 0;
    case "parentheses": return /\(/.test(fmt() || "") ? 1 : 0;
    case "prefix": return typeof X.cellOf(g) === "string" ? "'" : "";
    default: return E.VALUE;
  }
});
def("INFO", "type_text", "About this workbook: \"numfile\" gives the number of sheets.", (a, X) => {
  const t = toStr(scalar(a[0], X), X.locale); if (isErr(t)) return t;
  return { numfile: X.sheets().length, recalc: "Automatic", release: "OpenRender", system: "pcdos", osversion: "OpenRender", origin: "$A:$A$1", directory: "" }[t.toLowerCase()] ?? E.VALUE;
});

// ---------- logic and information

const same = (x, y) => compareValues(x, y) === 0 && (typeof x === typeof y || x == null || y == null);
def("SWITCH", "expression, value1, result1, [value2, result2, …], [default]", "The result beside the value that matches.", (a, X) => {
  const rest = a.length - 1, pairs = Math.floor(rest / 2), last = rest % 2 ? a[a.length - 1] : null, on = a[0].get();
  if (many(on)) {
    const all = a.map((x, i) => (i ? x.get() : on));
    return lift((v) => { if (isErr(v[0])) return v[0]; for (let i = 0; i < pairs; i++) if (same(v[0], v[1 + 2 * i])) return v[2 + 2 * i]; return last ? v.at(-1) : E.NA; }, all.length)(all, X);
  }
  const v = scalar(on, X); if (isErr(v)) return v;
  for (let i = 0; i < pairs; i++) { const w = scalar(a[1 + 2 * i].get(), X); if (isErr(w)) return w; if (same(v, w)) return a[2 + 2 * i].get(); }
  return last ? last.get() : E.NA;
}, { lazy: true, count: [3, Infinity] });
const is = (name, desc, test) => def(name, "value", desc, lift(([v], X) => test(v, X)));
is("ISERR", "TRUE for any error but #N/A.", (v) => isErr(v) && v !== E.NA);
is("ISLOGICAL", "TRUE for TRUE or FALSE.", (v) => typeof v === "boolean");
is("ISNONTEXT", "TRUE for anything that is not text.", (v) => typeof v !== "string");
const parity = (odd) => (v, X) => { if (typeof v === "boolean") return E.VALUE; const n = toNum(v, X.locale); return isErr(n) ? n : (Math.abs(Math.trunc(n)) % 2 === 1) === odd; };
is("ISEVEN", "TRUE for an even number.", parity(false));
is("ISODD", "TRUE for an odd number.", parity(true));
is("N", "The number in a value: TRUE is 1, text is 0.", (v) => (isErr(v) || typeof v === "number" ? v : v === true ? 1 : 0));
def("TYPE", "value", "What kind of value: 1 number, 2 text, 4 TRUE or FALSE, 16 error, 64 array, 128 function.", (a, X) => { const v = a[0] instanceof Lambda ? a[0] : many(a[0]) ? null : scalar(a[0], X); return a[0] instanceof Lambda ? 128 : many(a[0]) ? 64 : isErr(v) ? 16 : typeof v === "string" ? 2 : typeof v === "boolean" ? 4 : 1; });
const ERR_NUM = { "#NULL!": 1, "#DIV/0!": 2, "#VALUE!": 3, "#REF!": 4, "#NAME?": 5, "#NUM!": 6, "#N/A": 7, "#SPILL!": 9, "#CALC!": 14 };
is("ERROR.TYPE", "The number of an error: 2 for #DIV/0!, 7 for #N/A.", (v) => (isErr(v) ? ERR_NUM[v.error] ?? E.NA : E.NA));
is("ISDATE", "TRUE when a text or a number reads as a date.", (v, X) => typeof v === "number" ? v >= 0 && v < 2958466 : typeof v === "string" && !isErr(toNum(v, X.locale)) && /[-/.\s]\S*[-/.\s]|[a-z]/i.test(v.trim()));
