// A person on the page and someone else on the same sheet at once, in every order of their two writes (not by chance):
// the person types, writes a formula, fills, pastes, sorts, filters, puts in, moves or takes out rows and columns,
// merges, writes under a table, renames, moves or deletes a tab, names a range, moves a chart's range, puts cells back
// from the history, and may Undo it; the other one is an agent (edit_sheet through its tools, on the sheet as it is or
// on what it read before), the same person in a second tab, or an import. The page here does what viewer/sheet.js does:
// it sends what it did with what it was made on, reads the sheet when its own are in, and moves its steps back along
// with what others moved; the server is the real one (lib/sheets.mjs), with a comment on a cell (lib/comments.mjs).
// Right is, whatever the order: nothing anybody wrote disappears without a word to somebody, every formula reads the
// cells it meant (a row's own, the Rent row's from another tab), a total is the sum of the cells it totals, the comment
// stays on its cell, an Undo takes back only its own, and everybody ends up with what the server has. Made-up words.
//   node test/sheet-merge-orders-full.mjs                      every order of every pair, with and without a filter (62,000 runs),
//                                                              in 22 parts three at a time (FULL=1 here is the same in one process, an hour)
//   ONLY="^rowOut / type / " ALL=1 ...                        those runs, and the first five of each fault
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";
import { applySheetOps, shiftSteps } from "../viewer/sheet-ops.js";
import { othersSince, sortSteps, Lost } from "../viewer/sheet-follow.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { planSort } from "../viewer/sheet-sort.js";
import { parseAddr, parseRange } from "../viewer/sheet-formula.js";

// (thousands of small writes: what a power cut would lose doesn't matter here)
process.env.OPENRENDER_FSYNC ??= "0";
let srv, app;
before(async () => { srv = await startServer({ watch: false, browser: null }); app = srv.app; });
after(async () => { await srv?.stop(); });

const clone = (x) => JSON.parse(JSON.stringify(x));
const AGENT = { name: "Agent", kind: "agent" };
// Money: a name, an amount, twice the amount in its own row, a total; Notes reads Rent's amount from Money.
const START = [
  { op: "sheet.rename", sheet: "s1", name: "Money" },
  // (the names and amounts fill from a web address, read again by itself: the "read" write below)
  { op: "source.add", sheet: "s1", at: "A1", id: "src1", kind: "url", url: "https://example.com/costs.csv", values: [["Name", "Amount"], ["Rent", 100], ["Food", 30], ["Fuel", 50], ["Gym", 20]] },
  { op: "cells.set", sheet: "s1", at: "C1", values: [["Double"], ["=B2*2"], ["=B3*2"], ["=B4*2"], ["=B5*2"]] },
  { op: "cells.set", sheet: "s1", at: "A6", values: [["Total", "=SUM(B2:B5)"]] },
  { op: "table.add", sheet: "s1", range: "A1:C5", name: "Costs" },
  { op: "chart.add", sheet: "s1", type: "bar", range: "A1:B5", at: "F2", id: "ch1" },
  { op: "name.set", name: "Costs_amounts", ref: "Money!B2:B5" },
  { op: "sheet.add", id: "s2", name: "Notes" },
  { op: "cells.set", sheet: "s2", at: "A1", values: [["Rent is", "=Money!B2"], ["note", "nwords"]] },
];
// where a name stands on Money, by what the sheet in hand says: 1-based
const rowOf = (m, name) => { const C = m.sheets.s1?.cells || {}; for (const [a, c] of Object.entries(C)) if (/^A\d+$/.test(a) && c.v === name) return +a.slice(1); return null; };
const colOf = (m, head) => { const C = m.sheets.s1?.cells || {}; for (const [a, c] of Object.entries(C)) { const p = parseAddr(a); if (p.r === 0 && c.v === head) return String.fromCharCode(65 + p.c); } return null; };

// What each writes, on the sheet as it has it (null: nothing to do there). w is a word of its own.
const WRITES = {
  type: (w) => (m) => rowOf(m, "Food") && [{ op: "cells.set", sheet: "s1", at: `D${rowOf(m, "Food")}`, values: [[w]] }],
  typeOver: (w) => (m) => rowOf(m, "Food") && [{ op: "cells.set", sheet: "s1", at: `A${rowOf(m, "Fuel")}`, values: [[`Fuel ${w}`]] }],
  amount: () => (m) => rowOf(m, "Gym") && colOf(m, "Amount") && [{ op: "cells.set", sheet: "s1", at: `${colOf(m, "Amount")}${rowOf(m, "Gym")}`, values: [[25]] }],
  formula: () => (m) => rowOf(m, "Fuel") && colOf(m, "Amount") && [{ op: "cells.set", sheet: "s1", at: `E${rowOf(m, "Fuel")}`, values: [[`=${colOf(m, "Amount")}${rowOf(m, "Fuel")}+1`]] }],
  fill: () => (m) => rowOf(m, "Rent") && rowOf(m, "Gym") && [{ op: "cells.set", sheet: "s1", at: `E${rowOf(m, "Rent")}`, values: [[`=B${rowOf(m, "Rent")}+1`]] }, { op: "cells.fill", sheet: "s1", from: `E${rowOf(m, "Rent")}`, to: `E${rowOf(m, "Rent")}:E${rowOf(m, "Rent") + 1}` }],
  paste: (w) => (m) => rowOf(m, "Rent") && [{ op: "cells.put", sheet: "s1", cells: { [`D${rowOf(m, "Rent")}`]: { v: w }, [`D${rowOf(m, "Gym") || 9}`]: { v: `${w}2` } } }],
  sort: () => (m) => m.sheets.s1 && [{ op: "sort", sheet: "s1", table: "Costs", by: [{ col: "B" }] }],
  filter: () => (m) => m.sheets.s1?.tables?.some((t) => t.name === "Costs") && [{ op: "filter.set", sheet: "s1", table: m.sheets.s1.tables.find((t) => t.name === "Costs").id, col: "B", test: "gt", value: 25 }],
  rowIn: (w) => (m) => rowOf(m, "Fuel") && [{ op: "rows.insert", sheet: "s1", at: rowOf(m, "Fuel") }, { op: "cells.set", sheet: "s1", at: `A${rowOf(m, "Fuel")}`, values: [[w, 7]] }],
  rowMove: () => (m) => rowOf(m, "Gym") && rowOf(m, "Rent") && [{ op: "rows.move", sheet: "s1", at: rowOf(m, "Gym"), to: rowOf(m, "Rent") }],
  rowOut: () => (m) => rowOf(m, "Food") && [{ op: "rows.delete", sheet: "s1", at: rowOf(m, "Food") }],
  colIn: (w) => (m) => colOf(m, "Amount") && [{ op: "cols.insert", sheet: "s1", at: colOf(m, "Amount") }, { op: "cells.set", sheet: "s1", at: `${colOf(m, "Amount")}1`, values: [[w]] }],
  colMove: () => (m) => colOf(m, "Double") && colOf(m, "Amount") && [{ op: "cols.move", sheet: "s1", at: colOf(m, "Double"), to: colOf(m, "Amount") }],
  colOut: () => (m) => colOf(m, "Double") && [{ op: "cols.delete", sheet: "s1", at: colOf(m, "Double") }],
  merge: () => (m) => rowOf(m, "Gym") && [{ op: "merge", sheet: "s1", range: `D${rowOf(m, "Gym")}:E${rowOf(m, "Gym")}` }],
  under: (w) => (m) => rowOf(m, "Total") && [{ op: "rows.insert", sheet: "s1", at: rowOf(m, "Total"), widen: true }, { op: "cells.set", sheet: "s1", at: `A${rowOf(m, "Total")}`, values: [[w, 5]] }],
  tabName: (w) => (m) => m.sheets.s2 && [{ op: "sheet.rename", sheet: "s2", name: `Notes ${w}` }],
  tabMove: () => (m) => m.sheets.s2 && [{ op: "sheet.move", sheet: "s2", to: 0 }],
  tabOut: () => (m) => m.sheets.s2 && m.book.sheets.length > 1 && [{ op: "sheet.delete", sheet: "s2" }],
  named: () => (m) => rowOf(m, "Gym") && [{ op: "name.set", name: "Gym_amount", ref: `Money!B${rowOf(m, "Gym")}` }],
  chart: () => (m) => m.sheets.s1?.charts?.length && rowOf(m, "Total") && colOf(m, "Double") && [{ op: "chart.update", sheet: "s1", chart: "ch1", range: `A1:${colOf(m, "Double")}${rowOf(m, "Total") - 1}` }],
  putBack: () => (m) => rowOf(m, "Food") && [{ op: "cells.put", sheet: "s1", cells: { [`B${rowOf(m, "Food")}`]: { v: 30 } } }],
  // the source read again by itself (sheet-source.js tick: auto), the rent up to 101: only a page does it
  read: () => (m) => m.sheets.s1?.sources?.some((x) => x.id === "src1") && [{ op: "source.fill", sheet: "s1", source: "src1", values: [["Name", "Amount"], ["Rent", 101], ["Food", 30], ["Fuel", 50], ["Gym", 20]], auto: true }],
};
const PERSON = ["type", "typeOver", "amount", "formula", "fill", "paste", "sort", "filter", "rowIn", "rowMove", "rowOut", "colIn", "colMove", "colOut", "merge", "under", "tabName", "tabMove", "tabOut", "named", "chart", "putBack"];
const OTHER = [...PERSON, "read"];

// ---------- the page, as viewer/sheet.js keeps it

function openPage(id, client) {
  const first = app.sheets.read(id);
  const P = { id, client, model: clone({ book: first.book, sheets: first.sheets }), seq: first.seq, run: first.run, base: first.seq, queue: [], undo: [], stale: false, told: [], batches: 0 };
  P.engine = createEngine(P.model);
  return P;
}
const changes = (out) => out.changed.sheets.size > 0 || out.changed.book;
// a sort goes out as the order it gave here
const sortedOps = (ops, results) => ops.flatMap((o, i) => (o.op !== "sort" || o.order ? [o] : results[i]?.order ? [{ op: "sort", sheet: o.sheet, ...results[i] }] : []));
// (sheet.js withIds: the tab in view, and ids for what is deleted; cells written under the data grow what's over them as
// a step of their own, growStep)
let ids = 0;
const withIds = (ops) => ops.map((o) => (o.sheet == null && !/^(sheet|book|name)\./.test(o.op) ? { ...o, sheet: "s1" } : o)).map((o) => ((/^(rows|cols)\.delete$/.test(o.op) || (o.op === "undo.shift" && o.count < 0)) && !o.id ? { ...o, id: `d${++ids}` } : o));
const GROWS = new Set(["cells.set", "cells.fill", "cells.copy"]);
function pageApply(P, ops, record = true) {
  ops = withIds(clone(ops));
  if (record) ops = ops.map((o) => (GROWS.has(o.op) && o.grow === undefined ? { ...o, grow: false } : o));
  let out;
  try { out = applySheetOps(P.model, clone(ops), { engine: P.engine }); } catch (e) { P.told.push(`refused here: ${e.message}`); return null; }
  P.engine.follow(out.changed);
  if (!changes(out)) return out;
  const batch = { id: `${P.client}-${++P.batches}`, ops: sortedOps(ops, out.results) };
  if (record && out.undo.length) P.undo.push({ undo: out.undo, batch });
  P.queue.push(batch);
  out.batch = batch;
  if (record) { const grow = out.results.flatMap((r) => (r?.grow ? [{ op: "ranges.grow", sheet: r.sheet, ...r.grow }] : [])); if (grow.length) pageApply(P, grow); }
  return out;
}
// The sort menu (sheet-menus.js sortRows): planned and tried on a copy first; not sorted when a formula would change.
function pageSort(P, op) {
  const t = P.model.sheets.s1.tables.find((x) => x.name === op.table), g = t && { ...parseRange(t.range) };
  if (!g) return null;
  const plan = planSort(P.model, "s1", g, op.by, false, { value: (r, c) => P.engine.value("s1", r, c), engine: P.engine });
  if (plan.danger) { P.told.push(`not sorted: ${plan.danger[0].at}`); return null; }
  return plan.ops.length ? plan.ops : null;
}
function pageUndo(P) {
  const e = P.undo.pop();
  if (!e) return;
  const out = pageApply(P, e.undo, false);
  if (!out) { P.told.push("can't undo"); return; }
  if (!changes(out)) P.told.push("can't undo: changed since");
}
function pageSave(P) {
  while (P.queue.length) {
    const b = P.queue.shift();
    let r;
    try { r = app.sheets.ops(P.id, b.ops, { author: app.sheets.person, client: P.client, batch: b.id, on: { seq: P.base, run: P.run, by: [P.client] } }); } catch (e) {
      P.told.push(`not saved: ${e.message}`);
      P.undo = P.undo.filter((x) => x.batch !== b);
      P.stale = true;
      continue;
    }
    if (r.gone?.length) P.told.push(`not saved: ${r.gone.join(", ")}`);
    if (r.over?.length) P.told.push(...r.over.map((o) => `wrote over ${o.cell} “${o.was}”`));
    if (r.repeated) { P.seq = r.seq; P.stale = true; }
    else if (!r.unchanged) { if (r.seq !== P.seq + 1) P.stale = true; P.seq = Math.max(P.seq, r.seq); }
    if (!P.queue.length && !P.stale) P.base = P.seq;
  }
}
function pageRead(P) {
  if (P.queue.length) return;
  const d = app.sheets.read(P.id, null, P.base);
  if (d.seq === P.seq && !P.stale && d.seq === P.base) return;
  let moves = null;
  try { if (d.run === P.run && !(d.from > P.base)) moves = othersSince(d.moves || [], { seq: P.base, by: [P.client] }); } catch (e) { if (!(e instanceof Lost)) throw e; }
  P.base = d.seq;
  const names = P.model.book.sheets.map(({ id, name }) => ({ id, name }));
  if (!moves) P.undo = [];
  else for (const m of moves) {
    if (m.of) continue;
    if (m.back) { P.undo = []; continue; }
    if (!names.some((s) => s.id === m.sheet)) continue;
    if (m.order) { sortSteps(P.undo, m, { sheets: names }); continue; }
    shiftSteps({ book: { sheets: names } }, P.undo, m);
    if (!m.axis) for (const s of names) if (s.id === m.sheet) s.name = m.to;
  }
  if (moves) for (const s of names) if (!d.book.sheets.some((x) => x.id === s.id)) shiftSteps({ book: { sheets: names } }, P.undo, { sheet: s.id, gone: true });
  P.model = clone({ book: d.book, sheets: d.sheets });
  P.engine = createEngine(P.model);
  P.seq = Math.max(P.seq, d.seq);
  P.stale = false;
}

// ---------- the others

// An agent's edit_sheet, through its tools and the server's door as an agent's write goes (what it hasn't been shown it
// doesn't write over, lib/unseen.mjs): on the sheet as it reads it now, or (stale) on what it read at the start.
async function agentWrite(A, id, f, read, told) {
  let m = read;
  if (!m) { await A.run("get_sheet", { id }); const d = app.sheets.read(id); m = clone({ book: d.book, sheets: d.sheets }); }
  const ops = f(m);
  if (!ops) return null;
  try { await A.run("edit_sheet", { id, ops: clone(ops) }); } catch (e) { told.push(`agent: ${e.message}`); return null; }
  return { view: m, ops };
}

// ---------- what is on the sheet

const wordsOf = (m) => {
  const out = new Map(), add = (t) => { for (const w of String(t).match(/\b[pq]w\d\b|\baw\d\b/g) || []) out.set(w, (out.get(w) || 0) + 1); };
  for (const s of m.book.sheets) { add(s.name); for (const c of Object.values(m.sheets[s.id]?.cells || {})) if (typeof c?.v === "string") add(c.v); }
  return out;
};
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
const cellsOf = (m) => JSON.stringify(sorted({ book: m.book.sheets.map((s) => s.name), names: m.book.names, sheets: Object.fromEntries(m.book.sheets.map((s) => [s.id, { cells: m.sheets[s.id]?.cells, tables: m.sheets[s.id]?.tables, charts: m.sheets[s.id]?.charts, merges: m.sheets[s.id]?.merges, rows: m.sheets[s.id]?.rows }])) }));

// Formulas read what they meant and totals are their cells' sum, on the sheet the server has.
function formulasRight(m) {
  const e = createEngine(m), bad = [], S = m.sheets.s1;
  if (!S) return bad;
  const amount = colOf(m, "Amount"), dbl = colOf(m, "Double"), total = rowOf(m, "Total");
  const val = (sid, a) => { const p = parseAddr(a); return e.value(sid, p.r, p.c); };
  const rows = Object.keys(S.cells).filter((a) => /^A\d+$/.test(a)).map((a) => +a.slice(1)).filter((r) => r > 1 && r !== total).sort((x, y) => x - y);
  for (const r of rows) {
    const f = dbl && S.cells[`${dbl}${r}`]?.f, b = amount && val("s1", `${amount}${r}`);
    if (f && typeof b === "number" && val("s1", `${dbl}${r}`) !== b * 2) bad.push(`${dbl}${r} ${f} shows ${JSON.stringify(val("s1", `${dbl}${r}`))}, its row's amount is ${b}`);
  }
  if (total && amount && S.cells[`${amount}${total}`]?.f) {
    const want = rows.filter((r) => r < total).reduce((s, r) => s + (typeof val("s1", `${amount}${r}`) === "number" ? val("s1", `${amount}${r}`) : 0), 0);
    const got = val("s1", `${amount}${total}`);
    if (got !== want) bad.push(`the total ${amount}${total} ${S.cells[`${amount}${total}`].f} shows ${JSON.stringify(got)}, its cells add up to ${want}`);
  }
  // the named range and the chart's range take in every row of the list, also one put in or typed over the total, and
  // the name the amounts
  const list = rows.filter((r) => r < (total || 1e9));
  const inside = (text, what) => {
    const g = parseRange(String(text).replace(/^.*!/, "").replace(/\$/g, ""));
    if (!g) return;
    const out = list.filter((r) => r - 1 < g.r1 || r - 1 > g.r2);
    if (out.length) bad.push(`${what} ${text} leaves out row${out.length > 1 ? "s" : ""} ${out.join(", ")} of the list`);
    if (what === "the name Costs_amounts" && amount && (g.c1 !== amount.charCodeAt(0) - 65 || g.c2 !== g.c1)) bad.push(`${what} ${text} isn't the Amount column ${amount}`);
  };
  if (m.book.names?.Costs_amounts && !/#REF/.test(m.book.names.Costs_amounts)) inside(m.book.names.Costs_amounts, "the name Costs_amounts");
  const ch = S.charts?.find((c) => c.id === "ch1");
  if (ch && !/#REF/.test(ch.range)) inside(ch.range, "the chart's range");
  const rent = rowOf(m, "Rent");
  if (m.sheets.s2?.cells.B1?.f && rent && amount && JSON.stringify(val("s2", "B1")) !== JSON.stringify(val("s1", `${amount}${rent}`))) bad.push(`Notes!B1 ${m.sheets.s2.cells.B1.f} shows ${JSON.stringify(val("s2", "B1"))}, Rent's amount is ${JSON.stringify(val("s1", `${amount}${rent}`))}`);
  return bad;
}

const byPage = (P, ops) => (ops && ops[0].op === "sort" ? pageSort(P, ops[0]) : ops);

// ---------- one run

let made = 0;
async function run(pk, ok, kind, events, filtered = false) {
  const id = app.store.create({ type: "sheet", title: `orders ${++made}` }).id;
  app.sheets.ops(id, START);
  // a filter everyone sees, on for every kind of write: Gym's row (20) hidden
  if (filtered) app.sheets.ops(id, [{ op: "filter.set", sheet: "s1", table: app.sheets.live(id).model.sheets.s1.tables[0].id, col: "B", test: "gt", value: 25 }]);
  app.comments.create(id, { text: "Is this right?", anchor: { sheet: "s1", cell: "B3" } });
  const P = openPage(id, "page"), Q = kind === "tab" ? openPage(id, "page2") : null, told = P.told, A = kind === "agent" ? people(srv).agent({ name: "Agent" }) : null;
  const pw = `pw${1}`, ow = kind === "tab" ? "qw1" : "aw1";
  const mine = WRITES[pk](pw), theirs = WRITES[ok](ow);
  const acts = [], onServer = new Set();
  let gym25 = false;
  const look = () => { const M = app.sheets.live(id).model; for (const w of wordsOf(M).keys()) onServer.add(w); const g = rowOf(M, "Gym"), a = colOf(M, "Amount"); if (g && a && M.sheets.s1.cells[`${a}${g}`]?.v === 25) gym25 = true; };
  let read = null;
  for (const ev of events) {
    if (ev === "read") { if (A) await A.run("get_sheet", { id }); const d = app.sheets.read(id); read = clone({ book: d.book, sheets: d.sheets }); }
    else if (ev === "P") { const view = clone(P.model), ops = byPage(P, mine(P.model)); if (ops) { const out = pageApply(P, ops); if (out) acts.push({ who: "p", view, ops }); } }
    else if (ev === "U") { const view = clone(P.model), e = P.undo.at(-1); pageUndo(P); if (e) acts.push({ who: "p", undo: true, view, ops: e.undo }); }
    else if (ev === "save") { pageSave(P); look(); }
    else if (ev === "recv") pageRead(P);
    else if (ev === "A" || ev === "As") {
      if (Q) { pageRead(Q); const view = clone(Q.model), ops = byPage(Q, theirs(Q.model)); if (ops && pageApply(Q, ops)) acts.push({ who: "q", view, ops, read: ok === "read" }); if (ev === "A") pageSave(Q); else Q.late = true; }
      else if (kind === "import") { const view = clone(app.sheets.live(id).model); try { app.sheets.importFile(id, Buffer.from(`Item,Amount\naw1 import,${ok.length}\n`), { format: "csv", name: ok.startsWith("tab") ? "Notes" : "Bank", client: "importer" }); acts.push({ who: "a", view, ops: [] }); } catch (e) { told.push(`import: ${e.message}`); } }
      else { const a = await agentWrite(A, id, theirs, ev === "As" ? read : null, told); if (a) acts.push({ who: "a", ...a }); }
      look();
    }
  }
  pageSave(P); look();
  if (Q) { pageSave(Q); Q.told.forEach((t) => told.push(`tab 2 ${t}`)); look(); pageRead(Q); }
  pageRead(P);
  const S = app.sheets.live(id).model, bad = [];
  // everybody has what the server has
  if (cellsOf(P.model) !== cellsOf(S)) { bad.push("the page differs from the server"); if (process.env.DIFF) { const a = JSON.parse(cellsOf(P.model)), b = JSON.parse(cellsOf(S)); console.log(JSON.stringify(a).length, JSON.stringify(b).length); for (const k of Object.keys(b.sheets)) for (const f of Object.keys(b.sheets[k] || {})) if (JSON.stringify(a.sheets[k]?.[f]) !== JSON.stringify(b.sheets[k][f])) console.log(k, f, "\npage  ", JSON.stringify(a.sheets[k]?.[f]), "\nserver", JSON.stringify(b.sheets[k][f])); } }
  if (Q && cellsOf(Q.model) !== cellsOf(S)) bad.push("tab 2 differs from the server");
  // no word gone without a word
  const now = wordsOf(S), wrote = { [pw]: "p", [ow]: Q ? "q" : "a" };
  // the comment on Food's amount is on Food's amount, while both are there
  const food = rowOf(S, "Food"), amount = colOf(S, "Amount"), on = app.comments.list(id).threads?.[0]?.anchor ?? app.comments.list(id)[0]?.anchor;
  if (food && amount && on && on.cell !== `${amount}${food}`) bad.push(`the comment on Food's amount is on ${on.cell}, Food's amount is ${amount}${food}`);
  for (const [w, who] of Object.entries(wrote)) {
    const madeIt = acts.some((x) => x.who === who && !x.undo && new RegExp(`\\b${w}\\b`).test(JSON.stringify(x.ops)));      // (as a word: a table's made-up id can have the letters qw1 in it)
    if (!madeIt || now.has(w)) continue;
    if (!onServer.has(w)) { if (!told.some((t) => /not saved|refused|nothing was written|agent:/.test(t))) bad.push(`${w} never got to the server, and nobody was told`); continue; }
    // taken out by someone who saw it there, or by its own writer's Undo; or said
    const knew = acts.some((x) => (!x.undo || x.who === who) && !x.read && x.view && wordsOf(x.view).has(w) && (() => { try { const v = clone(x.view); applySheetOps(v, clone(x.ops)); return !wordsOf(v).has(w); } catch { return false; } })());
    if (!knew && !told.some((t) => t.includes(w))) bad.push(`${w} is gone, and nobody was told`);
  }
  for (const [w, k] of now) if (k > 1 && !/[pq]w1\d/.test(w)) bad.push(`${w} is there ${k} times`);
  // an amount the person put in, on the server, isn't the feed's again after a reading by itself, unless the person took it back
  { const g = rowOf(S, "Gym"), a = colOf(S, "Amount"), undone = events.includes("U"); if (ok === "read" && pk === "amount" && gym25 && !undone && g && a && S.sheets.s1.cells[`${a}${g}`]?.v === 20) bad.push("the 25 put in for Gym is the feed's 20 again after a reading by itself"); }
  bad.push(...formulasRight(S));
  // (gone with its run: a server holding thousands of sheets gets slower at each)
  app.sheets.forget(id); app.store.purge(app.store.remove(id).trashId);
  return { bad, told };
}

// Every order: the other one's write before, between and after the person's change and its Undo, the page hearing of it
// at once or at its next save, on the sheet as it is or on what it read at the start.
function orders(undo) {
  const person = undo ? ["P", "save", "U", "save"] : ["P", "save"];
  const out = [];
  for (let i = 0; i <= person.length; i++) for (const kind of ["A", "As"]) for (const late of [false, true]) {
    const ev = [...person];
    ev.splice(i, 0, ...(late ? [kind] : [kind, "recv"]));
    out.push(["read", ...ev]);
  }
  return out;
}

// The normal run takes every pair of writes in one order each, the orders taken in turn, with the filter on in turn too
// (an agent's every other pair: each of its writes goes through its tools); FULL=1 takes every order of every pair, with
// and without the filter (62,000 runs, an hour). ONLY=<regexp>
// on "person / other / order" picks runs.
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null, FULL = !!process.env.FULL || !!ONLY;
for (const kind of ["agent", "tab", "import"]) for (const undo of [false, true]) {
  test(`the person's change ${undo ? "and its Undo " : ""}and ${{ tab: "the same person's in a second tab", agent: "an agent's", import: "an import" }[kind]}, in ${FULL ? "every order" : "one order a pair"}`, async () => {
    const faults = new Map();
    let runs = 0;
    let pair = 0;
    for (const pk of PERSON) for (const ok of OTHER) {
      if (kind === "import" && ok !== OTHER[0] && ok !== "tabName") continue;      // (an import is one write, whatever ok says: its tab's name)
      if (ok === "read" && kind !== "tab") continue;      // (a reading by itself is a page's)
      const list = orders(undo), step = kind === "agent" ? 2 : 1, k = pair++;
      for (const [i, ev] of list.entries()) for (const filtered of [false, true]) {
      const name = `${pk} / ${ok} / ${ev.join(" ")}${filtered ? " / filtered" : ""}`;
      if (ONLY ? !ONLY.test(name) : !FULL && (k % step || i !== Math.floor(k / step) % list.length || filtered !== (Math.floor(k / step / list.length) % 2 === 1))) continue;
      runs++;
      let r;
      try { r = await run(pk, ok, kind, ev, filtered); } catch (e) { r = { bad: [`threw: ${e.message.split("\n")[0]}`], told: [] }; }
      for (const b of r.bad) { const k = b.replace(/\d+/g, "#"); if (!faults.has(k)) faults.set(k, []); faults.get(k).push(`${name}: ${b}${r.told.length ? ` [told: ${r.told.join("; ")}]` : ""}`); }
      }
    }
    const list = [...faults].map(([k, xs]) => `${xs.length}x ${xs[0]}`);
    if (process.env.ALL) for (const [, xs] of faults) console.log(xs.slice(0, 5).join("\n"));
    assert.deepEqual(list, [], `${runs} runs`);
  });
}
