// A guided tour of a sheet, given by an agent: a chat message carries it (tour: {steps}, lib/comments.mjs), and the page
// shows it step by step over the cells (viewer/sheet-tour.js). Nothing of it is in the sheet.
//
// A step as the agent writes it: {title, text, cells, change?, from?}; cells, change and from name cells in words
// ("Costs!B4:D9", "'My data'!A1", a tab's name for all of it, a table, a named range, a chart's id; without a tab, on the
// step's own). A step as it is kept: {title, text, at: place, change?: [place], from?: [place]}, a place being
// {sheet, cell, to?, chart?}, which follows its rows and columns as a comment does.
//
// What it says is held against the sheet: cells that are empty, a cell to change that is a formula or locked, or a tab
// that isn't there are refused, all at once and with the step's number, so what the person is shown is so. A block takes in
// the cells to type in that stick out of it, and a tab its formulas read that from leaves out is put there.

import { parseRange, parseOpen, parseAddr, addr, tokenize, refRange } from "../viewer/sheet-formula.js";
import { StoreError } from "./store.mjs";
import { lockedOn } from "./sheet-guard.mjs";

const STEPS = 20, TITLE = 80, TEXT = 500, PLACES = 8, WORDS = 1000;
// What a whole tour may have looked at in the sheet: cells gone through, and formulas taken apart. It is read while
// everybody else waits; past it a block counts as one that is as it should be.
const LOOK = 3000000, READ = 40000;
const FORM = '{title, text (at most 500 characters), cells: "Costs!B4:D9", change: "Costs!B4:B9" (the cells to type in), from: "Rates!A1:B9" (where the figures come from)}';
const bad = (m) => { throw new StoreError(400, m); };
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const quoted = (v) => JSON.stringify(String(v)).slice(0, 80);
const listed = (l, n = 3) => l.slice(0, n).join(", ") + (l.length > n ? ` and ${l.length - n} more` : "");
// Plain words: the marks an agent writes out of habit would show as they are.
const plain = (v) => String(v).replace(/\*\*(.+?)\*\*/gs, "$1").replace(/`([^`]+)`/g, "$1").replace(/[ \t]+/g, " ").trim();

// steps as the agent wrote them -> steps as they are kept. sheet: {model, engine, placeOf(model, tab, words)}
export function readTour(steps, { model, engine, placeOf }) {
  if (!Array.isArray(steps) || !steps.length) bad(`a tour is a list of steps, each ${FORM}`);
  if (steps.length > STEPS) bad(`a tour has at most ${STEPS} steps; there are ${steps.length}. One for each tab or block that matters is enough`);
  // each sheet's formulas once for the tour, by where they stand
  const wrong = [], out = [], known = new Map(), left = { n: LOOK, read: READ };
  const formulas = (sid) => {
    if (!known.has(sid)) { const l = []; for (const [a, cell] of Object.entries(model.sheets[sid].cells)) { const q = cell.f && parseAddr(a); if (q) l.push({ a, f: cell.f, r: q.r, c: q.c }); } known.set(sid, l); }
    return known.get(sid);
  };
  steps.forEach((s, i) => { try { out.push(stepOf(s, { model, engine, placeOf, formulas, left }, i + 1)); } catch (e) { if (!(e.status < 500)) throw e; wrong.push(`Step ${i + 1}: ${e.message}`); } });
  if (wrong.length) bad(wrong.join("\n"));
  return { steps: out };
}

function stepOf(s, on, n) {
  if (!isObj(s)) bad(`a step is ${FORM}`);
  const strange = Object.keys(s).filter((k) => !["title", "text", "cells", "change", "from"].includes(k));
  if (strange.length) bad(`a step has no ${listed(strange).slice(0, 200)}; it is ${FORM}`);
  const words = (k, max) => {
    if (typeof s[k] !== "string" || !s[k].trim()) bad(`${k} is missing; a step is ${FORM}`);
    const t = s[k].length > max * 4 ? s[k] : plain(s[k]);
    if (t.length > max) bad(`${k} is ${t.length} characters; at most ${max}, as it stands on a small card beside the cells`);
    return t;
  };
  // (the card counts the steps itself)
  const title = words("title", TITLE).replace(/\s+/g, " ").replace(new RegExp(`^(step )?${n}[.):]\\s+(?=\\S)`, "i"), ""), text = words("text", TEXT);
  if (typeof s.cells !== "string" || !s.cells.trim()) bad(`cells is missing; a step is ${FORM}`);
  const first = pieces(s.cells, on.model);
  if (first.length > 1) bad(`cells is one block, not ${first.length}: make a step of each, or take the block around them`);
  if (!first.length) bad(`cells is missing; a step is ${FORM}`);
  const at = place(first[0], null, on), list = (k) => {
    const l = s[k] == null || s[k] === "" ? [] : pieces(s[k], on.model);
    if (l.length > PLACES) bad(`${k} names ${l.length} blocks; at most ${PLACES}`);
    return l.map((t) => place(t, at.sheet, on));
  };
  const change = list("change"), from = list("from");
  for (const p of change) typedIn(p, on);
  if (!change.some((c) => c.sheet === at.sheet)) filled(at, "cells", on);
  for (const p of from) filled(p, "from", on);
  if (!at.chart) {
    const g = gridOf(at);
    for (const c of change) { const k = c.sheet === at.sheet && gridOf(c); if (k && k.r1 <= g.r2 && k.r2 >= g.r1 && k.c1 <= g.c2 && k.c2 >= g.c1) Object.assign(g, { r1: Math.min(g.r1, k.r1), c1: Math.min(g.c1, k.c1), r2: Math.max(g.r2, k.r2), c2: Math.max(g.c2, k.c2) }); }
    Object.assign(at, placeOn(at.sheet, g));
    from.push(...readBy(at, from, on).slice(0, PLACES - from.length));
  }
  return { title, text, at, ...(change.length ? { change } : {}), ...(from.length ? { from } : {}) };
}

// "Costs!B4:B9, 'A, b'!C1" -> its pieces; a comma inside quotes is a tab's own.
function pieces(v, model) {
  const isTab = (t) => model.book.sheets.some((x) => x.name.toLowerCase() === t.trim().toLowerCase());
  if ((Array.isArray(v) ? v : [v]).reduce((n, t) => n + String(t).length + 1, 0) > WORDS) bad(`${quoted(v)}… is too long to be places in a sheet; at most ${WORDS} characters`);
  const all = (Array.isArray(v) ? v : [v]).flatMap((t) => (typeof t === "string" && isTab(t) ? [t] : typeof t === "string" ? t.match(/(?:'(?:[^']|'')*'|[^,'])+/g) || [] : bad(`${quoted(t)} is no place; name cells like "Costs!B4:D9"`)));
  return all.map((t) => t.trim()).filter(Boolean);
}

function place(words, base, { model, engine, placeOf }) {
  const sheets = model.book.sheets, tabs = sheets.map((x) => x.name), low = (t) => String(t).trim().toLowerCase();
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(words), name = m && (m[1] != null ? m[1].replace(/''/g, "'") : m[2]);
  const tabOf = (n) => sheets.find((x) => x.id === n) || sheets.find((x) => low(x.name) === low(n));
  let s = m ? tabOf(name) || bad(`no tab ${quoted(name)}; the tabs are ${tabs.map((t) => JSON.stringify(t)).join(", ")}`) : null, g, chart = null;
  const rest = m ? m[3] : words;
  const charts = (s ? [s] : sheets).flatMap((x) => (model.sheets[x.id].charts || []).filter((c) => c.id === rest).map((c) => ({ s: x, c })));
  if (charts.length === 1) { const p = parseAddr(charts[0].c.at) || { r: 0, c: 0 }; return { sheet: charts[0].s.id, cell: addr(p.r, p.c), chart: rest }; }
  g = parseRange(rest) || parseOpen(rest);
  if (!m && !g) { const whole = tabOf(words.replace(/^'(.*)'$/s, "$1")); if (whole) { s = whole; g = { r1: 0, c1: 0, r2: Infinity, c2: Infinity }; } }
  if (!g) { const p = placeOf(model, s?.id ?? null, rest); s = p.s; g = p.g; }
  if (!s && base) s = sheets.find((x) => x.id === base);
  if (!s && sheets.length > 1) bad(`${quoted(words)} doesn't say on which tab; write ${JSON.stringify(`${tabWord(tabs[0])}!${rest}`)}. The tabs are ${tabs.map((t) => JSON.stringify(t)).join(", ")}`);
  s ||= sheets[0];
  // a whole column, row or tab: as far as the sheet goes
  const b = engine.bounds(s.id), r2 = Math.min(g.r2, Math.max(g.r1, b.rows - 1)), c2 = Math.min(g.c2, Math.max(g.c1, b.cols - 1));
  const long = g.r2 - g.r1 > 5000 || g.c2 - g.c1 > 500, to = long ? { r: r2, c: c2 } : { r: g.r2, c: g.c2 };
  return { sheet: s.id, cell: addr(g.r1, g.c1), ...(to.r > g.r1 || to.c > g.c1 ? { to: addr(to.r, to.c) } : {}), ...(chart ? { chart } : {}) };
}
const tabWord = (n) => (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(n) ? n : `'${n.replace(/'/g, "''")}'`);
const gridOf = (p) => { const a = parseAddr(p.cell), b = parseAddr(p.to || p.cell); return { r1: a.r, c1: a.c, r2: b.r, c2: b.c }; };
const placeOn = (sheet, g) => ({ sheet, cell: addr(g.r1, g.c1), ...(g.r2 > g.r1 || g.c2 > g.c1 ? { to: addr(g.r2, g.c2) } : {}) });
const nameOf = (p, model) => `${tabWord(model.book.sheets.find((x) => x.id === p.sheet).name)}!${p.cell}${p.to ? `:${p.to}` : ""}`;

// What the block's formulas read on tabs that from doesn't name: the ranges, or, of many, the block around them.
function readBy(p, from, { model, engine, formulas, left }) {
  const g = gridOf(p), named = new Set([p.sheet, ...from.map((x) => x.sheet)]), on = new Map();
  for (const q of formulas(p.sheet)) {
    if (q.r < g.r1 || q.r > g.r2 || q.c < g.c1 || q.c > g.c2) continue;
    if (--left.read < 0) break;
    let list = [];
    try { list = tokenize(q.f); } catch { continue; }
    for (const t of list) {
      if (!t.sheet || !t.parts) continue;
      const s = model.book.sheets.find((x) => x.name.toLowerCase() === String(t.sheet).toLowerCase());
      if (!s || named.has(s.id)) continue;
      const b = engine.bounds(s.id), r = refRange(t), k = { r1: r.r1, c1: r.c1, r2: Math.min(r.r2, Math.max(r.r1, b.rows - 1)), c2: Math.min(r.c2, Math.max(r.c1, b.cols - 1)) };
      if (!on.has(s.id)) on.set(s.id, new Map());
      on.get(s.id).set(Object.values(k).join(), k);
    }
  }
  return [...on].flatMap(([sheet, m]) => {
    const l = [...m.values()], one = { r1: Math.min(...l.map((k) => k.r1)), c1: Math.min(...l.map((k) => k.c1)), r2: Math.max(...l.map((k) => k.r2)), c2: Math.max(...l.map((k) => k.c2)) };
    return (l.length > 2 ? [one] : l).map((k) => placeOn(sheet, k));
  });
}

// A block that shows nothing at all is a wrong address.
function filled(p, k, { model, engine, left }) {
  if (p.chart) return;
  const g = gridOf(p), S = model.sheets[p.sheet];
  if (engine.showsIn(p.sheet, g, left)) return;
  // (a chart stands on empty cells)
  if ((S.charts || []).some((ch) => { const a = parseAddr(ch.at); return a && a.r >= g.r1 && a.r <= g.r2 && a.c >= g.c1 && a.c <= g.c2; })) return;
  bad(`${k}: ${nameOf(p, model)} is empty; look the address up with get_sheet`);
}
// The cells to change are ones a person types in: no formula, and not locked.
function typedIn(p, { model, formulas }) {
  if (p.chart) bad(`change: ${p.chart} is a chart; name the cells to type in`);
  const g = gridOf(p), S = model.sheets[p.sheet], f = formulas(p.sheet).filter((q) => q.r >= g.r1 && q.r <= g.r2 && q.c >= g.c1 && q.c <= g.c2).map((q) => q.a);
  if (f.length) bad(`change: ${listed(f)} in ${nameOf(p, model)} ${f.length === 1 ? "holds a formula" : "hold formulas"}, and typing there would take ${f.length === 1 ? "it" : "them"} away; name only the cells to type in`);
  const s = model.book.sheets.find((x) => x.id === p.sheet), lock = lockedOn(s, S);
  if (lock && (lock.whole || lock.ranges.some((q) => q.r1 <= g.r2 && q.r2 >= g.r1 && q.c1 <= g.c2 && q.c2 >= g.c1))) bad(`change: ${nameOf(p, model)} is protected; leave it out, or say in text who may change it`);
}
