// Sort the rows of a block of a sheet by one column, so that nothing is damaged, whatever the block looks like.
//
// What must never happen: a row comes apart, a row is lost or doubled, or any formula anywhere in the book shows another
// value after the sort (a total, a count, a SUMIF, a cell that points at one row). What may move are only whole rows,
// and only among rows no formula tells apart:
//   fixed   an empty row; a row with a formula that reads other rows of the block; a row a formula reads on its own
//   edges   every range a formula reads is an edge: no row is sorted into it or out of it, so its sum stays
//   unsure  a guess about what a row is: the names row when it may be data, a total typed as words and a number, a
//           heading over a group, a sentence on the last row (a note). By default it stays where it is; the person sees which rows stay and
//           can sort them too with one click (include).
// The rows between fixed rows, edges and unsure rows are runs, each sorted on its own. Then the sort is made on a copy
// first and every formula value, and every row, is compared with before: when anything would change, it isn't sorted
// (danger says what).
//
//   planSort(model, sid, g, c, desc, {value, include}) -> {ops, runs, stays: [{r, why}], unsure: bool, danger?: [{at, was, now}]}
//     g        the block, 0-based {r1, c1, r2, c2}; c the column sorted by (or [{col: "B", desc}, ...]); value(r, c) the engine's value
//     include  the unsure rows are sorted too
//     over     the empty rows part one list, not groups: all of its rows are sorted as one, the empty ones go to its end
//              (gaps: how many; not when a total, a heading or a range's edge parts the rows too)
import { applySheetOps, sortedRows } from "./sheet-ops.js";
import { createEngine } from "./sheet-engine.js";
import { inBook, addr, parseAddr, refsIn, rangeText, colName, colIndex } from "./sheet-formula.js";
import { headed, TOTAL } from "./sheet-op-parts.js";

const empty = (v) => v == null || v === "";
// An export with an empty row or a formula every few rows has thousands of runs. As a sort each, every one of them goes
// through the whole book (4,000 rows took 35 s, 40,000 never came back), so more than these few are one sort, by the order
// its rows come to: each run in its own, the rows between them where they are.
const MANY = 4;
function oneSort(runs, g, by, value, follow) {
  const at = runs[0][0], order = Array.from({ length: runs.at(-1)[1] - at + 1 }, (_, i) => i);
  const keys = by.map((k) => ({ c: typeof k.col === "number" ? k.col - 1 : colIndex(String(k.col)), desc: !!k.desc }));
  for (const [r1, r2] of runs) sortedRows(Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i), keys, value).forEach((r, i) => { order[r1 - at + i] = r - at; });
  return { op: "sort", at, c1: g.c1, c2: g.c2, order, ...(follow ? { follow: true } : {}) };
}

// All rows of one list by the keys, its empty rows after them.
function oneList([r1, r2], none, g, by, value, follow) {
  const keys = by.map((k) => ({ c: typeof k.col === "number" ? k.col - 1 : colIndex(String(k.col)), desc: !!k.desc })), rows = [], gaps = [];
  for (let r = r1; r <= r2; r++) (none.has(r) ? gaps : rows).push(r);
  return { op: "sort", at: r1, c1: g.c1, c2: g.c2, order: [...sortedRows(rows, keys, value), ...gaps].map((r) => r - r1), ...(follow ? { follow: true } : {}) };
}

// follow: a formula elsewhere reading a cell of one row follows its row (the sort ops carry follow), and one reading a
// part of the list as a range stops the sort (blocked: {by, range}) unless force.
export function planSort(model, ...how) { return inBook(model.book, () => planOf(model, ...how)); }
function planOf(model, sid, g, c, desc, { value, include = false, over = false, engine = null, follow = false, force = false } = {}) {
  const S = model.sheets[sid], name = model.book.sheets.find((s) => s.id === sid)?.name;
  const filled = (r) => { let n = 0; for (let k = g.c1; k <= g.c2; k++) if (!empty(value(r, k))) n++; return n; };
  const words = (r) => { const t = []; for (let k = g.c1; k <= g.c2; k++) { const v = value(r, k); if (empty(v)) continue; if (typeof v !== "string") return null; t.push(v); } return t; };
  const stays = new Map();       // row -> why: what stays where it is, and the person is told
  const fixed = new Set(), edges = new Set(), own = new Set(), readBy = new Map();     // readBy: a row read on its own -> who reads it ("Other!A1")
  const follows = [], outside = [];       // with follow: who reads a row on its own, and the ranges read from outside the block
  const who = (s, a) => (s.id === sid ? a : `${/^[A-Za-z_][\w.]*$/.test(s.name) ? s.name : `'${s.name.replace(/'/g, "''")}'`}!${a}`);

  const said = (r) => { const t = []; for (let k = g.c1; k <= g.c2; k++) { const v = value(r, k); if (typeof v === "string" && v) t.push(v); } return t; };
  // ---- what the formulas of the whole book read in this block
  const lower = String(name).toLowerCase();
  let formulas = false;
  for (const s of model.book.sheets) {
    const cells = model.sheets[s.id]?.cells || {};
    for (const a in cells) {
      const cell = cells[a];
      if (!cell?.f) continue;
      formulas = true;
      if (s.id !== sid && !cell.f.toLowerCase().includes(lower)) continue;      // another tab's formula that doesn't name this one reads none of it
      let refs; try { refs = refsIn(cell.f); } catch { continue; }
      // here: in the block, its columns too; a total beside the block (across an empty column) reads it from outside
      const p = parseAddr(a), here = s.id === sid && p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2;
      for (const x of refs) {
        if ((x.sheet ?? s.name) !== name) continue;
        const q = x.range;
        if (q.c2 < g.c1 || q.c1 > g.c2 || q.r2 < g.r1 || q.r1 > g.r2) continue;
        const others = q.r1 !== p.r || q.r2 !== p.r || s.id !== sid;
        if (!others && here) continue;                                        // in the block, its own row's cells (=XLOOKUP(…B7…) in row 7): it goes with them
        if (here) { fixed.add(p.r); own.add(p.r); }                           // a total, a running balance: it stays
        if (follow && !here) {
          // from outside: a row's cell follows its row; a range is checked against the rows that move, below
          if (q.r1 === q.r2) follows.push({ by: who(s, a), r: q.r1 });
          else outside.push({ by: who(s, a), full: `${s.name}!${a}`, q, text: `${x.sheet != null ? `${x.sheet}!` : ""}${rangeText({ r1: q.r1, r2: q.r2, c1: q.c1, c2: q.c2 })}` });
          continue;
        }
        if (q.r1 === q.r2 && others) { fixed.add(q.r1); if (!readBy.has(q.r1)) readBy.set(q.r1, who(s, a)); }   // a row read on its own stays
        else { edges.add(Math.max(q.r1, g.r1)); edges.add(Math.min(q.r2, g.r2) + 1); }      // nothing in or out of a range
      }
    }
  }

  // ---- the names and the title lines over them
  let top = g.r1; while (top <= g.r2 && !filled(top)) top++;
  let head = null, headSure = true;
  const titles = [];
  if (g.c2 > g.c1) while (top <= g.r2 && filled(top) === 1 && words(top)) titles.push(top++);
  if (top <= g.r2 && words(top) && top < g.r2) {
    const h = headed({ ...g, r1: top }, value);
    if (h === "yes") head = top;
    else if (h === "maybe") {
      // names set apart in bold are names; otherwise it's a guess, and asked
      let bold = true; for (let k = g.c1; k <= g.c2; k++) if (!empty(value(top, k)) && !S.cells?.[addr(top, k)]?.s?.b) bold = false;
      head = top; headSure = bold;
    }
  }
  if (head != null) stays.set(head, headSure ? "names" : "names?");
  // a line of words over certain names is a title; over anything else it may be a first row of the list ("Order cake")
  for (const r of titles) stays.set(r, head != null && headSure ? "title" : "title?");
  const from = head != null ? head + 1 : top;

  // ---- the rows: blank and formula rows are fixed; totals in words and group headings are guesses
  const rows = []; for (let r = from; r <= g.r2; r++) rows.push(r);
  const counts = rows.map(filled).filter(Boolean).sort((a, b) => a - b), typical = counts[counts.length >> 1] || 0;
  const blanks = rows.filter((r) => !filled(r));
  const near = (x, y) => Math.abs(x - y) <= 0.005 + 1e-9 * Math.abs(y);
  const sum = (k, r1, r2) => { let n = 0; for (let r = r1; r <= r2; r++) { const v = value(r, k); if (typeof v === "number") n += v; } return n; };
  const sumsUp = (t) => { let any = false; for (let k = g.c1; k <= g.c2; k++) { const v = value(t, k); if (typeof v !== "number") continue; if (!near(sum(k, from, t - 1), v)) return false; any ||= v !== 0; } return any; };
  for (const r of rows) {
    const n = filled(r);
    if (!n) { fixed.add(r); continue; }
    if (fixed.has(r)) { stays.set(r, readBy.has(r) && !own.has(r) ? "read" : "formula"); continue; }
    let number = false;
    for (let k = g.c1; k <= g.c2; k++) if (typeof value(r, k) === "number") number = true;
    // (with every column filled it is one when its numbers are what the rows above come to, whoever is called Total)
    if (TOTAL.test(said(r).join(" ")) && number && n >= typical && r - from > 1 && sumsUp(r)) { stays.set(r, "total"); fixed.add(r); continue; }
    if (TOTAL.test(said(r).join(" ")) && number && n < typical) { stays.set(r, "total?"); continue; }
    // over a group after an empty row: one cell of words, with rows of more cells under it
    const w = words(r);
    // a sentence alone on the last row: a note under the list, or a long entry of it
    if (w && n === 1 && typical >= 2 && r === g.r2 && r > from && /\S+\s+\S+\s+\S+/.test(w[0]) && w[0].length > 24) { stays.set(r, "note?"); continue; }
    if (blanks.length && w && n === 1 && typical >= 2 && (r === from || !filled(r - 1)) && r < g.r2 && filled(r + 1) >= 2) stays.set(r, "heading?");
  }
  // a typed total in row t that is what the rows since the last empty one come to, not all from a on: a group's own
  const lastOnly = (t, a, b) => {
    let from = b; while (from > a && filled(from - 1)) from--;
    for (let k = g.c1; k <= g.c2; k++) { const v = value(t, k); if (typeof v === "number" && v && from > a && near(sum(k, from, b), v) && !near(sum(k, a, b), v)) return true; }
    return false;
  };
  const still = (r) => fixed.has(r) || (stays.has(r) && !(include && stays.get(r).endsWith("?")));
  // with include, the unsure rows are sorted with the others; doubtful names and titles on top then sort too
  let start = from; if (include) while (start - 1 >= g.r1 && stays.get(start - 1)?.endsWith("?")) start--;

  // ---- runs: between what stays and the edges of ranges
  const runs = [];
  let run = [];
  const end = () => { if (run.length > 1) runs.push([run[0], run.at(-1)]); run = []; };
  for (let r = start; r <= g.r2; r++) {
    if (edges.has(r)) end();
    if (still(r)) { end(); continue; }
    run.push(r);
  }
  end();
  const by = Array.isArray(c) ? c : [{ col: colName(c), desc }];
  // one list with empty rows in it: a single run over them, when nothing but they parts it
  let gaps = 0;
  if (over && runs.length) {
    // the total of the whole list, or a note, under it (an export mostly ends with one) stays there and parts nothing
    const a = runs[0][0], none = new Set(blanks), foot = [];
    let b = g.r2;
    for (; b > a; b--) {
      if (none.has(b)) continue;
      if (!/^(total\??|note\?|formula)$/.test(stays.get(b) || "") || (stays.get(b) === "formula" && filled(b) >= typical && !TOTAL.test(said(b).join(" ")))) break;
      foot.push(b);
    }
    let one = !foot.some((r) => stays.get(r) === "total?" && lastOnly(r, a, b));
    for (let r = a; r <= b && one; r++) if ((edges.has(r) && r > a) || (still(r) && !(none.has(r) && !readBy.has(r)))) one = false;
    if (one) gaps = blanks.filter((r) => r > a && r < b).length;
    if (gaps) { runs.splice(0, runs.length, [a, b]); for (const r of foot) stays.set(r, stays.get(r).replace("?", "")); }
  }
  const unsure = [...stays.values()].some((w) => w.endsWith("?"));
  const ops = gaps ? [oneList(runs[0], new Set(blanks), g, by, value, follow)] : runs.length > MANY ? [oneSort(runs, g, by, value, follow)] : runs.map(([r1, r2]) => ({ op: "sort", range: rangeText({ r1, r2, c1: g.c1, c2: g.c2 }), header: false, by, ...(follow ? { follow: true } : {}) }));
  const out = { ops, runs, ...(gaps ? { gaps } : {}), stays: [...stays].filter(([r]) => still(r) || r < start).sort((a, b) => a[0] - b[0]).map(([r, why]) => ({ r, why: why.replace("?", ""), unsure: why.endsWith("?"), ...(why === "read" ? { by: readBy.get(r) } : {}) })), unsure };
  // a range from outside over part of the rows that move would read other rows after it: no sort, unless forced
  const part = outside.filter(({ q }) => runs.some(([r1, r2]) => Math.max(q.r1, r1) <= Math.min(q.r2, r2) && (q.r1 > r1 || q.r2 < r2)));
  if (part.length && !force) return { ...out, ops: [], blocked: { by: part[0].by, range: part[0].text, more: part.length - 1 } };
  if (follow) out.follows = follows.filter((x) => runs.some(([r1, r2]) => x.r >= r1 && x.r <= r2));
  if (!ops.length) return out;
  // forced: what those ranges show after it is what was asked for
  const skip = new Set(force ? part.map((x) => x.full) : []);
  // without a formula in the book there is no value to change: nothing to try
  if (!formulas) return out;
  const danger = dryRun(model, sid, g, runs, ops, engine).filter((d) => !skip.has(d.at));
  return danger.length ? { ...out, danger } : out;
}

// An error compared as text ({"error":"#REF!"}) is named by its sign where someone reads it.
const bare = (v) => (typeof v === "string" && v.startsWith('{"error":') ? JSON.parse(v).error : v);

// A copy of the book to try ops on. With the live engine: the tabs no op touches and no formula of theirs can feel hold
// their formulas as the values they show (a plain number, text or yes/no; an error or a list keeps its formula), so the
// copy's engine works out only what can change: a sort of one month of a year, not the eleven others (200 ms).
function copyFor(model, ops, live) {
  const whole = () => JSON.parse(JSON.stringify({ book: model.book, sheets: model.sheets }));
  if (!live?.sheetsReading) return whole();
  if (ops.some((o) => !/^(sort|cells\.(set|clear)|rows\.(insert|delete|move))$/.test(o.op))) return whole();      // what a book change reaches, a full copy finds
  const sid0 = model.book.sheets[0]?.id, named = new Map(model.book.sheets.map((s) => [String(s.name).toLowerCase(), s.id]));
  const touched = new Set(ops.map((o) => (o.sheet == null ? sid0 : model.sheets[o.sheet] ? o.sheet : named.get(String(o.sheet).toLowerCase()) || o.sheet)));
  const keep = live.sheetsReading([...touched]);
  const copy = { book: JSON.parse(JSON.stringify(model.book)), sheets: {} };
  for (const [id, S] of Object.entries(model.sheets)) {
    if (keep.has(id)) { copy.sheets[id] = JSON.parse(JSON.stringify(S)); continue; }
    // the tab's cells as they show (no op reaches them, so nothing of theirs is worked out); the rest of it as it is
    const cells = {};
    for (const [a, cell] of Object.entries(S.cells || {})) {
      if (!cell?.f) { cells[a] = cell; continue; }
      const p = parseAddr(a), v = p && live.value(id, p.r, p.c);
      if (!p || live.arrayAt(id, p.r, p.c) || (v != null && typeof v === "object")) { cells[a] = cell; continue; }
      const { f, ...rest } = cell;
      cells[a] = { ...rest, v };
    }
    copy.sheets[id] = { ...S, cells };
  }
  return copy;
}
// (the same sum in another order can differ in its last digits: -1254.31 and -1254.3100000000002 are one number)
const same = (a, b) => a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));
// The engine of a copy brought up to the ops made on it: only the tabs whose rows moved are worked out again (a second
// engine for the whole book took as long again: 200 ms on a year of 12 tabs of 400 rows).
function upTo(e, changed) {
  e.follow(changed);
  return e;
}

// The sort made on a copy of the book: every formula shows what it showed, each row is still whole and there once.
// What would change, or [].
export function dryRun(model, sid, g, runs, ops, live = null) {
  const copy = copyFor(model, ops.map((o) => (o.sheet ? o : { ...o, sheet: sid })), live);
  const before = createEngine(copy);
  const formulas = [];
  for (const s of copy.book.sheets) for (const [a, cell] of Object.entries(copy.sheets[s.id]?.cells || {})) if (cell?.f) formulas.push([s.id, a]);
  const val = (e, s, a) => { const p = parseAddr(a), v = e.value(s, p.r, p.c); return v && typeof v === "object" ? JSON.stringify(v) : v ?? null; };
  const was = new Map(formulas.map(([s, a]) => [`${s}!${a}`, val(before, s, a)]));
  const text = (e, s, a) => { const p = parseAddr(a); return e.show(s, p.r, p.c).text; }, wasText = new Map(formulas.map(([s, a]) => [`${s}!${a}`, text(before, s, a)]));
  const moving = (r) => runs.some(([r1, r2]) => r >= r1 && r <= r2);
  // a row by what is typed in it; its formulas by what they show
  const print = (e, r) => { const t = []; for (let k = g.c1; k <= g.c2; k++) { const cell = copy.sheets[sid].cells[addr(r, k)]; t.push(cell?.f ? "=" : JSON.stringify(cell?.v ?? null)); } return t.join("|"); };
  const shows = (e, r) => { const t = []; for (let k = g.c1; k <= g.c2; k++) if (copy.sheets[sid].cells[addr(r, k)]?.f) t.push(val(e, sid, addr(r, k))); return JSON.stringify(t); };
  const rowsBefore = new Map();
  for (const [r1, r2] of runs) for (let r = r1; r <= r2; r++) { const k = print(before, r); rowsBefore.set(k, [...(rowsBefore.get(k) || []), shows(before, r)]); }
  let changed;
  // (on its own tab: a plan's ops name none, and the book's first tab isn't this one when a month's tab is sorted)
  try { ({ changed } = applySheetOps(copy, ops.map((o) => (o.sheet ? o : { ...o, sheet: sid })), { engine: before, undo: false })); } catch (e) { return [{ at: "", was: "", now: e.message }]; }
  const after = upTo(before, changed), danger = [];
  for (const [s, a] of formulas) {
    if (s === sid && moving(parseAddr(a).r)) continue;
    const now = copy.sheets[s]?.cells[a]?.f ? val(after, s, a) : undefined;
    if (!same(now, was.get(`${s}!${a}`))) danger.push({ at: `${copy.book.sheets.find((x) => x.id === s)?.name}!${a}`, was: bare(was.get(`${s}!${a}`)), now: bare(now) ?? "gone", wasText: wasText.get(`${s}!${a}`), nowText: now === undefined ? "gone" : text(after, s, a) });
  }
  for (const [r1, r2] of runs) for (let r = r1; r <= r2; r++) {
    const k = print(after, r), list = rowsBefore.get(k);
    if (!list?.length) { danger.push({ at: `row ${r + 1}`, was: "a row of the sheet", now: "a row that wasn't there" }); continue; }
    const i = list.indexOf(shows(after, r));
    if (i >= 0) { list.splice(i, 1); continue; }
    // named by what the row says (“Total”), with the first value that would change
    const was = JSON.parse(list[0]), now = JSON.parse(shows(after, r)), at = Math.max(0, was.findIndex((v, j) => v !== now[j]));
    let label = null; for (let cc = g.c1; cc <= g.c2 && label == null; cc++) { const v = copy.sheets[sid].cells[addr(r, cc)]?.v; if (typeof v === "string" && v) label = v; }
    danger.push({ at: label ? `“${label}”` : `row ${r + 1}`, was: bare(was[at]), now: bare(now[at]) });
  }
  return danger;
}

// Any change tried on a copy first (Remove duplicates, Split into columns, a fix after an import): every formula in the
// book followed through rows and columns that shift, by a mark on its cell. What would show another value after, as
// [{sheet, at (its address before), label, was, now}]; a formula in a row that goes goes with it and isn't counted.
export function valueChanges(model, ops, live = null) {
  const copy = copyFor(model, ops, live);
  const before = createEngine(copy), was = new Map(), wasText = new Map();
  const val = (e, s, a) => { const p = parseAddr(a), v = e.value(s, p.r, p.c); return v && typeof v === "object" ? JSON.stringify(v) : v ?? null; };
  let n = 0;
  const at = new Map();
  // and what it shows, as the sheet does (€ 584,220, not 584220)
  // (the mark goes on a cell of its own: a tab no op touches shares its cells with the book itself, copyFor)
  const shows = (e, s, a) => { const p = parseAddr(a); return e.show(s, p.r, p.c).text; };
  for (const s of copy.book.sheets) for (const [a, cell] of Object.entries(copy.sheets[s.id]?.cells || {})) if (cell?.f) { copy.sheets[s.id].cells[a] = { ...cell, __k: ++n }; was.set(n, val(before, s.id, a)); wasText.set(n, shows(before, s.id, a)); at.set(n, a); }
  let changed;
  try { ({ changed } = applySheetOps(copy, ops, { engine: before, undo: false })); } catch (e) { return [{ sheet: "", at: "", label: null, was: "", now: e.message }]; }
  const after = upTo(before, changed), out = [];
  for (const s of copy.book.sheets) {
    const cells = copy.sheets[s.id]?.cells || {};
    for (const [a, cell] of Object.entries(cells)) {
      if (!cell?.__k || !was.has(cell.__k)) continue;
      const now = cell.f ? val(after, s.id, a) : cell.v ?? null, w = was.get(cell.__k);
      if (same(now, w)) continue;
      const { r } = parseAddr(a);
      let label = null;
      for (let c = 0; c < 26 && label == null; c++) { const v = cells[addr(r, c)]?.v; if (typeof v === "string" && v.trim()) label = v.trim(); }
      out.push({ sheet: s.name, at: at.get(cell.__k), label, was: bare(w), now: bare(now), wasText: wasText.get(cell.__k), nowText: cell.f ? shows(after, s.id, a) : null });      // where it is now, by where it was
    }
  }
  return out;
}
// In words, for a question before the change: “North total” goes from 300 to 200, and 2 more.
export function sayChanges(list) {
  if (!list.length) return "";
  const said = (text, v) => (text != null && text !== "" ? text : v ?? "nothing");
  const one = (x) => `${x.label ? `“${x.label}” (${x.at})` : x.at} goes from ${said(x.wasText, x.was)} to ${said(x.nowText, x.now)}`;
  return `${one(list[0])}${list.length > 1 ? `, and ${list.length - 1} more formula${list.length > 2 ? "s" : ""} change${list.length > 2 ? "" : "s"}` : ""}`;
}
