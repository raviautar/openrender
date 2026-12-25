// OpenRender sheets on the server: the workbook's files, its ops (viewer/sheet-ops.js) applied to the latest files,
// the values as the engine works them out (viewer/sheet-engine.js), versions, and Excel and CSV in and out.
//
//   <artifact>/project/sheet.json            the workbook: sheets, locale, time zone, named ranges
//   <artifact>/project/sheets/<id>.json      one sheet: cells, sizes, frozen panes, merges, tables, charts, formats
//   <artifact>/.sheet-history/index.json     the versions, oldest first: [{id, at, startedAt, author, restoredFrom?, end?}]
//   <artifact>/.sheet-history/moves.json     {run, seq, from, moves, writes}: how many writes there were, and which of them moved
//                                            rows, columns or tab names (viewer/sheet-follow.js), complete after write `from`;
//                                            writes: which cells each of the last ones changed, and who made it
//   <artifact>/.sheet-history/<v>.json       a version as it ended: {book, sheets}; the newest one is the files themselves
//
// A minute of edits makes one version, whoever made them, as for docs. The model and its engine are kept between calls while the files
// stay as this server wrote them, so a long sheet is worked out once, and each edit after only recalculates what
// depends on it.

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { alone, marked, named, thin, within } from "./version-mark.mjs";
import { firstVersion, needsFirst } from "./versions.mjs";
import { StoreError } from "./store.mjs";
import { BOOK, sheetRel, readModel, modelKey, modelBytes, writeAtomic } from "./sheet-files.mjs";
import { readVersionIndex, writeAll, asOne, whenDone } from "./atomic.mjs";
import { xlsx, readXlsx, hiddenIn } from "./xlsx.mjs";
import { readBack } from "./xlsx-back.mjs";
import { compareValues, tabChanged } from "../viewer/sheet-compare.js";
import { takeOps, writtenIn, agentPlan, apartLine, cellSays } from "../viewer/sheet-back.js";
import { blank } from "../viewer/sheet-match.js";
import { runSource } from "./dash-sources.mjs";
import { turns } from "./turns.mjs";
import { seenRows, asViewed } from "../viewer/sheet-order.js";
import { applySheetOps, SheetOpError, sheetOf, normalizeBook, normalizeSheet, emptyBook, emptySheet, filteredRows, shiftIndex, widthOf, DEFAULT_W, DEFAULT_H } from "../viewer/sheet-ops.js";
import { sheetText } from "./sheet-text.mjs";
import { fillPlan } from "../viewer/sheet-fill-plan.js";
import { pivotsOn } from "../viewer/sheet-pivots-on.js";
import { chartSaved } from "../viewer/sheet-shape.js";
import { checksIn, checkWords, fits, isCheck } from "../viewer/sheet-check.js";
import { guardOps, protectionOn } from "./sheet-guard.mjs";
import { followOps, othersSince, shiftsOf, Lost } from "../viewer/sheet-follow.js";
import { track } from "./sheet-track.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { printPage, shownBounds } from "./sheet-print.mjs";
import { parseAddr, parseRange, addr, rangeText, colName, tokenize, parse, parseOpen, inBook, shortNames } from "../viewer/sheet-formula.js";
import { emptyBox } from "../viewer/sheet-op-parts.js";
import { parseQuery } from "../viewer/sheet-fn-query.js";
import { FUNCS } from "../viewer/sheet-funcs.js";
import { chartData, chartWords, rangeNow, wholeOf } from "../viewer/sheet-chart.js";
import { listFor, namesRow, planAdd } from "../viewer/sheet-add-rows.js";
import { parseDelimited, toDelimited, importCell, unguardCell, csvFile, csvDay } from "../viewer/sheet-io.js";
import { readColumns, saidOf } from "../viewer/sheet-read.js";
import { valueChanges } from "../viewer/sheet-sort.js";
import { isDateFormat, displayGeneral, fullNumber, formatValue, fromSerial, parseInput, todayIn } from "../viewer/sheet-format.js";
import { tidyColumn, dayFormat } from "../viewer/sheet-table.js";
import { diffWords } from "../viewer/sheet-diff.js";
import { decodeText } from "./dash-sources.mjs";
import { readTour } from "./sheet-tour.mjs";
import { lettersLost, LOST } from "../viewer/old-letters.js";

const VERSION_MS = 60 * 1000;
const MAX_VERSIONS = 300;
const CACHE_BYTES = 12e6;
// how long the server works out a sheet's formulas after a write; the rest shows #ERROR! and the answer says so (heavy)
const workMs = () => +process.env.OPENRENDER_SHEET_WORK_MS || 2000;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const rid = (p, n = 8) => p + [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");
const now = () => new Date().toISOString();
// A CSV's field as the text it is, "=1+2" too.
const asText = (s) => (s === "" ? null : { v: unguardCell(s) });
// Cells ("A2", "B2", ...) as few ranges: runs of rows in a column, and columns beside each other with the same run.
export function asRanges(cells) {
  const cols = new Map();
  for (const a of cells) { const p = parseAddr(a); if (!p) continue; if (!cols.has(p.c)) cols.set(p.c, []); cols.get(p.c).push(p.r); }
  const out = [];
  let open = new Map(), last = -2;
  for (const c of [...cols.keys()].sort((a, b) => a - b)) {
    const rows = cols.get(c).sort((a, b) => a - b), next = new Map();
    for (let i = 0; i < rows.length;) {
      let j = i;
      while (j + 1 < rows.length && rows[j + 1] <= rows[j] + 1) j++;
      const run = `${rows[i]}:${rows[j]}`, g = (c === last + 1 && open.get(run)) || { r1: rows[i], r2: rows[j], c1: c, c2: c };
      if (g.c1 === c) out.push(g); else g.c2 = c;
      next.set(run, g);
      i = j + 1;
    }
    open = next; last = c;
  }
  return out.map(rangeText);
}
const readJson = (f, fb = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } };

// Where a cell is after rows or columns were put in, taken out or moved (changed.shifts), or null when it is gone.
// What took a cell out: "row" or "column", by the shift whose rows or columns it was in.
function goneWith(sid, r, c, shifts) {
  for (const s of shifts) {
    if (s.sheet !== sid) continue;
    const i = shiftIndex(s.axis === "rows" ? r : c, s.at, s.count, s.to);
    if (i == null) return s.axis === "rows" ? "row" : "column";
    if (s.axis === "rows") r = i; else c = i;
  }
  return "row";
}
// Where a cell is after these shifts (and sorts, when they are among them); null when it went.
function movedTo(sid, r, c, shifts) {
  for (const s of shifts) {
    if (s.sheet !== sid) continue;
    if (s.order) { const i = s.order.indexOf(r - s.at); if (i >= 0 && c >= s.c1 && c <= s.c2) r = s.at + i; }
    if (s.axis == null) continue;
    const i = shiftIndex(s.axis === "rows" ? r : c, s.at, s.count, s.to);
    if (i == null) return null;
    if (s.axis === "rows") r = i; else c = i;
  }
  return { r, c };
}
// The cells that show an error now and didn't before a batch of ops, or were written anew with one: [{sheet, name, cell,
// error, formula, from?: the cell of the formula that spills into it}]. was, now: engine.errors().
function newErrors(was, now, changed, names) {
  const key = (sid, r, c) => `${sid}!${r},${c}`, old = new Map(), sorted = new Map();
  for (const e of was) { const p = movedTo(e.sid, e.r, e.c, changed.shifts); if (p) old.set(key(e.sid, p.r, p.c), { ...e, at: p }); }
  // a sort takes its rows along: as many errors as it had there before are the same ones (where rows put in or taken out
  // in the same batch moved them)
  const sortOf = (e, p = e) => changed.sorts.findIndex((s) => s.sheet === e.sid && p.r >= s.at && p.r < s.at + s.count && p.c >= s.c1 && p.c <= s.c2);
  if (changed.sorts.length) for (const e of old.values()) { const k = sortOf(e, e.at); if (k >= 0) sorted.set(k, (sorted.get(k) || 0) + 1); }
  const out = [];
  for (const e of now) {
    const o = old.get(key(e.sid, e.r, e.c)), k = changed.sorts.length ? sortOf(e) : -1;
    if (k >= 0 && sorted.get(k) > 0) { sorted.set(k, sorted.get(k) - 1); continue; }
    if (o && o.error === e.error && (o.f === e.f || changed.shifts.length || !changed.cells.get(e.sid)?.has(addr(e.r, e.c)))) continue;
    out.push({ sheet: e.sid, name: names.get(e.sid), cell: addr(e.r, e.c), error: e.error, formula: e.f, ...(e.from ? { from: addr(e.from.r, e.from.c) } : {}) });
  }
  return out;
}
const MAX_ERRORS = 200;
// Why a formula shows #ERROR!, #NAME? or a QUERY's #VALUE!, in words, or null. names: the book's.
const REASONS = 20;      // of the errors a write brings, how many come with their reason
export function whyOf(f, error, names = {}) {
  if (typeof f !== "string" || f[0] !== "=" || f.length > 20000) return null;
  try { parse(f); } catch (e) { return `it can't be read: ${e.message}`; }
  if (error === "#VALUE!") {
    const m = /\bQUERY\([^"]*,\s*"((?:[^"]|"")*)"/i.exec(f);
    if (m) try { parseQuery(m[1].replace(/""/g, '"').trim()); } catch (e) { return `the query can't be read: ${e.message}`; }
  }
  if (error !== "#NAME?" || /\b(LET|LAMBDA)\(/i.test(f)) return null;
  const known = (n) => Object.keys(names || {}).some((x) => x.toLowerCase() === n.toLowerCase()), t = inBook({ names }, () => tokenize(f.slice(1)));
  const fn = t.find((x) => x.type === "fn" && !Object.hasOwn(FUNCS, x.name.toUpperCase()) && !known(x.name)), word = t.find((x) => x.type === "name" && !known(x.name));
  return fn ? `there is no function ${fn.name}; sheet_functions {search} finds one` : word ? `nothing here is called ${word.name}; a text goes in quotes` : null;
}
// Turns for reading an address, in this process for everyone it serves (a hosted instance serves many people's apps): a
// reading takes 15 s at most, so a wait of 20 s sees a turn end; it holds up to 5 MB of text and its rows, some 200 MB at
// the caps, so a few at a time. An address that is slow holds up others for one turn, not for as long as it is asked.
export const READ_WAIT = { ms: 20000 };
const said = { wait: () => READ_WAIT.ms, full: "Too many addresses are being read just now. Nothing was changed; try again in a minute.", late: "The addresses before this one are slow. Nothing was changed; try again in a minute." };
// what a page's timer asks for (reading, every > 0): one of a person's at a time, so their slow ones leave a turn for the rest
const timedTurns = turns({ all: Number(process.env.OPENRENDER_TIMED_READINGS) || 2, mine: 1, allWaiting: 24, mineWaiting: 8, ...said });
// The other readings of an address on the hosted site, which run beside a render's turn: an agent's, read ahead of the
// write that puts it in and held until that is done, and a person's Refresh.
const readTurns = turns({ all: 4, mine: 2, allWaiting: 24, mineWaiting: 8, ...said });
// What pages read lately, kept a little while for an agent that asks for the same (reading): the last few only.
const KEPT = { mine: 2, all: 6 };
const keptReadings = [];
function keepReading(me, mine, got) {
  const drop = (x) => { const i = keptReadings.indexOf(x); if (i >= 0) keptReadings.splice(i, 1); if (x.mine.got === x.got) x.mine.got = null; };
  const x = { me, mine, got };
  mine.got = got; keptReadings.push(x);
  const own = keptReadings.filter((y) => y.me === me);
  if (own.length > KEPT.mine) drop(own[0]);
  if (keptReadings.length > KEPT.all) drop(keptReadings[0]);
  setTimeout(() => drop(x), 15000).unref?.();
}

// A named range under another name, in the book and in every formula.
function renameName(model, from, to) {
  const was = shortNames(model.book);
  model.book.names[to] = model.book.names[from];
  delete model.book.names[from];
  for (const S of Object.values(model.sheets)) for (const [a, cell] of Object.entries(S.cells)) {
    if (!cell.f || !cell.f.toLowerCase().includes(from.toLowerCase())) continue;
    let toks;
    try { toks = inBook(was, () => tokenize(cell.f)); } catch { continue; }
    let f = cell.f;
    for (const t of toks.reverse()) if ((t.type === "name" || t.type === "fn") && t.text.toLowerCase() === from.toLowerCase()) f = f.slice(0, t.start) + to + f.slice(t.end);
    if (f !== cell.f) S.cells[a] = { ...cell, f };
  }
}

// Old versions' book and sheets as JSON text (versionText), by their file, newest use last: one for every sheet on this
// server (on the hosted site every person's app shares it), VERSION_TEXT_MAX of text in all.
const VERSION_TEXT_MAX = 48 << 20;
const versionTexts = new Map();
let versionTextSize = 0;
function keepVersionText(key, body) {
  if (body.length > VERSION_TEXT_MAX / 2) return;
  versionTexts.set(key, body);
  versionTextSize += body.length;
  while (versionTextSize > VERSION_TEXT_MAX) { const [k, b] = versionTexts.entries().next().value; versionTexts.delete(k); versionTextSize -= b.length; }
}

// limits: what an Excel file may be, less than lib/xlsx.mjs's on the hosted site.
// A cell as it goes to somebody who can't click it: what it shows, and a number without a format whole, where the grid
// cuts it to its width (123456789012, not 1.23457E+11).
const wholeText = (sh, locale) => (typeof sh.value === "number" && (!sh.fmt || sh.fmt === "General") ? fullNumber(sh.value, locale) : sh.text);

// The workbook as a design system it is on has it by now, for a file that goes out: each colour of the system's that has
// changed since as it is now, and the charts in the system's colours (viewer/sheet-system.js draws the open sheet so).
export function inSystem(model, look) {
  if (!look) return model;
  const hue = (c) => (typeof c === "string" && look.follow?.[c.toLowerCase()]) || c, moved = Object.keys(look.follow || {}).length > 0;
  const style = (s) => (s && (hue(s.fill) !== s.fill || hue(s.color) !== s.color) ? { ...s, ...(s.fill ? { fill: hue(s.fill) } : {}), ...(s.color ? { color: hue(s.color) } : {}) } : s);
  const mapped = (o, fn) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, fn(v)]));
  const sheets = mapped(model.sheets, (S) => ({
    ...S,
    ...(moved ? { cells: mapped(S.cells, (c) => { const s = style(c?.s); return s === c?.s ? c : { ...c, s }; }) } : {}),
    ...(moved && S.cols ? { cols: mapped(S.cols, (c) => (c?.look?.s ? { ...c, look: { ...c.look, s: style(c.look.s) } } : c)) } : {}),
    ...(moved && S.cf ? { cf: S.cf.map((f) => (f?.rule ? { ...f, rule: { ...f.rule, ...style({ fill: f.rule.fill, color: f.rule.color }) } } : f)) } : {}),
    ...(look.charts?.length && S.charts ? { charts: S.charts.map((c) => (c.colours ? c : { ...c, colours: look.charts })) } : {}),
  }));
  return { ...model, sheets };
}

// One op puts at most 500,000 cells in (viewer/sheet-ops.js); a longer file goes in as several of them, one step still.
const ONCE = 500000;
const inPieces = (rows, cols) => { const n = Math.max(1, Math.floor(ONCE / cols)), out = []; for (let i = 0; i < rows.length; i += n) out.push([i, i || rows.length > n ? rows.slice(i, i + n) : rows]); return out; };

export function openSheets({ store, emit = () => {}, user = "You", limits = {}, cacheBytes = CACHE_BYTES, systemLook = null }) {
  // The person: the app's own (comments.user, renamed when a hosted request knows them better), or a name.
  const person = user && typeof user === "object" ? user : { name: String(user || "You").slice(0, 60), kind: "person" };
  // seq counts the writes made to a workbook here, run names what it counts in. Both are in the folder with the sheets, and
  // written with them, so they hold over a restart and go where the folder goes (the hosted site puts another copy of it in
  // its place when someone saved elsewhere). A page whose run is another one reads everything again.
  const MAX_MOVES = 1000, MAX_ORDER = 60000;      // and how many rows the sorts among them may hold together
  const LOG = ".sheet-history/moves.json";
  function logOf(id, dir) {
    let l = null;
    try { l = JSON.parse(fs.readFileSync(path.join(dir, LOG), "utf8")); } catch (e) { if (e.code && e.code !== "ENOENT") throw e; }
    return l && Number.isInteger(l.seq) && typeof l.run === "string" && Array.isArray(l.moves) ? { run: l.run, seq: l.seq, from: l.from || 0, moves: l.moves, writes: Array.isArray(l.writes) ? l.writes.filter((w) => w && Number.isInteger(w.seq)) : [] } : { run: `r-${id}`, seq: 0, from: 0, moves: [], writes: [] };
  }
  // Rows put in one after the other are one move, and so are rows taken out. Rows moved to another place (to) stay their own.
  function asFew(moved) {
    const out = [];
    for (const m of moved) {
      const l = out.at(-1), next = l && m.axis && l.axis === m.axis && l.sheet === m.sheet && l.to == null && m.to == null && (l.count > 0) === (m.count > 0);
      if (next && m.count > 0 && m.at >= l.at && m.at <= l.at + l.count) out[out.length - 1] = { ...l, count: l.count + m.count };
      else if (next && m.count < 0 && m.at <= l.at && m.at - m.count >= l.at) out[out.length - 1] = { ...l, at: m.at, count: l.count + m.count };
      else out.push(m);
    }
    return out;
  }
  // The log after one more write, which moved these. The moves of one write stay or go together, the last one's stay.
  // wrote: which cells it changed, and who made it (asWrite); a write without it is one that changed more than cells.
  function nextLog(log, moved, wrote = null) {
    const seq = log.seq + 1, moves = [...log.moves, ...asFew(moved).map((m) => ({ seq, ...m }))];
    let from = log.from, held = moves.reduce((n, m) => n + (m.order?.length || 0), 0);
    while ((moves.length > MAX_MOVES || held > MAX_ORDER) && moves[0].seq < seq) { const m = moves.shift(); held -= m.order?.length || 0; from = Math.max(from, m.seq); }
    return { run: log.run, seq, from, moves: moves.filter((m) => m.seq > from), writes: lastWrites([...log.writes, ...(wrote ? [{ seq, ...wrote }] : [])]) };
  }
  // One of its files was written or taken away whole, past the edits here (lib/http.mjs, files): nobody knows which cells
  // that changed, so it counts as a write without them, and a page that read the sheet before it reads it whole.
  function fileWritten(id) {
    const { dir } = folder(id), file = path.join(dir, LOG);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(nextLog(logOf(id, dir), [])));
  }
  // An edit made on an older state of the sheet, as it is on this one. on: {seq, run, by} (viewer/sheet-follow.js).
  // -> {ops, gone}; a 400 when there is no telling where its cells are now.
  function brought(list, on, log, book) {
    if (!list.every((o) => o && typeof o === "object" && typeof o.op === "string")) return { ops: list, gone: [] };      // applySheetOps says what is wrong
    const no = list.find((o) => o.op === "lost");
    if (no) throw new StoreError(400, String(no.why || "there is no telling where its cells are now").slice(0, 200));
    if (!on || typeof on !== "object" || !Number.isInteger(on.seq)) return { ops: list, gone: [] };
    if (on.run !== log.run || on.seq > log.seq || on.seq < log.from) {
      if (on.run === log.run && on.seq === log.seq) return { ops: list, gone: [] };
      throw new StoreError(400, "too much was changed in this sheet since, so there is no telling where it belongs now");
    }
    let moves;
    try {
      moves = othersSince(log.moves, { seq: on.seq, by: on.by, also: on.also && typeof on.also === "object" ? on.also : null });
      if (moves) return followOps(list, moves, book);
    } catch (e) {
      if (e instanceof Lost) throw new StoreError(400, e.message);
      console.error(e);
      throw new StoreError(400, "it isn't an edit this sheet takes");
    }
    throw new StoreError(400, "the sheet was put back to an older version meanwhile");
  }
  // Which copy of the folder a cached workbook is from: the times in another one can be the same.
  const places = new Map();
  function samePlace(id, dir) {
    const st = fs.statSync(dir, { bigint: true }), at = `${st.ino}:${st.birthtimeNs}`;
    if (places.get(id) !== at) { cache.delete(id); places.set(id, at); }
  }
  // The workbooks used last, in memory. One takes some fifteen times what its files do, so the ones nobody has used for
  // longest go once the files come to CACHE_BYTES; the one in hand always stays.
  const cache = new Map();    // id -> {key, model, engine, bytes, minute}: minute: when its TODAY() and NOW() were worked out
  const minuteNow = () => Math.floor(Date.now() / 60000);
  function keep(id, entry) {
    entry.minute = minuteNow();
    cache.delete(id);
    cache.set(id, entry);
    let held = 0;
    for (const e of cache.values()) held += e.bytes;
    for (const [k, e] of cache) {
      if (held <= cacheBytes || k === id) break;
      cache.delete(k);
      held -= e.bytes;
    }
  }

  function folder(id) {
    const a = store.get(id);
    if (a.type !== "sheet") throw new StoreError(400, `${id} is a ${a.type}; this works on sheets`);
    return { a, dir: store.rootOf(id) };
  }
  function writable(id) {
    const r = folder(id);
    if (r.a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    return r;
  }
  function authorOf(body = {}) {
    if (body.as === "agent") return { name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Agent", kind: "agent" };
    return { ...person };
  }

  // The workbook as it is kept, when it is of the files key says (sheet-files.mjs modelKey): for its picture (lib/store.mjs).
  store.sheetInHand = (id, key) => { const hit = cache.get(id); return hit && hit.key === key ? hit : null; };

  // The model and its engine, from the cache while the files are as we left them. TODAY() and NOW() go by the clock, not by
  // the files: they are worked out again when the minute is another one, as the page does (viewer/sheet.js).
  // The engine is made when a value is first asked for: a page that opens a sheet works it out by itself and wants only
  // what is in the files (40,000 rows after a server start: 0.4 s, not 1.1).
  function entryOf(key, model, bytes, engine = null) {
    return { key, model, bytes, minute: minuteNow(), get made() { return !!engine; }, get engine() { if (!engine) { engine = createEngine(model, { budget: workMs() }); this.minute = minuteNow(); } return engine; } };
  }
  const inHand = (dir, e) => ({ dir, key: e.key, model: e.model, get engine() { return e.engine; } });
  function live(id) {
    const { dir } = folder(id);
    samePlace(id, dir);
    const key = modelKey(dir);
    const hit = cache.get(id);
    if (hit && hit.key === key) {
      cache.delete(id); cache.set(id, hit);
      if (hit.made && hit.minute !== minuteNow()) { hit.minute = minuteNow(); hit.engine.tick(); }
      return inHand(dir, hit);
    }
    let model;
    try { model = readModel(dir); } catch (e) { throw new StoreError(e.status || 500, e.message, e.status === 409 ? { again: true } : null); }
    const entry = entryOf(key, model, modelBytes(dir));
    keep(id, entry);
    return inHand(dir, entry);
  }

  // The cells each of the last writes changed, so a page that read the sheet at one of them can read just those cells, and
  // is told whose cells it wrote over. In the log with the moves, so a restart doesn't forget them and another server of the
  // hosted site knows them (an agent's writes there always come through another one than the page's reads). As ranges:
  // {seq, cells: {sid: ["A2:F900", ...]} | null, more?: true, who: {client, by?, name, agent}}. more: that write changed more
  // than cells (a tab, a size, a chart, rows put in), so whoever read before it reads the whole of what it asks for; its
  // cells are then the ones it put something in, where they stand after it. null: that can't be told (it sorted, copied a
  // tab, or moved rows after it wrote), or very many places.
  const WRITES_KEPT = 60, RANGES_KEPT = 1500, RANGES_EACH = 300, CELLS_TOLD = 20000;
  const SHIFTS = /^((rows|cols)\.(insert|delete|move)|undo\.(shift|move))$/, PUTS = /^(cells\.(set|put|clear|fill|copy|replace)|source\.|pivot\.|undo\.sheet)/;
  function asWrite(model, changed, moved, who, ops) {
    const only = !changed.book && !changed.structure.size && !changed.layout.size && !moved.length && [...changed.sheets].every((sid) => changed.cells.has(sid));
    let cells = Object.fromEntries([...changed.cells].map(([sid, set]) => [sid, asRanges(set)]));
    if (moved.length || changed.structure.size) {
      const at = ops.findIndex((o) => PUTS.test(o.op)), late = at >= 0 && ops.slice(at).some((o) => SHIFTS.test(o.op) || (o.op === "cells.copy" && o.cut));
      // (rows put in and a tab renamed change what formulas say: those it didn't write)
      const said = ops.slice(0, Math.max(0, at)).some((o) => SHIFTS.test(o.op)) || ops.some((o) => o.op === "sheet.rename");
      if (late || moved.some((m) => m.order || m.of || m.back)) cells = null;
      else if (at < 0) cells = {};
      else if (said) cells = Object.fromEntries([...changed.cells].map(([sid, set]) => [sid, asRanges(new Set([...set].filter((a) => !model.sheets[sid]?.cells[a]?.f)))]));
    }
    return { cells: cells && Object.values(cells).reduce((n, l) => n + l.length, 0) <= RANGES_EACH ? cells : null, ...(only ? {} : { more: true }), who };
  }
  function lastWrites(list) {
    const size = (w) => (w.cells ? Object.values(w.cells).reduce((n, l) => n + l.length, 0) : 0);
    let from = Math.max(0, list.length - WRITES_KEPT), n = list.slice(from).reduce((t, w) => t + size(w), 0);
    while (n > RANGES_KEPT) n -= size(list[from++]);
    return list.slice(from);
  }
  // The writes after since, every one of them with its cells and not very many in all; else null.
  function writesSince(log, since) {
    if (!(since >= 0) || since > log.seq) return null;
    const list = log.writes.filter((w) => w.seq > since);
    if (list.length !== log.seq - since || list.some((w) => !w.cells)) return null;
    const n = list.reduce((t, w) => t + Object.values(w.cells).flat().reduce((k, x) => { const g = parseRange(x); return k + (g ? (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) : 0); }, 0), 0);
    return n <= CELLS_TOLD ? list : null;
  }
  const eachCell = (w, fn) => { for (const [sid, ranges] of Object.entries(w.cells)) for (const t of ranges) { const g = parseRange(t); if (g) for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) fn(sid, addr(r, c)); } };
  // Every cell changed after write since up to now, when that can be told; else null.
  function cellsSince(log, since) {
    const list = since > 0 ? writesSince(log, since) : null;
    if (!list || list.some((w) => w.more)) return null;
    const out = new Map();
    for (const w of list) eachCell(w, (sid, a) => { if (!out.has(sid)) out.set(sid, new Set()); out.get(sid).add(a); });
    return out;
  }

  // The cells others wrote after the write `since` that a page's batch was made on (on.by: that page's own clients): {sid:
  // {addr: who}}, the last writer of each, where the cell is now; null when that can't be told. Not one this page wrote in
  // itself since: it was told then, nor one an earlier visit left and a later one sent (who.by: the page it was made on).
  const isMine = (who, mine) => !!who?.client && (mine.includes(who.client) || mine.includes(who.by));
  function othersWrote(log, since, mine = []) {
    const list = since < log.seq ? writesSince(log, since) : null;
    if (!list) return null;
    let out = {};
    for (const w of list) {
      const shifts = log.moves.filter((m) => m.seq === w.seq && m.axis != null);
      if (shifts.length) out = Object.fromEntries(Object.entries(out).map(([sid, cells]) => [sid, Object.fromEntries(Object.entries(cells).flatMap(([a, who]) => { const p = parseAddr(a), q = movedTo(sid, p.r, p.c, shifts); return q ? [[addr(q.r, q.c), who]] : []; }))]));
      if (!w.who) continue;
      const own = isMine(w.who, mine);
      eachCell(w, (sid, a) => { if (!own) (out[sid] ||= {})[a] = w.who; else if (out[sid]) delete out[sid][a]; });
    }
    return out;
  }

  // Did anybody but these pages write after since? When that can't be told, yes.
  function wroteSince(log, since, mine = []) {
    if (since >= log.seq) return false;
    const list = log.writes.filter((w) => w.seq > since);
    return list.length !== log.seq - since || list.some((w) => !isMine(w.who, mine));
  }

  // only: the sheets wanted (a page following another writer's edits), else all of them
  // since: only the moves after that write
  // cells: only the cells changed since that write, when that can be told ({delta: true, cells: {sid: {addr: cell | null}}})
  function read(id, only = null, since = 0, cells = false) {
    const { model, dir } = live(id), log = logOf(id, dir);
    const moves = since ? log.moves.filter((m) => m.seq > since) : log.moves;
    const changed = cells && only ? cellsSince(log, since) : null;
    if (changed && [...changed.keys()].every((sid) => model.sheets[sid])) {
      const out = {};
      for (const [sid, addrs] of changed) { const C = model.sheets[sid].cells; out[sid] = Object.fromEntries([...addrs].map((a) => [a, C[a] ?? null])); }
      return { seq: log.seq, run: log.run, book: model.book, sheets: {}, delta: true, cells: out, moves, from: log.from };
    }
    const sheets = only ? Object.fromEntries(only.filter((k) => model.sheets[k]).map((k) => [k, model.sheets[k]])) : model.sheets;
    return { seq: log.seq, run: log.run, book: model.book, sheets, moves, from: log.from };
  }

  // since: {seq, run} of a writer's last read, client: the writer, ops: what it writes. Did someone else move the cells
  // of a sheet after it, and does it name any?
  const readAt = (id) => { const { seq, run } = logOf(id, folder(id).dir); return { seq, run }; };
  const NAMES_CELLS = ["at", "range", "from", "to", "ref", "by", "col", "c1"];
  function movedSince(id, since, client, ops = null) {
    if (!since || !Number.isInteger(since.seq)) return false;
    if (Array.isArray(ops) && !ops.some((o) => o && typeof o === "object" && o.op !== "sheet.move" && (NAMES_CELLS.some((k) => o[k] != null) || (/^view\./.test(o.op) && (o.filters || o.sort || o.tables))))) return false;
    const log = logOf(id, folder(id).dir);
    return since.run !== log.run || since.seq < log.from || log.moves.some((m) => m.seq > since.seq && m.client !== client && (m.restored || m.axis || m.order));
  }

  // ---------- writing

  // The sheets, then the workbook that names them, then the list of moves: all of it or none.
  function writeFiles(id, dir, model, changed, log) {
    const list = [];
    for (const sid of changed.sheets) {
      const there = model.sheets[sid] && model.book.sheets.some((s) => s.id === sid);
      if (there || fs.existsSync(path.join(dir, sheetRel(sid)))) list.push({ rel: sheetRel(sid), data: there ? sheetText(model.sheets[sid]) : null });
    }
    if (changed.book) list.push({ rel: BOOK, data: JSON.stringify(model.book, null, 2) + "\n" });
    for (const { rel } of list) store.noteWrite(id, rel);
    writeAll([...list, { rel: LOG, data: JSON.stringify(log) }].map(({ rel, data }) => ({ file: path.join(dir, rel), data })));
  }

  // An edit that counts on what it was made on, refused: the ones its page made after it know the sheet as with it, so
  // the list of moves says it never was.
  function ops(id, list, x = {}) {
    if (x.on) x = { ...x, on: typeof x.on === "object" ? { ...x.on, by: (Array.isArray(x.on.by) ? x.on.by : []).filter((p) => typeof p === "string").map((p) => p.slice(0, 64)) } : null };
    try { return apply(id, list, x); } catch (e) {
      if (!(e.status < 500) || e.data?.again || !x.on || !x.client || x.joined || !Array.isArray(list)) throw e;
      const { dir, model } = live(id), mine = shiftsOf(list.filter((o) => o && typeof o.op === "string"), model.book).filter((m) => Number.isInteger(m.at) && Number.isInteger(m.count) && m.count);
      if (mine.length) writeAtomic(path.join(dir, LOG), JSON.stringify(nextLog(logOf(id, dir), [{ client: x.client, by: x.on.by?.[0], batch: x.batch, mine, refused: true }])));
      throw e;
    }
  }
  // over: an agent's write to cells the person protected goes ahead (lib/sheet-guard.mjs).
  // client: the page it comes from; batch: its id, joined: it is several in one; on: what it was made on, when its sender keeps count (brought).
  function apply(id, list, { author = person, client, batch, on, over = false } = {}) {
    const target = writable(id), { dir } = target, agent = author.kind === "agent";
    if (!Array.isArray(list)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"cells.set\", at: \"A1\", values: [[1]]}]}");
    const L = live(id), log = logOf(id, dir), { run } = log;
    const asked = list, names = new Map(L.model.book.sheets.map((s) => [s.id, s.name]));
    const { ops: here, gone } = brought(list, on, log, L.model.book);
    list = here;
    if (asked.length && !list.length && gone.length) throw new StoreError(400, `${gone.slice(0, 3).join(", ")}${gone.length > 3 ? ` and ${gone.length - 3} more` : ""} went with rows or columns someone deleted meanwhile`);
    if (agent && !over) guardOps(L.model, list, { headed: true });
    // a sort by its columns (an agent's edit_sheet, a page from before the page planned its sorts) that moves rows into or
    // out of what a formula reads: tried on a copy first, and refused when a formula would show another value, as the
    // page does (viewer/sheet-sort.js). The order a page planned and tried itself goes as it is.
    // Each such sort is tried where it stands in the call, after the ops before it, and one refused refuses the whole
    // call: a cell written beside it doesn't carry it through.
    // (one a page planned on a sheet others wrote to since is tried here too: a tab put back meanwhile may read those rows)
    const stale = !!on && Number.isInteger(on.seq) && wroteSince(log, on.seq, Array.isArray(on.by) ? on.by : []);
    const unplanned = (o) => o?.op === "sort" && (o.order == null || stale);
    if (list.some(unplanned)) {
      // (a formula that changes by itself, RAND or NOW, says nothing about the sort)
      const self = (x) => { const sid = L.model.book.sheets.find((s) => s.name === x.sheet)?.id; return /\b(RAND|RANDBETWEEN|RANDARRAY|NOW|TODAY)\s*\(/i.test(L.model.sheets[sid]?.cells[x.at]?.f || ""); };
      let hit = [], m = null;
      for (let i = 0; i < list.length && !hit.length; i++) {
        if (unplanned(list[i])) hit = valueChanges(m || L.model, [list[i]], m ? null : L.engine).filter((x) => x.at && !self(x));
        if (hit.length || !list.slice(i + 1).some(unplanned)) continue;
        m ||= JSON.parse(JSON.stringify({ book: L.model.book, sheets: L.model.sheets }));
        try { applySheetOps(m, [list[i]]); } catch { break; }       // (refused below, as it is)
      }
      if (hit.length) {
        const h = hit[0], show = (v, s) => s ?? (v == null || v === "" ? "empty" : String(v));
        throw new StoreError(400, `Not sorted: it would change ${h.label ? `“${h.label}” (${h.at})` : h.at}${h.sheet && L.model.book.sheets.length > 1 ? ` on “${h.sheet}”` : ""} from ${show(h.was, h.wasText)} to ${show(h.now, h.nowText)}${hit.length > 1 ? ` and ${hit.length - 1} more` : ""}: rows would move into or out of what its formula reads. Sort only the rows it reads, or the rows above or under it on their own`);
      }
    }
    if (agent) store.asksSheet?.(id, L.model, list, { headed: true });
    const last = readIndex(dir).at(-1), hand = author.kind === "agent" && last && byPerson(last) && filled(id, last.id);
    const start = startVersion(target, author, L.model, {}, !!hand);
    const was = author.kind === "agent" ? { errors: L.engine.errors(), values: list.some((o) => o?.op === "cells.clear") ? L.engine.results() : null } : null;
    // a page that hadn't heard yet of what someone else just wrote: their cells, as they are, to tell it what it wrote over
    const others = client && on && Number.isInteger(on.seq) && on.run === run ? othersWrote(log, on.seq, Array.isArray(on.by) ? on.by : []) : null;
    const theirs = others && Object.fromEntries(Object.entries(others).map(([sid, cells]) => [sid, Object.fromEntries(Object.keys(cells).map((a) => [a, L.model.sheets[sid]?.cells[a] ? { ...L.model.sheets[sid].cells[a], shown: L.engine.show(sid, parseAddr(a).r, parseAddr(a).c).text } : null]))]));
    let out;
    try { out = applySheetOps(L.model, list, { engine: L.engine, undo: author.kind === "agent" || !!store.versionMark, headed: agent, agent, plain: !!client && !!on && !on.sums }); } catch (e) {
      if (e instanceof SheetOpError) throw new StoreError(400, e.message, e.at == null ? undefined : { op: e.at });
      throw e;
    }
    // an agent's chart over all of a pivot table goes along with it, as one made on the page does (viewer/sheet-chart.js)
    const drawn = agent ? list.map((o, i) => ((o.op === "chart.add" || (o.op === "chart.update" && o.range != null)) && o.whole === undefined ? o.chart || out.results[i]?.id : null)).filter(Boolean) : [];
    if (drawn.length) {
      L.engine.follow(out.changed);
      for (const [sid, S] of Object.entries(L.model.sheets)) for (const ch of S.charts) if (drawn.includes(ch.id)) { const w = wholeOf(L.engine, sid, ch.range); if (w) ch.whole = w; }
    }
    const sids = [...out.changed.sheets];
    const lost = gone.length ? { gone } : {};
    const mine = asked === list ? null : shiftsOf(asked, { sheets: [...names].map(([sid, name]) => ({ id: sid, name })) });
    if (!sids.length && !out.changed.book && !mine?.length) return { seq: log.seq, run, results: out.results, sheets: [], unchanged: true, ...lost };
    const moved = [...out.changed.moves, ...L.model.book.sheets.filter((s) => names.has(s.id) && names.get(s.id) !== s.name).map((s) => ({ sheet: s.id, from: names.get(s.id), to: s.name }))]
      .map((m) => ({ ...(client ? { client } : {}), ...(client && batch ? { batch } : {}), ...(client && Array.isArray(on?.by) && !on.by.includes(client) ? { by: on.by[0] } : {}), ...m }));
    // What it moved for the page that made it, when that is not what it moved here.
    if (mine?.length) {
      if (!moved.length) moved.push({ ...(client ? { client } : {}), ...(batch ? { batch } : {}), ...(Array.isArray(on.by) ? { by: on.by[0] } : {}) });
      moved.forEach((m, i) => { m.mine = i ? [] : mine; });
    }
    const madeOn = client && Array.isArray(on?.by) && !on.by.includes(client) ? { by: on.by[0] } : {};
    const next = nextLog(log, moved, asWrite(L.model, out.changed, moved, { client: client || null, ...madeOn, name: author.name || null, agent }, list));
    // The model in the cache holds the ops already: when they can't be written, it is read from the files again.
    try { asOne(() => { start(!!hand && hand.over(out.changed)); writeFiles(id, dir, L.model, out.changed, next); }); } catch (e) { cache.delete(id); throw e; }
    if (!drawn.length) L.engine.follow(out.changed);
    const version = endVersion(dir);
    noteFilled(id, version, author, out.changed);
    keep(id, entryOf(modelKey(dir), L.model, modelBytes(dir), L.engine));
    store.onSheet?.(id, { undo: out.undo, shifts: out.changed.shifts, renames: out.changed.renames, sorts: out.changed.sorts });       // lib/agent-changes.mjs
    store.touch(id);
    if (out.changed.moves.length) store.onTrail?.(id, out.changed.moves);       // lib/comments.mjs: those on cells go along
    const { seq } = next;
    emit({ type: "changed", id, path: BOOK, sheets: sids, book: out.changed.book, seq, run, version, ...(client ? { client } : {}) });
    const results = out.results.map((r) => (r?.order ? (r.first ? { first: r.first, row: r.row } : null) : r));
    const wroteOver = [...(theirs ? overWritten(L, theirs, others, out.changed, names) : []), ...namedOver(id, L, log, on, client, names)];
    const late = L.engine.late();
    return { seq, run, results, sheets: sids, version, ...lost, ...(wroteOver.length ? { over: wroteOver } : {}), ...(late ? { heavy: heavyText(L.model, late) } : {}), ...(was ? told(L, list, out, was) : {}) };
  }
  // A sheet too heavy to work out in workMs(), said in a sentence: the server doesn't stop for it, the others on it wait.
  function heavyText(model, { count, first }) {
    const name = model.book.sheets.find((x) => x.id === first.sid)?.name || first.sid, n = count.toLocaleString("en-US");
    return `“${name}” takes too long to work out here: ${count > 1 ? `${n} formulas, from ${addr(first.r, first.c)} on, show` : `${addr(first.r, first.c)} shows`} #ERROR! until it is lighter. Formulas that each go through a long range make it heavy; one total in a cell that the others point at makes it light.`;
  }
  // What a page wrote over that someone else had put there after what it was made on: [{sheet, cell, by, agent, was (as it
  // showed), cell (as it was, to put back)}], at most 50. Not a cell they emptied, nor one that holds the same now. One
  // that went with a row, a column or a tab the page took out is said too (took: "row" | "column" | "tab"), with nothing
  // to put back where it was: another cell stands there now.
  function overWritten(L, theirs, others, changed, names = new Map()) {
    const out = [];
    for (const [sid, cells] of Object.entries(theirs)) for (const [a, was] of Object.entries(cells)) {
      if (!was || out.length >= 50) continue;
      const { shown, ...cell } = was, who = others[sid][a], p = parseAddr(a);
      const to = p && movedTo(sid, p.r, p.c, changed.moves), here = to ? addr(to.r, to.c) : a;          // (this write may have moved or sorted it)
      const took = !L.model.sheets[sid] ? "tab" : p && !to ? goneWith(sid, p.r, p.c, changed.shifts) : null;
      // (its rows may have moved before it was written over or after: a value is another one now; a formula sorted reads other cells)
      if (!took && was.f != null && (changed.sorts.length || ![a, here].some((x) => changed.cells.get(sid)?.has(x)))) continue;
      const now = !took && L.model.sheets[sid]?.cells[here];
      if (now && now.v === was.v && now.f === was.f) continue;
      out.push({ sheet: L.model.book.sheets.find((x) => x.id === sid)?.name || names.get(sid) || sid, sid, cell: here, by: who.name || "someone", agent: !!who.agent, was: String(shown ?? "").slice(0, 200), ...(took ? { took } : { put: cell }) });
    }
    return out;
  }
  // A tab this page gave a name, or deleted, that someone else had given another one after what it was made on: [{tab:
  // true, sheet, sid, by, agent, was (their name), took?: "tab"}]. log: the moves as they were before this write.
  function namedOver(id, L, log, on, client, names) {
    if (!client || !on || !Number.isInteger(on.seq) || on.run !== log.run) return [];
    const mine = Array.isArray(on.by) ? on.by : [], out = [];
    for (const [sid, was] of names) {
      const s = L.model.book.sheets.find((x) => x.id === sid);
      if (s?.name === was) continue;
      const m = log.moves.filter((x) => x.seq > on.seq && x.sheet === sid && x.to != null && x.from != null && x.axis == null && x.order == null && !mine.includes(x.client) && !mine.includes(x.by)).at(-1);
      if (!m || m.to === s?.name) continue;
      const who = log.writes.find((w) => w.seq === m.seq)?.who || {};
      out.push({ tab: true, sheet: s?.name ?? m.to, sid, by: who.name || "someone", agent: !!who.agent, was: m.to, ...(s ? {} : { took: "tab" }) });
    }
    return out;
  }
  // What an agent is told of its ops besides their results: the sheets' names, the cells that newly show an error (on any
  // sheet; errorCount: all of them), what each chart it made or changed plots, and after a clear the formulas whose value
  // changed (formulaCount: all of them).
  function told({ model, engine }, list, { results, changed }, was) {
    const names = new Map(model.book.sheets.map((s) => [s.id, s.name]));
    const errors = newErrors(was.errors, engine.errors(), changed, names), charts = [];
    // after a clear: the formulas that give something else now (a sort in the same batch moves them, so nothing is said)
    const now = [], told = was.values && !changed.sorts.length, same = (a, b) => a === b || (a?.error != null && a.error === b?.error);
    if (told) for (const { sid, r, c, v } of was.values) {
      const p = movedTo(sid, r, c, changed.shifts), f = p && model.sheets[sid]?.cells[addr(p.r, p.c)]?.f;
      if (f && !same(engine.value(sid, p.r, p.c), v)) now.push({ sheet: sid, cell: addr(p.r, p.c), text: engine.show(sid, p.r, p.c).text });
    }
    for (const [i, op] of list.entries()) {
      if (op.op !== "chart.add" && op.op !== "chart.update") continue;
      const id = op.op === "chart.add" ? results[i]?.id : op.chart;
      const s = model.book.sheets.find((x) => model.sheets[x.id].charts.some((c) => c.id === id)), ch = s && model.sheets[s.id].charts.find((c) => c.id === id);
      if (ch && !charts.some((c) => c.id === id)) charts.push({ id, sheet: s.id, plots: plots(model, engine, s.id, ch) });
    }
    const misfits = misfitsIn(model, engine, changed), covered = coveredIn(model, list, results);
    return { names: Object.fromEntries(names), ...(misfits.length ? { misfits } : {}), ...(covered.length ? { covered } : {}), ...(errors.length ? { errors: errors.slice(0, MAX_ERRORS).map((e, i) => { const why = i < REASONS && !e.from ? whyOf(e.formula, e.error, model.book.names) : null; return why ? { ...e, why } : e; }), errorCount: errors.length } : {}), ...(charts.length ? { charts } : {}), ...(told ? { formulas: now.slice(0, MAX_ERRORS), formulaCount: now.length } : {}) };
  }
  // The cells it wrote that don't fit what their column takes (sheet-check.js), at most 20: {sheet, cell, text, takes}.
  function misfitsIn(model, engine, changed) {
    const out = [], say = checkSaid(model);
    for (const [sid, set] of changed.cells) {
      const list = checksIn(model.sheets[sid]);
      if (list.length) for (const a of set) {
        const { r, c } = parseAddr(a), k = list.findLast(({ g }) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
        if (k && !fits(k.rule, engine.value(sid, r, c), r, c, (t, rr, cc, all) => engine.evalText(t, sid, rr, cc, all))) { out.push({ sheet: sid, cell: a, text: engine.show(sid, r, c).text, takes: say(k.rule) }); if (out.length === 20) return out; }
      }
    }
    return out;
  }
  // Charts that now lie over filled cells, so nobody sees those: one it put or moved there, over any; one that was there,
  // over cells it wrote. At most 5: {sheet, chart, title, cells: "H3:J9"}.
  function coveredIn(model, list, results) {
    const out = [], put = new Set(list.map((op, i) => (op.op === "chart.add" ? op.at && results[i]?.id : op.op === "chart.update" && ["at", "w", "h", "dx", "dy"].some((k) => op[k] != null) ? op.chart : null)).filter(Boolean));
    // (what the ops name, not the formulas that grew or moved along)
    const written = results.flatMap((x, i) => (/^cells\.(?!format|clear|borders)/.test(list[i]?.op) && x?.range ? String(x.range).split(",").map((t) => ({ sheet: x.sheet, ...parseRange(t) })) : []));
    for (const { id: sid } of model.book.sheets) {
      const S = model.sheets[sid], mine = written.filter((g) => g.sheet === sid), wrote = (r, c) => mine.some((g) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
      if (S.charts.length && (put.size || mine.length)) for (const ch of S.charts) {
        const p = parseAddr(ch.at), g = { r1: 1e9, c1: 1e9, r2: -1, c2: -1 };
        if (!p || (!put.has(ch.id) && !mine.length)) continue;
        // the cells under it, one it only touches by a few pixels left out
        const under = (first, from, size, more) => { const got = []; for (let i = first, x = 0; x < from + more - 8 && got.length < 400; i++) { const w = size(i); if (w && x + w > from + 8) got.push(i); x += w; } return got; };
        const rows = under(p.r, ch.dy || 0, (r) => { const m = S.rows[String(r + 1)]; return m?.hidden ? 0 : m?.h || DEFAULT_H; }, ch.h), cols = under(p.c, ch.dx || 0, (c) => { const m = S.cols[colName(c)]; return m?.hidden ? 0 : m?.w || DEFAULT_W; }, ch.w);
        for (const r of rows) for (const c of cols) {
          const v = S.cells[addr(r, c)];
          if (!v || (!v.f && (v.v == null || v.v === "")) || (!put.has(ch.id) && !wrote(r, c))) continue;
          g.r1 = Math.min(g.r1, r); g.c1 = Math.min(g.c1, c); g.r2 = Math.max(g.r2, r); g.c2 = Math.max(g.c2, c);
        }
        if (g.r2 >= 0) { out.push({ sheet: sid, chart: ch.id, ...(ch.title ? { title: ch.title } : {}), cells: rangeText(g) }); if (out.length === 5) return out; }
      }
    }
    return out;
  }
  const checkSaid = (model) => (rule) => checkWords(rule, (v) => (typeof v !== "number" ? String(v) : formatValue(v, rule.holds === "date" ? "yyyy-mm-dd" : rule.holds === "time" ? "hh:mm" : "General", "en-US").text));
  const plots = (model, engine, sid, ch) => {
    const d = chartData(engine, sid, ch, filteredRows(model.sheets[sid], sid, engine.show), model.sheets[sid], model.sheets), n = d.left?.n;
    return chartWords(ch, d) + (n ? `; the ${d.left.of} under it has ${n} more row${n === 1 ? "" : "s"}: range "${d.left.range}" takes all of it, now and later (whole: false when this part is meant)` : "");
  };

  // ---------- versions

  const histDir = (dir) => path.join(dir, ".sheet-history");
  const readIndex = (dir) => readVersionIndex(path.join(histDir(dir), "index.json"), histDir(dir), { live: true });
  const writeIndex = (dir, index) => writeAtomic(path.join(histDir(dir), "index.json"), JSON.stringify(index, null, 1));
  // Edits less than a minute after a version began extend it, whoever made them; a restore is a version of
  // its own, and so is the edit after it.
  function versionNeeded(dir, author, extra = {}) {
    const last = readIndex(dir).at(-1);
    return !(last && !alone(extra) && !alone(last) && within(Date.now(), last.startedAt || last.at, VERSION_MS));
  }
  // Everyone who edited within the version, in order; older versions only have author.
  const withAuthor = (v, author) => {
    const list = Array.isArray(v.authors) && v.authors.length ? v.authors : v.author ? [v.author] : [];
    if (!list.some((a) => a.name === author.name && a.kind === author.kind)) list.push({ name: author.name, kind: author.kind });
    v.authors = list;
  };

  // The cells a person filled within the newest version. An agent's write over one of them starts a version of its own,
  // so what the person had there is in the history; its work in other cells stays in theirs. After rows moved the cells
  // aren't where they were, so any of that sheet counts, as after very many; and so does everything when this server
  // doesn't know (restarted, or the one longest ago of 200).
  const hands = new Map();           // id -> {version, sheets: Map(sid -> Set(addr) | null for any)}
  const byPerson = (v) => (Array.isArray(v.authors) && v.authors.length ? v.authors : [v.author]).some((a) => a && a.kind !== "agent");
  function filled(id, version) {
    const h = hands.get(id);
    if (h?.version !== version) return { over: () => true };
    return { over: (ch) => [...ch.sheets].some((sid) => h.sheets.has(sid) && (ch.structure.has(sid) || !h.sheets.get(sid) || [...(ch.cells.get(sid) || [])].some((a) => h.sheets.get(sid).has(a)))) };
  }
  function noteFilled(id, version, author, ch) {
    let h = hands.get(id);
    if (h?.version !== version) { hands.delete(id); hands.set(id, h = { version, sheets: new Map() }); }
    if (hands.size > 200) hands.delete(hands.keys().next().value);
    for (const sid of ch.structure) if (author.kind !== "agent" || h.sheets.has(sid)) h.sheets.set(sid, null);
    if (author.kind === "agent") return;
    for (const [sid, set] of ch.cells) {
      if (!h.sheets.has(sid)) h.sheets.set(sid, new Set());
      const had = h.sheets.get(sid);
      if (had && set.size <= 5000) for (const a of set) had.add(a);
      if (had && (set.size > 5000 || had.size > 5000)) h.sheets.set(sid, null);
    }
  }

  // Before a write: when it starts a new version, the files as they are now are kept as the last version's end.
  // maybe: whether it does is said when the write is ready, start(true). A sheet that keeps no version yet (made before
  // there were versions, copied in by hand, a duplicate): as it is becomes its first one (lib/versions.mjs keepFirst).
  function startVersion({ a, dir }, author, model, extra = {}, maybe = false) {
    extra = marked(store, extra);
    let need = versionNeeded(dir, author, extra);
    // (charts of a kind a version before them doesn't know are kept as the sheet's file keeps them)
    const snap = need || maybe ? JSON.stringify({ book: model.book, sheets: model.sheets }, (k, v) => (k === "charts" && Array.isArray(v) ? v.map(chartSaved) : v)) : null;
    // where in the list of moves the last version ends: its cells are followed from there to now (Take back this change)
    const ends = snap ? (({ seq, run }) => ({ seq, run }))(logOf(a.id, dir)) : null;
    const first = need && needsFirst(a, Date.now()) && Object.values(model.sheets).some((s) => Object.keys(s.cells).length || s.charts.length) ? firstVersion(a, rid("v", 6)) : null;
    return (apart = false) => {
      const index = readIndex(dir);
      if (first && !index.length) index.push(first);
      const t = now();
      need ||= apart;
      if (need) {
        const last = index.at(-1);
        fs.mkdirSync(histDir(dir), { recursive: true });
        if (last) { writeAtomic(path.join(histDir(dir), `${last.id}.json`), snap); last.end = ends; }
        index.push({ id: rid("v", 6), at: t, startedAt: t, author: { name: author.name, kind: author.kind }, authors: [{ name: author.name, kind: author.kind }], ...extra });
        const gone = thin(index, MAX_VERSIONS);
        whenDone(() => { for (const old of gone) { try { fs.unlinkSync(path.join(histDir(dir), `${old.id}.json`)); } catch {} } });
      } else { index.at(-1).at = t; withAuthor(index.at(-1), author); }
      fs.mkdirSync(histDir(dir), { recursive: true });
      writeIndex(dir, index);
    };
  }
  const endVersion = (dir) => readIndex(dir).at(-1)?.id || null;

  // A name for a version, or none ("").
  function nameVersion(id, vid, name) {
    const { dir } = folder(id), index = readIndex(dir), v = named(index, vid, name, (status, words) => { throw new StoreError(status, words); });
    writeIndex(dir, index);
    emit({ type: "versions", id, version: vid });
    return { id: vid, ...(v.name ? { name: v.name } : {}) };
  }

  // Newest first, each with what it changed in a few words (the newest 40: "D11:D15 and G2 on “Stock”"), against the one
  // before. A version that is over keeps its words; the current one is read again. Words are worked out for WORDS_MS at
  // most a look, so a big sheet's list doesn't hold the server: the rest come on the next looks.
  const said = new Map();          // `${id}\0${vid}` -> words
  const WORDS_MS = 700;
  function versions(id) {
    const { dir } = folder(id), index = readIndex(dir), out = index.slice().reverse().map((v, k) => ({ ...v, current: k === 0 }));
    let after = null;
    const until = Date.now() + WORDS_MS;
    for (let k = index.length - 1, n = 0; k >= 1 && n < 40; k--, n++) {
      const key = `${id}\0${index[k].id}`, last = k === index.length - 1;
      let words = last ? null : said.get(key);
      if (words == null && !last && Date.now() > until) { after = null; continue; }
      if (words == null) {
        try {
          const b = after || versionModel(id, index[k].id).model, a = versionModel(id, index[k - 1].id).model;
          words = diffWords(a, b);
          after = a;
        } catch { words = ""; after = null; }
        if (!last) { said.set(key, words); if (said.size > 5000) said.delete(said.keys().next().value); }
      } else after = null;
      if (words) out[index.length - 1 - k].changes = words;
    }
    return out;
  }
  function versionModel(id, vid) {
    const { dir } = folder(id);
    const index = readIndex(dir);
    const k = index.findIndex((v) => v.id === vid);
    if (k < 0) throw new StoreError(404, `no version ${vid}`);
    if (k === index.length - 1) { const { model } = live(id); return { v: index[k], model: JSON.parse(JSON.stringify(model)), current: true }; }
    const data = readJson(path.join(histDir(dir), `${vid}.json`), null);
    if (!data) throw new StoreError(404, `version ${vid} has no saved copy`);
    data.book = normalizeBook(data.book);
    const sheets = {};
    for (const s of data.book.sheets) sheets[s.id] = normalizeSheet(data.sheets?.[s.id]);
    return { v: index[k], model: { book: data.book, sheets }, current: false };
  }
  function version(id, vid) {
    const { v, model, current } = versionModel(id, vid);
    return { ...v, current, book: model.book, sheets: model.sheets };
  }
  // version(id, vid) as the JSON the page reads (GET sheet/versions/<vid>). A version that is over never changes, so its
  // book and sheets are worked out once and kept as text by their file (versionTexts): a 500,000-cell sheet's take a
  // second or more, during which nobody else on the server is answered, and the page now reads two at once (the version
  // shown and the one it is compared with).
  function versionText(id, vid) {
    const { dir } = folder(id), index = readIndex(dir), k = index.findIndex((v) => v.id === vid);
    if (k < 0 || k === index.length - 1) return JSON.stringify(version(id, vid));
    const f = path.join(histDir(dir), `${vid}.json`);
    let st = null;
    try { st = fs.statSync(f); } catch {}
    if (!st) return JSON.stringify(version(id, vid));
    const key = `${f}\0${st.size}\0${st.mtimeMs}`;
    let body = versionTexts.get(key);
    if (body == null) {
      const { model } = versionModel(id, vid);
      body = `"book":${JSON.stringify(model.book)},"sheets":${JSON.stringify(model.sheets)}`;
      keepVersionText(key, body);
    } else { versionTexts.delete(key); versionTexts.set(key, body); }
    const head = JSON.stringify({ ...index[k], current: false });
    return `${head.slice(0, -1)},${body}}`;
  }
  function restore(id, vid, author = person) {
    const target = writable(id), { dir } = target;
    const { model: old } = versionModel(id, vid);
    const L = live(id), log = nextLog(logOf(id, dir), [{ restored: vid }]), { run, seq } = log;
    const start = startVersion(target, author, L.model, { restoredFrom: vid });
    const sheets = Object.fromEntries(old.book.sheets.map((x) => [x.id, old.sheets[x.id] || emptySheet()]));
    asOne(() => { start(); writeFiles(id, dir, { book: old.book, sheets }, { sheets: new Set([...L.model.book.sheets, ...old.book.sheets].map((x) => x.id)), book: true }, log); });
    cache.delete(id);
    store.onSheet?.(id, { restored: vid });
    store.touch(id);
    const nv = endVersion(dir);
    emit({ type: "changed", id, path: BOOK, sheets: old.book.sheets.map((s) => s.id), book: true, restored: vid, seq, run, version: nv });
    return { restored: vid, version: nv };
  }

  // A cell's past: what it held in each version, newest first, a line per change.
  const HISTORY_MS = 1000;
  function cellHistory(id, sheet, cell) {
    const { dir } = folder(id);
    const p = parseAddr(cell);
    if (!p) throw new StoreError(400, "cell is like B4");
    const index = readIndex(dir).slice(-40).reverse();
    const out = [];
    let prev = null;
    // each version is worked out anew: HISTORY_MS in all, so a heavy sheet doesn't hold the server; older ones are then said
    const until = Date.now() + HISTORY_MS;
    for (const v of index) {
      if (out.length && Date.now() > until) { out.push({ more: true, at: v.at, text: "Older versions take too long to work out here" }); break; }
      let m;
      try { m = versionModel(id, v.id).model; } catch { continue; }
      const s = m.book.sheets.find((x) => x.id === sheet) || m.book.sheets.find((x) => x.name === sheet);
      if (!s) continue;
      const raw = m.sheets[s.id]?.cells?.[addr(p.r, p.c)] || null;
      let shown = "";
      try { shown = createEngine(m, { budget: Math.max(50, until - Date.now()) }).show(s.id, p.r, p.c).text; } catch {}
      const key = JSON.stringify([raw?.v ?? null, raw?.f ?? null, shown]);
      if (key === prev) { out[out.length - 1].since = v.at; continue; }
      prev = key;
      out.push({ version: v.id, at: v.at, author: v.author, text: shown, ...(raw?.f ? { formula: raw.f } : {}), ...(raw ? {} : { empty: true }) });
    }
    return out;
  }

  // ---------- reading for agents

  function sheetIdOf(model, ref) {
    try { return sheetOf(model, ref); } catch (e) { throw new StoreError(404, e.message); }
  }

  // Which rows to show, asked by name: a saved view's id or name, "shared" for what everyone sees; null for every row as
  // the sheet has them.
  function viewOf(S, ref) {
    if (!ref || ref === "all") return null;
    const list = S.views || [], k = String(ref).toLowerCase(), v = list.find((x) => x.id === ref) || list.find((x) => x.name.toLowerCase() === k);
    if (v) return { name: v.name, id: v.id, view: v };
    if (k === "shared") return { name: "filtered", id: "shared", view: null };
    throw new StoreError(404, `no view ${JSON.stringify(ref)}; the views are ${list.map((x) => `${x.id} (${x.name})`).join(", ") || "none"}; shared is what everyone sees, all every row`);
  }

  // {sheet, sheets, range, rows: [[shown text]], formulas?, formats?, tables, charts, merges, frozen, filtered?}
  // view: only the rows it shows, in its order; rowNumbers then says which row of the sheet each is
  const WIDE = 100;      // columns a read without a range shows at most
  // raw: values as well, the numbers as numbers (what a slide's figure or a chart adds up), not their look; a date as its text
  // since: {run, seq}, when range was read (a number or a chart on a slide): the range is followed from there to where its
  // cells are now (lib/sheet-track.mjs), and read there. The answer says where (followed), or that its cells are gone
  // (gone), or that there is no telling any more (lost: too much was changed since, or an older version was put back).
  function followed(id, sheet, range, since) {
    const { model } = live(id), log = logOf(id, folder(id).dir), s = model.book.sheets.find((x) => x.id === sheet) || model.book.sheets.find((x) => x.name.toLowerCase() === String(sheet ?? "").toLowerCase());
    if (since.run !== log.run || since.seq > log.seq || since.seq < log.from) return { lost: "too much was changed in the sheet since to tell where it is now" };
    const moves = othersSince(log.moves, { seq: since.seq, by: [], also: null });
    if (!moves) return { lost: "an older version of the sheet was put back since" };
    if (!s) return { gone: sheet ? "its tab was deleted" : "the sheet has no tabs" };
    const t = track(moves, { sheet: s.id, range });
    return t.gone ? t : { sheet: s.id, range: t.range };
  }
  function values(id, { sheet, range, formulas = false, formats = false, max = 4000, view = null, version: vid = null, raw = false, since = null } = {}) {
    if (since && range && !vid && Number.isInteger(since.seq) && typeof since.run === "string") {
      const f = followed(id, sheet, range, since);
      if (!f.sheet) return { ...readAt(id), rows: [], ...(raw ? { values: [] } : {}), ...f };
      const v = values(id, { sheet: f.sheet, range: f.range, formulas, formats, max, view, raw });
      return { ...v, followed: { sheet: v.sheet, range: f.range, moved: f.range !== String(range).toUpperCase().replace(/\$/g, "") } };
    }
    // an older version's cells, as they were then (list_versions names them)
    // with the live sheet's time limit: what isn't worked out by then shows #ERROR! and heavy says so
    const { model, engine } = vid ? ((m) => ({ model: m, engine: createEngine(m, { budget: workMs() }) }))(versionModel(id, vid).model) : live(id);
    const late = vid ? engine.late() : null;
    const s = sheetIdOf(model, sheet);
    const S = model.sheets[s.id];
    let g;
    if (range) { g = parseRange(range); if (!g) throw new StoreError(400, `range ${JSON.stringify(range)} is not like A1:C10`); }
    else { const b = engine.bounds(s.id); g = { r1: 0, c1: 0, r2: Math.max(0, b.rows - 1), c2: Math.max(0, b.cols - 1) }; }
    const b = engine.bounds(s.id);
    g = { ...g, r2: Math.min(g.r2, Math.max(g.r1, b.rows - 1, g.r1)), c2: Math.min(g.c2, Math.max(g.c1, b.cols - 1)) };
    let truncated = false;
    // Wider than a page of cells (a sheet used to its last column): the first columns, like the first rows below.
    if (g.c2 - g.c1 + 1 > (range ? max : WIDE)) { g.c2 = g.c1 + (range ? max : WIDE) - 1; truncated = true; }
    const width = g.c2 - g.c1 + 1, seen = viewOf(S, view), most = Math.max(1, Math.floor(max / width));
    let list = seen ? seenRows(S, s.id, engine, b.rows, seen.view).filter((r) => r >= g.r1 && r <= g.r2) : null;
    if (!list && (g.r2 - g.r1 + 1) * width > max) { g.r2 = g.r1 + most - 1; truncated = true; }
    if (list && list.length > most) { list = list.slice(0, most); truncated = true; }
    const rows = [], fx = {}, fm = {}, vals = [], notes = {}, links = {};
    // a view's totals count the rows it shows; they say what they are in the sheet
    const other = seen?.view ? engine.apart((sid) => (sid === s.id ? seen.view : null)) : [], E = other.length ? createEngine(asViewed(model, s.id, seen.view)) : engine;
    for (const r of list || Array.from({ length: g.r2 - g.r1 + 1 }, (_, i) => g.r1 + i)) {
      const row = [], vrow = [];
      for (let c = g.c1; c <= g.c2; c++) {
        const sh = E.show(s.id, r, c);
        if (raw) vrow.push(typeof sh.value === "number" && Number.isFinite(sh.value) ? (isDateFormat(sh.fmt) ? sh.text : sh.value) : sh.value == null || sh.value === "" ? null : typeof sh.value === "boolean" ? sh.value : String(sh.value));
        const cell = S.cells[addr(r, c)];
        row.push(cell?.type === "checkbox" ? (sh.value === true ? "TRUE" : "FALSE") : wholeText(sh, model.book.locale));
        if (formulas && cell?.f) fx[addr(r, c)] = cell.f;
        if (cell?.note) notes[addr(r, c)] = cell.note;
        if (cell?.link) links[addr(r, c)] = cell.link;
        if (formats && cell && (cell.fmt || cell.s || cell.type)) fm[addr(r, c)] = { ...(cell.fmt ? { fmt: cell.fmt } : {}), ...(cell.s ? { s: cell.s } : {}), ...(cell.type ? { type: cell.type } : {}), ...(cell.options ? { options: cell.options } : {}) };
      }
      rows.push(row);
      if (raw) vals.push(vrow);
    }
    const hidden = filteredRows(S, s.id, (sid, r, c) => engine.show(sid, r, c));
    return {
      ...readAt(id), sheet: { id: s.id, name: s.name }, sheets: model.book.sheets.map((x) => ({ id: x.id, name: x.name, ...(x.hidden ? { hidden: true } : {}) })),
      range: rangeText(g), used: b.rows ? rangeText({ r1: 0, c1: 0, r2: b.rows - 1, c2: Math.max(0, b.cols - 1) }) : null, rows,
      ...(truncated ? { truncated: true } : {}), ...(late ? { heavy: heavyText(model, late) } : {}), ...(list ? { view: { id: seen.id, name: seen.name }, rowNumbers: list.map((r) => r + 1) } : {}),
      ...(other.length ? { everyone: other.filter((x) => x.sid === s.id).slice(0, 50).map((x) => ({ cell: addr(x.r, x.c), text: engine.show(x.sid, x.r, x.c).text })) } : {}),
      ...(S.views?.length ? { views: S.views } : {}), ...(S.groups?.length ? { groups: S.groups } : {}), ...(S.sources?.length ? { sources: S.sources } : {}),
      ...(formulas ? { formulas: fx } : {}), ...(formats ? { formats: fm } : {}), ...(raw ? { values: vals } : {}),
      ...(Object.keys(notes).length ? { notes } : {}), ...(Object.keys(links).length ? { links } : {}),
      tables: S.tables, charts: S.charts.map((c) => ({ id: c.id, type: c.type, range: rangeNow(engine, s.id, c), title: c.title || null, at: c.at, ...(c.values ? { values: true } : {}), plots: plots(model, engine, s.id, c) })),
      merges: S.merges, frozen: S.frozen, names: model.book.names,
      ...(hidden.size ? { filteredRows: [...hidden].sort((a, b2) => a - b2).map((r) => r + 1) } : {}),
      cf: S.cf.filter((f) => !isCheck(f.rule)), ...(S.cf.some((f) => isCheck(f.rule)) ? { checks: checksIn(S).map(({ id: k, range, rule }) => ({ id: k, range, takes: checkSaid(model)(rule) })) } : {}), locale: model.book.locale, timeZone: model.book.timeZone,
      protection: protectionOn(model, s.id),
      pivots: pivotsOn(model, engine, s.id).map(({ spec, source, names, ...p }) => p),
    };
  }

  // What a range in words stands for: {s, g, header} of a table (its id or its name) or a named range, both of which follow
  // the cells when rows and columns come and go, or of an address, which doesn't. A table on the sheet comes before an
  // address: t1 is one, and the cell T1 alone is nothing to read.
  function placeOf(model, sheet, range) {
    const s = sheetIdOf(model, sheet || null), text = String(range).trim(), low = text.toLowerCase();
    const on = (x, ids) => (model.sheets[x.id].tables || []).filter((t) => (ids && t.id === text) || t.name?.toLowerCase() === low).map((t) => ({ s: x, g: parseRange(t.range), header: t.header !== false }));
    const here = on(s, true);
    if (here.length) return here[0];
    const name = Object.entries(model.book.names || {}).find(([n]) => n.toLowerCase() === low)?.[1];
    const m = name && !name.startsWith("=") && /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(name), g = name && parseRange(m ? m[3] : name);
    if (g) return { s: m ? sheetIdOf(model, m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : model.book.sheets[0], g, header: true };
    const there = sheet ? [] : model.book.sheets.flatMap((x) => on(x, false));
    if (there.length > 1) throw new StoreError(400, `there are ${there.length} tables called ${text}: say which sheet, ${there.map((t) => t.s.name).join(" or ")}`);
    if (there.length) return there[0];
    const at = parseRange(text) || parseOpen(text);      // (A1:H: down to the last row, as in a formula)
    if (at) return { s, g: at, header: true };
    const tables = (model.sheets[s.id].tables || []).map((t) => t.name || t.id), names = Object.keys(model.book.names || {});
    throw new StoreError(400, `range ${JSON.stringify(range)} is no address like A1:C10, no table${tables.length ? ` (${tables.join(", ")})` : ""} and no name${names.length ? ` (${names.join(", ")})` : ""}`);
  }

  // Rows for a dashboard's sheet source: the range (an address, a table or a name, see placeOf; else the used range of the
  // sheet) with its first row naming the columns (a table without a header has their letters), each cell as the engine
  // works it out: a number stays a number (a date shows as its text), an error as its text (#DIV/0!), an empty cell is null.
  const COIN_SHOWN = /[$€£¥₹₽₩₺₪]|(?<![\p{L}])(?:USD|EUR|GBP|CHF|JPY|CNY|INR|CAD|AUD|NZD|SEK|NOK|DKK|PLN|CZK|HUF|TRY|BRL|ZAR|kr|zł)(?![\p{L}])/u;
  function rows(id, { sheet, range, max = 50000 } = {}) {
    const { model, engine } = live(id);
    let { s, g, header } = range ? placeOf(model, sheet, range) : { s: sheetIdOf(model, sheet || null), g: null, header: true };
    const b = engine.bounds(s.id);
    if (!g) g = { r1: 0, c1: 0, r2: Math.max(0, b.rows - 1), c2: Math.max(0, b.cols - 1) };
    g = { ...g, r2: Math.min(g.r2, Math.max(g.r1, b.rows - 1)), c2: Math.min(g.c2, Math.max(g.c1, b.cols - 1)) };
    const cell = (r, c, sh = engine.show(s.id, r, c)) => {
      const v = sh.value;
      if (v == null || v === "") return null;
      if (typeof v === "object") return sh.text || null;
      if (typeof v === "number" && isDateFormat(sh.fmt)) return sh.text;
      return v;
    };
    const seen = new Map();
    const columns = [];
    for (let c = g.c1; c <= g.c2; c++) {
      let name = (header ? String(cell(g.r1, c) ?? "").trim() : "") || colName(c);
      const k = seen.get(name) || 0;
      seen.set(name, k + 1);
      if (k) name = `${name}_${k + 1}`;
      columns.push(name);
    }
    const out = [], from = [];      // from: the sheet's rows these are, as [first, how many], from 1
    let truncated = false;
    // a column of dates: how many and in what format, for a date typed as text among them (viewer/sheet-table.js)
    const days = columns.map(() => ({ n: 0, of: 0, fmts: new Map(), at: new Map() }));
    // the money each column's amounts show (€, CHF), for a dashboard to say when there is more than one
    const money = columns.map(() => new Set());
    for (let r = g.r1 + (header ? 1 : 0); r <= g.r2; r++) {
      const shs = columns.map((name, i) => engine.show(s.id, r, g.c1 + i)), vals = shs.map((sh, i) => cell(r, g.c1 + i, sh));
      // (nor a row of empty tick boxes alone: one still to be filled in)
      if (vals.every((v, i) => v == null || (v === false && vals.length > 1 && emptyBox(model.sheets[s.id].cells[addr(r, g.c1 + i)])))) continue;
      if (out.length >= max) { truncated = true; break; }
      vals.forEach((v, i) => {
        if (v == null) return;
        const d = days[i], sh = shs[i];
        d.of++;
        if (typeof sh.value === "number" && isDateFormat(sh.fmt)) { d.n++; d.fmts.set(sh.fmt, (d.fmts.get(sh.fmt) || 0) + 1); d.at.set(out.length, sh.value); }
        else if (typeof sh.value === "number" && sh.fmt && money[i].size < 9) { const m = COIN_SHOWN.exec(sh.text); if (m) money[i].add(m[0]); }
      });
      out.push(Object.fromEntries(columns.map((name, i) => [name, vals[i]])));
      const l = from.at(-1);
      if (l && l[0] + l[1] === r + 1) l[1]++; else from.push([r + 1, 1]);
    }
    columns.forEach((name, i) => {
      const d = days[i], { fmt, mixed } = dayFormat(d.fmts), now = tidyColumn(out.map((row) => row[name]), d.n * 2 >= d.of ? fmt : null, model.book.locale, (k) => d.at.has(k), mixed ? (k) => d.at.get(k) : null);
      out.forEach((row, k) => { row[name] = now[k]; });
    });
    // the last day among the columns of dates, for a dashboard to say up to when its figures go; not a day that is still to come
    const today = todayIn(model.book.timeZone), last = days.filter((d) => d.n && d.n * 2 >= d.of).reduce((x, d) => { for (const v of d.at.values()) if (v > x && v < today + 1) x = v; return x; }, 0), ymd = last >= 1 ? fromSerial(last) : null;
    const coins = Object.fromEntries(columns.map((name, i) => [name, [...money[i]]]).filter(([, l]) => l.length > 1));
    return { columns, rows: out, truncated, sheet: { id: s.id, name: s.name }, range: rangeText(g), place: { tab: s.id, name: s.name, cols: columns.map((_, i) => colName(g.c1 + i)), rows: from, ...(ymd ? { to: [ymd.y, ymd.m, ymd.d].map((x) => String(x).padStart(2, "0")).join("-") } : {}) }, ...(Object.keys(coins).length ? { meta: { coins } } : {}) };
  }

  // One cell, for a comment on it.
  function describeCell(id, sheet, cell) {
    try {
      const { model, engine } = live(id);
      const s = model.book.sheets.find((x) => x.id === sheet) || model.book.sheets.find((x) => x.name === sheet);
      const p = parseAddr(cell);
      if (!s || !p) return { sheet, cell, gone: true };
      const raw = model.sheets[s.id].cells[addr(p.r, p.c)];
      const sh = engine.show(s.id, p.r, p.c);
      return { sheet: s.id, sheetName: s.name, cell: addr(p.r, p.c), value: sh.text, ...(raw?.f ? { formula: raw.f } : {}) };
    } catch { return { sheet, cell }; }
  }

  // ---------- ranges that fill from a web address or a file

  // What an address or a file says now, as the dashboards read it (lib/dash-sources.mjs: no private addresses, 15 s, 5 MB):
  // {values: the columns' names and the rows, raw: the values are typed already, at, truncated, message?: what is not in them}.
  // Readings of a source by whoever has the sheet open, or an agent: one at a time, and one in the minutes asked for.
  // {at: when it was last read, running: the reading under way}, by artifact, tab and source. Only in memory: nothing
  // runs here by itself, a page that has the sheet open asks (sheet-source.js).
  const readings = new Map(), me = {};
  const readingKey = (id, sheet, source) => `${id}\0${sheet}\0${source}`;
  // A reading of a source the page has open, when it's due there: {skip, checked} when another one is under way or was
  // made within half of every (minutes); {same, checked} when it gives what the range has (nothing is to be written);
  // else what pull gives, with plan (fillPlan).
  async function reading(id, { sheet, source, every = 0, ...from } = {}, ctx = {}) {
    const { model } = live(id), { s, x } = sourceIn(model, source, sheet), k = readingKey(id, s.id, x.id), was = readings.get(k), now = Date.now();
    if (was?.running) {
      const turn = await was.running.then(() => null, (e) => e?.turn);
      // (a timed one whose turn didn't come read nothing: a person who asks meanwhile gets a reading)
      if (!turn || every > 0) return { skip: true, checked: readings.get(k)?.at };
      return reading(id, { sheet, source, every, ...from }, ctx);
    }
    // a timed ask (every > 0) is held to the source's own minutes, not to what the page says (a minute at least): one
    // reading in half of them
    const gap = every > 0 ? Math.max(1, x.every > 0 ? x.every : every) : 0;
    if (was && gap && now - was.at < gap * 30000) return { skip: true, checked: was.at };
    const mine = { at: now, running: null, page: true };
    const go = () => pull(id, x.kind === "url" ? { url: x.url, format: x.format, ...from } : { ...from, format: from.format || x.format }, ctx);
    mine.running = every > 0 ? timedTurns.run(me, go) : go();
    readings.set(k, mine);
    try {
      const got = await mine.running, plan = fillPlan(live(id).model, s.id, x.id, got.values, { raw: got.raw });
      // kept a little while for an agent's refresh right after it (readLately)
      mine.kind = plan.kind;
      keepReading(me, mine, got);
      return plan.kind === "same" ? { same: true, checked: mine.at, rows: plan.rows } : { ...got, plan };
    } catch (e) {
      // so many timed ones wait already, or its turn didn't come: it wasn't read, and the page asks again when it is next due
      if (!(every > 0 && e?.turn)) throw e;
      if (was) readings.set(k, was); else readings.delete(k);
      return { skip: true, checked: was?.at };
    } finally { mine.at = Date.now(); mine.running = null; }
  }
  // An agent's refresh while a page reads the same source, or right after one did: that reading, not another.
  // {at, kind, got}: kind "new" is being written by the page that read it; any other (the same rows, fewer, other
  // columns) the page kept what was there, and got is what was read, for the agent's refresh to put in itself.
  // Null when there was none lately, or it failed.
  async function readLately(id, sheet, source, within = 15000) {
    const k = readingKey(id, sheet, source), was = readings.get(k);
    if (was?.running) await was.running.catch(() => {});
    const now = readings.get(k);
    return now?.page && now.got && Date.now() - now.at < within ? { at: now.at, kind: now.kind, got: now.got } : null;
  }
  // an agent's own reading: pages that come due right after it skip theirs
  function noteReading(id, sheet, source) { readings.set(readingKey(id, sheet, source), { at: Date.now(), running: null }); }
  // A reading made ahead of the write that puts it in: the hosted site reads the address before the render's turn, so
  // nobody's edits wait for it (site/lib/supabase/host.mjs forRender), and the write then asks for it by this name. It has
  // its turn (readTurns) until the site lets go of it, a minute at most.
  const held = new Map();
  async function readAhead(id, from) {
    const end = await readTurns.take(me);
    try {
      const got = await pull(id, from), k = rid("h", 16);
      held.set(k, { got, end });
      setTimeout(() => letGo(k), 60000).unref?.();
      return k;
    } catch (e) { end(); throw e; }
  }
  const heldReading = (k) => held.get(k)?.got || null;
  function letGo(k) { const x = held.get(k); held.delete(k); x?.end(); }
  // a person's own reading on the hosted site, in the same turns
  const inReadTurn = (fn) => readTurns.run(me, fn);
  async function pull(id, { url, text, name, format } = {}, ctx = {}) {
    writable(id);
    if (!url && typeof text !== "string") throw new StoreError(400, "give url, a web address, or text and name, a file");
    const source = url ? { kind: "url", url: String(url), format } : { kind: "file", name: String(name || ""), format };
    const r = await runSource(source, { ...ctx, ...(url ? {} : { readText: text }) });
    if (r.status !== "ok") throw new StoreError(r.refused ? 403 : 400, r.message);
    if (!r.columns.length) throw new StoreError(400, `${url ? "that address gives" : "that file has"} no rows: a CSV with a header line, or JSON that is a list of objects`);
    const values = [r.columns, ...r.rows.map((x) => r.columns.map((c) => (Object.hasOwn(x, c) ? x[c] ?? null : null)))];
    if (values.length * r.columns.length > 500000) throw new StoreError(413, "at most 500,000 cells");
    return { values, raw: r.format === "json", at: new Date().toISOString(), truncated: r.truncated, ...(r.message ? { message: r.message } : {}) };
  }
  // The op that puts in what was pulled. source: one the sheet has, to fill again; else {at} says where a new one starts.
  function fillOp(id, got, { sheet, source, at, url, name, format, over } = {}) {
    const { model } = live(id);
    const more = { values: got.values, raw: got.raw, time: got.at, ...(over ? { over: true } : {}) };
    if (source == null) return { op: "source.add", ...(sheet ? { sheet } : {}), at: at || "A1", kind: url ? "url" : "file", ...(url ? { url } : { name }), ...(format ? { format } : {}), ...more };
    const { s, x } = sourceIn(model, source, sheet);
    return { op: "source.fill", sheet: s.id, source: x.id, ...(url ? { url } : name ? { name } : {}), ...(format || x.format ? { format: format || x.format } : {}), ...more };
  }
  function sourceIn(model, ref, sheet) {
    const all = (sheet ? [sheetIdOf(model, sheet)] : model.book.sheets).flatMap((s) => (model.sheets[s.id].sources || []).map((x) => ({ s, x })));
    const byId = all.filter((o) => o.x.id === ref), hits = byId.length ? byId : all.filter((o) => o.x.range === ref), hit = hits[0];
    if (hits.length > 1) throw new StoreError(400, `${JSON.stringify(ref)} is on ${hits.map((o) => o.s.name).join(" and on ")}: say which sheet`);
    if (!hit) throw new StoreError(404, `no source ${JSON.stringify(ref)}; the ranges that fill from somewhere are ${all.map((o) => `${o.x.id} (${o.s.name} ${o.x.range})`).join(", ") || "none"}`);
    return hit;
  }
  // was: the source as it was when its address was read; one that has another by now is not filled with that.
  const sourceOf = (id, ref, sheet, was = null) => {
    const { s, x } = sourceIn(live(id).model, ref, sheet);
    if (was && (x.kind !== was.kind || x.url !== was.url)) throw new StoreError(409, `${x.range} fills from another place by now; refresh it again`);
    return { ...x, sheet: s.id };
  };

  // ---------- export and import

  // {body, type, name, left?: [{what, why}]: what an Excel file has no place for}
  // view (csv and tsv): only the rows it shows, in its order; its name goes in the file's. An .xlsx holds every row.
  // "0-4,9,12-20" -> [0, 1, 2, 3, 4, 9, 12, …, 20], rows under n only
  const rowList = (t, n) => { const out = []; for (const part of String(t).split(",")) { const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim()); if (!m) continue; const a = +m[1], b = Math.min(m[2] != null ? +m[2] : a, n - 1, a + 100000); for (let r = a; r <= b && out.length < 100000; r++) out.push(r); } return out; };
  function exportFile(id, format, { sheet, view, rows = null, seen = "" } = {}) {
    const { a } = folder(id);
    const { model, engine } = live(id);
    const base = a.title.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120) || "Spreadsheet";
    let look = null;
    if (a.designSystem && systemLook) try { look = systemLook(a.designSystem); } catch {}
    if (format === "xlsx" || format === "excel") {
      const left = [];
      // marked as this sheet's, with the sheet as it went out kept: it can come back onto it (cameBack)
      const body = keepSent(folder(id).dir, inSystem(model, look && { follow: look.follow }), (sent) => xlsx(inSystem(model, look), { value: engine.value, engine, left, source: { id, sent }, ...(look?.font ? { font: look.font } : {}) }));
      return { body, left, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name: `${base}.xlsx` };
    }
    if (format === "csv" || format === "tsv") {
      const s = sheetIdOf(model, sheet);
      // to the last row and column that show something: a whole column given a format adds no empty lines
      const b = shownBounds(model.sheets[s.id], engine, s.id), seen = viewOf(model.sheets[s.id], view);
      const rows = [], locale = model.book.locale;
      const E = seen?.view && engine.apart((sid) => (sid === s.id ? seen.view : null)).length ? createEngine(asViewed(model, s.id, seen.view)) : engine;       // the file's totals count the rows in it
      // A number nobody gave a format shows ten digits in its cell, or 1.23457E+13: in a file it has all of them.
      // But a sum's rounding dust isn't one of its digits: 42505406.71, not 42505406.7099999.
      const clean = (n) => { const short = Number(n.toPrecision(13)); return String(short).length < String(Number(n.toPrecision(15))).length - 3 ? short : n; };
      const inFull = (sh, sum) => (typeof sh.value === "number" && sh.text === displayGeneral(sh.value, locale) ? fullNumber(sum && !Number.isInteger(sh.value) ? clean(sh.value) : sh.value, locale) : sh.text);
      // a day goes year first, the same day in a Dutch and an English Excel (viewer/sheet-io.js csvDay); a .tsv is for pasting
      const out = (sh, sum) => (format === "csv" ? csvDay(sh) : null) ?? inFull(sh, sum);
      for (const r of seen ? seenRows(model.sheets[s.id], s.id, engine, b.rows, seen.view) : Array.from({ length: b.rows }, (_, i) => i)) { const row = []; for (let c = 0; c < b.cols; c++) row.push(out(E.show(s.id, r, c), model.sheets[s.id].cells[addr(r, c)]?.f)); rows.push(row); }
      const many = model.book.sheets.length > 1;
      // (A .tsv is for pasting and for programs: no mark.)
      const body = format === "tsv" ? toDelimited(rows, "\t") : csvFile(toDelimited(rows, ","));
      return { body: Buffer.from(body), ...(seen ? {} : { left: hiddenIn({ name: s.name }, model.sheets[s.id], filteredRows(model.sheets[s.id], s.id, (sid, r, c) => engine.show(sid, r, c))) }), type: format === "tsv" ? "text/tab-separated-values; charset=utf-8" : "text/csv; charset=utf-8", name: `${base}${many ? ` - ${s.name}` : ""}${seen ? ` - ${seen.name.replace(/[\\/:*?"<>|]+/g, "_")}` : ""}.${format}` };
    }
    if (format === "print") {
      // as somebody sees it: a saved view by name, or the rows they see ("0-4,9", their own filters and order)
      const s = sheetIdOf(model, sheet), v = viewOf(model.sheets[s.id], view), n = engine.bounds(s.id).rows;
      const only = v ? seenRows(model.sheets[s.id], s.id, engine, n, v.view) : rows ? rowList(rows, n) : null;
      const E = v?.view && engine.apart((sid) => (sid === s.id ? v.view : null)).length ? createEngine(asViewed(model, s.id, v.view)) : engine;
      const said = v ? (v.view ? `the view “${v.name}”` : "as filtered") : only ? String(seen || "as you see it").slice(0, 60) : "";
      const p = printPage(inSystem(model, look), E, s.id, { title: a.title, only, seen: said, look });
      return { body: Buffer.from(p.html), left: p.left, type: "text/html; charset=utf-8", name: `${base}${model.book.sheets.length > 1 ? ` - ${s.name.replace(/[\\/:*?"<>|]+/g, "_")}` : ""}${said ? ` - ${said.replace(/[\\/:*?"<>|“”]+/g, "").replace(/^the view /, "")}` : ""}.pdf`, pages: p.pages };
    }
    throw new StoreError(400, "format is xlsx, csv or pdf");
  }

  // Cells of a CSV that stayed text in a column of numbers or dates, where a sum or a sort leaves them out: [{at, says}], and
  // abroad: one that reads as another country's number or date, when many do (then the dates that did come in may have day
  // and month the wrong way round).
  const AMOUNT = /^[\s(]*[-+\u2212]?\s*\p{Sc}?\s*[-+\u2212]?\s*(\d{1,3}([.,\s'\u2019]\d{3})+([.,]\d+)?|\d+[.,]\d+)\s*\p{Sc}?\s*\)?$/u, DAY = /^\s*\d{1,4}([/.-])\d{1,2}\1\d{2,4}\s*$/;
  function stayedText(sheet, rows, cols) {
    const odd = [], much = [];
    for (let c = 0; c < cols; c++) {
      const texts = [], like = [];
      let numbers = 0, days = 0, on = false;
      for (let r = 0; r < rows; r++) {
        const at = addr(r, c), cell = sheet.cells[at], v = cell?.v;
        if (typeof v === "number") { on = true; numbers++; if (isDateFormat(cell.fmt)) days++; continue; }
        if (typeof v !== "string" || !v.trim() || cell.f) continue;
        const x = { at, says: v.trim().slice(0, 40) };
        if (AMOUNT.test(v) || DAY.test(v)) { on = true; like.push(x); texts.push(x); } else if (on) texts.push(x);
      }
      if (like.length >= 3 && like.length * 4 >= numbers) much.push(like.find((x) => DAY.test(x.says)) || like[0]);
      else if (numbers >= 3 && texts.length * 3 <= numbers) odd.push(...(days * 2 > numbers ? like : texts));
    }
    return { ...(odd.length ? { odd: odd.slice(0, 20), ...(odd.length > 20 ? { oddMore: odd.length - 20 } : {}) } : {}), ...(much.length ? { abroad: much.map((x) => x.says) } : {}) };
  }

  // A CSV fills the sheet given (when it is empty) or a new sheet; an Excel file adds its sheets, in place of a
  // workbook that is still one empty sheet. Nothing that is there is written over. text: a CSV's fields stay the text they
  // are ("007", "=1+2"). sheets: the tabs it made or filled, with their used ranges; renamed: what had another name in the
  // file; left: what an Excel file held that didn't come in (lib/xlsx-left.mjs).
  // order: "dmy" or "mdy", how dates go that nothing in their column tells; ask: when nothing tells, import nothing and
  // answer {ask: {dates: [{column, example}]}}, for the page to ask and send order.
  // A file's title row (one cell of words, the names under it) and its names row (words only, over rows that are not)
  // look like what they are once brought in: the title bold and larger, the names bold on a light fill, and both stay
  // in sight while scrolling. Sort keeps them on top already (viewer/sheet-sort.js).
  function topOf(rows, sid, cols, locale) {
    const filled = (r) => (r || []).filter((v) => v != null && v !== ""), words = (r) => filled(r).every((v) => typeof v === "string" && typeof parseInput(v, locale).v === "string");
    const names = (i) => rows.length > i + 1 && filled(rows[i]).length >= 2 && words(rows[i]) && rows.slice(i + 1, i + 6).some((r) => filled(r).length && !words(r));
    const title = filled(rows[0]).length === 1 && typeof rows[0][0] === "string" && words(rows[0]) && names(1);
    const at = title ? 1 : names(0) ? 0 : -1;
    if (at < 0) return [];
    const row = (r) => rangeText({ r1: r, c1: 0, r2: r, c2: cols - 1 });
    return [...(title ? [{ op: "cells.format", sheet: sid, range: "A1", style: { b: true, size: 14 } }] : []), { op: "cells.format", sheet: sid, range: row(at), style: { b: true, fill: "#eef2f7" } }, { op: "freeze", sheet: sid, rows: at + 1 }];
  }
  // What a file holds, read and not brought in: {tabs: [{name, rows}]}, for the page to ask whether they are next rows of a
  // list that is there (viewer/sheet-add-box.js). big: more than one answer can carry on the hosted site.
  function lookIn(buf, format, most = 4e6) {
    let tabs;
    if (format === "xlsx") {
      let wb; try { wb = readXlsx(buf, limits); } catch (e) { throw new StoreError(400, e.message); }
      const e = createEngine(wb, { budget: 4000 });
      tabs = wb.book.sheets.filter((s) => !s.hidden).map((s) => {
        const b = e.bounds(s.id);
        return { name: s.name, rows: Array.from({ length: Math.min(b.rows, 200000) }, (_, r) => Array.from({ length: Math.min(b.cols, 200) }, (_, c) => { const x = e.show(s.id, r, c), v = x.value; return v == null || v === "" || x.error || typeof v === "object" ? null : typeof v === "string" ? v : { v, ...(x.fmt && x.fmt !== "General" ? { fmt: x.fmt } : {}) }; })) };
      }).filter((t) => t.rows.length > 1);
    } else tabs = [{ name: "", rows: parseDelimited(decodeText(buf), format === "tsv" ? "\t" : undefined) }];
    return most < Infinity && JSON.stringify(tabs).length > most ? { tabs: [], big: true } : { tabs };
  }
  // A CSV's rows into the list a tab holds (viewer/sheet-add-rows.js), when its names are that list's; else null.
  function addToList(id, target, rows, { author, client }) {
    const { model, engine } = live(id), list = namesRow(rows[0], true) ? listFor(model, engine, rows[0], { sid: target.id }) : null;
    if (!list) return null;
    const p = planAdd(model, engine, list, rows), r = p.ops.length ? ops(id, p.ops, { author, client }) : { version: null };
    const grew = (r.results || []).flatMap((x) => x?.grew || []).filter((g) => !g.empty);
    return { sheet: target.id, sheets: [{ id: target.id, name: target.name }], into: { tab: target.name, at: p.at + 1, add: p.add, there: p.there, ...(p.twice ? { twice: p.twice, kin: p.kin } : {}), totals: p.totals, differ: p.differ, spelled: p.spelled, missing: p.missing, dropped: p.dropped, cols: p.cols.filter((x) => !x.empty && x.how !== "same").map((x) => ({ name: x.name, how: x.how, ...(typeof x.to === "number" ? { to: list.names[x.to - list.g.c1] } : {}) })),
      grew: [...new Set(grew.map((g) => (g.at ? `${g.sheet}!${g.at}` : g.kind === "chart" ? `the chart${g.title ? ` “${g.title}”` : ""}` : g.kind === "table" ? "the table" : g.kind === "colours" ? `the colour rule on ${g.range}` : `the name ${g.name}`)))] }, version: r.version, ...(r.seq != null ? { seq: r.seq, run: r.run } : {}) };
  }

  // The same for an Excel file: the first of its tabs with a list of that one's columns, its names maybe under a title.
  // tabs: lookIn's. -> {tab: its name, rows, list} | null
  function listIn(id, tabs, sid = null) {
    const { model, engine } = live(id);
    for (const t of tabs) for (let i = 0; i < Math.min(30, t.rows.length - 1); i++) { const list = namesRow(t.rows[i], true) && listFor(model, engine, t.rows[i], { sid }); if (list) return { tab: t.name, rows: t.rows.slice(i), list }; }
    return null;
  }

  function importFile(id, buf, { format, sheet, name, text = false, client, author = person, order = null, ask = false } = {}) {
    writable(id);
    const { model } = live(id);
    const isEmpty = (sid) => { const S = model.sheets[sid]; return !S || (!Object.keys(S.cells).length && !["charts", "tables", "merges", "cf", "protectedRanges"].some((k) => S[k].length) && !model.book.sheets.find((s) => s.id === sid)?.protected); };
    const tabs = (made) => { const all = info(id).sheets; return made.map((x) => { const { hidden, used } = all.find((s) => s.id === x.id); return { id: x.id, name: x.name, used, ...(hidden ? { hidden } : {}) }; }); };
    const base = String(name || "Imported").replace(/\.[^.]+$/, "").replace(/[\\/?*[\]:]+/g, " ").trim().slice(0, 80) || "Imported";
    // An Excel workbook under a CSV's name is read as what it is; a PDF, a picture or an old .xls under one is no rows of text.
    if (/^(csv|tsv|txt)$/.test(format) && buf.length > 8) {
      const start = buf.toString("latin1", 0, 8);
      if (start.startsWith("PK\x03\x04")) format = "xlsx";
      else if (/^(%PDF-|\x89PNG|GIF8|\xff\xd8\xff|\xd0\xcf\x11\xe0|\x1f\x8b)/.test(start)) throw new StoreError(400, `Can't read this file: it isn't text but ${start.startsWith("%PDF") ? "a PDF" : start.startsWith("\xd0") ? "an old Excel file (.xls). Save it as an Excel Workbook (.xlsx) and bring that in" : start.startsWith("\x1f") ? "a packed file (.gz). Unpack it first" : "a picture"}`);
    }
    if (format === "csv" || format === "tsv" || format === "txt") {
      // an agent's import: spaces around a cell's words come off ("Utrecht " is Utrecht), so a filter, a chart and a
      // dashboard see one shop. A person's keeps the file as it is: the page says what's off and offers to fix it
      // (viewer/sheet-tidy.js), nothing changes by itself.
      let trimmed = 0;
      const trim = (x) => { if (text || author.kind !== "agent" || typeof x !== "string" || x === x.trim()) return x; if (x.trim()) trimmed++; return x.trim(); };
      const words = decodeText(buf), seen = {};
      const rows = parseDelimited(words, format === "tsv" ? "\t" : undefined, seen).map((r) => r.map((x) => (text ? asText : importCell)(trim(x))));
      if (!rows.length) throw new StoreError(400, "the file has no rows");
      // as many as an Excel file here may have, at least 500,000 and at most a million
      const most = Math.max(ONCE, Math.min(1e6, limits.cells ?? 1e6));
      if (rows.length * widthOf(rows) > most) throw new StoreError(413, `the file has more than ${most.toLocaleString("en-US")} cells. Split it into smaller files.`);
      const target = sheet ? sheetIdOf(model, sheet) : model.book.sheets.length === 1 ? model.book.sheets[0] : null, fill = target && isEmpty(target.id);
      // an agent names a tab with a list of these columns: its new rows go in there
      const into = sheet && !fill && !text && author.kind === "agent" ? addToList(id, target, parseDelimited(words, format === "tsv" ? "\t" : undefined), { author, client }) : null;
      if (into) return into;
      const near = author.kind === "agent" && !fill && !sheet && !text && namesRow(rows[0], true) ? listFor(model, live(id).engine, rows[0]) : null;
      const sid = fill ? target.id : rid("s"), cols = widthOf(rows);
      // read by column: a decimal comma, the day first and the like only where a cell proves it (viewer/sheet-read.js)
      const read = text ? { rows, said: [] } : readColumns(rows, model.book.locale, { order, places: true });
      if (ask && !order && read.unsure?.length) return { ask: { dates: read.unsure } };
      // a new, empty workbook takes the language the file writes numbers in: € 1.234,50 stays € 1.234,50
      const lang = read.lang && read.lang !== model.book.locale && model.book.sheets.every((s) => isEmpty(s.id)) ? read.lang : null;
      if (lang) read.said.unshift(`The sheet now writes numbers the way the file does: ${formatValue(1234.5, "#,##0.00", lang).text}`);
      if (lettersLost(buf, words)) read.said.unshift(LOST);
      if (seen.open) read.said.unshift(`A cell in row ${seen.open.toLocaleString("en-US")} starts with a quote mark that is never closed: the file may be cut off there, so look at its last rows`);
      if (trimmed) read.said.unshift(`Spaces before or after the words in ${trimmed} cell${trimmed > 1 ? "s" : ""} were taken off`);
      // a tab nobody named takes the file's name, as in Google Sheets: a formula written over =expenses!E:E finds it
      const named = fill && !sheet && target.name === emptyBook().sheets[0].name && target.name !== base;
      const r = ops(id, [...(lang ? [{ op: "book.update", locale: lang }] : []), ...(fill ? (named ? [{ op: "sheet.rename", sheet: sid, name: base }] : []) : [{ op: "sheet.add", name: base, id: sid }]), ...inPieces(read.rows, cols).map(([at, values]) => ({ op: "cells.set", sheet: sid, at: `A${at + 1}`, values, file: true })), ...(text ? [] : topOf(read.rows, sid, cols, lang || model.book.locale)), { op: "cols.fit", sheet: sid, ranges: [rangeText({ r1: 0, c1: 0, r2: rows.length - 1, c2: cols - 1 })], edge: true }], { author, client });
      const made = fill ? (named ? base : target.name) : r.results[0].name;
      return { sheet: sid, rows: rows.length, cols, sheets: tabs([{ id: sid, name: made }]), ...(near ? { near: { sheet: near.sid, tab: near.tab, range: rangeText(near.g) } } : {}), ...(text ? {} : stayedText(live(id).model.sheets[sid], rows.length, cols)), ...(read.said.length ? { note: saidOf(read.said) } : {}), ...(!fill && made !== base ? { renamed: [{ tab: base, now: made }] } : {}), ...(sheet && !fill ? { notEmpty: target.name } : {}), version: r.version, seq: r.seq, run: r.run };
    }
    if (format === "xlsx" || format === "excel") {
      let wb;
      try { wb = readXlsx(buf, limits); } catch (e) { throw new StoreError(400, e.message); }
      const replacing = model.book.sheets.length === 1 && isEmpty(model.book.sheets[0].id) && !Object.keys(model.book.names).length, renamed = [], { left } = wb;
      // an agent's: into the list of the tab it names, or the list there is with a tab's columns named to it
      // (a person's page asks them itself, sheet-add-box.js)
      const own = author.kind === "agent" && !replacing, looked = own ? lookIn(buf, "xlsx", Infinity).tabs : [], target = own && sheet ? sheetIdOf(model, sheet) : null, next = looked.length ? listIn(id, looked, target?.id) : null;
      if (target) {
        const into = next && addToList(id, target, next.rows, { author, client });
        if (!into) throw new StoreError(400, `no tab of the file has the columns of a list on “${target.name}”. Leave sheet out, and its tabs come in as new ones`);
        const others = looked.filter((t) => t.name !== next.tab).map((t) => t.name);
        return { ...into, into: { ...into.into, from: next.tab, ...(others.length ? { others } : {}) } };
      }
      const near = next && { near: { sheet: next.list.sid, tab: next.list.tab, range: rangeText(next.list.g), from: next.tab } };
      // A tab or a name the book has already: the file's own takes another, and what uses it in the file follows.
      for (const s of wb.book.sheets) {
        const used = (n) => [...(replacing ? [] : model.book.sheets), ...wb.book.sheets.filter((x) => x !== s)].some((x) => x.name.toLowerCase() === n.toLowerCase());
        if (!used(s.name)) continue;
        let n = 2;
        while (used(`${s.name} ${n}`)) n++;
        renamed.push({ tab: s.name, now: `${s.name} ${n}` });
        applySheetOps(wb, [{ op: "sheet.rename", sheet: s.id, name: `${s.name} ${n}` }], { undo: false });
      }
      for (const name of Object.keys(wb.book.names)) {
        const used = (n) => [...Object.keys(model.book.names), ...Object.keys(wb.book.names)].some((x) => x.toLowerCase() === n.toLowerCase());
        if (!Object.keys(model.book.names).some((x) => x.toLowerCase() === name.toLowerCase())) continue;
        let n = 2;
        while (used(`${name}_${n}`)) n++;
        renamed.push({ name, now: `${name}_${n}` });
        renameName(wb, name, `${name}_${n}`);
      }
      const list = [];
      const tmp = `old-${Date.now().toString(36)}`;
      if (replacing) list.push({ op: "sheet.rename", sheet: model.book.sheets[0].id, name: tmp });
      for (const s of wb.book.sheets) list.push({ op: "sheet.add", name: s.name, data: wb.sheets[s.id], ...(s.print ? { print: s.print } : {}), ...(s.color ? { color: s.color } : {}), ...(s.bare ? { bare: true } : {}) });
      if (replacing) list.push({ op: "sheet.delete", sheet: tmp });
      for (const s of wb.book.sheets) if (s.hidden) list.push({ op: "sheet.hide", sheet: s.name, hidden: true });
      // a name that can't be one here stays out, by itself
      // (tried on a book without names: with all of them there, each try copied every one, and 5,000 names held everybody 23 s)
      for (const [n, ref] of Object.entries(wb.book.names)) { const op = { op: "name.set", name: n, ref }; try { applySheetOps({ book: { ...wb.book, names: {} }, sheets: wb.sheets }, [op], { undo: false }); list.push(op); } catch (e) { if (!(e instanceof SheetOpError)) throw e; left.push({ what: `The name “${n}”`, why: `a sheet here can't have it: ${e.message}` }); } }
      const r = ops(id, list, { author, client });
      const added = list.map((o, i) => (o.op === "sheet.add" ? r.results[i] : null)).filter(Boolean).map((x) => ({ id: x.id, name: x.name }));
      return { sheets: tabs(added), ...near, ...(renamed.length ? { renamed } : {}), left, version: r.version, seq: r.seq, run: r.run };
    }
    throw new StoreError(400, "format is csv or xlsx");
  }

  // ---------- an Excel file sent out and come back (lib/xlsx-back.mjs)

  // What went out: the sheet as it was, by the time it was sent (the newest few, and those a file that waits here went
  // out as), so a file that comes back is compared with what was sent, and what changed here since stays apart from what
  // was changed in the file. {book, sheets, out}: out is what is written otherwise in the file ({names, cells}, for
  // writtenIn in viewer/sheet-back.js): a formula Excel hasn't got goes out as its value, a long tab name is cut short.
  // The sheet sent again as it was: the same copy, nothing written (a sheet's words are in the end of its copy's name).
  const sentDir = (dir) => path.join(dir, ".sheet-sent"), backDir = (dir) => path.join(dir, ".sheet-back");
  const KEEP_SENT = 8, KEEP_BACK = 8, SENT = /^x[a-z0-9]{6,30}$/, BACK = /^b[a-z0-9]{6,30}$/;
  const shortCharts = (k, v) => (k === "charts" && Array.isArray(v) ? v.map(chartSaved) : v);
  const modelOf = (data) => { const book = normalizeBook(data.book), sheets = {}; for (const s of book.sheets) sheets[s.id] = normalizeSheet(data.sheets?.[s.id]); return { book, sheets }; };
  const filesIn = (d, name) => { try { return fs.readdirSync(d).filter((f) => f.endsWith(".json") && name.test(f.slice(0, -5))).sort(); } catch { return []; } };
  const newest = (d, name, keep, but = new Set()) => { const all = filesIn(d, name).filter((f) => !but.has(f.slice(0, -5))); for (const f of all.slice(0, Math.max(0, all.length - keep))) try { fs.unlinkSync(path.join(d, f)); } catch {} };
  const stamp = (k) => `${k}${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
  const sentOf = (dir, x) => (SENT.test(String(x)) ? readJson(path.join(sentDir(dir), `${x}.json`), null) : null);
  const backOf = (dir, bid) => (BACK.test(String(bid)) ? readJson(path.join(backDir(dir), `${bid}.json`), null) : null);
  // write(sent) makes the file with that mark. Where its copy can't be kept, the file comes back as a new sheet.
  function keepSent(dir, model, write) {
    // (cells by their address: a server that read the sheet again has them in another order)
    const inOrder = (S) => ({ ...S, cells: Object.fromEntries(Object.entries(S.cells).sort(([a], [b]) => (a < b ? -1 : 1))) });
    const text = JSON.stringify({ book: model.book, sheets: Object.fromEntries(model.book.sheets.map((s) => [s.id, inOrder(model.sheets[s.id])])) }, shortCharts), mark = crypto.createHash("sha256").update(text).digest("hex").slice(0, 12);
    const last = filesIn(sentDir(dir), SENT).at(-1)?.slice(0, -5);
    if (last?.endsWith(mark) && last.length > 20) return write(last);
    const x = `${stamp("x")}${mark}`, body = write(x);
    let out;
    try { out = wentOut(model, body); } catch {}      // (looked at again as it comes back)
    try {
      const waiting = new Set(filesIn(backDir(dir), BACK).map((f) => readJson(path.join(backDir(dir), f), null)?.sent).filter(Boolean));
      fs.mkdirSync(sentDir(dir), { recursive: true });
      writeAtomic(path.join(sentDir(dir), `${x}.json`), out === undefined ? text : `${text.slice(0, -1)},"out":${JSON.stringify(out)}}`);
      newest(sentDir(dir), SENT, KEEP_SENT, waiting);
    } catch {}
    return body;
  }
  // What the file holds otherwise than the sheet, by reading it: {names: {tab id: its name there}, cells: {tab id: {A1: cell
  // there, or null}}}; null when nothing is.
  function wentOut(model, body) {
    const wb = readXlsx(body, limits), names = {}, cells = {};
    if (wb.book.sheets.length !== model.book.sheets.length) return null;
    const says = (c) => (blank(c) ? "" : JSON.stringify([c.f ?? null, c.f != null ? null : c.v ?? null, c.note ?? null, c.link ?? null]));
    model.book.sheets.forEach((s, i) => {
      const w = wb.book.sheets[i], A = model.sheets[s.id].cells, B = wb.sheets[w.id].cells, other = {};
      if (w.name !== s.name) names[s.id] = w.name;
      for (const a of new Set([...Object.keys(A), ...Object.keys(B)])) if (says(A[a]) !== says(B[a])) other[a] = blank(B[a]) ? null : B[a];
      if (Object.keys(other).length) cells[s.id] = other;
    });
    return Object.keys(names).length || Object.keys(cells).length ? { names, cells } : null;
  }
  const finished = new Map();      // "<sheet>/<file come back>" -> {at: the sheet's state, done}: isDone
  // The Excel file of this sheet, come back (sent out, changed in Excel): kept beside the sheet as someone's changes, which
  // the person takes or leaves (the page shows them as a version with its changes marked). Nothing in the sheet changes.
  // Its tabs are matched by the name they have in the file; a change is a cell whose value or formula differs from what
  // was written there, rows and columns put in or taken out, and tabs put in.
  // -> {back, again?: it waited already, by, said, tabs: [{name, cells, rows, cols, only}], cells: [{tab, at, was, now}] (the
  //     first 40), more, clash, lines, plan, gone: [words] (rows and columns taken out), apart: [words] (not certain where they
  //     go: not in cells or plan), kept: [words] (not taken),
  //     comments: [{sheet, cell, author, text, at, replies}] (on the sheet's own cells)},
  //    {same: true, said?, there, kept, comments} when there is nothing in it to take, or
  //    {asNew: why} when it can't be told what they changed, so it comes in as any other file: the copy it went out as is
  //     gone, or the sheet has been emptied since.
  function cameBack(id, buf, { file = null } = {}) {
    writable(id);
    const { dir } = folder(id), title = folder(id).a.title;
    const came = readBack(buf);
    let wb;
    try { wb = readXlsx(buf, limits); } catch (e) { throw new StoreError(400, e.message); }
    const copy = sentOf(dir, came.sent);
    if (!copy) return { asNew: `It went out from “${title}”, but the copy of that sheet as it was then isn't kept any more, so what was changed in the file can't be told apart` };
    // (a copy kept before what went out otherwise was written down with it: worked out now)
    const base = modelOf(copy), went = "out" in copy ? copy.out : wentLater(base), written = writtenIn(base, went);
    const ids = new Map(written.book.sheets.map((s) => [s.name.toLowerCase(), s.id])), taken = new Set([...ids.values(), ...live(id).model.book.sheets.map((s) => s.id)]), sheets = {};
    let k = 1;
    for (const s of wb.book.sheets) {
      let nid = ids.get(s.name.toLowerCase());
      // a tab of their own: never under an id of one here (a file's tabs are numbered from the first)
      if (!nid || sheets[nid]) { while (taken.has(`new${k}`)) k++; nid = `new${k}`; taken.add(nid); }
      sheets[nid] = wb.sheets[s.id]; s.id = nid;
    }
    wb.sheets = sheets;
    // A note somebody put on a cell there comes as a comment by them, not also as a change of the cell. One without a name
    // is the cell's own note, as it went out or written over: not a comment.
    const theirs = came.comments.filter((x) => {
      const S = sheets[wb.book.sheets.find((t) => t.name.toLowerCase() === x.sheet.toLowerCase())?.id], cell = S?.cells[x.cell];
      if (!x.author && cell?.note) return false;
      if (cell?.note) { delete cell.note; if (!Object.keys(cell).length) delete S.cells[x.cell]; }
      return true;
    });
    const now = live(id).model, c = compareValues(written, wb), tabs = c.tabs.filter(tabChanged);
    const empty = (S) => !Object.values(S?.cells || {}).some((x) => !blank(x));
    if (!tabs.length && now.book.sheets.every((s) => empty(now.sheets[s.id])) && !base.book.sheets.every((s) => empty(base.sheets[s.id]))) return { asNew: `Nothing was changed in it since it went out from “${title}”, which has been emptied since` };
    // all of it taken into the sheet as it is now (viewer/sheet-back.js): where each cell goes, and the edit for an agent
    const take = takeOps(c, wb, now, undefined, base), locale = now.book.locale;
    const cells = take.placed.map((x) => ({ tab: x.tab, at: x.at, was: cellSays(x.was, locale), now: cellSays(x.cell, locale) }));
    // its comments on the sheet's own cells: where the file's cell is here now
    const comments = theirs.map((x) => {
      const s = wb.book.sheets.find((t) => t.name.toLowerCase() === x.sheet.toLowerCase()), p = parseAddr(x.cell);
      if (!s || !p || !now.book.sheets.some((b) => b.id === s.id)) return null;
      return { sheet: s.id, cell: take.where(s.id, p.r, p.c) || x.cell, author: x.author, text: x.text, at: x.at, replies: x.replies };
    }).filter(Boolean);
    const apart = take.apart.map(apartLine);
    if (!take.ops.length && !apart.length) return { same: true, by: came.by, ...(tabs.length ? { said: c.said } : {}), there: take.there, kept: take.kept, comments };
    const plan = agentPlan(take.ops, now);
    // the same file brought back again while its changes still wait: the one waiting, not a second of the same
    const holds = crypto.createHash("sha256").update(JSON.stringify([wb.book.sheets.map((s) => s.name), Object.values(wb.sheets).map((S) => S.cells)])).digest("hex").slice(0, 24);
    const had = filesIn(backDir(dir), BACK).map((f) => readJson(path.join(backDir(dir), f), null)).find((b) => b && b.by === came.by && b.file === file && b.sent === came.sent && (b.holds ? b.holds === holds : b.said === c.said && JSON.stringify(b.plan) === JSON.stringify(plan)));
    const bid = had?.id || stamp("b");
    fs.mkdirSync(backDir(dir), { recursive: true });
    if (!had) writeAtomic(path.join(backDir(dir), `${bid}.json`), JSON.stringify({ id: bid, at: new Date().toISOString(), by: came.by, file, sent: came.sent, said: c.said, holds, out: went, plan, book: wb.book, sheets: wb.sheets }, shortCharts));
    newest(backDir(dir), BACK, KEEP_BACK);
    finished.set(`${id}/${bid}`, { at: live(id).key, done: false });
    return { back: bid, ...(had ? { again: true } : {}), by: came.by, said: c.said, clash: take.clash, lines: take.lines, plan, apart, kept: take.kept, gone: take.gone, there: take.there, tabs: tabs.map((t) => ({ name: t.name, only: t.only, cells: t.cells.length, rows: t.rows ? t.rows.onlyN.length : 0, cols: t.cols ? t.cols.onlyN.length : 0, colNames: t.cols ? t.cols.onlyN.map((x) => colName(x)) : [] })), cells: cells.slice(0, 40), more: Math.max(0, cells.length - 40), comments };
  }
  const wentLater = (model) => { try { const engine = createEngine(model, { budget: workMs() }); return wentOut(model, xlsx(model, { value: engine.value, engine, left: [] })); } catch { return null; } };
  // Whether the sheet holds all of a waiting file's changes already (taken by hand, by an agent, in parts), with nothing
  // left to ask: compared again as the sheet is now, and remembered until it changes.
  function isDone(id, dir, b) {
    const L = live(id), key = `${id}/${b.id}`, hit = finished.get(key);
    if (hit?.at === L.key) return hit.done;
    const copy = sentOf(dir, b.sent);
    let done = false;
    if (copy) { const base = modelOf(copy), file = modelOf(b), t = takeOps(compareValues(writtenIn(base, b.out), file), file, L.model, undefined, base); done = !t.ops.length && !t.apart.length; }
    if (finished.size > 200) finished.clear();
    finished.set(key, { at: L.key, done });
    return done;
  }
  // The files come back and not yet taken or left: [{id, at, by, file, said}], newest first. One whose changes are all in
  // the sheet now is done with.
  function backs(id) {
    const { dir } = folder(id), out = [];
    for (const f of filesIn(backDir(dir), BACK).reverse()) {
      const b = readJson(path.join(backDir(dir), f), null);
      if (!b) continue;
      if (isDone(id, dir, b)) { try { fs.unlinkSync(path.join(backDir(dir), f)); } catch {} continue; }
      out.push({ id: b.id, at: b.at, by: b.by, file: b.file, said: b.said });
    }
    return out;
  }
  // One, for the page: the file's tabs, the sheet as it was sent (base) and what of it was written otherwise in the file
  // (out). base is null when that copy isn't kept any more: then the page can't tell theirs from his.
  function backFile(id, bid) {
    const { dir } = folder(id), b = backOf(dir, bid);
    if (!b) throw new StoreError(404, "That file's changes aren't here any more: they were taken or left");
    const sent = sentOf(dir, b.sent);
    return { ...b, ...modelOf(b), base: sent ? modelOf(sent) : null };
  }
  function leaveBack(id, bid) {
    writable(id);
    const { dir } = folder(id);
    if (!backOf(dir, bid)) throw new StoreError(404, "That file's changes aren't here any more");
    fs.unlinkSync(path.join(backDir(dir), `${bid}.json`));
    return { left: bid };
  }

  function info(id) {
    const { model, engine } = live(id);
    return {
      sheets: model.book.sheets.map((s) => {
        const b = engine.bounds(s.id);
        const S = model.sheets[s.id];
        return { id: s.id, name: s.name, ...(s.hidden ? { hidden: true } : {}), used: b.rows ? `A1:${colName(Math.max(0, b.cols - 1))}${b.rows}` : null, tables: S.tables.length, charts: S.charts.length };
      }),
      names: model.book.names, locale: model.book.locale, timeZone: model.book.timeZone,
    };
  }

  return { person, authorOf, readAhead, heldReading, letGo, inReadTurn, read, fileWritten, log: (id) => logOf(id, folder(id).dir), movedSince, ops, versions, version, nameVersion, versionText, restore, cellHistory, values, rows, describeCell, tour: (id, steps) => readTour(steps, { ...live(id), placeOf }), exportFile, importFile, lookIn, cameBack, backs, backFile, leaveBack, pull, reading, readLately, noteReading, forgetReadings: () => readings.clear(), fillPlan: (id, sheet, source, values, o) => fillPlan(live(id).model, sheet, source, values, o), fillOp, sourceOf, info, live, forget: (id) => cache.delete(id), held: () => [...cache.keys()] };
}
