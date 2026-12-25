// OpenRender sheets: next month's export for a list that is there. Rows from elsewhere (pasted, a file) with a row of names
// on top that are the list's own go in under it, each column in its own place, whatever order they come in; rows the list
// has already are left out, so nothing counts twice. Shared by the page (sheet-add-box.js asks) and the server; no DOM.
//
//   namesRow(row, times)                   whether a row is names: two texts or more, no number, none twice; times: a year
//                                          (Post, 2025, 2026) may be one too, if a list has it (listFor): it may be a price
//   listFor(model, engine, names, {sid, open, but, at}) -> {sid, tab, g, table, names: [text], rows: [r], total} | null
//       the list whose names these are: at least two of them, and half of the file's or of its own. sid: that tab only,
//       open: that one first, and there also a list that was emptied (rows: none); but: not that one; at: {r, c}, where
//       the rows were pasted: on the list's names or right under it, else null
//   planAdd(model, engine, list, rows, {to, same, take, both}) -> what would go in, and the ops for it
//       to      {file column: list column | "new" | null (left out)}; not said: as found
//       same    {"list column:the text": true}: a name spelled a little otherwise is written as the list has it
//       take    true: rows that are there but read otherwise take the file's values; else the list keeps its own
//       both    true: rows with a day that are on the tab of last month's list too (kin) go in here as well
//     -> {cols: [{i, name, to, how: "same" | "like" | "new" | "out" | "sum", left: [columns it could go in]}],
//         add, there, blank, totals: rows new, there already, empty, or adding up the others,
//         differ: [{r, key, cells: [{c, name, was, now, v}]}], spelled: [{c, name, from, to, n, sure}], missing: [names of
//         columns that are full in the list and not in the file], dropped: [{r, key}] rows of the list the file ought to
//         have and hasn't, crossed: [{name, has, gets, v}] columns whose values are of another kind, at: the first new row, ops,
//         kin: for an emptied list, the tab whose list of the same names says what its columns hold, twice: how many rows
//         are there too}
//
// A row is there already when every column that both have says the same, as often as it stands in the list (two coffees of
// 3.20 on one day are two). One with the same number or code of its own, or the same but for one column on a day the
// list has, is there too and reads otherwise. Columns the list works out by a formula aren't compared: new rows get it.

import { addr, colName, parseRange, rangeText } from "./sheet-formula.js";
import { isDateFormat, parseInput, formatValue } from "./sheet-format.js";
import { readColumns } from "./sheet-read.js";
import { tableFrom, dataRows, sameName } from "./sheet-table.js";
import { TOTAL } from "./sheet-op-parts.js";
import { totalsRow, nameAt } from "./sheet-ops.js";

const has = (v) => v != null && v !== "";
const plain = (x) => (x && typeof x === "object" ? x.v ?? null : x);
const figure = (t) => /^[\s\d.,:/€$£%()+-]+$/.test(t);

const YEAR = /^(?:19|20)\d\d$/;
// a name as it shows: a month that is a date in the file as its text
const named = (x) => (typeof x?.v === "number" && isDateFormat(x.fmt) ? formatValue(x.v, x.fmt, "en-US").text : plain(x));

export function namesRow(row, times = false) {
  const t = row.map(named).filter(has), year = (x) => times && YEAR.test(x);
  return t.length >= 2 && t.every((x) => year(x) || (typeof x === "string" && x.length <= 80 && !figure(x))) && !t.every(year) && new Set(t.map(sameName)).size === t.length;
}

export function listFor(model, engine, names, { sid = null, open = sid, but = null, at = null } = {}) {
  const want = new Set(names.map(named).filter(has).map(sameName)), found = new Map(), shown = (id, r, c) => sameName(engine.show(id, r, c).text);
  for (const s of model.book.sheets) {
    if (s.hidden || (sid && s.id !== sid) || s.id === but) continue;
    for (const [a, cell] of Object.entries(model.sheets[s.id]?.cells || {})) {
      if (typeof cell?.v !== "string" || !want.has(sameName(cell.v))) continue;
      const m = /^([A-Z]+)(\d+)$/.exec(a), k = `${s.id} ${m[2]}`, x = found.get(k) || { s, r: Number(m[2]) - 1, names: new Set(), at: a };
      x.names.add(sameName(cell.v)); found.set(k, x);
    }
  }
  // (years and months as dates beside them)
  for (const x of found.values()) for (let c = 0, S = model.sheets[x.s.id]; c < 200; c++) if (typeof S.cells[addr(x.r, c)]?.v === "number") { const n = shown(x.s.id, x.r, c); if (want.has(n)) x.names.add(n); }
  // (the open tab's own comes before one elsewhere with a name more: a column that went by another name there)
  const mine = (x) => x.s.id === open, close = (x) => x.names.size + (mine(x) && x.names.size > 2);
  const tried = [...found.values()].filter((x) => x.names.size >= 2).sort((a, b) => close(b) - close(a) || mine(b) - mine(a) || a.r - b.r);
  for (const x of tried.slice(0, 20)) {
    const S = model.sheets[x.s.id], cells = parseRange(x.at), table = (S.tables || []).map((t) => ({ t, g: parseRange(t.range) })).find(({ t, g }) => t.header !== false && g?.r1 === x.r && cells.c1 >= g.c1 && cells.c1 <= g.c2);
    let g = table ? { ...table.g } : tableFrom(engine, x.s.id, S, x.r, cells.c1);
    // (figures beside the names, a sum somebody put there, are no columns of the list)
    const named = (c) => { const v = S.cells[addr(x.r, c)]?.v; return typeof v === "string" ? v.trim() !== "" : typeof v === "number" && (want.has(shown(x.s.id, x.r, c)) || nameAt(S, x.r, c)); };
    // its names alone, in the open tab: emptied for the next month
    if ((!g || g.r1 > x.r || g.r2 <= x.r) && x.s.id === open) { g = { r1: x.r, r2: x.r, c1: cells.c1, c2: cells.c1 }; while (g.c1 && named(g.c1 - 1)) g.c1--; while (named(g.c2 + 1)) g.c2++; }
    else if (!g || g.r1 > x.r || g.r2 <= x.r) continue;
    g.r1 = x.r;
    if (!table) { while (g.c2 > g.c1 && !named(g.c2)) g.c2--; while (g.c1 < g.c2 && !named(g.c1)) g.c1++; }
    const own = Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => String(engine.show(x.s.id, x.r, g.c1 + i).text ?? "").trim());
    const hit = own.filter((n) => n && want.has(sameName(n))).length;
    if (hit < 2 || (hit * 2 < want.size && hit * 2 < own.filter(Boolean).length)) continue;
    const rows = dataRows(engine, x.s.id, S, { ...g, r1: x.r + 1 });
    if (!rows.length && x.s.id !== open) continue;
    const last = rows.at(-1) ?? x.r;
    if (at && !(at.c >= g.c1 && at.c <= g.c2 && at.r >= g.r1 && at.r <= Math.max(g.r2, last) + 2)) continue;
    return { sid: x.s.id, tab: x.s.name, g: { ...g, r2: last }, table: table?.t || null, names: own, rows, total: g.r2 > last };
  }
  return null;
}

// ---------- one value, for comparing

const keyOf = (v) => {
  const x = plain(v);
  if (!has(x)) return "";
  if (typeof x === "object") return JSON.stringify(x);
  if (typeof x === "number") return `n${Number(x.toPrecision(12))}`;
  if (typeof x === "boolean") return x ? "strue" : "sfalse";
  const t = sameName(x);
  return /^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/.test(t) ? `n${Number(Number(t).toPrecision(12))}` : `s${t}`;
};
// how many letters apart, up to 2
function apart(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}
// "Ada Brooke" and "Ada Brook"; not "Room 1" and "Room 2", nor "Mug" and "Jug"
const alike = (a, b) => a !== b && Math.min(a.length, b.length) >= (a.length === b.length ? 4 : 3) && a.replace(/\d/g, "") !== b.replace(/\d/g, "") && a.replace(/\D/g, "") === b.replace(/\D/g, "") && apart(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1);

// what most of a column's values are
const kindOf = (list) => {
  const n = { number: 0, date: 0, text: 0 }; let all = 0;
  for (const x of list) { if (!has(x.v)) continue; all++; n[typeof x.v === "number" ? (isDateFormat(x.fmt) ? "date" : "number") : "text"]++; }
  const k = Object.keys(n).find((y) => n[y] * 2 > all);
  return { kind: k || null, all };
};
const median = (l) => l.sort((a, b) => a - b)[l.length >> 1];

export function planAdd(model, engine, list, given, { to = {}, same = {}, take = false, both = false } = {}) {
  const { sid, g } = list, S = model.sheets[sid], locale = model.book.locale || "en-US", W = g.c2 - g.c1 + 1;
  const names = given[0].map((x) => String(named(x) ?? "").trim()), width = names.length;
  // ---------- the file's rows, read as a sheet reads them
  const texts = given.slice(1).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? null));
  const read = readColumns(texts.map((r) => r.map((x) => (x && typeof x === "object" ? null : x))), locale).rows;
  const cellIn = (r, i) => {
    const raw = texts[r][i], x = raw && typeof raw === "object" ? raw : read[r]?.[i];
    if (x && typeof x === "object") return { v: x.v ?? null, ...(x.fmt ? { fmt: x.fmt } : {}) };
    if (typeof x !== "string" || x === "") return { v: x === "" ? null : x ?? null };
    const p = parseInput(x, locale);
    return p.f ? { v: x } : { v: p.v, ...(p.fmt ? { fmt: p.fmt } : {}) };
  };
  let rows = texts.map((_, r) => ({ r, cells: names.map((_, i) => cellIn(r, i)) })), blank = 0, totals = 0;
  rows = rows.filter((x) => { if (x.cells.some((c) => has(c.v))) return true; blank++; return false; });
  // (the names once more, from two exports in one paste)
  rows = rows.filter((x) => !x.cells.every((c, i) => sameName(c.v) === sameName(names[i])));
  // rows at the end that add up the others
  while (rows.length > 1) {
    const x = rows.at(-1).cells, word = x.find((c) => has(c.v));
    if (typeof word?.v !== "string" || !TOTAL.test(word.v) || word.v.length > 30 || x.filter((c) => has(c.v)).length * 2 > Math.max(3, rows[0].cells.filter((c) => has(c.v)).length + 1)) break;
    rows.pop(); totals++;
  }

  // ---------- the list's columns
  // (an emptied list has nothing to tell its columns by: one on another tab with the same names has, January's)
  const kin = list.rows.length ? null : listFor(model, engine, list.names, { but: sid }), from = kin || list;
  const own = Array.from({ length: W }, (_, j) => {
    const k = kin ? kin.names.findIndex((n) => sameName(n) === sameName(list.names[j])) : j, l = k < 0 ? [] : from.rows, c = from.g.c1 + k;
    const cells = l.map((r) => ({ v: engine.value(from.sid, r, c), fmt: engine.show(from.sid, r, c).fmt })), { kind, all } = kindOf(cells);
    const forms = l.filter((r) => model.sheets[from.sid].cells[addr(r, c)]?.f).length;
    return { c: g.c1 + j, name: list.names[j], cells, kind, full: l.length ? all / l.length : 0, sum: forms * 2 > l.length };
  });
  const file = names.map((name, i) => ({ i, name, cells: rows.map((x) => x.cells[i]), ...kindOf(rows.map((x) => x.cells[i])) }));

  // ---------- which column goes where: by its name, else by what it is, where it stands and what is in it
  const goes = new Map(), free = () => own.filter((o) => ![...goes.values()].includes(o.c));
  for (const f of file) { const o = f.name && free().find((x) => x.name && sameName(x.name) === sameName(f.name)); if (o) goes.set(f.i, o.c); }
  const exact = new Map(goes);
  const beside = (f, d) => { for (let i = f.i + d; i >= 0 && i < width; i += d) if (exact.has(i)) return exact.get(i); return null; };
  const taken = new Set(exact.values()), nextTo = (o, d) => { for (let c = o.c + d; c >= g.c1 && c <= g.c2; c += d) if (taken.has(c)) return c; return null; };
  const like = (f, o) => {
    if (!f.name || !f.kind || o.full < 0.5 || (o.kind !== f.kind && !(o.sum && f.kind === "number"))) return 0;
    const a = sameName(f.name), b = sameName(o.name), words = new Set(a.split(/[\s_/-]+/));
    let n = (b && (b.split(/[\s_/-]+/).every((w) => words.has(w)) || a.split(/[\s_/-]+/).every((w) => new Set(b.split(/[\s_/-]+/)).has(w)) || alike(a, b)) ? 3 : 0) + (beside(f, -1) === nextTo(o, -1) ? 1 : 0) + (beside(f, 1) === nextTo(o, 1) ? 1 : 0);
    if (f.kind === "text") { const known = new Set(o.cells.map((x) => keyOf(x.v))), mine = [...new Set(f.cells.map((x) => keyOf(x.v)))].filter(Boolean); if (mine.length && mine.filter((k) => known.has(k)).length / mine.length >= 0.3) n += 3; else n -= 1; }
    else { const v = o.cells.map((x) => x.v).filter((x) => typeof x === "number"), m = median(f.cells.map((x) => x.v).filter((x) => typeof x === "number")); if (v.length && m >= Math.min(...v.slice(0, 5000)) && m <= Math.max(...v.slice(0, 5000))) n += 1; }
    // the one full column the file doesn't have, and the one like it that the list doesn't
    const lone = (l, is) => l.filter(is).length === 1;
    if (o.full >= 0.9 && lone(own, (x) => !taken.has(x.c) && x.kind === o.kind && x.full >= 0.9) && lone(file, (x) => !exact.has(x.i) && x.kind === f.kind)) n += 1;
    return n;
  };
  for (const { f, o } of file.filter((x) => !goes.has(x.i)).flatMap((f) => free().map((o) => ({ f, o, n: like(f, o) }))).filter((x) => x.n >= 2).sort((a, b) => b.n - a.n)) if (!goes.has(f.i) && free().includes(o)) goes.set(f.i, o.c);
  const strange = file.filter((f) => !goes.has(f.i) && f.all && f.name);
  const cols = file.map((f) => {
    const said = Object.hasOwn(to, f.i) ? to[f.i] : undefined, found = goes.has(f.i) ? goes.get(f.i) : f.all && f.name && strange.length <= 2 ? "new" : null, at = said !== undefined ? said : found;
    return { i: f.i, name: f.name || colName(f.i), to: at, how: at == null ? "out" : at === "new" ? "new" : own.find((o) => o.c === at)?.sum ? "sum" : exact.get(f.i) === at ? "same" : "like", ...(f.all ? {} : { empty: true }) };
  });
  // (a column someone gave to another than was found: the one found there first gives way)
  for (const x of cols) if (typeof x.to === "number" && !Object.hasOwn(to, x.i) && cols.some((y) => y !== x && y.to === x.to && Object.hasOwn(to, y.i))) { x.to = null; x.how = "out"; }
  const into = cols.filter((x) => typeof x.to === "number"), used = new Set(into.map((x) => x.to));
  // values of another kind than the column they land in has: a column more or less in the file, and its rows came without names
  const crossed = into.map((x) => ({ x, o: own.find((o) => o.c === x.to), f: file[x.i] })).filter(({ o, f }) => o.kind && f.kind && o.kind !== f.kind && o.full >= 0.5).map(({ o, f }) => ({ name: o.name, has: o.kind, gets: f.kind, v: f.cells.find((x) => has(x.v))?.v }));
  for (const x of cols) x.left = own.filter((o) => o.name && (!used.has(o.c) || o.c === x.to)).map((o) => ({ c: o.c, name: o.name }));

  // ---------- names spelled otherwise, and which rows are there
  const pairs = into.filter((x) => x.how !== "sum").map((x) => ({ ...x, o: own.find((o) => o.c === x.to) })), day = pairs.filter((p) => p.o.kind === "date");
  const mine = list.rows.map((r, k) => ({ r, k, keys: pairs.map((p) => keyOf(p.o.cells[k].v)) }));
  const theirs = rows.map((x) => ({ ...x, keys: pairs.map((p) => keyOf(x.cells[p.i])) }));
  const match = (left, pool, key) => {
    const by = new Map(); for (const m of pool) { const k = key(m); if (k == null) continue; const l = by.get(k); if (l) l.push(m); else by.set(k, [m]); }
    return left.filter((x) => { const k = key(x), hit = k == null ? null : by.get(k)?.shift(); if (hit) { x.hit = hit; hit.hit = x; } return !hit; });
  };
  const open = () => mine.filter((m) => !m.hit), whole = (x) => (x.keys.some(Boolean) ? x.keys.join("\u0001") : null);
  let fresh = pairs.length >= 2 ? match(theirs, open(), whole) : theirs, twice = 0;
  // (a tab for each month, and an export that starts in the last one)
  if (kin && day.length && pairs.length >= 3) {
    const left = match(theirs, kin.rows.map((_, k) => ({ keys: pairs.map((p) => keyOf(p.o.cells[k]?.v)) })), whole);
    twice = theirs.length - left.length;
    if (!both) fresh = left; else for (const x of theirs) delete x.hit;
  }
  const spelled = [];
  pairs.forEach((p, n) => {
    if (p.o.kind !== "text" || !p.o.name) return;
    const known = new Map(); for (const x of p.o.cells) if (typeof x.v === "string" && x.v.trim()) { const k = sameName(x.v), y = known.get(k) || new Map(); y.set(x.v.trim(), (y.get(x.v.trim()) || 0) + 1); known.set(k, y); }
    if (known.size > 40 && known.size > list.rows.length * 0.6) return;
    const best = (k) => [...known.get(k)].sort((a, b) => b[1] - a[1])[0][0], count = new Map();
    for (const x of fresh) { const v = x.cells[p.i].v; if (typeof v === "string" && v.trim()) { const k = sameName(v), y = count.get(k) || { n: 0, texts: new Map() }; y.n++; y.texts.set(v, (y.texts.get(v) || 0) + 1); count.set(k, y); } }
    for (const [k, y] of count) {
      if (known.has(k)) { const as = best(k); for (const [t, m] of y.texts) if (t.trim() !== as && !known.get(k).has(t.trim())) spelled.push({ c: p.to, name: p.o.name, from: t, to: as, n: m, sure: true }); continue; }
      // (both in the new rows: a slip in a few of many, or two people; asked, and no reason to take a row for one that is there)
      const often = (z) => (count.get(z)?.n || 0) + [...known.get(z).values()].reduce((a, b) => a + b, 0);
      const near = [...known.keys()].filter((z) => alike(k, z) && (!count.has(z) || y.n * 3 <= often(z)));
      if (near.length === 1) spelled.push({ c: p.to, name: p.o.name, from: [...y.texts.keys()][0], to: best(near[0]), n: y.n, sure: false, at: n, both: count.has(near[0]) });
    }
  });
  // (rows that are there but for such a name: a name corrected in the shop's list comes in every row of its export)
  const unsure = spelled.filter((x) => !x.sure && !x.both);
  if (unsure.length && fresh.length) fresh = match(fresh, open(), (x) => { const keys = x.keys.slice(); for (const s of unsure) if (keys[s.at] === keyOf(s.from)) keys[s.at] = keyOf(s.to); return keys.join("\u0001"); });
  // a number or code of its own per row: the same one is the same row, whatever else it says now
  const code = pairs.map((p, n) => n).find((n) => {
    const p = pairs[n], a = mine.map((x) => x.keys[n]), b = theirs.map((x) => x.keys[n]);
    // (hours or euros that happen to be each another number are no numbers of rows)
    if (p.o.kind === "date" || (p.o.kind === "number" && n > 0 && !/(^|[^a-z])(id|no|nr|num|number|nummer|code|ref|order|invoice|receipt)([^a-z]|$)/i.test(p.o.name)) || a.some((k) => !k) || b.some((k) => !k) || !a.every((k) => /\d/.test(k)) || a.some((k) => /^n-?\d*\.\d/.test(k)) || new Set(a).size !== a.length || new Set(b).size !== b.length) return false;
    const at = new Map(mine.map((x) => [x.keys[n], x])), both = theirs.filter((x) => at.has(x.keys[n]));
    // (a member's number stands in every month's rows: another day under it is another row)
    return both.length > 0 && both.filter((x) => day.every((d) => { const i = pairs.indexOf(d); return at.get(x.keys[n]).keys[i] === x.keys[i]; })).length >= both.length * 0.9;
  });
  const near = [];
  if (code != null) { const was = fresh; fresh = match(was, open(), (x) => x.keys[code]); near.push(...was.filter((x) => x.hit)); }
  else if (day.length && pairs.length >= 3 && fresh.length) {
    // the same but for one column, in the days both have: put right here or there since
    const d = pairs.indexOf(day[0]), num = (k) => (k.startsWith("n") ? Number(k.slice(1)) : NaN), days = (l) => l.map((x) => num(x.keys[d])).filter((x) => !Number.isNaN(x)), a = days(mine), b = days(theirs);
    const from = b.reduce((x, y) => Math.min(x, y), Infinity), until = a.reduce((x, y) => Math.max(x, y), -Infinity), within = (x) => num(x.keys[d]) >= from && num(x.keys[d]) <= until;
    // (only when most of the file's rows of those days are there: else it is another list of the same days)
    const span = theirs.filter(within), there = span.filter((x) => x.hit).length;
    if (there >= 2 && there * 2 > span.length) for (let n = 0; n < pairs.length; n++) {
      if (n === d) continue;
      const rest = (x) => (within(x) ? x.keys.map((k, i) => (i === n ? "" : k)).join("\u0001") : null), was = fresh;
      fresh = match(was, open(), rest); near.push(...was.filter((x) => x.hit));
    }
  }
  // (a name asked about counts in the rows that go in; one of a row that is there but for it is said with that row)
  for (const x of spelled) if (!x.sure) x.n = theirs.filter((y) => !y.hit && y.keys[x.at] === keyOf(x.from)).length;
  for (let i = spelled.length - 1; i >= 0; i--) if (!spelled[i].n) spelled.splice(i, 1);
  const sameAs = (c, v) => (typeof v === "string" ? spelled.find((s) => s.c === c && sameName(s.from) === sameName(v) && (s.sure ? s.from === v && same[`${c}:${v}`] !== false : same[`${c}:${s.from}`])) : null)?.to;
  const shows = (v, fmt) => (!has(v) ? "nothing" : typeof v === "number" ? formatValue(v, fmt || "General", locale).text.trim() : String(v));
  const differ = near.map((x) => ({ r: x.hit.r, key: code != null ? shows(x.cells[pairs[code].i].v) : null, cells: pairs.flatMap((p, n) => {
    if (x.keys[n] === x.hit.keys[n] || !x.keys[n]) return [];
    const now = x.cells[p.i], was = p.o.cells[x.hit.k];
    return [{ c: p.to, name: p.o.name, was: shows(was.v, was.fmt), now: shows(now.v, was.fmt && was.fmt !== "General" ? was.fmt : now.fmt), v: now.v, fmt: now.fmt }];
  }) })).filter((x) => x.cells.length).sort((a, b) => a.r - b.r);

  // Rows of the list the file ought to have and hasn't (an order cancelled since, in an export of everything): between its
  // first and its last day, or anywhere when there are no days; only when the file has most of the rows there
  const d0 = day.length ? pairs.indexOf(day[0]) : -1, time = (x) => (x.keys[d0]?.startsWith("n") ? Number(x.keys[d0].slice(1)) : NaN), days = d0 < 0 ? [] : theirs.map(time).filter((x) => !Number.isNaN(x));
  const lo = days.reduce((a, b) => Math.min(a, b), Infinity), hi = days.reduce((a, b) => Math.max(a, b), -Infinity), inside = mine.filter((x) => d0 < 0 || (time(x) > lo && time(x) < hi)), lost = inside.filter((x) => !x.hit);
  const dropped = inside.length - lost.length > Math.max(2, lost.length * 3) ? lost.map((x) => ({ r: x.r, key: pairs.slice(code ?? 0).slice(0, code != null ? 1 : 3).map((p) => { const c = p.o.cells[x.k]; return has(c.v) ? shows(c.v, c.fmt) : ""; }).filter(Boolean).join(", ") })) : [];

  // ---------- the ops: room under the list, the new columns' names, the rows, and what is taken over
  const ops = [], last = list.rows.at(-1) ?? g.r1, start = last + 1, n = fresh.length, news = cols.filter((x) => x.to === "new"), right = g.c2 + news.length;
  if (n) {
    const under = (r, c) => { const x = S.cells[addr(r, c)]; return x && (has(x.v) || x.f); };
    let room = 0; while (room <= n && !Array.from({ length: right - g.c1 + 1 }, (_, i) => g.c1 + i).some((c) => under(start + room, c))) room++;
    // (an empty row stays between the list and what stands under it)
    // (none before the Total of an emptied list: it stood right under the rows)
    const close = !list.rows.length && room <= n && totalsRow(S, start + room, g.c1, g.c2);
    const short = room > n ? 0 : close ? n - room : list.total && room === 0 ? n : n - Math.max(0, room - 1);
    if (short) ops.push({ op: "rows.insert", sheet: sid, at: start + 1, count: short, widen: true });
    if (news.length) {
      let full = false; for (const r of [g.r1, ...(list.rows.length ? list.rows : fresh.map((_, i) => start + i))]) for (let i = 1; i <= news.length && !full; i++) full = !!under(r, g.c2 + i);
      if (full) ops.push({ op: "cols.insert", sheet: sid, at: colName(g.c2 + 1), count: news.length });
      const head = S.cells[addr(g.r1, g.c2)] || S.cells[addr(g.r1, g.c1)];
      ops.push({ op: "cells.set", sheet: sid, at: addr(g.r1, g.c2 + 1), values: [news.map((x) => ({ v: x.name, ...(head?.s ? { s: head.s } : {}) }))] });
      if (list.table) ops.push({ op: "table.update", sheet: sid, table: list.table.id, range: rangeText({ ...parseRange(list.table.range), c2: right, ...(short ? { r2: parseRange(list.table.range).r2 + (list.total ? short : 0) } : {}) }) });
    }
    // how the list's last rows look: their format, a dropdown, a style all of the last three have
    const look = Array.from({ length: W }, (_, j) => {
      const l = (list.rows.length ? list.rows.slice(-3) : [start]).map((r) => S.cells[addr(r, g.c1 + j)] || {}), x = l.at(-1), out = {};
      if (x.fmt) out.fmt = x.fmt;
      if (x.type) { out.type = x.type; if (x.options) out.options = x.options; }
      if (x.s && l.every((y) => JSON.stringify(y.s) === JSON.stringify(x.s))) out.s = x.s;
      return out;
    });
    const newFmt = new Map(news.map((x) => [x.i, fresh.map((y) => y.cells[x.i].fmt).find(Boolean)]));
    const values = fresh.map((x) => {
      const out = Array.from({ length: W + news.length }, (_, j) => (j < W && !own[j].sum && (look[j].type || look[j].s) ? { ...look[j] } : null));
      for (const y of into) {
        const j = y.to - g.c1, cell = x.cells[y.i];
        if (y.how === "sum" || !has(cell.v)) continue;
        const v = sameAs(y.to, cell.v) ?? (typeof cell.v === "string" ? cell.v.trim() : cell.v), number = typeof v === "number", l = look[j];
        out[j] = { ...l, v: l.fmt === "@" ? String(plain(texts[x.r][y.i]) ?? v) : v, ...(l.fmt && (!number || isDateFormat(l.fmt) === isDateFormat(cell.fmt || "")) ? {} : cell.fmt ? { fmt: cell.fmt } : {}) };
      }
      news.forEach((y, k) => { const cell = x.cells[y.i]; if (has(cell.v)) out[W + k] = { v: cell.v, ...(newFmt.get(y.i) && typeof cell.v === "number" ? { fmt: newFmt.get(y.i) } : {}) }; });
      return out;
    });
    // (columns by a formula stay empty here: rows under the data take it, written by growUnder)
    for (let i = 0; i < values.length; i += 5000) ops.push({ op: "cells.set", sheet: sid, at: addr(start + i, g.c1), values: values.slice(i, i + 5000), grow: true });
  }
  if (take) for (const x of differ) for (const y of x.cells) ops.push({ op: "cells.set", sheet: sid, at: addr(x.r, y.c), values: [[{ v: y.v }]] });
  // a value in a column worked out here that isn't what the formula gives, in the rows both have, is no matter of the rows
  const missing = own.filter((o) => o.name && !o.sum && !used.has(o.c) && o.full >= 0.8).map((o) => o.name);
  return { cols, add: n, there: kin ? 0 : theirs.length - n, twice, blank, totals, differ, spelled: spelled.map(({ at, both, ...x }) => x), missing, dropped, crossed, at: start, rows: theirs.length, ops, kin: kin?.tab };
}
