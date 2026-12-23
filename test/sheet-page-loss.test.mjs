// Two people at one sheet at random: one at the page (typing, pasting, filling, clearing, cutting, replacing, filling from
// an address, moving rows and columns, sorting and filtering for themselves or for everyone, back and forward), an agent
// beside them, and saves that are held, refused or lost. What every cell should hold is kept here, by rows and columns
// that have a name of their own, not by what the page says.
//   SEED=5 STORIES=40 STEPS=60 node --test test/sheet-page-loss.test.mjs     LOG=1: what a story did
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, net, fire, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));

const FULL_R = 1048575, FULL_C = 16383;
const El = document.createElement("div").constructor;
const click = (el) => el.dispatchEvent({ type: "click", bubbles: true, target: el, preventDefault() {}, stopPropagation() {} });
// every question is answered with yes
Object.assign(El.prototype, { showModal() { setTimeout(() => { for (const fn of this._listeners?.get("click") || []) fn({ target: { closest: () => ({ value: "yes" }) } }); }, 0); }, close() { for (const fn of this._listeners?.get("close") || []) fn({}); } });

const letter = (c) => (c > 25 ? letter(Math.floor(c / 26) - 1) : "") + String.fromCharCode(65 + (c % 26));
const at = (r, c) => letter(c) + (r + 1);
function dice(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- the sheet as it should be: rows and cols are names in their order, a cell is at "row|col": a value, or
// {ref: the cell it reads}

let names = 0;
const fresh = (p) => `${p}${++names}`;
class Grid {
  constructor(R, C) { this.rows = Array.from({ length: R }, () => fresh("r")); this.cols = Array.from({ length: C }, () => fresh("c")); this.cells = new Map(); }
  key(r, c) { while (this.rows.length <= r) this.rows.push(fresh("r")); while (this.cols.length <= c) this.cols.push(fresh("c")); return `${this.rows[r]}|${this.cols[c]}`; }
  get(r, c) { return this.cells.get(this.key(r, c)) ?? null; }
  put(k, v) { if (v == null) this.cells.delete(k); else this.cells.set(k, v); }
  text(v) { if (!v?.ref) return v; const [r, c] = v.ref.split("|"), i = this.rows.indexOf(r), j = this.cols.indexOf(c); return i < 0 || j < 0 ? "=#REF!" : "=" + at(i, j); }
  out(rows = this.rows, cols = this.cols) {
    const was = [this.rows, this.cols], o = {};
    [this.rows, this.cols] = [rows, cols];
    for (const [k, v] of this.cells) { const [r, c] = k.split("|"), i = rows.indexOf(r), j = cols.indexOf(c); if (i >= 0 && j >= 0) o[at(i, j)] = this.text(v); }
    [this.rows, this.cols] = was;
    return o;
  }
}
const plain = (cells) => Object.fromEntries(Object.entries(cells).map(([k, c]) => [k, c.f ?? c.v]).filter(([, v]) => v != null && v !== ""));
const same = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => a[k] === b[k]); };
const differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).slice(0, 8).map((k) => `${k}: should be ${JSON.stringify(a[k])}, is ${JSON.stringify(b[k])}`).join("; ");
const whole = (S) => { const { mine, ...x } = S; return JSON.stringify(Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, k === "cells" || k === "rows" || k === "cols" ? Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([a, o]) => [a, Object.entries(o || {}).sort(([p], [q]) => (p < q ? -1 : 1))]) : v || []]))); };

// ---------- a story

const KINDS = ["type", "type", "type", "paste", "paste", "copy", "cut", "fillDown", "fillRight", "clear", "clear", "replace", "insert", "insert", "delete", "delete", "move", "move", "moveCols", "sortAll", "group", "fold", "source", "refill",
  "sortMe", "sortMe", "filterMe", "filterMe", "filterAll", "view", "everyone", "undo", "undo", "undo", "undo", "redo", "redo",
  "hold", "lost", "refused", "away",
  "aSet", "aSet", "aInsert", "aInsert", "aDelete", "aMove", "aMoveCols", "aSort", "aClear", "aGroup"];
export function makeStory(seed, steps) { const rnd = dice(seed * 7919); return Array.from({ length: steps }, () => ({ k: KINDS[Math.floor(rnd() * KINDS.length)], n: Array.from({ length: 6 }, () => Math.round(rnd() * 1e4) / 1e4) })); }

const N = 8, COLS = 5;      // a table in A to E; F is where the agent writes while a save is held, G has formulas
export async function play(story) {
  names = 0;
  net.gate = null;
  for (let i = localStorage.length; i--;) localStorage.removeItem(localStorage.key(i));
  const M = new Grid(N + 1, 7), first = [["id", "k", "note", "x", "y"], ...Array.from({ length: N }, (_, i) => [`id${i}`, (i * 5) % 7, `n${i}`, `x${i}`, ""])];
  first.forEach((row, r) => row.forEach((v, c) => M.put(M.key(r, c), v === "" ? null : v)));
  const reads = [[2, 0], [4, 2], [7, 3]];
  reads.forEach(([r, c], i) => M.put(M.key(i, 6), { ref: M.key(r, c) }));
  const apart = new Set([M.cols[5], M.cols[6]]);       // columns nobody takes out
  const p = await openSheet([{ op: "cells.set", at: "A1", values: first.map((r) => r.map((v) => (v === "" ? null : v))) }, { op: "cells.set", at: "G1", values: reads.map(([r, c]) => ["=" + at(r, c)]) }, { op: "table.add", id: "t1", range: `A1:E${N + 1}` }]);
  const { X } = hooks, { G } = X, log = [];
  let undo = [], redo = [], word = 0, held = null, busy = false, sid = "s1", there = null;      // there: the sheet the server has while ours wait
  const wrote = new Set();
  const S = () => G.model.sheets[sid], here = () => plain(S().cells), server = async () => (await (await fetch(p.at)).json()).sheets[sid];
  const say = () => log.map((l, i) => `${i}. ${l}`).slice(-(Number(process.env.LAST) || 14)).join("\n");
  const check = (what) => {
    const a = M.out(), b = here();
    for (const r of wrote) { const k = at(M.rows.indexOf(r), M.cols.indexOf([...apart][0])); delete a[k]; delete b[k]; } if (!same(a, b)) assert.fail(`${what}: ${differ(a, b)}\n${say()}`);
  };
  // ours are in, and the page holds what the files hold
  const settle = async () => {
    held?.(); held = there = null; wrote.clear(); net.gate = gate; fire("online");
    await until(() => X.settled());
    let srv = null;
    await until(async () => { srv = await server(); return whole(S()) === whole(srv); }, 4000).catch(() => {});
    check("the page");
    const a = M.out(), b = plain(srv.cells);
    if (!same(a, b)) assert.fail(`the files: ${differ(a, b)}\n${say()}`);
    assert.equal(whole(S()), whole(srv), `the page and the files are not the same\n${say()}`);
  };
  let pull = [];
  const gate = (url, o, go) => (String(url).endsWith("/pull") ? new Response(JSON.stringify({ values: pull, at: new Date().toISOString() })) : go());
  net.gate = gate;
  const tableOf = () => { const t = S().tables.find((x) => x.id === "t1"); if (!t) return null; const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(t.range), col = (s) => [...s].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1; return { t, c1: col(m[1]), r1: m[2] - 1, c2: col(m[3]), r2: m[4] - 1 }; };
  const used = () => { let r = 1, c = 1; for (const k of Object.keys(M.out())) { const m = /^([A-Z]+)(\d+)$/.exec(k); r = Math.max(r, Number(m[2])); c = Math.max(c, [...m[1]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0)); } return { r, c }; };
  // the rows as they stand on the screen, from the top
  const seen = (n) => { const out = []; for (let i = 0; out.length < n && i < 200; i++) { const r = G.order.row(i); if (!G.hiddenRows.has(r)) out.push(r); } return out; };
  const key = (k, x = {}) => $(".sx-sink")._listeners.get("keydown").forEach((fn) => fn({ key: k, preventDefault() {}, stopPropagation() {}, ...x }));
  const clipboard = (kind, data) => { document.activeElement = $(".sx-sink"); for (const fn of document._listeners.get(kind) || []) fn({ preventDefault() {}, clipboardData: { getData: (t) => data[t] || "", setData: (t, v) => { data[t] = v; } } }); };
  const menu = (kind, re) => { X.menus.headerMenu(kind, 10, 10); const b = [...document.querySelectorAll(".menu button")].find((x) => re.test(x.textContent.trim())); assert.ok(b, `no ${re} in the menu\n${say()}`); click(b); };
  const select = (r1, c1, r2 = r1, c2 = c1) => { X.setSel(r1, c1); if (r2 !== r1 || c2 !== c1) X.setSel(r2, c2, { extend: true, end: { r: r2, c: c2 } }); document.activeElement = $(".sx-sink"); };
  const rowsOf = (a, b) => { X.setSel(a, 0, { range: { r1: a, r2: a, c1: 0, c2: FULL_C } }); if (b !== a) X.setSel(b, FULL_C, { extend: true, end: { r: b, c: FULL_C } }); };
  const step = (s) => { undo.push(s); redo = []; };
  // cells that get these values: [[row, col, value]]
  const sets = (list) => { const s = { kind: "sets", list: [] }, seenKeys = new Map(); for (const [r, c, v] of list) { const k = M.key(r, c); if (seenKeys.has(k)) { const o = seenKeys.get(k); o.now = v ?? null; } else { const o = { k, was: M.cells.get(k) ?? null, now: v ?? null }; seenKeys.set(k, o); s.list.push(o); } M.put(k, v); } s.list = s.list.filter((o) => JSON.stringify(o.was) !== JSON.stringify(o.now)); return s; };
  // a step with nothing in it is no step
  const did = (s) => { if (s.list.length) step(s); };
  // lines put at i; taken out; moved
  const takeOut = (ax, i, n) => M[ax].splice(i, n);
  const reach = (ax, i) => (ax === "rows" ? M.key(i, 0) : M.key(0, i));
  const theirs = (kind) => { for (const l of [undo, redo]) { for (const s of l) s.among = true; if (kind === "sort") l.length = 0; else { const i = l.findLastIndex((s) => s.kind === "sort"); if (i >= 0) l.splice(0, i + 1); } } };
  // Where lines that come back stand is the page's to say, when others moved some meanwhile: some place has to fit.
  const settleAt = (ax, ids, want) => {
    const list = M[ax].filter((x) => !ids.includes(x)), now = here();
    const tries = [...Array(list.length + 1).keys()].sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
    for (const i of tries) { const l = [...list.slice(0, i), ...ids, ...list.slice(i)]; if (same(M.out(ax === "rows" ? l : M.rows, ax === "cols" ? l : M.cols), now)) { M[ax] = l; return; } }
    M[ax] = [...list.slice(0, want), ...ids, ...list.slice(want)];
  };
  // one of our steps back (or forward): what it should do to the grid -> the step the other way, or null when it can't
  const back = (s) => {
    if (s.kind === "grow") return s;
    if (s.kind === "sets") {
      const out = { kind: "sets", list: [] };
      for (const o of s.list) { const cur = M.cells.get(o.k) ?? null; if (JSON.stringify(cur) !== JSON.stringify(o.now)) continue; M.put(o.k, o.was); out.list.push({ k: o.k, was: o.now, now: o.was }); }
      return out;
    }
    if (s.kind === "many") { const out = []; for (const x of s.list) out.unshift(back(x)); return { kind: "many", list: out }; }
    if (s.kind === "in") {
      // refused when they hold something that they did not when they were put in
      const own = [...M.cells].some(([k, v]) => { const [r, c] = k.split("|"); return s.ids.includes(s.ax === "rows" ? r : c) && M.rows.includes(r) && M.cols.includes(c) && JSON.stringify(v) !== JSON.stringify(s.had?.get(k)); });
      if (own) return null;
      const i = M[s.ax].indexOf(s.ids.find((x) => M[s.ax].includes(x))), left = M[s.ax].filter((x) => !s.ids.includes(x)), ids = s.ids.filter((x) => M[s.ax].includes(x));
      M[s.ax] = left;
      return { kind: "out", ax: s.ax, ids, at: i };
    }
    if (s.kind === "out") { const i = s.at; if (!s.among) M[s.ax].splice(i, 0, ...s.ids); return { kind: "in", ax: s.ax, ids: s.ids, had: new Map(M.cells), want: s.among ? i : null }; }
    if (s.kind === "move") { const ids = s.ids.filter((x) => M[s.ax].includes(x)), now = M[s.ax].indexOf(ids[0]); if (!s.among) { const l = M[s.ax].filter((x) => !ids.includes(x)); l.splice(s.at, 0, ...ids); M[s.ax] = l; } return { kind: "move", ax: s.ax, ids, at: now, want: s.among ? s.at : null }; }
    if (s.kind === "sort") { const was = s.rows.map((r) => s.cols.map((c) => M.cells.get(`${r}|${c}`) ?? null)); s.from.forEach((f, i) => s.cols.forEach((c, j) => M.put(`${s.rows[f]}|${c}`, was[i][j]))); const inv = []; s.from.forEach((f, i) => { inv[f] = i; }); return { kind: "sort", rows: s.rows, cols: s.cols, from: inv }; }
    return { kind: s.kind };        // nothing in the cells
  };
  const goBack = async (from, to, go) => {
    const s = from.pop();
    if (!s) return false;
    go();
    await sleep(0);
    const r = back(s);
    for (const x of r?.kind === "many" ? r.list : [r]) if (x?.want != null) { settleAt(x.ax, x.ids, x.want); delete x.want; }
    // all that it changed was changed since: no step the other way
    if (r && !(r.kind === "sets" && !r.list.length)) to.push(r);
    return true;
  };
  // a sort of the table by someone: the same rows, whole, in the order of their keys
  const sorted = (g, c, desc, after) => {
    const body = []; for (let r = g.r1 + 1; r <= g.r2; r++) body.push(r);
    const cols = []; for (let j = g.c1; j <= g.c2; j++) { M.key(0, j); cols.push(M.cols[j]); }
    const rank = (v) => (v == null ? 2 : typeof v === "number" ? 0 : 1);
    const order = body.map((r, i) => ({ r, i, v: M.get(r, c) })).sort((a, b) => { const x = rank(a.v), y = rank(b.v); if (x === 2 || y === 2) return x - y || a.i - b.i; const d = x - y || (x === 0 ? a.v - b.v : String(a.v).toLowerCase() < String(b.v).toLowerCase() ? -1 : String(a.v).toLowerCase() > String(b.v).toLowerCase() ? 1 : 0); return (desc ? -d : d) || a.i - b.i; }).map((x) => x.i);
    const rows = body.map((r) => (M.key(r, 0), M.rows[r])), was = rows.map((r) => cols.map((k) => M.cells.get(`${r}|${k}`) ?? null));
    order.forEach((f, i) => cols.forEach((k, j) => M.put(`${rows[i]}|${k}`, was[f][j])));
    after?.({ kind: "sort", rows, cols, from: order });
    return order.some((f, i) => f !== i);
  };

  // a table's header among these rows: they can't go without the rest of it
  const heads = (ax, a, m) => ax === "rows" && S().tables.some((t) => { const h = Number(/\d+/.exec(t.range)[0]) - 1; return h >= a && h < a + m; });
  let turn = 0;
  for (const { k, n } of story) {
    turn++;
    const int = (i, m) => Math.min(m - 1, Math.floor(n[i] * m)), v = () => `w${++word}`, u = used();
    const note = (t) => log.push(`${k} ${t}`);
    const calm = async () => { if (busy) { await settle(); busy = false; } };      // nobody moves rows while ours are on their way
    const agent = async (ops) => { const e = await p.agent(ops.map((o) => ({ sheet: sid, ...o }))); assert.ok(!e.r.error, `${e.r.error}\n${say()}`); e.hear(); };
    const g = tableOf(), filtered = G.hiddenRows.size > 0;
    const scr = seen(u.r + 3), colMax = Math.min(5, u.c);
    const top0 = X.undoTop();
    switch (k) {
      case "type": {
        const r = scr[int(0, scr.length)], c = int(1, colMax + 1), x = n[2] < 0.15 ? "" : c === M.cols.indexOf(M.cols[1]) && n[3] < 0.8 ? int(3, 9) : v();
        if (apart.has(M.cols[c])) break;
        note(`${at(r, c)} = ${x}`);
        select(r, c); X.startEdit({ text: String(x), origin: "type" }); X.commitEdit();
        did(sets([[r, c, x === "" ? null : x]]));
      } break;
      case "paste": {
        const i = 1 + int(0, scr.length - 1), c = int(1, 4), h = 1 + int(2, 4), w = 1 + int(3, 2), from = seen(u.r + 12).slice(i, i + h);
        if ([...Array(w)].some((_, j) => apart.has(M.cols[c + j]))) break;
        const vals = from.map(() => Array.from({ length: w }, v));
        note(`at ${at(from[0], c)} rows ${from.map((r) => r + 1)}: ${vals.map((r) => r.join(",")).join(" / ")}`);
        select(from[0], c);
        clipboard("paste", { "text/plain": vals.map((r) => r.join("\t")).join("\n") });
        await sleep(0);
        did(sets(from.flatMap((r, a) => vals[a].map((x, b) => [r, c + b, x]))));
      } break;
      case "copy": case "cut": {
        const i = int(0, scr.length - 1), h = 1 + int(1, 3), c = int(2, 4), rows = scr.slice(i, i + h), j = int(3, scr.length), c2 = int(4, 4), to = seen(u.r + 12).slice(j, j + rows.length);
        if (apart.has(M.cols[c]) || apart.has(M.cols[c2])) break;
        if (k === "cut" && (G.order.on || filtered)) break;
        const what = rows.map((r) => M.get(r, c));
        if (what.every((x) => x == null) || what.some((x) => x?.ref)) break;
        note(`${rows.map((r) => at(r, c))} to ${to.map((r) => at(r, c2))}`);
        select(rows[0], c, rows.at(-1), c);
        const data = {};
        clipboard(k, data);
        select(to[0], c2);
        clipboard("paste", data);
        await sleep(0);
        if (k === "cut") {
          const a = rows.map((r) => M.key(r, c)), b = to.map((r) => M.key(r, c2)), list = [...rows.map((r) => [r, c, null]), ...to.map((r, q) => [r, c2, what[q]])];
          for (const [q, x] of M.cells) if (x?.ref && a.includes(x.ref)) { const [rr, cc] = q.split("|"); if (M.rows.includes(rr) && M.cols.includes(cc)) list.push([M.rows.indexOf(rr), M.cols.indexOf(cc), { ref: b[a.indexOf(x.ref)] }]); }
          did(sets(list));
        } else did(sets(to.map((r, q) => [r, c2, what[q]])));
      } break;
      case "fillDown": {
        const i = int(0, scr.length - 1), h = 2 + int(1, 3), c = int(2, 4), rows = scr.slice(i, i + h);
        const x = M.get(rows[0], c);
        if (apart.has(M.cols[c]) || rows.length < 2 || x?.ref) break;
        note(rows.map((r) => at(r, c)).join());
        select(rows[0], c, rows.at(-1), c);
        key("d", { metaKey: true });
        await sleep(0);
        // words that end in a number count on
        const m = typeof x === "string" && /^(.*?)(\d+)$/.exec(x);
        did(sets(rows.slice(1).map((r, q) => [r, c, m ? m[1] + (Number(m[2]) + q + 1) : x])));
      } break;
      case "fillRight": {
        const i = int(0, scr.length - 1), c = int(2, 3), rows = scr.slice(i, i + 1 + int(1, 3)), what = rows.map((r) => M.get(r, c));
        if (apart.has(M.cols[c]) || apart.has(M.cols[c + 1]) || what.some((x) => x?.ref)) break;
        note(`${rows.map((r) => at(r, c))} to ${letter(c + 1)}`);
        select(rows[0], c, rows.at(-1), c + 1);
        key("r", { metaKey: true });
        await sleep(0);
        did(sets(rows.map((r, q) => { const m = typeof what[q] === "string" && /^(.*?)(\d+)$/.exec(what[q]); return [r, c + 1, m ? m[1] + (Number(m[2]) + 1) : what[q]]; })));
      } break;
      case "clear": {
        const i = int(0, scr.length), h = 1 + int(1, 4), c = int(2, 4), w = 1 + int(3, 2), rows = scr.slice(i, i + h);
        if ([...Array(w)].some((_, j) => apart.has(M.cols[c + j]))) break;
        note(`${at(rows[0], c)} to ${at(rows.at(-1), c + w - 1)} on the screen`);
        select(rows[0], c, rows.at(-1), c + w - 1);
        if (n[4] < 0.6) key("Delete"); else { X.menus.cellMenu(5, 5); const b = [...document.querySelectorAll(".menu button")].find((x) => /^Clear/.test(x.textContent.trim())); click(b); const e = [...document.querySelectorAll(".menu button")].find((x) => /^Everything/.test(x.textContent.trim())); if (e) click(e); else key("Delete"); }
        await sleep(0);
        did(sets(rows.flatMap((r) => Array.from({ length: w }, (_, j) => [r, c + j, null]))));
      } break;
      case "replace": {
        const q = ["w1", "n", "id", "w2"][int(0, 4)], to = `q${++word}z`, list = [];
        const show = new Set(seen(u.r + 1));
        for (const r of show) for (let c = 0; c < u.c; c++) { const x = M.get(r, c); if (typeof x === "string" && x.toLowerCase().includes(q)) list.push([r, c, x.replace(new RegExp(q, "gi"), to)]); }
        if (!list.length || list.some(([r, c]) => apart.has(M.cols[c]))) break;
        note(`${q} by ${to}`);
        await X.side.replaceIn(q, to, true, null, { scope: "tab" });
        did(sets(list));
      } break;
      case "insert": {
        const ax = n[0] < 0.65 ? "rows" : "cols", i = int(1, ax === "rows" ? u.r + 1 : 5), m = 1 + int(2, 2), below = n[3] < 0.5;
        if (ax === "rows" ? G.order.on || filtered : apart.has(M.cols[i])) break;
        note(`${m} ${ax} ${below ? "after" : "before"} ${i + 1}`);
        if (ax === "rows") X.setSel(i, 0, { range: { r1: i, r2: i + m - 1, c1: 0, c2: FULL_C } }); else X.setSel(0, i, { range: { r1: 0, r2: FULL_R, c1: i, c2: i + m - 1 } });
        menu(ax === "rows" ? "row" : "col", ax === "rows" ? (below ? /^Insert.*below/ : /^Insert.*above/) : below ? /^Insert.*right/ : /^Insert.*left/);
        const ids = Array.from({ length: m }, () => fresh(ax[0])), to = below ? i + m : i;
        reach(ax, to);
        M[ax].splice(to, 0, ...ids);
        step({ kind: "in", ax, ids });
      } break;
      case "delete": {
        const ax = n[0] < 0.8 ? "rows" : "cols";
        if (ax === "rows") {
          const body = scr.filter((r) => r > (g?.r1 ?? 0)), i = int(1, body.length), pick = body.slice(i, i + 1 + int(2, 3));
          if (!pick.length || pick.some((r) => wrote.has(M.rows[r])) || (g && g.r2 - g.r1 - pick.filter((r) => r <= g.r2).length < 4)) break;
          note(`rows ${pick.map((r) => r + 1)}`);
          rowsOf(pick[0], pick.at(-1));
          menu("row", /^Delete/);
          await sleep(0);
          // the rows one by one, from the bottom: they may lie apart
          const list = [];
          for (const r of [...pick].sort((a, b) => b - a)) { reach("rows", r); const l = list.at(-1); if (l && l.at === r + 1) { l.at = r; l.ids.unshift(M.rows[r]); } else list.push({ kind: "out", ax, ids: [M.rows[r]], at: r }); }
          for (const x of list) takeOut("rows", x.at, x.ids.length);
          step(list.length === 1 ? list[0] : { kind: "many", list: list.reverse() });
        } else {
          const i = 1 + int(1, 4);
          if (apart.has(M.cols[i]) || (g && g.c2 - g.c1 < 3)) break;
          note(`column ${letter(i)}`);
          X.setSel(0, i, { range: { r1: 0, r2: FULL_R, c1: i, c2: i } });
          menu("col", /^Delete/);
          await sleep(0);
          step({ kind: "out", ax, ids: takeOut("cols", i, 1), at: i });
        }
      } break;
      case "move": case "moveCols": {
        const ax = k === "move" ? "rows" : "cols", max = ax === "rows" ? u.r : 5, lo = ax === "rows" ? (g?.r1 ?? 0) + 1 : 0, a = lo + int(0, Math.max(1, max - lo)), m = 1 + int(1, 2), to = lo + int(2, Math.max(1, max - lo + 2));
        if (ax === "rows" && G.order.on || to >= a && to <= a + m || heads(ax, a, m)) break;
        note(`${a + 1} +${m} to ${to + 1}`);
        reach(ax, Math.max(a + m, to));
        await X.groups.move(ax, a, m, to);
        const ids = takeOut(ax, a, m);
        M[ax].splice(to > a ? to - m : to, 0, ...ids);
        step({ kind: "move", ax, ids, at: a });
      } break;
      case "sortAll": {
        if (!g) break;
        const c = g.c1 + int(0, g.c2 - g.c1 + 1), desc = n[1] < 0.5;
        note(`by ${letter(c)} ${desc ? "down" : "up"}`);
        let s = null;
        const moved = sorted(g, c, desc, (x) => { s = x; });
        X.mine.set(g.t, { sort: [{ col: letter(c), desc }] }, "all");
        if (moved) step(s);
      } break;
      case "group": { const a = 1 + int(0, u.r), m = 1 + int(1, 3); note(`${a + 1} +${m}`); const was = JSON.stringify(S().groups || []); X.apply([{ op: "rows.group", at: a + 1, count: m }]); if (JSON.stringify(S().groups) !== was) step({ kind: "groups" }); } break;
      case "fold": { const l = S().groups || []; if (!l.length) break; const x = l[int(0, l.length)]; note(x.range); X.apply([{ op: "rows.fold", group: x.id, closed: !x.closed }]); step({ kind: "groups" }); } break;
      case "source": case "refill": {
        const x = (S().sources || [])[0];
        if (!x === (k === "refill")) break;
        const m = x && /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(x.range), one = x && /^([A-Z]+)(\d+)$/.exec(x.range), num = (s) => [...s].reduce((q, y) => q * 26 + y.charCodeAt(0) - 64, 0) - 1;
        const was = !x ? null : m ? { r1: m[2] - 1, c1: num(m[1]), r2: m[4] - 1, c2: num(m[3]) } : { r1: one[2] - 1, r2: one[2] - 1, c1: num(one[1]), c2: num(one[1]) };
        const r = was ? was.r1 : u.r + 1 + int(0, 2), c = was ? was.c1 : u.c + 1, h = 2 + int(1, 4);
        pull = Array.from({ length: h }, () => [v(), v()]);
        note(`${at(r, c)} ${h} rows`);
        const list = [];
        if (was) for (let a = was.r1; a <= was.r2; a++) for (let b = was.c1; b <= was.c2; b++) list.push([a, b, null]);
        pull.forEach((row, a) => row.forEach((y, b) => list.push([r + a, c + b, y])));
        if (list.some(([, b]) => apart.has(M.cols[b]))) break;
        const ok = was ? await X.sources.refresh(x.id) : await X.sources.fill({ url: "https://example.com/a.csv", at: { r, c } });
        assert.ok(ok, `not filled\n${say()}`);
        step(sets(list));
      } break;
      case "sortMe": if (g) { const c = g.c1 + int(0, g.c2 - g.c1 + 1); note(letter(c)); X.mine.set(g.t, { sort: n[1] < 0.15 ? [] : [{ col: letter(c), desc: n[2] < 0.5 }] }, "me"); } break;
      case "filterMe": case "filterAll": if (g) {
        const c = g.c1 + int(0, g.c2 - g.c1 + 1), texts = []; for (let r = g.r1 + 1; r <= g.r2; r++) texts.push(String(M.get(r, c) ?? ""));
        const keep = texts.filter((_, i) => (i * 7 + int(1, 10)) % 3), f = n[2] < 0.3 ? null : { values: keep };
        note(`${letter(c)} ${f ? keep : "off"}`);
        const had = JSON.stringify(g.t.filters || {});
        X.mine.set(g.t, { col: letter(c), filter: f }, k === "filterMe" ? "me" : "all");
        if (k === "filterAll") { const x = tableOf().t; if (JSON.stringify(x.filters || {}) !== had) step({ kind: "filter" }); }
      } break;
      case "view": if (g && S().mine?.tables?.t1) { note(""); if (X.apply([{ op: "view.add", id: `v${turn}`, name: `V${turn}`, tables: S().mine.tables }])) step({ kind: "view" }); } break;
      case "everyone": note(""); X.mine.items().find((x) => x.label === "What everyone sees")?.onSelect(); break;
      case "undo": note(undo.at(-1)?.kind || "nothing"); if (undo.length) await goBack(undo, redo, () => X.undo()); break;
      case "redo": note(redo.at(-1)?.kind || "nothing"); if (redo.length) await goBack(redo, undo, () => p.page.history.redo()); break;
      case "hold": if (!held) {        // what is sent from here on waits, and then some of it comes in late
        await calm();
        note("");
        there = { rows: M.rows.slice(), cols: M.cols.slice() };
        const wait = new Promise((f) => { held = f; });
        net.gate = async (url, o, go) => { if (o.method === "POST" && !url.endsWith("/pull")) await wait; return gate(url, o, go); };
        busy = true;
      } break;
      case "lost": if (!held) {        // the server has them, the page never hears it
        await calm();
        note("");
        let lose = 2;
        net.gate = async (url, o, go) => { if (o.method !== "POST" || url.endsWith("/pull") || lose-- <= 0) return gate(url, o, go); await go(); throw new TypeError("Failed to fetch"); };
        busy = true;
      } break;
      case "away": if (!held) {
        await calm();
        note("");
        let out = 2;
        net.gate = (url, o, go) => (o.method !== "POST" || url.endsWith("/pull") || out-- <= 0 ? gate(url, o, go) : new Response('{"error":"busy"}', { status: 503 }));
        busy = true;
      } break;
      case "refused": {
        await settle(); busy = false;
        const r = scr[int(0, scr.length)], c = int(1, 4);
        if (apart.has(M.cols[c])) break;
        note(at(r, c));
        net.gate = (url, o, go) => (o.method === "POST" ? new Response('{"error":"no"}', { status: 400 }) : gate(url, o, go));
        select(r, c); X.startEdit({ text: "never", origin: "type" }); X.commitEdit();
        await until(() => here()[at(r, c)] !== "never");
        net.gate = gate;
        redo = [];
      } break;
      case "aSet": case "aClear": {
        if (busy) {          // while ours wait they write in their own column, in a row we still have
          if (!there || k === "aClear") break;
          const r = int(0, there.rows.length), row = there.rows[r], col = [...apart][0], x = v();
          if (!M.rows.includes(row)) break;
          note(`${at(r, there.cols.indexOf(col))} = ${x} where it is for them`);
          wrote.add(row);
          await agent([{ op: "cells.set", at: at(r, there.cols.indexOf(col)), values: [[x]] }]);
          M.put(`${row}|${col}`, x);
          break;
        }
        const c = int(1, 4);
        if (apart.has(M.cols[c])) break;
        // now and then in lines we put in, which then can't be taken back
        const last = undo.at(-1), own = last?.kind === "in" && last.ax === "rows" && n[3] < 0.5 ? M.rows.indexOf(last.ids[0]) : -1;
        const r = own >= 0 ? own : int(0, u.r + 1), list = k === "aClear" ? [null, null] : [v()];
        note(`${at(r, c)} = ${list}`);
        await agent(k === "aClear" ? [{ op: "cells.clear", range: `${at(r, c)}:${at(r + 1, c)}` }] : [{ op: "cells.set", at: at(r, c), values: [[list[0]]] }]);
        sets(list.map((x, i) => [r + i, c, x]));
        await settle();
      } break;
      case "aInsert": case "aDelete": {
        await calm(); await settle();
        const ax = n[0] < 0.75 ? "rows" : "cols", ins = k === "aInsert", t = tableOf(), i = ax === "rows" ? (ins ? int(1, u.r + 2) : (t?.r1 ?? 0) + 1 + int(1, u.r - 1)) : int(1, 5), m = 1 + int(2, 2);
        if (!ins && (ax === "rows" ? t && t.r2 - t.r1 - m < 4 : t && t.c2 - t.c1 - m < 2)) break;
        reach(ax, i + m);
        if (!ins && ax === "cols" && M.cols.slice(i, i + m).some((x) => apart.has(x))) break;
        note(`${m} ${ax} at ${i + 1}`);
        const name = ax === "rows" ? i + 1 : letter(i);
        if (ins) { M[ax].splice(i, 0, ...Array.from({ length: m }, () => fresh(ax[0]))); } else takeOut(ax, i, m);
        theirs("shift");
        await agent([{ op: `${ax}.${ins ? "insert" : "delete"}`, at: name, count: m }]);
        await settle();
      } break;
      case "aMove": case "aMoveCols": {
        await calm(); await settle();
        const ax = k === "aMove" ? "rows" : "cols", t = tableOf(), lo = ax === "rows" ? (t?.r1 ?? 0) + 1 : 0, max = ax === "rows" ? u.r : 5, a = lo + int(0, Math.max(1, max - lo)), m = 1 + int(1, 2), to = lo + int(2, Math.max(1, max - lo + 2));
        if (to >= a && to <= a + m || heads(ax, a, m)) break;
        note(`${a + 1} +${m} to ${to + 1}`);
        reach(ax, Math.max(a + m, to));
        const ids = takeOut(ax, a, m);
        M[ax].splice(to > a ? to - m : to, 0, ...ids);
        theirs("shift");
        await agent([{ op: `${ax}.move`, at: ax === "rows" ? a + 1 : letter(a), count: m, to: ax === "rows" ? to + 1 : letter(to) }]);
        await settle();
      } break;
      case "aSort": {
        await calm(); await settle();
        const t = tableOf();
        if (!t) break;
        const c = t.c1 + int(0, t.c2 - t.c1 + 1), desc = n[1] < 0.5;
        note(`by ${letter(c)}`);
        // a sort that would change what a formula shows (one pointing at a cell of a row that moves) is refused, as the
        // page refuses it: nothing moves
        const e = await p.agent([{ sheet: sid, op: "sort", table: "t1", by: [{ col: letter(c), desc }] }]);
        if (/^Not sorted: it would change/.test(e.r.error || "")) { note("refused"); await settle(); break; }
        assert.ok(!e.r.error, `${e.r.error}\n${say()}`);
        sorted(t, c, desc);
        theirs("sort");
        e.hear();
        await settle();
      } break;
      case "aGroup": { const a = 1 + int(0, u.r); note(a + 1); await agent([{ op: "rows.group", at: a + 1, count: 1 + int(1, 2) }]); if (!busy) await settle(); } break;
    }
    // what was written under the data made ranges grow: a step of its own on the page, which changes no cell's words
    if (X.undoTop() !== top0 && X.undoTop()?.grow && undo.at(-1)?.kind !== "grow") { undo.push({ kind: "grow" }); note("grew"); }
    await sleep(0);
    check(`step ${turn}`);
    // the screen: every row of the sheet in one place
    const places = Array.from({ length: used().r + 2 }, (_, i) => G.order.row(i));
    assert.equal(new Set(places).size, places.length, `a row shows twice\n${say()}`);
    if (n[5] < 0.25 && !busy) await settle();
  }
  await settle();
  await p.stop();
  return log;
}
// The fewest steps that still go wrong.
export async function shrink(story, says) {
  const fails = async (s) => { try { await play(s); return null; } catch (e) { return e; } };
  let cur = story, err = says;
  for (let size = Math.ceil(cur.length / 2); size >= 1; size = size > 1 ? Math.ceil(size / 2) : 0) for (let i = 0; i < cur.length;) { const s = [...cur.slice(0, i), ...cur.slice(i + size)], e = await fails(s); if (e) { cur = s; err = e; } else i += size; }
  return { story: cur, err };
}

const SEED = Number(process.env.SEED || 1), STORIES = Number(process.env.STORIES || 5), STEPS = Number(process.env.STEPS || 45);
test("at random: every edit lands where it was meant, nobody's cell is lost, a step back is only one's own", async () => {
  for (let i = 0; i < STORIES; i++) {
    const story = makeStory(SEED + i, STEPS);
    try { const log = await play(story); if (process.env.LOG) console.log(log.map((l, j) => `${j}. ${l}`).join("\n")); } catch (e) {
      if (!process.env.SHRINK) { e.message = `SEED=${SEED + i}: ${e.message}`; throw e; }
      const r = await shrink(story, e);
      console.log(`SEED=${SEED + i} in ${r.story.length} steps: ${r.err.message.split("\n+")[0]}\n${JSON.stringify(r.story)}\n`);
      if (!process.env.ON) throw r.err;
    }
  }
});
