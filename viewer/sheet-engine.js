// OpenRender sheets: the calculation engine, shared by the page and the server, so the numbers an agent reads are
// the numbers the person sees.
//
//   const e = createEngine(model)       model = {book: {sheets: [{id, name}], names, locale, timeZone},
//                                                sheets: {id: {cells: {A1: {v} | {f: "=..."}, ...}}}}
//   e.value(sid, r, c)                  the value shown in a cell (0-based r, c): computed, typed or spilled
//   e.show(sid, r, c) -> {text, color?, error?, fmt}   the value in its number format
//   e.touch(sid, ["A1", ...])           after those cells changed in the model: recalculates only what depends on them
//   e.rebuild()                         after rows, columns, sheets or names changed
//   e.spillAt(sid, r, c) -> {r, c, f, area: {r2, c2}} | null   the formula a spilled value comes from, and how far it fills
//   e.apart(of) -> [{sid, r, c, v, on}]   the totals that count other rows than someone sees
//   e.together(fn)                      many e.evalText in a row, as for a colour rule: what they all read, once
//   e.errors() -> [{sid, r, c, error, f, from?}]   the cells that show an error
//   e.readers(sid, r, c) -> [{sid, r, c, f}]       the formulas that read a cell, down the sheet
//   e.bounds(sid) -> {rows, cols}       the used part, spills included
//   e.showsIn(sid, {r1, c1, r2, c2}, left?) whether anything shows there, by the cells there are
//
// Every formula cell keeps the cells and ranges it reads. A change finds what reads it (single cells through a map,
// ranges through buckets of 256 rows per column, tall and wide ranges in their own lists), orders those formulas so
// each comes after what it reads (an explicit stack, no recursion), marks loops #CYCLE! and evaluates each once.
// A formula that gives an array spills it into the cells right and below, unless one of them holds something: then
// it shows #SPILL!. Cells that read spilled values are worked out again in a second pass, and so are formulas whose
// cells are only known once they run (INDIRECT, OFFSET, A1:INDEX(...)): what they read is written down as they read it.
//
// Nothing a formula says can hang the page or the server. A formula has so many STEPS to take and all of them together
// ALL_STEPS; past that it shows #ERROR!. The room is for big honest sheets: a step is some 30 ns, and 50,000 lookups in
// 100,000 rows fit, as what a formula does with the cells it names ends by itself. What can go on for ever counts LOOP times: a step inside a
// LAMBDA or deep in names that name each other, and a cell made out of nothing that has to be kept. Calls of a LAMBDA
// go DEPTH deep, then #NUM!. Counting steps, not time, the page and the server give up at the same formula.

import { parse, parseAddr, parseRange, parseOpen, addr, inBook, shortNames, readKey, sameNumber, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { FUNCS, PIVOT_VALUE_KINDS, Ref, isRef, isErr, E, err, toNum, toStr, scalar, compareValues, pick, longest, argRange, Lambda, OMITTED, resized, power } from "./sheet-funcs.js";
import { criterion } from "./sheet-values.js";
import { forget, productOf, whereOf, ifOf, joined } from "./sheet-kept.js";
import { filteredRows, foldedLines, totalsRow } from "./sheet-ops.js";
import { blockLeft } from "./sheet-totals.js";
import { formatValue, nowIn, toSerial, dateKind, elapsedFormat, finer, readAs, isPercentFormat, loc } from "./sheet-format.js";

const KEY = (r, c) => r * MAX_COLS + c;
const BLOCK = 256;
const LOOP = 100, MOST = 1e8, FEW_STEPS = 2e5, DEPTH = 200, KEEP_CELLS = 1e7;
// A formula out of steps, or a server out of time: no function may take it for an error of its own.
class Stop extends Error {}
// Functions that ask where a reference is, not what is in it: =ROW(A5) in A5 is no loop.
const ASKS_ERR = /^(IS[A-Z]+|ERROR\.TYPE|TYPE)$/;      // what is asked about an error
const PLACE_FNS = new Set(["OFFSET", "ROW", "COLUMN", "ROWS", "COLUMNS", "AREAS", "ISREF", "SHEET", "FORMULATEXT", "ISFORMULA"]);
// Functions that take an array without going through it.
const PEEK_FNS = new Set(["INDEX", "ROWS", "COLUMNS", "TYPE", "TAKE", "DROP", "CHOOSEROWS", "CHOOSECOLS"]);
const DATE_FNS = new Set(["TODAY", "DATE", "EDATE", "EOMONTH"]);      // a date they start from lends its format
const ASKS_OPS = new Set(["=", "<>", "<", ">", "<=", ">="]);
const TIMES_FNS = new Set(["SUMPRODUCT", "PRODUCT"]);
const WHERE_FNS = new Set(["MATCH", "XLOOKUP", "FILTER", "LOOKUP"]), IF_FNS = new Set(["SUM", "MAX", "MIN", "AVERAGE", "COUNT", "MEDIAN"]);      // by conditions: sheet-kept.js whereOf, ifOf
const ROWS_OF_FNS = new Set(["SORT", "FILTER", "UNIQUE", "INT"]);
const KEEP_FMT_FNS = new Set(["SUM", "AVERAGE", "MIN", "MAX", "ROUND", "ROUNDUP", "ROUNDDOWN", "ABS", "MEDIAN", "LARGE", "SMALL", "SUMIF", "SUMIFS", "AVERAGEIF", "AVERAGEIFS", "MAXIFS", "MINIFS", "MODE", "MODE.SNGL", "MODE.MULT", "PERCENTILE", "PERCENTILE.INC", "PERCENTILE.EXC", "QUARTILE", "QUARTILE.INC", "QUARTILE.EXC", "STDEV", "STDEV.S", "STDEV.P", "STDEVP", "TRIMMEAN", "INDEX", "VLOOKUP", "HLOOKUP", "XLOOKUP", "IF", "IFERROR", "IFS", "IFNA", "CHOOSE", "SWITCH", "LOOKUP", "SUBTOTAL", "AGGREGATE"]);
const WHOLE_MONEY = /^([$€£¥] ?#,##0|#,##0 [€£])$/;      // an amount without cents
// the arguments a result's format comes from, where not all count
const pickArgs = (...at) => (a) => at.map((i) => a[i]);
// What a result's format is made of: a format; null for a plain number; undefined for what says nothing (a number typed
// in the formula, an empty cell, words). Money wins over the rest, a percent only when all of them are: money + percent of
// money is money, and a percent plus a plain number is a plain number, as in other spreadsheets.
const isMoney = (f) => !!f && !dateKind(f) && (/\p{Sc}|\[\$/u.test(f) || /"[^"]*\b(USD|EUR|GBP|CHF|SEK|NOK|DKK|PLN|CZK|JPY|INR|CAD|AUD|kr|zł)\b[^"]*"/i.test(f));
// The currency a format writes, € and EUR as one; "" for none.
const signs = new Map(), CODE = { "€": "EUR", $: "USD", US$: "USD", "£": "GBP", "¥": "JPY" };
function signOf(f) {
  let s = signs.get(f);
  if (s === undefined) {
    const t = isMoney(f) ? f.replace(/\[\$-[^\]]*\]/g, "") : "";      // [$-409] is a language, no dollar
    const m = /\[\$([^\]-]+)/.exec(t)?.[1] || /\b(USD|EUR|GBP|CHF|SEK|NOK|DKK|PLN|CZK|JPY|INR|CAD|AUD)\b|kr|zł/i.exec(t)?.[0] || /[A-Z]{0,3}\p{Sc}/u.exec(t)?.[0] || "";
    signs.set(f, (s = CODE[m.trim()] || m.trim().toUpperCase()));
  }
  return s;
}
// What amounts in two currencies together show: no sign, as € 12 and $ 15 are not € 27. It stays so in what reads it.
const MIXED = "#,##0.00;-#,##0.00";
const mixed = (said) => { let one = ""; for (const f of said) { if (f === MIXED) return true; const s = signOf(f); if (s && one && s !== one) return true; one ||= s; } return false; };
// Of two that differ only in decimals, the one that has them: $9,200 + $350.75 shows its cents.
const withDecimals = (list, f) => list.find((x) => finer(f, x)) || f;
function blend(list) {
  const said = list.filter((f) => f !== undefined), plain = said.find((f) => f && !isPercentFormat(f));
  if (!said.length) return undefined;
  if (mixed(said)) return MIXED;
  if (plain) return dateKind(plain) ? plain : withDecimals(said, said.find(isMoney) || plain);
  return said.every(Boolean) ? withDecimals(said, said[0]) : null;
}
// Times: money times anything is money; what else has a format (1,200 · 3) goes without, as it may hide decimals.
function times(list) {
  const said = list.filter((f) => f !== undefined);
  if (!said.length) return undefined;
  const money = said.find((f) => f === MIXED || isMoney(f));
  return money ? withDecimals(said, money) : said.every((f) => f && isPercentFormat(f)) ? withDecimals(said, said[0]) : null;
}
// Divided: money by money (or a percent by a percent) is a plain number, money by a number is money.
const divided = (a, b) => (b && (isMoney(b) || isPercentFormat(b)) && !(isMoney(a) && isPercentFormat(b)) ? null : times([a, b]));
const summed = (a) => [a[2] && a[2].t !== "blank" ? a[2] : a[0]];
// SUBTOTAL and AGGREGATE say by a number what they do: 2 and 3 count
const byNumber = (from) => (a) => (a[0]?.t === "num" && [2, 3].includes(a[0].v % 100) ? [] : a.slice(from));
const FMT_ARGS = { SWITCH: (a) => a.filter((_, i) => i > 1 && (i % 2 === 0 || i === a.length - 1)), LOOKUP: pickArgs(2), SUBTOTAL: byNumber(1), AGGREGATE: byNumber(2), SUMIF: summed, AVERAGEIF: summed, SUMIFS: pickArgs(0), AVERAGEIFS: pickArgs(0), MAXIFS: pickArgs(0), MINIFS: pickArgs(0), PERCENTILE: pickArgs(0), "PERCENTILE.INC": pickArgs(0), "PERCENTILE.EXC": pickArgs(0), QUARTILE: pickArgs(0), "QUARTILE.INC": pickArgs(0), "QUARTILE.EXC": pickArgs(0), TRIMMEAN: pickArgs(0), IF: pickArgs(1, 2), IFERROR: pickArgs(0, 1), IFNA: pickArgs(0, 1), IFS: (a) => a.filter((_, i) => i % 2), CHOOSE: (a) => a.slice(1),
  XLOOKUP: pickArgs(2, 3), INDEX: pickArgs(0), VLOOKUP: () => [], HLOOKUP: () => [], LARGE: pickArgs(0), SMALL: pickArgs(0), ROUND: pickArgs(0), ROUNDUP: pickArgs(0), ROUNDDOWN: pickArgs(0),
  PMT: pickArgs(2, 3), IPMT: pickArgs(3, 4), PPMT: pickArgs(3, 4), PV: pickArgs(2, 3), FV: pickArgs(2, 3), NPV: (a) => a.slice(1) };

// opts.steps: how many steps inside LAMBDAs all formulas together may take (LOOP times as many outside them). opts.until: a time (ms) past which it gives up working out and throws, for a server that has others waiting.
// A formula's text read once for every engine on the page (the copy a sort is tried on reads the same 1,000 formulas
// again: 6 ms). A tree is never changed after it is read, so one serves them all; null for text that isn't a formula.
const PARSED = new Map();
function parsed(f) {
  const key = readKey(f);
  let ast = PARSED.get(key);
  if (ast !== undefined) return ast;
  try { ast = parse(f); } catch { ast = null; }
  if (PARSED.size > 50000) PARSED.clear();
  PARSED.set(key, ast);
  return ast;
}

// letters up to this size (in points) fit a row as it comes (sheet-ops.js DEFAULT_H)
const BIG = 13, NO_BIG = new Map();
export function createEngine(model, opts = {}) {
  // opts.budget: the ms one recalculation may take; the formulas not worked out by then show #ERROR! (late()), for a server
  // that has others waiting. Finding which formulas a change reaches goes on past it: that is quick, and without it a
  // formula could go on showing what it gave before.
  let until = opts.until || 0, gathering = false;
  const inTime = () => { if (until && !(gathering && opts.budget) && Date.now() > until) throw new Stop("the sheet takes too long to work out"); };
  const ALL_STEPS = (opts.steps || MOST) * LOOP, STEPS = ALL_STEPS / 5;
  let left = STEPS, all = ALL_STEPS, since = 0, depth = 0, calls = 0;      // calls: the LAMBDAs at work, one inside another
  function step(n = 1) {
    if (until && (since += n) > 1e5) { since = 0; inTime(); }
    if (n > 1e7) n *= 20;             // an array this large has to fit in memory too
    left -= calls || depth > 10 ? n * LOOP : n;
    if (left < 0) throw new Stop();
  }
  // The steps of one formula: fewer once the sheet as a whole has had its share.
  function begin() { left = all > 0 ? STEPS : FEW_STEPS; depth = 0; calls = 0; return left; }
  const sheets = new Map();          // sid -> S
  let byName = new Map();            // lower name -> sid
  let names = new Map();             // lower name -> {sid, r1, c1, r2, c2} | null
  let short = null;                  // those a range may end in (A1:End), for what reads a formula
  const ofBook = (fn, text) => inBook(short, () => fn(text));
  let clock = opts.now || (() => Date.now());

  // ---------- reading the model

  function newSheet(id, name) {
    return { id, name, cells: new Map(), maxR: -1, maxC: -1, ownR: -1, ownC: -1, slack: false, end: "", spills: new Map(), tails: new Map(), cut: false, money: new Map(), anchors: new Map(), news: new Map(), single: new Map(), blocks: new Map(), tall: new Map(), wide: new Set(), big: new Map() };
  }
  let vols = new Set();              // the formulas worked out on every change
  let blanks = new Set();            // what counted the empty cells of a whole column, or filled cells from one: it ends with the tab's last row
  let totals = new Set();            // SUBTOTAL and AGGREGATE, which go by what is hidden
  let mix = null;                    // what RAND goes by: the content of the book, as a number
  let folds = new Map();             // sid -> the rows in closed groups, the same while
  let hides = new Map();             // sid -> the rows its filters hide, while SUBTOTAL asks
  const wentBy = new Map();          // and those it went by when it was last worked out
  let lens = null;                   // sid -> what someone sees of it ({tables, folds}), while apart() asks; else what everyone sees

  function loadNames() {
    byName = new Map();
    for (const s of model.book?.sheets || []) byName.set(String(s.name).toLowerCase(), s.id);
    names = new Map();
    short = shortNames(model.book);
    for (const [n, ref] of Object.entries(model.book?.names || {})) names.set(n.toLowerCase(), String(ref).startsWith("=") ? namedFormula(String(ref)) : resolveRangeText(String(ref)));
  }
  // A name that stands for a formula: {ast}
  function namedFormula(text) { try { return { ast: ofBook(parse, text) }; } catch { return null; } }
  function resolveRangeText(t) {
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(t.trim());
    const sheetName = m ? (m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : null;
    const g = parseRange(m ? m[3] : t);
    if (!g) return null;
    const sid = sheetName ? byName.get(sheetName.toLowerCase()) : model.book?.sheets?.[0]?.id;
    return sid ? { sid, ...g } : null;
  }

  let standing = { sheet: null, r: 0, c: 0 };

  let bookSeen = null;               // the book as the engine read it, all but its tabs: a change to it is read in full
  const bookNow = () => JSON.stringify({ ...(model.book || {}), sheets: null });
  function rebuild() {
    sheets.clear();
    vols = new Set(); totals = new Set(); blanks = new Set(); mix = null;
    bookSeen = bookNow();
    loadNames();
    for (const s of model.book?.sheets || []) sheets.set(s.id, newSheet(s.id, s.name));
    const all = [];
    for (const S of sheets.values()) {
      const cells = model.sheets?.[S.id]?.cells || {};
      for (const [a, raw] of Object.entries(cells)) {
        const p = parseAddr(a);
        if (!p || !raw) continue;
        inTime();
        const rec = makeRec(S, p.r, p.c, raw);
        S.cells.set(rec.key, rec);
        growOwn(S, p.r, p.c);
        if (rec.f) all.push(rec);
      }
    }
    for (const rec of all) { inTime(); register(rec); }
    recalc(new Set(all), []);
  }

  // Rows put in, taken out, moved or sorted on some tabs (no tab or name of the book changed): those tabs are read again
  // and worked out, with what reads them and the formulas elsewhere whose text the move rewrote; the rest stands. A full
  // rebuild worked out every formula of the book again (200 ms on a year of 12 tabs of 400 rows, for a row put in).
  function rebuildSheets(list) {
    const ids = new Set(list);
    for (const sid of ids) if (!sheets.has(sid) || !model.sheets?.[sid]) return rebuild();
    mix = null;
    const dirty = new Set(), positions = [];
    for (const sid of ids) {
      const S = sheets.get(sid);
      for (const rec of S.cells.values()) { if (rec.f) unregister(rec); unanchor(S, rec); }
      for (const k of S.spills.keys()) positions.push([sid, Math.floor(k / MAX_COLS), k % MAX_COLS]);
      S.cells.clear(); S.spills.clear(); S.anchors.clear(); S.tails.clear(); S.cut = false; S.money.clear();
      S.big = null;
      const was = { r: S.maxR, c: S.maxC };
      S.maxR = S.maxC = S.ownR = S.ownC = -1;
      for (const [a, raw] of Object.entries(model.sheets[sid].cells || {})) {
        const p = parseAddr(a);
        if (!p || !raw) continue;
        const rec = makeRec(S, p.r, p.c, raw);
        S.cells.set(rec.key, rec);
        growOwn(S, p.r, p.c);
        if (rec.f) { register(rec); dirty.add(rec); }
      }
      // every cell of it may have moved: what reads any of it is worked out again
      turned(S, 0, 0, Math.max(0, was.c, S.maxC));
      for (const other of sheets.values()) if (!ids.has(other.id)) for (const rec of other.cells.values()) if (rec.f && [...rec.deps, ...(rec.dyn || [])].some((d) => d.sid === sid)) dirty.add(rec);
    }
    // formulas elsewhere whose text the move rewrote (=Mar!C7 is =Mar!C8 now)
    for (const S of sheets.values()) {
      if (ids.has(S.id)) continue;
      const cells = model.sheets?.[S.id]?.cells || {}, again = [];
      for (const rec of S.cells.values()) { const raw = cells[addr(rec.r, rec.c)]; if (raw !== rec.raw && (raw?.f ?? null) !== (rec.raw?.f ?? null)) again.push(rec); }
      for (const old of again) remake(S, old, cells[addr(old.r, old.c)], dirty, positions);
    }
    recalc(dirty, positions);
  }
  // A cell's formula read again from what the model holds now (its text, or the tabs it names, may be another now).
  function remake(S, old, raw, dirty, positions) {
    unregister(old); unanchor(S, old); S.cells.delete(old.key); priced(S, old, -1); dirty.delete(old);
    if (old.big) S.big = null;
    if (old.area) S.cut = true;
    if (old.area) for (let r = old.r; r <= old.area.r2; r++) for (let c = old.c; c <= old.area.c2; c++) if (S.spills.get(KEY(r, c)) === old) { S.spills.delete(KEY(r, c)); positions.push([S.id, r, c]); }
    if (!raw) return;
    const rec = makeRec(S, old.r, old.c, raw);
    S.cells.set(rec.key, rec);
    if (rec.f) { register(rec); dirty.add(rec); }
    positions.push([S.id, old.r, old.c]);
  }

  // A change of the book that only puts in new tabs (the next month imported): those are read, and every formula that
  // may reach one is read again (it names it, finds a tab by text as =SUMIF(INDIRECT(G$1&"!D:D"),…), counts the tabs or
  // runs across them); the rest stands. The new tabs' ids, or null when the book changed in another way (a tab renamed, moved or gone, a name,
  // the locale): then it is read in full. A full read took 190 ms on a year of 12 tabs of 400 rows.
  function newSheets() {
    const list = model.book?.sheets || [];
    if (bookNow() !== bookSeen || Object.keys(model.book?.names || {}).length) return null;
    const had = list.filter((s) => sheets.has(s.id));
    if (had.length !== sheets.size) return null;
    let i = 0;
    for (const S of sheets.values()) { const s = had[i++]; if (s.id !== S.id || s.name !== S.name) return null; }
    const added = list.filter((s) => !sheets.has(s.id));
    if (!added.length) return [];
    const kept = new Map(sheets); sheets.clear();
    for (const s of list) sheets.set(s.id, kept.get(s.id) || newSheet(s.id, s.name));      // in the book's order
    loadNames(); mix = null;
    const dirty = new Set(), positions = [];
    for (const s of added) {
      const S = sheets.get(s.id);
      for (const [a, raw] of Object.entries(model.sheets?.[s.id]?.cells || {})) {
        const p = parseAddr(a);
        if (!p || !raw) continue;
        const rec = makeRec(S, p.r, p.c, raw);
        S.cells.set(rec.key, rec);
        growOwn(S, p.r, p.c);
        if (rec.f) { register(rec); dirty.add(rec); }
      }
    }
    const ids = new Set(added.map((s) => s.id)), named = added.map((s) => String(s.name).toLowerCase());
    // what may reach a new tab: its name in the text, a tab found by text, the count of tabs, a run across tabs (Jan:Dec!C2)
    const reaches = (rec) => rec.dyn || rec.vol || !rec.ast || /\b(INDIRECT|SHEETS?)\s*\(|:[^!(),]*!/i.test(rec.f) || named.some((n) => rec.f.toLowerCase().includes(n));
    for (const S of sheets.values()) {
      if (ids.has(S.id)) continue;
      const again = [...S.cells.values()].filter((rec) => rec.f && reaches(rec));
      for (const old of again) remake(S, old, old.raw, dirty, positions);
    }
    recalc(dirty, positions);
    return [...ids];
  }
  // What a batch of ops changed (applySheetOps' changed), worked out: only what it reaches.
  function follow(changed) {
    const added = changed.book ? newSheets() : [];
    if (!added) return rebuild();
    const skip = new Set(added);
    const moved = [...changed.structure].filter((sid) => !skip.has(sid));
    if (moved.length) rebuildSheets(moved);
    for (const [sid, set] of changed.cells) if (set.size && !skip.has(sid) && !changed.structure.has(sid)) touch(sid, [...set]);
    if (changed.layout?.size) { const d = new Set(totals); if (d.size) recalc(d, []); }
  }

  // The formulas that spill, or would: anchors is block of 256 rows -> those over it. g: what is spilled or wanted.
  function anchor(S, rec, g) { rec.spans = [rec.r >> 8, g.r2 >> 8]; for (let b = rec.r >> 8; b <= g.r2 >> 8; b++) { const set = S.anchors.get(b); if (set) set.add(rec); else S.anchors.set(b, new Set([rec])); } }
  function unanchor(S, rec) { if (!rec.spans) return; for (let b = rec.spans[0]; b <= rec.spans[1]; b++) { const set = S.anchors.get(b); if (set?.delete(rec) && !set.size) S.anchors.delete(b); } rec.spans = null; }
  const over = (a, r1, c1, r2, c2) => { const g = a.area || a.want; return !!g && a.r <= r2 && g.r2 >= r1 && a.c <= c2 && g.c2 >= c1; };
  // Once cells at the end of a tab went, or came, it ends at another row or column: -> the formulas that count its empty
  // cells down to there. (They went on counting rows filled once and undone, until the sheet was opened again.)
  function ended() {
    const out = new Set();
    for (const S of sheets.values()) {
      if (S.slack) {
        S.slack = false; S.maxR = S.maxC = S.ownR = S.ownC = -1;
        for (const rec of S.cells.values()) growOwn(S, rec.r, rec.c);
        for (const k of S.spills.keys()) grow(S, Math.floor(k / MAX_COLS), k % MAX_COLS);
      }
      const end = `${S.ownR} ${S.ownC}`;
      if (S.end === end) continue;
      S.end = end;
      for (const rec of blanks) if ((rec.dyn ? [...rec.deps, ...rec.dyn] : rec.deps).some((d) => d.sid === S.id && (tall(d) || broad(d)))) out.add(rec);
    }
    return out;
  }
  function grow(S, r, c) { if (r > S.maxR) S.maxR = r; if (c > S.maxC) S.maxC = c; }
  function growOwn(S, r, c) { grow(S, r, c); if (r > S.ownR) S.ownR = r; if (c > S.ownC) S.ownC = c; }

  function makeRec(S, r, c, raw) {
    const rec = { sid: S.id, r, c, key: KEY(r, c), raw, f: null, ast: null, deps: [], v: null, arr: null, area: null, want: null, cyc: false, vol: false, dyn: null, costs: 0, lit: null, spans: null };
    if (typeof raw.f === "string" && raw.f.startsWith("=") && raw.f.length > 1) {
      rec.f = raw.f;
      rec.ast = ofBook(parsed, raw.f);
    } else rec.lit = raw.v === undefined ? null : raw.v;
    // letters that need a higher row, or words turned in their cell: which cells have them is looked up when it is asked for (bigIn)
    rec.big = Number(raw.s?.size) > BIG || raw.s?.ro ? Number(raw.s.size) || 10 : 0;
    if (rec.big) S.big = null;
    rec.sign = raw.fmt && (rec.f || typeof rec.lit === "number") ? signOf(raw.fmt) : "";
    priced(S, rec, 1);
    return rec;
  }
  // S.money: currency -> column -> how many amounts are in it. A tab with one currency is known as such at once.
  function priced(S, rec, by) {
    if (!rec.sign) return;
    let cols = S.money.get(rec.sign); if (!cols) S.money.set(rec.sign, (cols = new Map()));
    const n = (cols.get(rec.c) || 0) + by;
    if (n) cols.set(rec.c, n); else if (cols.delete(rec.c) && !cols.size) S.money.delete(rec.sign);
  }
  let cursSeen = -1, curs = 0;      // how many currencies the book has
  function currencies() {
    if (cursSeen !== settled) { cursSeen = settled; const all = new Set(); for (const S of sheets.values()) for (const k of S.money.keys()) all.add(k); curs = all.size; }
    return curs;
  }
  // A column's amounts by currency: where each run of one starts and ends, from the top.
  let runSeen = -1, runMemo = new Map();
  function runsOf(S, c) {
    if (runSeen !== settled) { runSeen = settled; runMemo = new Map(); }
    const key = `${S.id} ${c}`;
    let runs = runMemo.get(key);
    if (!runs) {
      runMemo.set(key, (runs = []));
      for (let r = 0, last = null; r <= S.maxR; r++) { const sign = S.cells.get(KEY(r, c))?.sign; if (!sign) continue; if (last?.sign === sign) last.to = r; else runs.push((last = { sign, from: r, to: r })); }
    }
    return runs;
  }
  // The columns of a range with amounts in a currency, or null when there is one currency in them (nearly always).
  function pricedCols(S, d) {
    if (S.money.size < 2) return null;
    const cols = new Set(); let n = 0;
    for (const list of S.money.values()) { let has = false; for (const c of list.keys()) if (c >= d.c1 && c <= d.c2) { has = true; cols.add(c); } if (has) n++; }
    return n < 2 ? null : cols;
  }
  // Whether the amounts of a range are in two currencies.
  function twoSigns(S, d) {
    const cols = d.r1 === d.r2 && d.c1 === d.c2 ? null : pricedCols(S, d);
    let one = "";
    for (const c of cols || []) {
      const runs = runsOf(S, c);
      let lo = 0, hi = runs.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (runs[m].to < d.r1) lo = m + 1; else hi = m; }
      for (let i = lo; i < runs.length && runs[i].from <= d.r2; i++) { if (one && runs[i].sign !== one) return true; one = runs[i].sign; }
    }
    return false;
  }

  // ---------- who reads what

  // the cells a reference or a name stands for, or null
  // The tabs a run of tabs takes in (Jan:Dec!C2), as they stand in the book, or null when an end is gone.
  function spanOf(n) {
    const list = model.book?.sheets || [], i = list.findIndex((s) => String(s.name).toLowerCase() === String(n.sheet).toLowerCase()), j = list.findIndex((s) => String(s.name).toLowerCase() === String(n.sheetTo).toLowerCase());
    return i < 0 || j < 0 ? null : list.slice(Math.min(i, j), Math.max(i, j) + 1).map((s) => s.id);
  }
  const box = (n, sid) => (n.t === "ref" ? { sid, r1: n.r, c1: n.c, r2: n.r, c2: n.c } : { sid, r1: n.r1, c1: n.c1, r2: n.r2, c2: n.c2 });
  function areaOf(n, rec) {
    if (n.t === "name") { const g = names.get(n.name.toLowerCase()); return g && !g.ast ? { ...g } : null; }
    if (n.t !== "ref" && n.t !== "range" || n.sheetTo != null) return null;
    const sid = n.sheet == null ? rec.sid : byName.get(String(n.sheet).toLowerCase());
    if (!sid) return null;
    return n.t === "ref" ? { sid, r1: n.r, c1: n.c, r2: n.r, c2: n.c } : { sid, r1: n.r1, c1: n.c1, r2: n.r2, c2: n.c2 };
  }

  function depsOf(rec) {
    const out = [], seen = new Set();
    let vol = false, named = false, loose = false;
    const walk = (n) => {
      if (!n) return;
      switch (n.t) {
        case "name": {
          named = true;
          const is = names.get(n.name.toLowerCase());
          if (is?.ast) { if (!seen.has(is)) { seen.add(is); walk(is.ast); } return; }
        }
        // falls through
        case "ref": case "range": { if (n.sheetTo != null) { for (const sid of spanOf(n) || []) out.push(box(n, sid)); return; } const g = areaOf(n, rec); if (g) out.push(g); return; }
        case "fn": {
          const f = FUNCS[n.name];
          if (f?.volatile) vol = true;
          if (!f) { const is = names.get(n.name.toLowerCase()); if (is?.ast && !seen.has(is)) { seen.add(is); walk(is.ast); } }
          if ((n.name === "SUMIF" || n.name === "AVERAGEIF") && n.args[2]) {
            // it adds as many cells as it tests, counted from the first cell of sum_range
            const like = areaOf(n.args[0], rec), g = areaOf(n.args[2], rec);
            if (like && g) out.push({ ...g, r2: Math.min(MAX_ROWS - 1, g.r1 + like.r2 - like.r1), c2: Math.min(MAX_COLS - 1, g.c1 + like.c2 - like.c1) });
          }
          n.args.forEach((a, i) => {
            if (i === 0 && (a.t === "ref" || a.t === "range" || a.t === "name") && (PLACE_FNS.has(n.name) || n.name === "INDEX")) {
              const g = areaOf(a, rec);
              // only where it is counts, or (INDEX over a range with the formula in it) the one cell it picks, written down as it is read
              if (g && g.sid === rec.sid && rec.r >= g.r1 && rec.r <= g.r2 && rec.c >= g.c1 && rec.c <= g.c2) { loose = true; if (a.t === "name") named = true; return; }
            }
            walk(a);
          });
          return;
        }
        case "bin": case "cross": walk(n.a); walk(n.b); return;
        case "span": loose = true; walk(n.a); walk(n.b); return;
        case "neg": case "pct": case "spill": walk(n.a); return;
        case "one": { const g = areaOf(n.a, rec); if (g) { const at = inLine(g, rec); if (at) out.push({ sid: g.sid, r1: at.r, c1: at.c, r2: at.r, c2: at.c }); } else walk(n.a); return; }
        case "call": walk(n.f); n.args.forEach(walk); return;
        case "union": n.list.forEach(walk); return;
      }
    };
    walk(rec.ast);
    rec.vol = vol;
    rec.named = named;
    rec.loose = loose;
    return out;
  }
  // The one cell of a range in line with a formula: in its row of a column, in its column of a row.
  function inLine(g, at) {
    if (g.r1 === g.r2 && g.c1 === g.c2) return { r: g.r1, c: g.c1 };
    if (g.c1 === g.c2 && at.r >= g.r1 && at.r <= g.r2) return { r: at.r, c: g.c1 };
    if (g.r1 === g.r2 && at.c >= g.c1 && at.c <= g.c2) return { r: g.r1, c: at.c };
    return null;
  }

  function register(rec) {
    try { rec.deps = depsOf(rec); } catch { rec.ast = null; rec.deps = []; }      // brackets thousands deep
    if (rec.vol) vols.add(rec);
    if (/\b(SUBTOTAL|AGGREGATE)\s*\(/i.test(rec.f)) totals.add(rec);
    enter(rec, rec.deps);
  }
  function enter(rec, deps) {
    for (const d of deps) {
      const S = sheets.get(d.sid);
      if (!S) continue;
      const entry = { r1: d.r1, c1: d.c1, r2: d.r2, c2: d.c2, rec };
      d.entry = entry;
      const h = d.r2 - d.r1 + 1, w = d.c2 - d.c1 + 1;
      if (h === 1 && w === 1) {
        const k = KEY(d.r1, d.c1);
        let set = S.single.get(k);
        if (!set) S.single.set(k, (set = new Set()));
        set.add(rec);
        d.kind = "single";
      } else if (w > 64) { S.wide.add(entry); d.kind = "wide"; }
      else if (h > 1024) {
        for (let c = d.c1; c <= d.c2; c++) { let set = S.tall.get(c); if (!set) S.tall.set(c, (set = new Set())); set.add(entry); }
        d.kind = "tall";
      } else {
        for (let c = d.c1; c <= d.c2; c++) for (let b = d.r1 >> 8; b <= d.r2 >> 8; b++) {
          const k = c * 4200 + b;
          let set = S.blocks.get(k);
          if (!set) S.blocks.set(k, (set = new Set()));
          set.add(entry);
        }
        d.kind = "block";
      }
    }
  }

  function unregister(rec) {
    vols.delete(rec); totals.delete(rec); blanks.delete(rec);
    const deps = [...rec.deps, ...(rec.dyn || [])];
    rec.deps = []; rec.dyn = null;
    leave(rec, deps);
  }
  function leave(rec, deps) {
    for (const d of deps) {
      const S = sheets.get(d.sid);
      if (!S) continue;
      if (d.kind === "single") S.single.get(KEY(d.r1, d.c1))?.delete(rec);
      else if (d.kind === "wide") S.wide.delete(d.entry);
      else if (d.kind === "tall") for (let c = d.c1; c <= d.c2; c++) S.tall.get(c)?.delete(d.entry);
      else if (d.kind === "block") for (let c = d.c1; c <= d.c2; c++) for (let b = d.r1 >> 8; b <= d.r2 >> 8; b++) S.blocks.get(c * 4200 + b)?.delete(d.entry);
    }
    // a cell named on its own as well is still read
    for (const d of [...rec.deps, ...(rec.dyn || [])]) if (d.kind === "single" && !deps.includes(d)) sheets.get(d.sid)?.single.get(KEY(d.r1, d.c1))?.add(rec);
  }

  // later: where the rows of a column that many formulas read whole are gathered, to be looked up once (tallReaders)
  function readersOf(sid, r, c, out, later) {
    const S = sheets.get(sid);
    if (!S) return;
    const one = S.single.get(KEY(r, c));
    if (one) for (const rec of one) out.add(rec);
    const blk = S.blocks.get(c * 4200 + (r >> 8));
    if (blk) for (const e of blk) if (r >= e.r1 && r <= e.r2) out.add(e.rec);
    const tall = S.tall.get(c);
    if (tall && later && tall.size > 16) { const k = `${sid} ${c}`, had = later.get(k); if (had) had.rows.push(r); else later.set(k, { tall, rows: [r] }); }
    else if (tall) for (const e of tall) if (r >= e.r1 && r <= e.r2) out.add(e.rec);
    for (const e of S.wide) if (r >= e.r1 && r <= e.r2 && c >= e.c1 && c <= e.c2) out.add(e.rec);
  }

  // ---------- values

  function valueAt(sid, r, c) {
    const S = sheets.get(sid);
    if (!S) return E.REF;
    const rec = S.cells.get(KEY(r, c));
    if (rec && rec.f) return rec.v;
    if (rec && rec.lit != null) return rec.lit;
    const o = S.spills.get(KEY(r, c));
    if (o) return o.arr[r - o.r]?.[c - o.c] ?? null;
    return null;
  }

  // A range many formulas read is read once, until a cell in one of its columns changes. Who gets one never writes in it.
  const READS = 2e6;
  let reads = null, kept = 0;        // while formulas are worked out: "sid r1 c1 c2" -> {at, rows, text, out: the rows were handed out}; kept: the cells in them
  const answers = new Map();         // and what a function gave for a range (opts.keeps): name and arguments -> [value, toEnd]
  let toEnd = false;                 // the formula at work counted empty cells down to the end of a tab
  // S.news: a column -> the rows from which on something in it changed, one after the other, since reads began
  const fresh = (S, c1, c2) => { let n = 0; for (let c = c1; c <= c2; c++) n += S.news.get(c)?.length || 0; return n; };
  const turned = (S, r, c1, c2 = c1) => { if (reads) for (let c = c1; c <= c2; c++) { const list = S.news.get(c); if (list) list.push(r); else S.news.set(c, [r]); } };
  function keeping(fn) {
    const was = reads;
    reads ||= new Map();
    try { return fn(); } finally { reads = was; if (!was) { kept = 0; answers.clear(); joins.clear(); for (const S of sheets.values()) S.news.clear(); } }
  }

  // The last row a whole column has: the tab's last one with a cell of its own, or further where a formula fills cells of
  // these columns. What formulas fill in other columns doesn't count: =A2:A*1.21 in D4 ends lower than its source, so it
  // would go on from its own end, longer at every edit. S.tails: column -> the last row filled in it; S.cut: one may have gone.
  function tail(S, rec) { const { r2, c2 } = rec.area; for (let c = rec.c; c <= c2; c++) if (!(S.tails.get(c) >= r2)) S.tails.set(c, r2); }
  function lastRow(g, S) {
    let max = S.ownR;
    if (!S.spills.size) return max;
    if (S.cut) {
      S.cut = false; S.tails.clear();
      for (const set of S.anchors.values()) for (const a of set) if (a.area) tail(S, a);
    }
    if (g.c2 - g.c1 < S.tails.size) { for (let c = g.c1; c <= g.c2; c++) { const r = S.tails.get(c); if (r > max) max = r; } }
    else for (const [c, r] of S.tails) if (r > max && c >= g.c1 && c <= g.c2) max = r;
    return max;
  }
  function lastCol(g, S) {
    let max = S.ownC;
    if (S.spills.size) for (let b = g.r1 >> 8; b <= g.r2 >> 8; b++) for (const a of S.anchors.get(b) || []) if (a.area && a.area.c2 > max && a.r <= g.r2 && a.area.r2 >= g.r1) max = a.area.c2;
    return max;
  }
  // A whole column or row, or most of one, goes as far as the sheet is filled; in a formula that reads those of several
  // tabs, as far as the longest of them, so (Orders!A:A="x")*Prices!B:B puts row beside row to the end of both.
  // far: how far that is in the formula at work. again: a tab longer than the ones read before it came up.
  let far = { r: -1, c: -1, again: false };
  const tall = (g) => g.r2 === MAX_ROWS - 1 || g.r2 - g.r1 > 200000, broad = (g) => g.c2 === MAX_COLS - 1 || g.c2 - g.c1 > 2000;
  function reach(g, S) {
    for (const [is, k, last] of [[tall, "r", lastRow], [broad, "c", lastCol]]) if (is(g)) { const max = last(g, S); if (max > far[k]) { far.again ||= far[k] >= 0; far[k] = max; } }
  }
  function filled(g, S) {
    reach(g, S);
    return { r2: tall(g) ? Math.min(g.r2, Math.max(g.r1, far.r)) : g.r2, c2: broad(g) ? Math.min(g.c2, Math.max(g.c1, far.c)) : g.c2 };
  }
  // The cells from (r1, c1), H rows of W, kept by where they start, so A$1:A9 is the first part of A$1:A10, and A$1:A10 is it
  // and one row more: there may be more rows than asked for. null: too few to keep, or too many.
  function keep(S, r1, c1, W, H) {
    if (!reads || H * W <= 32 || H * W > READS) return null;
    const c2 = c1 + W - 1, key = `${S.id} ${r1} ${c1} ${c2}`, at = fresh(S, c1, c2);
    let had = reads.get(key);
    if (had && had.at !== at) {
      // the rows above the first that changed stand: =MAX(B$1:B9)+1 in B10 reads what it said a row higher up, and that row
      let from = Infinity;
      for (let c = c1; c <= c2; c++) { const list = S.news.get(c); if (list) for (let i = had.seen[c - c1]; i < list.length; i++) from = Math.min(from, list[i]); }
      if (from <= r1) had = null; else { forget(had, from - r1); had.at = at; }
    }
    if (!had) had = { at, rows: [], text: 0, out: false };
    if (had.seen?.at !== at) { had.seen = Int32Array.from({ length: W }, (_, i) => S.news.get(c1 + i)?.length || 0); had.seen.at = at; }
    const from = had.rows.length;
    if (from >= H) return had;
    step((H - from) * W * 4);
    if (had.out) { had.rows = had.rows.slice(); had.out = false; }
    for (let r = from; r < H; r++) had.rows.push(rowAt(S, r1 + r, c1, c2, had));
    kept += (H - from) * W;
    if (kept > READS) { reads.clear(); kept = H * W; }
    reads.set(key, had);
    return had;
  }
  // text: what its long texts take to go through, as many cells
  function rowAt(S, r, c1, c2, to) {
    const row = new Array(c2 - c1 + 1);
    for (let c = c1; c <= c2; c++) { const v = valueAt(S.id, r, c); if (typeof v === "string" && v.length > 64) to.text += v.length >> 5; row[c - c1] = v; }
    return row;
  }
  function read(ref) {
    const S = sheets.get(ref.sheet);
    if (!S) return [[E.REF]];
    const { r1, c1 } = ref, { r2, c2 } = filled(ref, S), W = c2 - c1 + 1, H = r2 - r1 + 1;
    step(H * Math.min(W, 2) / 2);      // to go through them
    const had = keep(S, r1, c1, W, H);
    if (had) {
      step(had.text * H / had.rows.length);
      if (had.rows.length > H) return had.rows.slice(0, H);
      had.out = true;
      return had.rows;
    }
    const to = { text: 0 }, out = [];
    step(H * W * 4);
    for (let r = r1; r <= r2; r++) out.push(rowAt(S, r, c1, c2, to));
    step(to.text);
    return out;
  }

  let reading = null;        // the cells the formula at work reads that its text does not show
  const X = {
    read, step,
    // the cells of a range many formulas read, for sheet-kept.js, or null; opts.slow: a test's, everything the long way
    kept(ref) {
      const S = opts.slow || broad(ref) ? null : sheets.get(ref.sheet), H = S && filled(ref, S).r2 - ref.r1 + 1, cells = S && keep(S, ref.r1, ref.c1, ref.cols, H);
      return cells && { cells, n: H };
    },
    // the rows and columns a reference gives when it is read
    size(ref) { const S = sheets.get(ref.sheet), { r2, c2 } = S ? filled(ref, S) : ref; return { rows: r2 - ref.r1 + 1, cols: c2 - ref.c1 + 1 }; },
    // the empty cells of a range were counted
    ends(ref) { toEnd ||= tall(ref) || broad(ref); },
    // the same reference as far as its own tab is filled, for what counts empty cells
    own(ref) { const S = sheets.get(ref.sheet); return S && (tall(ref) || broad(ref)) ? new Ref(ref.sheet, ref.r1, ref.c1, tall(ref) ? Math.min(ref.r2, Math.max(ref.r1, lastRow(ref, S))) : ref.r2, broad(ref) ? Math.min(ref.c2, Math.max(ref.c1, lastCol(ref, S))) : ref.c2) : ref; },
    cellOf: (ref) => valueAt(ref.sheet, ref.r1, ref.c1),
    now: () => { const t = nowIn(model.book?.timeZone, clock()); return toSerial(t.y, t.m, t.d, t.H, t.M, t.S); },
    get locale() { return model.book?.locale || "en-US"; },
    get ownWords() { return !!model.book?.words && model.book.words === model.book.locale; },
    // the cell whose formula is worked out: text in it reads in this workbook's locale
    get here() { return standing; },
    set here(v) { standing = v; readAs(X.locale, X.now); },
    // the rows of a pivot table's source (its fields, on one sheet, names in their first row) that add up the others: a
    // "Q1 subtotal", a TOTAL, a SUM of the rows above (sheet-ops.js totalsRow, as charts and dashboards read them).
    // -> Set of indexes into the data under the names, or null
    totalsIn(refs) {
      const one = refs[0], S = one && model.sheets?.[one.sheet];
      if (!S || refs.some((x) => x.sheet !== one.sheet || x.r1 !== one.r1)) return null;
      // from the block's first column: the word for a total often stands left of the fields a pivot reads
      const c1 = blockLeft(S, { r1: one.r1, r2: one.r1 + X.size(one).rows - 1, c1: Math.min(...refs.map((x) => x.c1)) }), c2 = Math.max(...refs.map((x) => x.c2)), n = Math.max(...refs.map((x) => X.size(x).rows)) - 1;
      const out = new Set(), read = new Set(refs.flatMap((x) => Array.from({ length: x.c2 - x.c1 + 1 }, (_, k) => x.c1 + k)));
      // a formula beside the fields isn't worked out for this: the pivot doesn't read it
      const value = (r, c) => { const k = S.cells[addr(r, c)]; return read.has(c) ? valueAt(one.sheet, r, c) : k?.f != null ? undefined : k?.v; };
      for (let i = 0; i < n; i++) if (totalsRow(S, one.r1 + 1 + i, c1, c2, value)) out.add(i);
      step(n);
      return out;
    },
    // the number format of a column's data (below its header), for what a pivot table adds up
    fmtAt: (ref) => fmtAtDep({ sid: ref.sheet, r1: ref.r1 + 1, c1: ref.c1, r2: ref.r2, c2: ref.c1 }) || null,
    // a cell's own format
    fmtOf: (sid, r, c) => fmtOf(sid, r, c),
    formulaAt: (sid, r, c) => sheets.get(sid)?.cells.get(KEY(r, c))?.f || null,
    // two values by an operator, as a formula has them: + - * / ^ = <> < > <= >=
    op: (o, x, y) => op(o, x, y),
    // the formula that fills a cell, with all it fills: {f, r1, c1, r2, c2, v: its rows}, or null
    filledBy(ref) {
      const S = sheets.get(ref.sheet), k = KEY(ref.r1, ref.c1), own = S?.cells.get(k), rec = own?.f ? own : S?.spills.get(k);
      return rec ? { f: rec.f, r1: rec.r, c1: rec.c, r2: rec.area?.r2 ?? rec.r, c2: rec.area?.c2 ?? rec.c, v: rec.arr || [[rec.v]] } : null;
    },
    // a reference worked out, not written: what is in it is read from now on
    uses(ref) { if (reading) reading.push({ sid: ref.sheet, r1: ref.r1, c1: ref.c1, r2: ref.r2, c2: ref.c2 }); return ref; },
    sheets: () => (model.book?.sheets || []).map((s) => ({ id: s.id, name: s.name })),
    // a reference or a name as text -> Ref, or null
    refOf(text, sid) {
      const t = String(text).trim(), hash = t.endsWith("#"), is = names.get(t.toLowerCase());
      if (is) return is.ast ? null : new Ref(is.sid, is.r1, is.c1, is.r2, is.c2);
      const m = /^(?:'((?:[^']|'')+)'|([^!']+))!(.+)$/.exec(t), own = m ? byName.get((m[1] != null ? m[1].replace(/''/g, "'") : m[2]).toLowerCase()) : sid;
      const g = own && (parseRange((m ? m[3] : t).replace(/#$/, "")) || ofBook(parseOpen, m ? m[3] : t));
      return g ? (hash ? spillOf(new Ref(own, g.r1, g.c1)) : new Ref(own, g.r1, g.c1, g.r2, g.c2)) : null;
    },
    // 0 shown, 1 hidden by a filter everyone sees, whatever else hides it too, 2 hidden by hand or in a closed group
    hidden(sid, r) {
      let set = hides.get(sid);
      if (!set) { hides.set(sid, (set = new Set())); const is = filterHides(sid); hides.set(sid, (set = is)); }
      const own = model.sheets?.[sid]?.rows?.[r + 1]?.hidden;       // "filter": by one of an Excel file we have no words for
      if (set.has(r) || own === "filter") return 1;
      let shut = folds.get(sid);
      if (!shut) folds.set(sid, (shut = foldedLines(model.sheets?.[sid], "rows", lens?.(sid)?.folds)));
      return own || shut.has(r) ? 2 : 0;
    },
    rand,
    call,
  };
  const filterHides = (sid) => { const S = model.sheets?.[sid], own = lens?.(sid) || null; return S?.tables?.some((t) => t.filters || t.query || own?.tables?.[t.id]) ? filteredRows(S, sid, show, own) : new Set(); };
  // Where SUBTOTAL and AGGREGATE would give something else to someone who sees other rows: [{sid, r, c, v: what it would
  // be, on: the sheets where they do}]. of(sid): what they see of a sheet, as in its own `mine` ({tables, folds}), or null.
  function apart(of) {
    const out = [], was = [hides, folds, lens];
    hides = new Map(); folds = new Map(); lens = of; answers.clear(); all = Math.max(all, STEPS);
    try {
      keeping(() => {
        for (const rec of totals) {
          const on = rec.ast && !rec.cyc ? [...new Set((rec.dyn ? [...rec.deps, ...rec.dyn] : rec.deps).map((d) => d.sid))].filter(of) : [];
          if (!on.length) continue;
          const { v } = workOut(rec.ast, rec);
          if (v !== rec.v && !(typeof v === "number" && typeof rec.v === "number" && sameNumber(v, rec.v))) out.push({ sid: rec.sid, r: rec.r, c: rec.c, v, on });
        }
      });
    } finally { [hides, folds, lens] = was; }
    return out;
  }

  // Random numbers made from what the book holds: new ones with every change, and the same on the page and the server.
  let roll = 0;
  function rand() {
    if (mix == null) {
      mix = 0x9e3779b9;
      for (const S of sheets.values()) for (const rec of S.cells.values()) {
        const t = rec.f || String(rec.lit);
        let h = rec.key ^ 0x85ebca6b;
        for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
        mix = (mix + Math.imul(h ^ (h >>> 13), 0xc2b2ae35)) | 0;
      }
    }
    let h = Math.imul(mix ^ KEY(X.here.r, X.here.c), 0x9e3779b1) ^ Math.imul(++roll, 0x85ebca77);
    for (let i = 0; i < String(X.here.sheet).length; i++) h = Math.imul(h ^ X.here.sheet.charCodeAt(i), 0x01000193);
    const next = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0; };
    return (next() * 2 ** 21 + (next() >>> 11)) / 2 ** 53;
  }

  // What the formula in a cell spills, or the cell alone.
  function spillOf(ref) {
    const rec = sheets.get(ref.sheet)?.cells.get(KEY(ref.r1, ref.c1));
    return rec?.area ? new Ref(ref.sheet, ref.r1, ref.c1, rec.area.r2, rec.area.c2) : null;
  }

  // A Lambda with its arguments put in.
  function call(fn, args) {
    if (isErr(fn)) return fn;
    if (!(fn instanceof Lambda) || fn === OMITTED) return E.VALUE;
    step(10);
    if (fn.native) { const [min, max] = argRange(FUNCS[fn.native]); return args.length < min || args.length > max ? E.VALUE : run(fn.native, args); }
    if (args.length > fn.params.length || fn.params.slice(args.length).some((p) => !p.opt)) return E.VALUE;
    if (depth >= DEPTH) return E.NUM;
    let scope = fn.scope;
    fn.params.forEach((p, i) => { scope = { name: p.name, value: i < args.length ? args[i] : OMITTED, up: scope }; });
    depth++; calls++;
    try { return ev(fn.body, fn.rec, scope); } finally { depth--; calls--; }
  }
  // a list of references (INDIRECT of several texts, OFFSET to several places) to what takes no such list: the value of each one
  const eachValue = (a) => (Array.isArray(a) && a.refs ? a.map((row) => row.map((x) => (isRef(x) ? (x.single ? valueAt(x.sheet, x.r1, x.c1) : E.VALUE) : x))) : a);
  function run(name, args) {
    if (!FUNCS[name].fn.refLists) args = args.map(eachValue);
    if (!PEEK_FNS.has(name)) for (const a of args) if (Array.isArray(a) && !joined.has(a)) step(a.length * (a[0]?.length || 0) / 2);
    const asks = FUNCS[name].keeps ? question(name, args) : null;
    const had = asks && answers.get(asks);
    if (had) { toEnd ||= had[1]; return had[0]; }
    const was = toEnd;
    toEnd = false;
    let out;
    try { out = FUNCS[name].fn(args, X); } catch (e) { if (e instanceof Stop || e instanceof RangeError) throw e; out = E.VALUE; }
    if (asks && !Array.isArray(out) && !isRef(out)) { if (answers.size > 5000) answers.clear(); answers.set(asks, [out, toEnd]); }
    toEnd ||= was;
    return out;
  }
  // A function with its arguments, as text: the ranges by where they are and how often their columns changed, the rest by
  // value. null: nothing in it is worth keeping the answer for.
  function question(name, args) {
    if (!reads || opts.slow) return null;
    let text = name, many = false;
    for (let i = 0; i < args.length; i++) {
      const adds = i === 2 && (name === "SUMIF" || name === "AVERAGEIF"), a = adds ? resized(args[i], args[0]) : args[i];
      if (isRef(a) && (adds || !a.single)) {
        const S = sheets.get(a.sheet); if (!S) return null;
        const { r2, c2 } = filled(a, S);
        many ||= (r2 - a.r1 + 1) * (c2 - a.c1 + 1) > 32;
        text += `|${a.sheet} ${a.r1} ${a.c1} ${a.r2} ${a.c2} ${r2} ${c2} ${fresh(S, a.c1, c2)}`;
      } else if (Array.isArray(a) || a instanceof Lambda) return null;
      else { const v = isRef(a) ? valueAt(a.sheet, a.r1, a.c1) : a; text += `|${isRef(a)}${typeof v}${typeof v === "string" ? JSON.stringify(v) : v}`; }
    }
    return many ? text : null;
  }
  // Columns joined by & (B$2:B$9000&"|"&C$2:C$9000), as text: where they are and how often they changed; else null.
  const joins = new Map(), JOINS = new WeakMap();
  function joinOf(n, rec) {
    if (!reads || opts.slow) return null;
    let parts = JOINS.get(n);
    if (parts === undefined) {
      const flat = (x) => (x.t === "bin" && x.op === "&" ? [...flat(x.a), ...flat(x.b)] : [x]), l = flat(n);
      JOINS.set(n, (parts = l.every((x) => x.t === "str" || x.t === "num" || (x.t === "range" && x.sheetTo == null)) && l.some((x) => x.t === "range") ? l : null));
    }
    if (!parts) return null;
    let text = "";
    for (const x of parts) {
      if (x.t !== "range") { text += `|${x.t}${JSON.stringify(x.v)}`; continue; }
      const a = ev(x, rec), key = isRef(a) && a.cols === 1 ? question("&", [a]) : null;
      if (!key) return null;
      text += key;
    }
    return text;
  }
  const held = (scope, name) => { for (let s = scope; s; s = s.up) if (s.name === name) return s; return null; };

  // ---------- evaluating

  // scope: the names LET and LAMBDA made, the last one first: {name, value, up}
  function ev(n, rec, scope = null) {
    step();
    switch (n.t) {
      case "num": case "str": case "bool": return n.v;
      case "err": return err(n.v);
      case "blank": return null;
      case "ref": case "range": {
        // a run of tabs (=SUM(Jan:Dec!C2)): the cells of every tab under each other, as a union is
        if (n.sheetTo != null) {
          const ids = spanOf(n); if (!ids) return E.REF;
          const out = [];
          for (const sid of ids) { const g = box(n, sid), v = n.t === "ref" ? [[valueAt(sid, n.r, n.c)]] : read(new Ref(sid, g.r1, g.c1, g.r2, g.c2)); for (const row of v) for (const x of row) out.push([x]); }
          out.areas = ids.length;
          return out;
        }
        const sid = n.sheet == null ? rec.sid : byName.get(String(n.sheet).toLowerCase());
        if (!sid) return E.REF;
        return n.t === "ref" ? new Ref(sid, n.r, n.c) : new Ref(sid, n.r1, n.c1, n.r2, n.c2);
      }
      case "name": {
        const low = n.name.toLowerCase(), own = held(scope, low);
        if (own) return own.value === OMITTED ? null : own.value;
        const g = names.get(low);
        if (!g) return FUNCS[n.name.toUpperCase()] ? new Lambda(null, null, null, null, n.name.toUpperCase()) : E.NAME;
        if (!g.ast) return new Ref(g.sid, g.r1, g.c1, g.r2, g.c2);
        if (depth >= DEPTH) return E.NUM;
        depth++;
        try { return ev(g.ast, rec); } finally { depth--; }
      }
      case "arr": return n.rows.map((row) => row.map((x) => ev(x, rec)));
      case "neg": return unary(ev(n.a, rec, scope), (v) => { const x = toNum(v, X.locale); return isErr(x) ? x : -x; });
      case "pct": return unary(ev(n.a, rec, scope), (v) => { const x = toNum(v, X.locale); return isErr(x) ? x : x / 100; });
      case "bin": {
        const key = n.op === "&" && scope == null ? joinOf(n, rec) : null, had = key && joins.get(key);
        if (had) return had;
        const out = binary(n.op, ev(n.a, rec, scope), ev(n.b, rec, scope));
        if (key && Array.isArray(out) && out[0]?.length === 1) { if (joins.size > 3) joins.clear(); joins.set(key, out); joined.set(out, {}); }
        return out;
      }
      case "fn": {
        const own = held(scope, n.name.toLowerCase()), f = own ? null : FUNCS[n.name];
        const get = (a) => (a.t === "blank" ? f?.gap ?? null : ev(a, rec, scope));
        if (!f) { const g = own ? own.value : names.get(n.name.toLowerCase()); return !g ? E.NAME : call(own ? g : g.ast ? ev(g.ast, rec) : E.NAME, n.args.map(get)); }
        const [min, max] = argRange(f);
        if (!f.loose && (n.args.length < min || n.args.length > max)) return E.VALUE;
        if (n.name === "LET") return letIn(n, rec, scope);
        if (n.name === "LAMBDA") {
          const params = n.args.slice(0, -1);
          if (params.some((p) => p.t !== "name")) return E.VALUE;
          const list = params.map((p) => ({ name: p.name.toLowerCase(), opt: !!p.opt }));
          return new Set(list.map((p) => p.name)).size < list.length ? E.VALUE : new Lambda(list, n.args.at(-1), scope, rec);
        }
        if (n.name === "ISOMITTED") return n.args[0].t === "name" && held(scope, n.args[0].name.toLowerCase())?.value === OMITTED;
        if (f.lazy) return run(n.name, n.args.map((a) => ({ node: a, get: () => get(a) })));
        const known = n.name === "SUMPRODUCT" ? productOf : WHERE_FNS.has(n.name) ? whereOf : n.args[0]?.name === "IF" && IF_FNS.has(n.name) ? ifOf : null;
        if (known) { const v = known(n, (a) => ev(a, rec, scope), X); if (v !== undefined) return known === ifOf ? run(n.name, [v]) : v; }
        const args = n.args.map(get);
        // cells of a tab that isn't there are said, whatever the function makes of an error: SUMIFS counted them as no match, so 0
        if (args.includes(E.REF) && !ASKS_ERR.test(n.name) && args.some((v, i) => v === E.REF && (n.args[i].t === "ref" || n.args[i].t === "range" || (n.args[i].t === "err" && !/^COUNTA?$/.test(n.name))))) return E.REF;
        return run(n.name, args);
      }
      case "call": return call(ev(n.f, rec, scope), n.args.map((a) => (a.t === "blank" ? null : ev(a, rec, scope))));
      case "spill": { const a = ev(n.a, rec, scope); return isRef(a) && a.single ? spillOf(a) || E.REF : isErr(a) ? a : E.REF; }
      case "one": {
        const a = ev(n.a, rec, scope);
        if (!isRef(a)) return Array.isArray(a) ? a[0]?.[0] ?? null : a;
        const at = inLine(a, X.here);
        return at ? new Ref(a.sheet, at.r, at.c) : E.VALUE;
      }
      case "span": case "cross": {
        const a = ev(n.a, rec, scope), b = ev(n.b, rec, scope);
        if (isErr(a) || isErr(b)) return isErr(a) ? a : b;
        if (!isRef(a) || !isRef(b) || a.sheet !== b.sheet) return E.VALUE;
        if (n.t === "span") return X.uses(new Ref(a.sheet, Math.min(a.r1, b.r1), Math.min(a.c1, b.c1), Math.max(a.r2, b.r2), Math.max(a.c2, b.c2)));
        const g = [Math.max(a.r1, b.r1), Math.max(a.c1, b.c1), Math.min(a.r2, b.r2), Math.min(a.c2, b.c2)];
        return g[0] > g[2] || g[1] > g[3] ? E.NULL : new Ref(a.sheet, ...g);
      }
      case "union": {
        // all their cells under each other
        const out = [];
        for (const x of n.list) { const a = ev(x, rec, scope); if (isErr(a)) return a; for (const row of asRows(a)) for (const v of row) out.push([v]); }
        out.areas = n.list.length;
        return out;
      }
    }
    return E.ERROR;
  }

  function letIn(n, rec, scope) {
    if (n.args.length % 2 === 0) return E.VALUE;
    for (let i = 0; i + 1 < n.args.length; i += 2) {
      if (n.args[i].t !== "name") return E.NAME;
      scope = { name: n.args[i].name.toLowerCase(), value: n.args[i + 1].t === "blank" ? null : ev(n.args[i + 1], rec, scope), up: scope };
    }
    return n.args.at(-1).t === "blank" ? null : ev(n.args.at(-1), rec, scope);
  }
  const asRows = (v) => (isRef(v) ? read(v) : Array.isArray(v) ? v : [[v]]);

  const asOperand = (v) => (isRef(v) ? (v.single ? valueAt(v.sheet, v.r1, v.c1) : read(v)) : eachValue(v));
  function unary(v, fn) {
    v = asOperand(v);
    if (!Array.isArray(v)) return fn(v);
    step(v.length * (v[0]?.length || 0) * 2);
    return v.map((row) => row.map(fn));
  }
  function op(o, x, y) {
    if (isErr(x)) return x;
    if (isErr(y)) return y;
    if (o === "&") { const s = longest(toStr(x, X.locale) + toStr(y, X.locale)); if (s.length > 64) step(s.length >> 3); return s; }
    if (o === "=" || o === "<>" || o === "<" || o === ">" || o === "<=" || o === ">=") {
      const k = sameNumber(x, y) ? 0 : compareValues(x, y);
      return o === "=" ? k === 0 : o === "<>" ? k !== 0 : o === "<" ? k < 0 : o === ">" ? k > 0 : o === "<=" ? k <= 0 : k >= 0;
    }
    const a = toNum(x, X.locale), b = toNum(y, X.locale);
    if (isErr(a)) return a;
    if (isErr(b)) return b;
    if (o === "+") return sameNumber(a, -b) ? 0 : a + b;
    if (o === "-") return sameNumber(a, b) ? 0 : a - b;
    if (o === "*") return a * b;
    if (o === "/") return b === 0 ? E.DIV0 : a / b;
    if (o === "^") return power(a, b);
    return E.ERROR;
  }
  function binary(o, x, y) {
    const p = x, q = y;
    x = asOperand(x); y = asOperand(y);
    // (the empty cells under a whole column count where they are what is asked for: B:B="", B:B>-5)
    if (ASKS_OPS.has(o)) for (const [v, w, is] of [[p, y, (w) => op(o, null, w)], [q, x, (w) => op(o, w, null)]]) if (isRef(v) && (o === "=" || o === "<>" || Array.isArray(w) || is(w) === true)) X.ends(v);
    const ax = Array.isArray(x), ay = Array.isArray(y);
    if (!ax && !ay) return op(o, x, y);
    const R = Math.max(ax ? x.length : 1, ay ? y.length : 1), C = Math.max(ax ? x[0]?.length || 0 : 1, ay ? y[0]?.length || 0 : 1);
    step(R * C * (o === "&" ? 8 : 3));
    const out = [];
    for (let r = 0; r < R; r++) { const row = []; for (let c = 0; c < C; c++) row.push(op(o, ax ? pick(x, r, c) : x, ay ? pick(y, r, c) : y)); out.push(row); }
    return out;
  }

  // IFERROR(x) with nothing for the error leaves the cell empty; anything else that comes to nothing is 0.
  const maybeEmpty = (n) => n.t === "fn" && (((n.name === "IFERROR" || n.name === "IFNA") && n.args.length === 1) || n.args.some(maybeEmpty));
  const none = (ast) => (maybeEmpty(ast) ? null : 0);
  // A formula's result: a value, or an array that spills.
  function result(v, ast) {
    if (isRef(v)) v = v.single ? valueAt(v.sheet, v.r1, v.c1) : read(v);
    if (Array.isArray(v)) {
      const meta = v.meta;
      v = v.map((row) => row.map((x) => (isRef(x) ? (x.single ? valueAt(x.sheet, x.r1, x.c1) : E.CALC) : Array.isArray(x) || x instanceof Lambda ? E.CALC : x)));
      if (!v.length || !v[0].length) return { v: E.CALC };
      step(v.length * (v[0].length * 2 + 4));
      if (v.length === 1 && v[0].length === 1) return { v: v[0][0] ?? none(ast) };
      if (meta) v.meta = meta;
      return { v: v[0][0] ?? none(ast), arr: v };
    }
    if (v == null) return { v: none(ast) };
    if (v instanceof Lambda) return { v: v.native ? E.NAME : E.CALC };
    if (typeof v === "number" && !Number.isFinite(v)) return { v: E.NUM };
    return { v };
  }

  // A formula worked out, whatever it does: out of steps is #ERROR!, too deep in itself #NUM!.
  function workOut(ast, rec, uses = null) {
    const had = begin(), was = reading;
    X.here = { sheet: rec.sid, r: rec.r, c: rec.c };
    reading = uses; roll = 0; toEnd = false;
    far = { r: -1, c: -1, again: false };
    for (const d of rec.dyn ? [...rec.deps, ...rec.dyn] : rec.deps || []) { const S = sheets.get(d.sid); if (S) reach(d, S); }
    far.again = false;
    try {
      let out = ev(ast, rec);
      if (far.again) { far.again = false; roll = 0; if (uses) uses.length = 0; out = ev(ast, rec); }
      return result(out, ast);
    } catch (e) {
      if (e instanceof Stop && left >= 0) throw e;         // the server's own time
      return { v: e instanceof Stop ? E.ERROR : e instanceof RangeError ? E.NUM : E.VALUE };
    } finally { reading = was; all -= had - Math.max(0, left); }
  }
  // The cells it turned out to read, when its text does not show them: it is worked out again when they change, and
  // once more now when they were not settled yet.
  let again = new Set();
  function learn(rec, uses) {
    const inside = (a, b) => a.sid === b.sid && a.r1 >= b.r1 && a.r2 <= b.r2 && a.c1 >= b.c1 && a.c2 <= b.c2;
    const list = [];
    for (const u of uses) if (!rec.deps.some((d) => inside(u, d)) && !list.some((d) => inside(u, d)) && list.length < 5000) list.push(u);
    const old = rec.dyn || [];
    if (list.length === old.length && list.every((u, i) => inside(u, old[i]) && inside(old[i], u))) return;
    rec.dyn = null;
    leave(rec, old);
    rec.dyn = list;
    enter(rec, list);
    if (unsettled(list, rec)) again.add(rec);
  }
  let working = new Set();           // the formulas of this pass
  function unsettled(deps, rec) { return precedents({ deps, sid: rec.sid, r: rec.r, c: rec.c }, working, rec).length > 0; }

  // how many cells its ranges hold, as far as the sheets are filled
  function cellsNamed(rec) {
    let n = 0;
    for (const d of rec.dyn ? [...rec.deps, ...rec.dyn] : rec.deps) { const S = sheets.get(d.sid); if (S) n += Math.max(0, Math.min(d.r2, S.maxR) - d.r1 + 1) * Math.max(0, Math.min(d.c2, S.maxC) - d.c1 + 1); }
    return n;
  }

  // Evaluate one formula; returns the cells whose shown value changed through its spill.
  function evaluate(rec, changed) {
    const S = sheets.get(rec.sid);
    let out;
    if (rec.late === "now") out = { v: E.ERROR };
    else if ((rec.late = false), rec.cyc) out = { v: E.CYCLE };
    else if (!rec.ast) out = { v: E.ERROR };
    else { const uses = []; out = workOut(rec.ast, rec, uses); rec.costs = STEPS - left; learn(rec, uses); if (toEnd || out.arr && (far.r >= 0 || far.c >= 0)) blanks.add(rec); else blanks.delete(rec); }
    const old = rec.area;
    const oldArr = rec.arr, oldV = rec.v;
    // what stays in memory: the cells it fills, above all those that are no cells it names listed again, and their text
    const fills = out.arr ? out.arr.length * out.arr[0].length : 0;
    let cost = fills > 100 ? Math.max(0, fills - cellsNamed(rec)) * 50 * LOOP : 0;
    for (const row of out.arr || [[out.v]]) for (const v of row) if (typeof v === "string" && v.length > 64) cost += v.length * LOOP / 4;
    if ((cost > all && cost > FEW_STEPS) || fills + S.spills.size > KEEP_CELLS) out = { v: E.ERROR }; else all -= cost;
    // take back the old spill
    if (old && (old.r2 === S.maxR || old.c2 === S.maxC) && !(out.arr && rec.r + out.arr.length > old.r2 && rec.c + out.arr[0].length > old.c2)) S.slack = true;
    if (old) { for (let r = rec.r; r <= old.r2; r++) for (let c = rec.c; c <= old.c2; c++) if (r !== rec.r || c !== rec.c) { if (S.spills.get(KEY(r, c)) === rec) S.spills.delete(KEY(r, c)); } }
    unanchor(S, rec);
    rec.area = null; rec.arr = null; rec.want = null;
    if (out.arr) {
      const r2 = rec.r + out.arr.length - 1, c2 = rec.c + out.arr[0].length - 1;
      let blocked = r2 >= MAX_ROWS || c2 >= MAX_COLS;
      for (let r = rec.r; r <= r2 && !blocked; r++) for (let c = rec.c; c <= c2; c++) {
        if (r === rec.r && c === rec.c) continue;
        const o = S.cells.get(KEY(r, c));
        if ((o && (o.f || o.lit != null)) || (S.spills.get(KEY(r, c)) && S.spills.get(KEY(r, c)) !== rec)) { blocked = true; break; }
      }
      if (blocked) { rec.v = E.SPILL; rec.want = { r2, c2 }; anchor(S, rec, rec.want); }
      else {
        rec.v = out.v;
        rec.arr = out.arr; rec.area = { r2, c2 }; tail(S, rec);
        for (let r = rec.r; r <= r2; r++) for (let c = rec.c; c <= c2; c++) if (r !== rec.r || c !== rec.c) S.spills.set(KEY(r, c), rec);
        anchor(S, rec, rec.area);
        grow(S, r2, c2);
      }
    } else rec.v = out.v;
    if (old && !(rec.area?.r2 >= old.r2 && rec.area.c2 >= old.c2)) for (let c = rec.c; c <= old.c2 && !S.cut; c++) S.cut = S.tails.get(c) === old.r2;
    if (old || rec.area) turned(S, rec.r, rec.c, Math.max(old?.c2 ?? rec.c, rec.area?.c2 ?? rec.c)); else if (rec.v !== oldV) turned(S, rec.r, rec.c);
    // cells whose spilled value changed
    if (changed && (old || rec.area)) {
      const R2 = Math.max(old?.r2 ?? rec.r, rec.area?.r2 ?? rec.r), C2 = Math.max(old?.c2 ?? rec.c, rec.area?.c2 ?? rec.c);
      for (let r = rec.r; r <= R2; r++) for (let c = rec.c; c <= C2; c++) {
        if (r === rec.r && c === rec.c) continue;
        const a = oldArr && old && r <= old.r2 && c <= old.c2 ? oldArr[r - rec.r][c - rec.c] : undefined;
        const b = rec.arr && r <= rec.area.r2 && c <= rec.area.c2 ? rec.arr[r - rec.r][c - rec.c] : undefined;
        if (a !== b) changed.push([rec.sid, r, c, rec]);
      }
    }
  }

  // ---------- recalculating

  // the formulas being worked out, by sheet and column, from the top down
  // placed: where each is in its list; list.nx: the next one not put in order yet, from each (order() skips the others,
  // so 12,000 cells that each add up all those above them are put in order once, not 72 million times)
  let laid = null, laidFor = null, placed = new Map();
  function byColumn(dirty) {
    if (laidFor === dirty) return laid;
    laid = new Map(); laidFor = dirty; placed = new Map();
    for (const p of dirty) {
      let cols = laid.get(p.sid); if (!cols) laid.set(p.sid, (cols = new Map()));
      const list = cols.get(p.c); if (list) list.push(p); else cols.set(p.c, [p]);
    }
    for (const cols of laid.values()) for (const list of cols.values()) {
      list.sort((a, b) => a.r - b.r);
      list.nx = Int32Array.from({ length: list.length + 1 }, (_, i) => i);
      list.forEach((p, i) => placed.set(p, [list, i]));
    }
    return laid;
  }
  function nextLeft(nx, i) {
    let r = i;
    while (nx[r] !== r) r = nx[r];
    while (nx[i] !== r) { const n = nx[i]; nx[i] = r; i = n; }
    return r;
  }
  // inOrder: the ones already put in order are left out
  function precedents(rec, dirty, self = rec, inOrder = false) {
    const out = [];
    for (const d of rec.dyn ? [...rec.deps, ...rec.dyn] : rec.deps) {
      const S = sheets.get(d.sid);
      if (!S) continue;
      const r2 = Math.min(d.r2, S.maxR), c2 = Math.min(d.c2, S.maxC);
      if ((r2 - d.r1 + 1) * (c2 - d.c1 + 1) <= 64) {
        for (let r = d.r1; r <= r2; r++) for (let c = d.c1; c <= c2; c++) {
          const p = S.cells.get(KEY(r, c));
          if (p && p.f && dirty.has(p)) out.push(p);
        }
      } else {
        const cols = byColumn(dirty).get(d.sid);
        if (cols) for (const [c, list] of cols) if (c >= d.c1 && c <= c2) {
          let lo = 0, hi = list.length;
          while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].r < d.r1) lo = m + 1; else hi = m; }
          if (inOrder) for (lo = nextLeft(list.nx, lo); lo < list.length && list[lo].r <= r2; lo = nextLeft(list.nx, lo + 1)) out.push(list[lo]);
          else for (; lo < list.length && list[lo].r <= r2; lo++) out.push(list[lo]);
        }
      }
      const had = new Set(), look = (set) => { for (const a of set) if (a !== self && dirty.has(a) && !had.has(a) && over(a, d.r1, d.c1, d.r2, d.c2)) { had.add(a); out.push(a); } };
      const b1 = d.r1 >> 8, b2 = d.r2 >> 8;
      if (b2 - b1 < S.anchors.size) { for (let b = b1; b <= b2; b++) { const set = S.anchors.get(b); if (set) look(set); } }
      else for (const [b, set] of S.anchors) if (b >= b1 && b <= b2) look(set);
    }
    return out;
  }

  let ticks = 0;
  function order(dirty) {
    laidFor = null;
    byColumn(dirty);
    const state = new Map(), out = [];
    for (const start of dirty) {
      if (state.get(start)) continue;
      state.set(start, 1);
      const stack = [{ rec: start, ps: precedents(start, dirty, start, true), i: 0 }];
      while (stack.length) {
        if ((++ticks & 1023) === 0) inTime();
        const top = stack[stack.length - 1];
        if (top.i >= top.ps.length) {
          state.set(top.rec, 2); out.push(top.rec); stack.pop();
          const at = placed.get(top.rec); if (at) at[0].nx[at[1]] = at[1] + 1;
          continue;
        }
        const p = top.ps[top.i++];
        const s = state.get(p);
        if (s === 2) continue;
        if (s === 1) {
          // a loop: everything on the stack from p up reads itself
          for (let k = stack.length - 1; k >= 0; k--) { stack[k].rec.cyc = true; if (stack[k].rec === p) break; }
          continue;
        }
        state.set(p, 1);
        stack.push({ rec: p, ps: precedents(p, dirty, p, true), i: 0 });
      }
    }
    return out;
  }

  // the entries of a column read in tall ranges that take in one of these rows
  function tallReaders(tall, rows, add) {
    rows.sort((a, b) => a - b);
    for (const e of tall) {
      let lo = 0, hi = rows.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m] < e.r1) lo = m + 1; else hi = m; }
      if (lo < rows.length && rows[lo] <= e.r2) add(e.rec);
    }
    inTime();
  }

  // dirty: formula cells to work out; positions: [sid, r, c] whose values changed.
  const recalc = (dirty, positions) => keeping(() => {
    if (!opts.budget) return settle(dirty, positions);
    if (!within(opts.budget, dirty, positions)) return;
    // the sheet may be lighter now: a few that were never reached get another try (they kept #ERROR! for as long as nothing they read changed)
    missed = missed.filter((rec) => rec.late === true && sheets.get(rec.sid)?.cells.get(rec.key) === rec);
    if (missed.length && missed.length <= 100) within(opts.budget / 4, new Set(missed), []);
  });
  // -> whether it was done within that many ms
  function within(ms, dirty, positions) {
    until = Date.now() + ms; pend = null; doneNow = new Set();
    try { settle(dirty, positions); return true; } catch (e) { if (!(e instanceof Stop)) throw e; giveUp(); return false; } finally { until = opts.until || 0; gathering = false; }
  }
  // out of time: what wasn't worked out yet shows #ERROR!, and stays so (late) until something it reads changes
  let pend = null, doneNow = new Set(), missed = [];
  function giveUp() {
    for (const rec of pend || []) if (!doneNow.has(rec)) { rec.late = "now"; evaluate(rec, null); rec.late = true; missed.push(rec); }
  }
  let settled = 0;      // how many times values were worked out: what leftOut() found holds until the next
  function settle(dirty, positions) {
    settled++;
    all = ALL_STEPS;
    const on = new Set();      // the sheets where something changed
    hides = new Map(); folds = new Map(); answers.clear();
    let forced = new Set();
    for (const rec of ended()) dirty.add(rec);
    for (let pass = 0; pass < 40; pass++) {
      const queue = positions.slice();
      for (const rec of dirty) queue.push([rec.sid, rec.r, rec.c]);
      const add = (rec) => {
        if (dirty.has(rec)) return;
        dirty.add(rec);
        queue.push([rec.sid, rec.r, rec.c]);
        const g = rec.area || rec.want;
        if (g) for (let rr = rec.r; rr <= g.r2; rr++) for (let cc = rec.c; cc <= g.c2; cc++) if (rr !== rec.r || cc !== rec.c) queue.push([rec.sid, rr, cc, rec]);
      };
      // 12,000 sums of a whole column and the 12,000 cells of it written at once: each sum is looked at once, not 12,000 times
      const later = new Map();
      gathering = true;
      for (let i = 0; ; ) {
        for (; i < queue.length; i++) {
          inTime();
          const [sid, r, c, own] = queue[i];
          on.add(sid);
          const found = new Set();
          readersOf(sid, r, c, found, later);
          // a formula whose spill is held up by this cell, or spills over it
          const S = sheets.get(sid);
          for (const a of S?.anchors.get(r >> 8) || []) if (a !== own && over(a, r, c, r, c) && (r !== a.r || c !== a.c)) found.add(a);
          for (const rec of found) add(rec);
        }
        if (!later.size) break;
        for (const { tall, rows } of later.values()) tallReaders(tall, rows, add);
        later.clear();
      }
      gathering = false;
      pend = dirty; doneNow = new Set();
      for (const rec of dirty) {
        // a loop through cells worked out, not written, may be gone: look again
        if (rec.cyc && rec.dyn?.length && pass === 0) { const old = rec.dyn; rec.dyn = null; leave(rec, old); }
        rec.cyc = forced.has(rec);
      }
      const changed = [];
      again = new Set();
      working = dirty;
      for (const rec of order(dirty)) { inTime(); evaluate(rec, changed); doneNow.add(rec); }
      positions = changed;
      dirty = again;
      // still another answer each time: it goes round
      if (pass >= 30) for (const rec of dirty) forced.add(rec);
      if (!changed.length && !dirty.size) {
        if ((dirty = ended()).size) continue;
        // SUBTOTAL went by the rows filters hid before their own cells changed: also one that reads another column only
        let moved = false;
        for (const [sid, was] of totals.size ? new Map([...wentBy, ...hides]) : hides) {
          if (!on.has(sid) && !hides.has(sid)) continue;
          const is = filterHides(sid);
          wentBy.set(sid, is);
          if (is.size !== was.size || [...is].some((r) => !was.has(r))) { hides.set(sid, is); moved = true; }
        }
        if (!moved || pass > 8) return;
        answers.clear();
        dirty = new Set(totals);
      }
    }
  }

  // ---------- changes from the model

  function touch(sid, list) {
    const S = sheets.get(sid);
    if (!S) return rebuild();
    mix = null;
    const cells = model.sheets?.[sid]?.cells || {};
    const dirty = new Set(), positions = [];
    for (const a of list) {
      const p = parseAddr(a);
      if (!p) continue;
      const k = KEY(p.r, p.c);
      const old = S.cells.get(k);
      if (old) {
        if (old.f) unregister(old);
        if (old.area) {
          S.cut = true;
          // its spilled cells are emptied
          for (let r = old.r; r <= old.area.r2; r++) for (let c = old.c; c <= old.area.c2; c++) if (S.spills.get(KEY(r, c)) === old) { S.spills.delete(KEY(r, c)); positions.push([sid, r, c]); }
        }
        unanchor(S, old);
        S.cells.delete(k); priced(S, old, -1);
        if (old.big) S.big = null;
      }
      const raw = cells[a] || cells[addr(p.r, p.c)];
      if (old && (old.area || !raw && (p.r >= S.ownR || p.c >= S.ownC))) S.slack = true;
      if (raw) {
        const rec = makeRec(S, p.r, p.c, raw);
        S.cells.set(k, rec);
        growOwn(S, p.r, p.c);
        if (rec.f) { register(rec); dirty.add(rec); }
      }
      positions.push([sid, p.r, p.c]);
    }
    for (const rec of vols) if (rec.costs < 2e6) dirty.add(rec);      // a heavy one waits for its own cells, or tick()
    recalc(dirty, positions);
  }

  // ---------- what the page and the tools read

  function fmtOf(sid, r, c) {
    const S = sheets.get(sid);
    const rec = S?.cells.get(KEY(r, c));
    if (rec?.raw?.fmt) return rec.raw.fmt;
    if (!rec) {
      const o = S?.spills.get(KEY(r, c));
      return o ? (o.arr?.meta ? metaFmt(o, r, c) : spillFmt(o, c)) : null;
    }
    if (rec.f && rec.arr?.meta) return metaFmt(rec, r, c);
    return rec.f ? (rec.arr ? spillFmt(rec, c) : autoFmt(rec)) : null;
  }
  // Cells listed again (SORT, FILTER, UNIQUE, or a range as it is): each column looks as the one it comes from.
  // Also through TAKE, DROP, SORTBY, VSTACK (as its first), HSTACK (each beside the other) and CHOOSECOLS (by number):
  // =SORT(HSTACK(Year!A9:A23,Year!O9:O23),2,-1) shows the amounts as Year!O does.
  const SAME_COLS = new Set(["SORT", "FILTER", "UNIQUE", "SORTBY", "TAKE", "DROP", "VSTACK"]);
  const PART_FNS = new Set(["TAKE", "DROP", "CHOOSECOLS", "SORTBY"]);
  const written = (n) => (!n || n.t === "blank" ? 0 : n.t === "num" ? n.v : n.t === "neg" && n.a.t === "num" ? -n.a.v : NaN);
  const widthOf = (n, o) => { while (n?.t === "fn" && SAME_COLS.has(n.name) && n.name !== "TAKE" && n.name !== "DROP") n = n.args[0]; const g = n && areaOf(n, o); return g ? g.c2 - g.c1 + 1 : NaN; };
  function colFrom(n, j, o, deep = 0) {
    if (!n || deep > 8 || j < 0) return undefined;
    if (["range", "ref", "name"].includes(n.t)) { const g = areaOf(n, o), at = g ? g.c1 + j : 0; return g && at <= g.c2 ? fmtAtDep({ ...g, c1: at, c2: at }) || null : undefined; }
    if (n.t !== "fn") return undefined;
    if (n.name === "TAKE" || n.name === "DROP") {      // TAKE(x,,-1) starts at the last column, DROP(x,,1) at the second
      const k = written(n.args[2]);
      if (n.name === "TAKE" ? !(k >= 0) : k > 0) j += n.name === "TAKE" ? Math.max(0, widthOf(n.args[0], o) + k) : k;
      return Number.isInteger(j) ? colFrom(n.args[0], j, o, deep + 1) : undefined;
    }
    if (SAME_COLS.has(n.name)) return colFrom(n.args[0], j, o, deep + 1);
    if (n.name === "HSTACK") {
      for (const a of n.args) { const g = ["range", "ref", "name"].includes(a.t) ? areaOf(a, o) : null; if (!g) return undefined; const w = g.c2 - g.c1 + 1; if (j < w) return colFrom(a, j, o, deep + 1); j -= w; }
      return undefined;
    }
    if (n.name === "CHOOSECOLS") { const k = n.args[j + 1]; return k?.t === "num" && k.v >= 1 ? colFrom(n.args[0], k.v - 1, o, deep + 1) : undefined; }
    return undefined;
  }
  function spillFmt(o, c) {
    const f = colFrom(o.ast, c - o.c, o);
    return (f === undefined ? autoFmt(o) : f) || null;
  }
  // a pivot table's formats: its header row, then each column's
  function metaFmt(o, r, c) {
    const m = o.arr.meta, i = c - o.c;
    return (r === o.r ? m.headFmt?.[i] : m.colFmt?.[i]) || null;
  }
  // the formula whose spill holds this cell, or the formula itself when it spills
  function ownerAt(sid, r, c) {
    const S = sheets.get(sid);
    const rec = S?.cells.get(KEY(r, c));
    if (rec) return rec.f && rec.arr ? rec : null;
    return S?.spills.get(KEY(r, c)) || null;
  }
  // A formula with no format of its own takes a date, currency or percent format from the cells its result comes from.
  function autoFmt(rec, depth = 0) {
    if (rec.raw?.fmt) return rec.raw.fmt;
    return rec.ast ? withCents(rec, nodeFmt(rec.ast, rec, depth) || null) : null;
  }
  // Money without cents has them where a bare number it is worked out from does: $4 and 3.5 are $7.50.
  function withCents(rec, f) {
    if (!WHOLE_MONEY.test(f || "") || !Number.isFinite(rec.v) || Number.isInteger(rec.v)) return f;
    const bare = rec.deps.some((d) => {
      const S = sheets.get(d.sid);
      for (let r = d.r1; S && r <= Math.min(d.r2, d.r1 + 50, S.maxR); r++) for (let c = d.c1; c <= Math.min(d.c2, d.c1 + 10, S.maxC); c++) { const p = S.cells.get(KEY(r, c)); if (p && !p.raw.fmt && typeof p.lit === "number" && !Number.isInteger(p.lit)) return true; }
      return false;
    });
    return bare ? f.replace("#,##0", "#,##0.00") : f;
  }
  function nodeFmt(n, rec, depth) {
    const of = (x) => (x ? nodeFmt(x, rec, depth) : undefined);
    const undated = (f) => (dateKind(f) ? null : f);
    const named = n.t === "name" && rec.lets?.get(n.name.toLowerCase());
    if (named) return nodeFmt(named.node, named.rec, depth);
    if (n.t === "ref" || n.t === "range" || n.t === "name") { const g = areaOf(n, rec); return g ? fmtAtDep(g, depth) : null; }
    if (n.t === "bin" && (n.op === "+" || n.op === "-")) return sumFmt(n.op, of(n.a), of(n.b));
    if (n.t === "fn") {
      if (n.name === "LET") {      // each name looks as what it stands for, worked out with the names before it
        let inner = rec;
        for (let i = 0; i + 2 < n.args.length; i += 2) if (n.args[i].t === "name") inner = Object.create(rec, { lets: { value: new Map(inner.lets).set(n.args[i].name.toLowerCase(), { node: n.args[i + 1], rec: inner }) } });
        return nodeFmt(n.args.at(-1), inner, depth);
      }
      if (PART_FNS.has(n.name)) return colFrom(n, 0, rec);
      const { shows, is } = FUNCS[n.name] || {};
      if (is) return nodeFmt({ t: "bin", op: is, a: n.args[0], b: n.args[1] }, rec, depth);      // ADD(A1,B1) shows as A1+B1 does
      if (shows === "money") return `${loc(X.locale).cur}#,##0.00`;
      if (n.name === "GETPIVOTDATA") {
        // the look of its figures, when it has one kind of them
        const g = n.args[1] && areaOf(n.args[1], rec), p = g && X.filledBy({ sheet: g.sid, r1: g.r1, c1: g.c1 });
        return p?.v.meta?.colFmt && ofBook(parsed, p.f).args.filter((x, i) => i % 2 && x.t === "str" && PIVOT_VALUE_KINDS.includes(x.v.toLowerCase())).length === 1 ? p.v.meta.colFmt.at(-1) : null;
      }
      if (shows === "currency") {
        // as the money among its arguments, never as its rate; with no format to go by, an amount is written as one
        const list = (FMT_ARGS[n.name] || ((a) => a))(n.args).map(of), f = mixed(list) ? MIXED : list.find(isMoney) || blend(list);
        return f && !isPercentFormat(f) && !dateKind(f) ? (/0\.0/.test(f) ? f : f.replace("#,##0", "#,##0.00")) : "#,##0.00";      // cents, as in Excel, also on a loan of $80,000
      }
      if (typeof shows === "string") return shows === "percent" ? "0.00%" : shows === "time" ? "h:mm AM/PM" : shows === "datetime" || (shows === "moment" && typeof rec.v === "number" && rec.v % 1) ? `${bookDate()} h:mm AM/PM` : bookDate();
      if (shows) return blend(shows.map((i) => of(n.args[i])));
      if (DATE_FNS.has(n.name)) return dateIn(n, rec, depth) || bookDate();
      if (n.name === "NOW") return `${bookDate()} h:mm AM/PM`;
      if (n.name === "MOD") { const f = of(n.args[0]); return dateKind(f) === "time" ? f : null; }      // a shift past midnight: MOD(end-start,1)
      if (KEEP_FMT_FNS.has(n.name)) {
        const g = lookedUp(n, rec);
        if (g) return fmtAtDep(g, depth);
        const list = (FMT_ARGS[n.name] || ((a) => a))(n.args).map(of), all = blend(list), f = all === MIXED && PICK_FNS.has(n.name) ? pickedFmt(n, rec, depth) : all;
        // one case a date and the other an amount: neither, since which one it is isn't known here
        if (n.name === "SWITCH" && new Set(list.filter((x) => x !== undefined).map(dateKind)).size > 1) return null;
        // times that are added up run past 24 hours
        return (/^SUM/.test(n.name) || (/^(SUBTOTAL|AGGREGATE)$/.test(n.name) && n.args[0]?.v % 100 === 9)) && dateKind(f) === "time" ? elapsedFormat(f) : f;
      }
      if (ROWS_OF_FNS.has(n.name)) return n.name === "INT" ? undated(of(n.args[0])) : of(n.args[0]);
      return TIMES_FNS.has(n.name) ? times(n.args.map((x) => undated(of(x)))) : null;      // a count, a year, a text: no format of its cells
    }
    if (n.t === "neg") return undated(of(n.a));
    if (n.t === "bin") {
      if (n.op === "*") return times([undated(of(n.a)), undated(of(n.b))]);
      if (n.op === "/") return divided(undated(of(n.a)), undated(of(n.b)));
      return n.op === "^" ? null : undefined;      // a comparison says nothing about what it is multiplied with
    }
    return undefined;
  }
  // A date with none to take its look from (=EOMONTH(DATE(2025,2,1),0), =TODAY()) looks like the dates the book has most
  // (28-02-2025 in a book of dd-mm-yyyy), else as the book's language writes one.
  let dateSeen = -1, dateLook = null;
  function bookDate() {
    if (dateSeen !== settled) {
      dateSeen = settled; dateLook = null;
      const count = new Map();
      for (const S of Object.values(model.sheets || {})) for (const raw of Object.values(S?.cells || {})) { const f = raw?.fmt; if (f && dateKind(f) === "date") count.set(f, (count.get(f) || 0) + 1); }
      let most = 0;
      for (const [f, k] of count) if (k > most) { most = k; dateLook = f; }
    }
    return dateLook || loc(X.locale).date;
  }
  // The format of the date a date is worked out from: =EDATE(B3,1), =DATE(YEAR(B3)+1,1,1).
  function dateIn(n, rec, depth) {
    if (n.t === "ref" || n.t === "name") { const f = nodeFmt(n, rec, depth); return dateKind(f) === "date" ? f : null; }
    for (const x of n.t === "bin" ? [n.a, n.b] : n.t === "fn" ? (n.name === "EDATE" || n.name === "EOMONTH" ? n.args.slice(0, 1) : n.args) : []) { const f = x && dateIn(x, rec, depth); if (f) return f; }
    return null;
  }
  // What a sum or a difference shows: a date and a number give a date, two dates a number of days, two times (or two
  // dates with times) the time between them. Else see blend.
  function sumFmt(o, a, b) {
    const ka = dateKind(a), kb = dateKind(b);
    if (!ka && !kb) return blend([a, b]);
    if (o === "-") {
      if (ka && kb) return ka === kb ? elapsedFormat(a, b) : ka === "date" ? a : null;
      return ka ? a : kb === "time" ? b : null;
    }
    if (ka === "date" && kb === "date") return null;
    return ka === "date" || (ka && kb !== "date") ? a : b;
  }
  // The column (or row) of its table that a lookup takes its value from, when the table is a range.
  function lookedUp(n, rec) {
    const [, table, at] = n.name === "INDEX" ? [null, n.args[0], n.args[2]] : n.name === "VLOOKUP" || n.name === "HLOOKUP" ? n.args : [];
    const g = table && at && areaOf(table, rec);
    if (!g) return null;
    // a look at the column's number, in between whatever is being worked out; one that takes long gives no format
    const was = [left, depth, calls, X.here, reading];
    let k;
    X.here = { sheet: rec.sid, r: rec.r, c: rec.c }; left = FEW_STEPS; depth = 0; calls = 0; reading = null;
    try { k = Math.trunc(toNum(scalar(ev(at, rec), X))); } catch (e) { if (e instanceof Stop && left >= 0) throw e; k = 0; } finally { [left, depth, calls, X.here, reading] = was; }
    if (!(k >= 1)) return null;
    return n.name === "HLOOKUP" ? { ...g, r1: g.r1 + k - 1, r2: g.r1 + k - 1 } : { ...g, c1: g.c1 + k - 1, c2: g.c1 + k - 1 };
  }
  // A cell it reads: its own format, else the one the first formula there takes (a few steps deep at most), so
  // =Budget!C5 on another sheet shows $ when C5 is the $ total of $ cells. null: plain numbers; undefined: no numbers. A
  // percent only where no plain number stands among them (a 0 is one of either).
  function fmtAtDep(d, depth = 0) {
    const S = sheets.get(d.sid);
    if (!S) return null;
    if (twoSigns(S, d)) return MIXED;
    // in a book with two currencies what the formulas show is looked at too (B2 is =Jan!C7 in €, B3 =Feb!C7 in $)
    const more = depth < 2 && currencies() > 1;
    let asked = false, out = null, percent = null, plain = false, empty = null;
    const r2 = Math.min(d.r2, d.r1 + 50, S.maxR), c2 = Math.min(d.c2, d.c1 + 10, S.maxC);
    for (let r = d.r1; r <= r2; r++) for (let c = d.c1; c <= c2; c++) {
      const p = S.cells.get(KEY(r, c));
      if (!p) continue;
      const own = p.raw?.fmt;
      let f = own && own !== "General" && own !== "@" ? own : null;
      if (!f && p.f && !own && !p.arr && (more || !out && depth < 4 && !asked)) { asked = true; f = autoFmt(p, depth + 1); if (!f && typeof p.v === "number") plain = true; }
      if (f && !isPercentFormat(f)) {      // an amount without cents: a later one may have them
        if (more && !p.f && typeof p.lit !== "number") { empty ||= f; continue; }      // a cell without an amount has no say
        if (more && out && mixed([out, f])) return MIXED;
        if (!out) out = f; else if (finer(out, f)) { if (!more) return f; out = f; }
        if (!more && !/^(\D ?)?#,##0( \D)?$/.test(out)) return out;
        continue;
      }
      if (f) percent ||= f;
      else if (p.lit && typeof p.lit === "number") plain = true;
    }
    out ||= empty;
    return out || (percent && !plain ? percent : percent || plain ? null : undefined);
  }

  // ---------- what a total leaves out without a word

  // A sum leaves out text in the cells it adds up ("85 cash" under the amounts: from a column's first number on), and a
  // conditional one (SUMIF by category) nets an amount of the other sign from the most it picks (a refund in groceries,
  // income with no rule in Other). Said at every total over them: its own and those of the formulas it reads.
  // -> {text: [{sid, r, c, t}], signs: [{sid, r, c, v, rest}]} (rest: the sign of the most, 1 or -1), or null
  const LO_FNS = new Set(["SUM", "SUMIF", "SUMIFS", "AVERAGE", "AVERAGEIF", "AVERAGEIFS"]);
  const LO_MOST = 40;
  let loMemo = new Map(), loSeen = -1;
  function loRefs(n, rec, out) {
    if (n.sheetTo != null) { for (const sid of spanOf(n) || []) { const g = box(n, sid); out.push(new Ref(sid, g.r1, g.c1, g.r2, g.c2)); } return; }
    const v = ev(n, rec);
    if (isRef(v)) out.push(v);
    else if (Array.isArray(v) && v.refs) for (const row of v) for (const x of row) if (isRef(x)) out.push(x);
  }
  function loCells(g, fn) {
    const S = sheets.get(g.sheet);
    if (!S) return;
    const r2 = Math.min(g.r2, S.maxR), c2 = Math.min(g.c2, S.maxC);
    for (let c = g.c1; c <= c2; c++) for (let r = g.r1; r <= r2; r++) fn(r, c, valueAt(g.sheet, r, c), r - g.r1, c - g.c1);
  }
  // What a SUMIF, or another that adds up by conditions, picks: {at: the range it adds up, picks(row, column in it)}, or null.
  // one: an argument -> the ranges in it.
  function picked(n, one, rec) {
    const ifs = n.name.endsWith("IFS"), sum = one(ifs ? n.args[0] : n.args[2] || n.args[0])[0];
    const pairs = [];
    for (let i = ifs ? 1 : 0; i + 1 < n.args.length && (ifs || i === 0); i += 2) {
      const g = one(n.args[i])[0], cv = ev(n.args[i + 1], rec);
      if (!g) return null;
      const crit = isRef(cv) ? valueAt(cv.sheet, cv.r1, cv.c1) : scalar(cv, X);
      pairs.push({ g, test: criterion(crit, X.locale) });
    }
    if (!sum || !pairs.length) return null;
    return { at: new Ref(sum.sheet, sum.r1, sum.c1, sum.r1 + pairs[0].g.rows - 1, sum.c1 + pairs[0].g.cols - 1), picks: (i, j) => pairs.every((p) => p.test(valueAt(p.g.sheet, p.g.r1 + i, p.g.c1 + j))) };
  }
  // Its format where the amounts it could add up are in two currencies: that of the ones it does.
  const PICK_FNS = new Set(["SUMIF", "SUMIFS", "AVERAGEIF", "AVERAGEIFS", "MAXIFS", "MINIFS"]);
  let pickSeen = -1, pickMemo = new Map();
  function pickedFmt(n, rec, deep) {
    if (pickSeen !== settled) { pickSeen = settled; pickMemo = new Map(); }
    let had = pickMemo.get(n); if (!had) pickMemo.set(n, (had = new Map()));
    if (had.has(rec.sid)) return had.get(rec.sid);
    const was = [left, depth, calls, X.here, reading], said = [];
    let out = MIXED;
    X.here = { sheet: rec.sid, r: rec.r, c: rec.c }; left = FEW_STEPS * 4; depth = 0; calls = 0; reading = null;
    try {
      const from = picked(n, (a) => { const list = []; if (a && a.t !== "blank") loRefs(a, rec, list); return list; }, rec);
      if (!from) return out;
      const { at, picks } = from, S = sheets.get(at.sheet), r2 = Math.min(at.r2, S.maxR), cols = pricedCols(S, at) || new Set();
      const known = (f) => { if (f && !said.includes(f)) said.push(f); };
      for (let c = at.c1; c <= Math.min(at.c2, S.maxC); c++) {
        // of each currency the first one it picks; of formulas that have theirs from what they read, the first 50
        const runs = cols.has(c) ? runsOf(S, c) : [];
        for (const sign of new Set(runs.map((x) => x.sign))) {
          look: for (const x of runs) if (x.sign === sign) for (let r = Math.max(x.from, at.r1); r <= Math.min(x.to, r2); r++) { const p = S.cells.get(KEY(r, c)); if (p?.sign && picks(r - at.r1, c - at.c1)) { known(p.raw.fmt); break look; } }
        }
        for (let r = at.r1, k = 0; !runs.length && r <= r2 && k < 50; r++) { const p = S.cells.get(KEY(r, c)); if (p?.f && typeof p.v === "number" && picks(r - at.r1, c - at.c1)) { k++; known(autoFmt(p, deep + 1)); } }
      }
      if (said.length) out = blend(said) || null;
    } catch (e) { if (e instanceof Stop && left >= 0) throw e; } finally { [left, depth, calls, X.here, reading] = was; }
    had.set(rec.sid, out);
    return out;
  }
  const loText = (v) => typeof v === "string" && v.trim() !== "";
  function leftOut(sid, r, c, busy = new Set()) {
    if (loSeen !== settled) { loMemo = new Map(); loSeen = settled; }
    const k = sid + " " + r + " " + c;
    if (loMemo.has(k)) return loMemo.get(k);
    const rec = sheets.get(sid)?.cells.get(KEY(r, c));
    if (!rec?.ast || busy.has(k)) return null;
    busy.add(k);
    const text = new Map(), signs = new Map(), kids = [];
    const was = [left, depth, calls, X.here, reading];
    X.here = { sheet: sid, r, c }; reading = null;
    try {
      const walk = (n) => {
        if (!n || typeof n !== "object") return;
        if (n.t === "ref" || n.t === "range") { if (n.sheetTo == null) { const g = areaOf(n, rec); if (g) kids.push(new Ref(g.sid, g.r1, g.c1, g.r2, g.c2)); } else loRefs(n, rec, kids); return; }
        if (n.t === "fn" && LO_FNS.has(n.name)) {
          left = FEW_STEPS * 4; depth = 0; calls = 0;
          const one = (a) => { const out = []; if (a && a.t !== "blank") loRefs(a, rec, out); return out; };
          if (n.name === "SUM" || n.name === "AVERAGE") {
            for (const a of n.args) for (const g of one(a)) {
              kids.push(g);
              const seen = new Set();
              loCells(g, (rr, cc, v) => { if (typeof v === "number") seen.add(cc); else if (seen.has(cc) && loText(v)) text.set(g.sheet + " " + rr + " " + cc, { sid: g.sheet, r: rr, c: cc, t: v }); });
            }
          } else {
            const nums = [];
            const from = picked(n, one, rec);
            if (!from) return;
            const { at, picks } = from, S = sheets.get(at.sheet);
            loCells(at, (rr, cc, v, i, j) => {
              if (v == null || (typeof v !== "number" && !loText(v))) return;
              if (!picks(i, j)) return;
              if (S.cells.get(KEY(rr, cc))?.ast) kids.push(new Ref(at.sheet, rr, cc));      // only the ones it picks
              if (typeof v === "number") { if (v) nums.push({ sid: at.sheet, r: rr, c: cc, v }); }
              else text.set(at.sheet + " " + rr + " " + cc, { sid: at.sheet, r: rr, c: cc, t: v });
            });
            const plus = nums.filter((x) => x.v > 0), minus = nums.filter((x) => x.v < 0);
            const few = plus.length < minus.length ? plus : minus.length < plus.length ? minus : [];
            for (const x of few) signs.set(x.sid + " " + x.r + " " + x.c, { ...x, rest: few === plus ? -1 : 1 });
          }
          for (const a of n.args) if (a && a.t !== "ref" && a.t !== "range") walk(a);
          return;
        }
        for (const v of Object.values(n)) if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object" && v.t) walk(v);
      };
      walk(rec.ast);
      // the totals it reads say theirs here too
      for (const g of kids) {
        const S = sheets.get(g.sheet);
        if (!S) continue;
        const r2 = Math.min(g.r2, S.maxR), c2 = Math.min(g.c2, S.maxC);
        if ((r2 - g.r1 + 1) * (c2 - g.c1 + 1) > 20000) continue;
        for (let rr = g.r1; rr <= r2; rr++) for (let cc = g.c1; cc <= c2; cc++) {
          if (!S.cells.get(KEY(rr, cc))?.ast) continue;
          const o = leftOut(g.sheet, rr, cc, busy);
          if (!o) continue;
          for (const x of o.text) if (text.size < LO_MOST) text.set(x.sid + " " + x.r + " " + x.c, x);
          for (const x of o.signs) if (signs.size < LO_MOST) signs.set(x.sid + " " + x.r + " " + x.c, x);
        }
      }
    } catch (e) { if (e instanceof Stop && left >= 0 && until) throw e; } finally { [left, depth, calls, X.here, reading] = was; busy.delete(k); }
    const out = text.size || signs.size ? { text: [...text.values()].slice(0, LO_MOST), signs: [...signs.values()].slice(0, LO_MOST) } : null;
    loMemo.set(k, out);
    return out;
  }

  function show(sid, r, c) {
    const v = valueAt(sid, r, c);
    const fmt = fmtOf(sid, r, c);
    const out = formatValue(v, fmt, X.locale);
    out.fmt = fmt;
    out.value = v;
    const o = ownerAt(sid, r, c);
    if (o && (o.arr?.meta?.bold > r - o.r || o.arr?.meta?.total === r - o.r)) out.bold = true;
    return out;
  }

  // Whether anything shows in a block: by the cells there are, however large the block is. left: {n} cells to look at in
  // all, for whoever asks about many blocks; once they are used up a block counts as one that shows something.
  function showsIn(sid, g, left = { n: Infinity }) {
    const S = sheets.get(sid), seen = (r, c) => { if (--left.n < 0) return true; return valueAt(sid, r, c) != null && show(sid, r, c).text !== ""; };
    if (!S) return false;
    const r2 = Math.min(g.r2, S.maxR), c2 = Math.min(g.c2, S.maxC);
    if ((r2 - g.r1 + 1) * (c2 - g.c1 + 1) <= S.cells.size + S.spills.size) { for (let r = g.r1; r <= r2; r++) for (let c = g.c1; c <= c2; c++) if (seen(r, c)) return true; return false; }
    for (const map of [S.cells, S.spills]) for (const k of map.keys()) {
      const r = Math.floor(k / MAX_COLS), c = k % MAX_COLS;
      if (r >= g.r1 && r <= r2 && c >= g.c1 && c <= c2 ? seen(r, c) : --left.n < 0) return true;
    }
    return false;
  }

  function bounds(sid) {
    const S = sheets.get(sid);
    return S ? { rows: S.maxR + 1, cols: S.maxC + 1 } : { rows: 0, cols: 0 };
  }

  // Work out one formula without keeping it (a conditional format's rule, say); whole: all the rows of an array.
  function evalText(text, sid, r = 0, c = 0, whole = false) {
    let ast;
    try { ast = ofBook(parse, text.startsWith("=") ? text : "=" + text); } catch { return E.ERROR; }
    all = Math.max(all, STEPS);
    const out = together(() => workOut(ast, { sid, r, c }));
    return whole ? out.arr || out.v : out.v;
  }
  // Many of them in a row (a colour rule, cell after cell, as a grid or a page draws them): what they all read, a whole
  // column's average or how often each value is in it, is worked out once for all of them and not again for each.
  function together(fn) {
    if (!reads) { folds = new Map(); hides = new Map(); }
    return keeping(fn);
  }

  rebuild();
  return {
    // The workbook's language, for whoever reads its cells (a chart, a dashboard): how it writes numbers, days and months.
    get locale() { return X.locale; },
    // The tabs whose formulas a change to these tabs can reach: them, and every tab with a formula that reads one of them,
    // and so on. A copy to try a sort on can hold the rest as the values they show.
    sheetsReading(list) {
      const out = new Set(list);
      for (let grew = true; grew;) {
        grew = false;
        for (const S of sheets.values()) {
          if (out.has(S.id)) continue;
          for (const rec of S.cells.values()) if (rec.f && (!rec.ast || [...rec.deps, ...(rec.dyn || [])].some((d) => out.has(d.sid)) || rec.vol)) { out.add(S.id); grew = true; break; }
        }
      }
      return out;
    },
    rebuild, rebuildSheets, newSheets, follow, touch, show, showsIn, bounds, leftOut: (sid, r, c) => leftOut(sid, r, c), leftOutKnown: (sid, r, c) => (loSeen === settled ? loMemo.get(sid + " " + r + " " + c) : undefined), apart, together, evalText, evalAll: (text, sid, r, c) => evalText(text, sid, r, c, true), fmtOf,
    value: valueAt,
    // the cells with letters larger than a row as it comes holds: Map(row -> [[column, size]]), the same Map until they change
    bigIn(sid) {
      const S = sheets.get(sid);
      if (!S) return NO_BIG;
      if (!S.big) { S.big = new Map(); for (const rec of S.cells.values()) if (rec.big && (rec.f || (rec.lit != null && rec.lit !== ""))) { const at = S.big.get(rec.r); if (at) at.push([rec.c, rec.big]); else S.big.set(rec.r, [[rec.c, rec.big]]); } }
      return S.big;
    },
    read: (sid, g) => read(new Ref(sid, g.r1, g.c1, g.r2, g.c2)),
    spillAt(sid, r, c) { const o = sheets.get(sid)?.spills.get(KEY(r, c)); return o ? { r: o.r, c: o.c, f: o.f, area: o.area } : null; },
    isSpill(sid, r, c) { const rec = sheets.get(sid)?.cells.get(KEY(r, c)); return !!rec?.area; },
    // the cells a formula spills into, or would if nothing were in the way: {r2, c2} (0-based, inclusive)
    spillArea(sid, r, c) { const rec = sheets.get(sid)?.cells.get(KEY(r, c)); const g = rec?.area || rec?.want; return g ? { r1: r, c1: c, r2: g.r2, c2: g.c2 } : null; },
    // a pivot table's whole result, as values (rows of the array the formula spills)
    arrayAt(sid, r, c) { const rec = sheets.get(sid)?.cells.get(KEY(r, c)); return rec?.arr || null; },
    // the formulas that read a cell: [{sid, r, c, f}]
    stamp: () => settled,       // another number once any value was worked out again
    sheetId: (name) => byName.get(String(name).toLowerCase()) || null,
    // the formulas that read a cell: [{sid, r, c}]; and the formula in one
    readers(sid, r, c) { const out = new Set(); readersOf(sid, r, c, out); return [...out].filter((x) => x.f).map((x) => ({ sid: x.sid, r: x.r, c: x.c, f: x.f })).sort((a, b) => a.r - b.r || a.c - b.c); },
    formulaAt: (sid, r, c) => sheets.get(sid)?.cells.get(KEY(r, c))?.f || null,
    // the formulas that show #ERROR! as there was no time to work them out (opts.budget): {count, first: {sid, r, c}} or null
    late() {
      let count = 0, first = null;
      for (const S of sheets.values()) for (const rec of S.cells.values()) if (rec.late === true) { count++; if (!first || rec.c < first.c || (rec.c === first.c && rec.r < first.r)) first = { sid: S.id, r: rec.r, c: rec.c }; }
      return count ? { count, first } : null;
    },
    // every cell that shows an error: [{sid, r, c, error, f: its formula, from?: {r, c} when the formula is in another cell}]
    errors() {
      const out = [];
      for (const S of sheets.values()) for (const rec of S.cells.values()) {
        if (!rec.f) continue;
        if (isErr(rec.v)) out.push({ sid: S.id, r: rec.r, c: rec.c, error: rec.v.error, f: rec.f });
        rec.arr?.forEach((row, i) => row.forEach((v, j) => { if ((i || j) && isErr(v)) out.push({ sid: S.id, r: rec.r + i, c: rec.c + j, error: v.error, f: rec.f, from: { r: rec.r, c: rec.c } }); }));
      }
      return out;
    },
    // what every formula gives now: [{sid, r, c, v}]
    results() { const out = []; for (const S of sheets.values()) for (const rec of S.cells.values()) if (rec.f) out.push({ sid: S.id, r: rec.r, c: rec.c, v: rec.v }); return out; },
    formulaCount() { let n = 0; for (const S of sheets.values()) for (const rec of S.cells.values()) if (rec.f) n++; return n; },
    // rows were hidden or a filter set: SUBTOTAL counts others now
    relaid() { const d = new Set(totals); if (d.size) recalc(d, []); },
    tick() { if (vols.size) recalc(new Set(vols), []); },
    setClock(fn) { clock = fn; },
  };
}

export { isErr, E };
