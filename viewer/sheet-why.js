// OpenRender sheets: an error in a cell, in plain words: what is wrong, in which cell it starts, and the likely fix, as ops:
// another formula is tried first, and only offered when the error is gone with it. No DOM, no Node, no language model.
//
//   whyError(engine, model, sid, r, c) -> {code, say, at: {sid, r, c}, here, fixes: [{label, ops, done, more?}]} or null
//     at: the cell the error starts in (here: it is this one); more: the same fix in the cells beside it that hold the same
//     formula, {range, ops}; done: what the cell shows from then on, for the line that says it
import { parse, addr, rangeText, sheetRef, moveFormula, rewriteRefs, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { createEngine } from "./sheet-engine.js";
import { applySheetOps } from "./sheet-ops.js";
import { FUNCS, FUNC_NAMES, noFunction } from "./sheet-funcs.js";
import { amountIn } from "./sheet-read.js";
import { parseInput, isDateFormat } from "./sheet-format.js";

const isErr = (v) => !!v && typeof v === "object" && typeof v.error === "string";
const quoted = (v) => (typeof v === "string" ? `“${v.length > 40 ? v.slice(0, 40) + "…" : v}”` : typeof v === "number" ? String(Number(v.toPrecision(12))) : String(v).toUpperCase());

// How far two words are apart, in letters added, dropped, changed or swapped; more than `most` is most + 1.
export function apart(a, b, most = 3) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let two = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (two && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, two[j - 2] + 1);
      row.push(d); low = Math.min(low, d);
    }
    if (low > most) return most + 1;
    two = prev; prev = row;
  }
  return prev[b.length];
}
// the one of these closest to a word, when it is close enough to have been meant and no other is as close
export function closest(word, list) {
  const w = word.toLowerCase().trim(), most = w.length < 4 ? 1 : w.length < 8 ? 2 : 3;
  let best = null, at = most + 1, twice = false;
  for (const x of list) { const d = apart(w, String(x).toLowerCase().trim(), most); if (d < at) { best = x; at = d; twice = false; } else if (d === at && d <= most && String(x).toLowerCase() !== String(best).toLowerCase()) twice = true; }
  return at <= most && !twice ? best : null;
}
// other programs' and people's words for a function
const MEANT = { AVG: "AVERAGE", MEAN: "AVERAGE", GEM: "AVERAGE", GEMIDDELDE: "AVERAGE", MITTELWERT: "AVERAGE", SOM: "SUM", SUMME: "SUM", SOMME: "SUM", TOTAL: "SUM", ALS: "IF", WENN: "IF", SI: "IF", AANTAL: "COUNT", ANZAHL: "COUNT", CONCATENTATE: "CONCATENATE", SUBSTRING: "MID", LENGTH: "LEN", UCASE: "UPPER", LCASE: "LOWER", ROUNDUPTO: "ROUNDUP", NVL: "IFERROR", ISNULL: "ISBLANK", CEIL: "CEILING", POW: "POWER", STDDEV: "STDEV", "VERT.ZOEKEN": "VLOOKUP", SVERWEIS: "VLOOKUP", RECHERCHEV: "VLOOKUP" };

// A tree as a formula's text again, to work out one part of it; null for a kind that isn't written here.
const PREC = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };
// A reference stays as it was typed (parse's written), its $ signs too: the fix goes for the cells beside it as well.
// plain: without them, for a sentence.
export function textOf(n, { plain = false } = {}) {
  const at = (s) => (s != null ? `${sheetRef(s)}!` : "");
  const typed = (as) => { const k = plain ? as.lastIndexOf("!") + 1 : as.length; return as.slice(0, k) + as.slice(k).replace(/\$/g, ""); };
  const go = (n, p = 0) => {
    switch (n?.t) {
      case "num": return String(n.v);
      case "str": return `"${String(n.v).replace(/"/g, '""')}"`;
      case "bool": return n.v ? "TRUE" : "FALSE";
      case "err": return n.v?.error || String(n.v);
      case "blank": return "";
      case "ref": return n.as ? typed(n.as) : at(n.sheet) + addr(n.r, n.c);
      case "range": return n.as ? typed(n.as) : at(n.sheet) + rangeText(n);
      case "name": return n.name;
      case "group": return `(${go(n.a)})`;
      case "neg": return `-${go(n.a, 6)}`;
      case "pct": return `${go(n.a, 6)}%`;
      case "fn": return `${n.name}(${n.args.map((x) => go(x)).join(",")})`;
      case "bin": { const k = PREC[n.op], s = `${go(n.a, k)}${n.op}${go(n.b, k + 1)}`; return k < p ? `(${s})` : s; }
      default: throw new Error("not written here");
    }
  };
  try { return go(n); } catch { return null; }
}

const LOCAL = new Set(["LET", "LAMBDA", "MAP", "REDUCE", "SCAN", "BYROW", "BYCOL", "MAKEARRAY"]);
const LOOKS = new Set(["VLOOKUP", "HLOOKUP", "XLOOKUP", "MATCH", "XMATCH", "LOOKUP"]);
const MEANS = /^(AVERAGE|AVERAGEA|STDEV|STDEVA|STDEV\.S|STDEV\.P|STDEVP|VAR|VAR\.S|VAR\.P|VARP)$/;

// words: (text, {sid, r, c}) -> {f, say} for a formula typed in words (viewer/sheet-saidbox.js), on the page only
export function whyError(engine, model, sid, r, c, { words = null } = {}) {
  const code = codeAt(engine, sid, r, c);
  if (!code) return null;
  const nameOf = (id) => model.book.sheets.find((s) => s.id === id)?.name || id;
  // where it starts: the cell this one reads the error from, and so on
  let at = { sid, r, c }, steps = 0;
  const been = new Set();
  for (; code !== "#CYCLE!" && steps < 200; steps++) {
    been.add(`${at.sid} ${at.r} ${at.c}`);
    const next = readsFrom(engine, model, at, code, been);
    if (!next) break;
    at = next;
  }
  const own = ownerOf(engine, model, at), here = at.sid === sid && at.r === r && at.c === c;
  const X = { engine, model, at: own, code, nameOf, words, where: (p) => (p.sid === own.sid ? "" : `${sheetRef(nameOf(p.sid))}!`) + addr(p.r, p.c) };
  const f = model.sheets[own.sid]?.cells[addr(own.r, own.c)]?.f;
  let out = null;
  try { out = f ? explain(X, f) : null; } catch { out = null; }
  out ||= { say: PLAIN[code] || "The formula gives an error." };
  const fixes = [];
  // (or: only when none before it worked)
  for (let x of out.fixes || []) {
    if (x.or && fixes.length) continue;
    // nothing, or 0 where another formula would trip over an empty text
    if (x.zero && breaks(X, x.ops) > breaks(X, x.zero.ops)) x = x.zero;
    const done = tried(X, x.ops);
    if (done !== false) fixes.push({ label: x.label, ops: x.ops, done, ...(x.alike ? alike(X, f, x.alike) : {}) });
  }
  return { code, say: out.say, at, here, fixes, ...(out.go ? { go: out.go } : {}) };
}
// the sentence when nothing more can be said
export const PLAIN = {
  "#DIV/0!": "It divides by zero, or by an empty cell.",
  "#NAME?": "It uses a name the sheet doesn't know: check the function's spelling.",
  "#REF!": "It points to a cell, row, column or tab that was deleted.",
  "#VALUE!": "A value of the wrong kind, like text where a number goes.",
  "#N/A": "The lookup found nothing.",
  "#CALC!": "There's nothing to show: no rows are left, or a LAMBDA wasn't given its values.",
  "#NUM!": "A number out of range, or a LAMBDA that calls itself without end.",
  "#SPILL!": "Its result needs the cells below and to the right to be empty.",
  "#CYCLE!": "The formula leads back to its own cell.",
  "#ERROR!": "The formula can't be read: check its brackets, commas and quotes.",
  "#NULL!": "Two ranges that don't meet.",
};

const codeAt = (engine, sid, r, c) => { const v = engine.value(sid, r, c); return isErr(v) ? v.error : null; };
// the cell whose formula fills this one
function ownerOf(engine, model, at) {
  if (model.sheets[at.sid]?.cells[addr(at.r, at.c)]?.f) return at;
  const o = engine.spillAt(at.sid, at.r, at.c);
  return o ? { sid: at.sid, r: o.r, c: o.c } : at;
}
function refsIn(n, out = []) {
  if (!n || typeof n !== "object") return out;
  if (n.t === "ref") out.push({ sheet: n.sheet, r1: n.r, c1: n.c, r2: n.r, c2: n.c });
  else if (n.t === "range") out.push(n);
  for (const k of Object.values(n)) if (Array.isArray(k)) k.flat().forEach((x) => refsIn(x, out)); else if (k && typeof k === "object" && k.t) refsIn(k, out);
  return out;
}
const within = (engine, model, sid, g) => { const id = g.sheet == null ? sid : engine.sheetId(g.sheet); if (!id || !model.sheets[id]) return null; const b = engine.bounds(id); return { sid: id, r1: g.r1, c1: g.c1, r2: Math.min(g.r2, b.rows - 1), c2: Math.min(g.c2, b.cols - 1) }; };
function readsFrom(engine, model, at, code, been) {
  const own = ownerOf(engine, model, at), f = model.sheets[own.sid]?.cells[addr(own.r, own.c)]?.f;
  if (!f) return null;
  let ast;
  try { ast = parse(f); } catch { return null; }
  let left = 60000;
  for (const g0 of refsIn(ast)) {
    const g = within(engine, model, own.sid, g0);
    if (!g) continue;
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
      if (--left < 0) return null;
      if (r === own.r && c === own.c && g.sid === own.sid) continue;
      if (codeAt(engine, g.sid, r, c) === code && !been.has(`${g.sid} ${r} ${c}`)) return { sid: g.sid, r, c };
    }
  }
  return null;
}

// What a fix gives, tried on the tab as it is: the text the cell then shows, or false while it is still an error.
function tried(X, ops) {
  const { engine, model, at } = X, a = addr(at.r, at.c);
  const own = ops.length === 1 && ops[0].op === "cells.set" && ops[0].at === a && ops[0].sheet === at.sid ? ops[0].values[0][0] : null;
  if (typeof own === "string" && own.startsWith("=")) { const v = engine.evalText(own, at.sid, at.r, at.c); return isErr(v) ? (v.error === X.code ? false : v.error) : v == null || v === "" ? "" : quoted(v); }
  return undefined;      // another cell changed: what that does is seen when it is done
}
// How many formulas show an error with a fix that didn't before: tried on a copy of the workbook, or, in one too big for
// that, in the formulas that read the cell by itself.
const SMALL = 20000;
function breaks(X, ops) {
  const { engine, model, at } = X;
  X.size ??= Object.values(model.sheets).reduce((n, S) => n + Object.keys(S.cells).length, 0);
  if (X.size <= SMALL) {
    try {
      const m = structuredClone({ book: model.book, sheets: model.sheets });
      applySheetOps(m, ops, { undo: false });
      return createEngine(m).errors().length;
    } catch { return 0; }
  }
  const v = engine.evalText(ops[0].values[0][0], at.sid, at.r, at.c), lit = typeof v === "number" ? String(v) : `"${String(v ?? "").replace(/"/g, '""')}"`;
  return engine.readers(at.sid, at.r, at.c).slice(0, 50).filter((p) => {
    const f = rewriteRefs(p.f, (t) => (t.kind === "cell" && (t.sheet == null ? p.sid : engine.sheetId(t.sheet)) === at.sid && t.parts[0].r === at.r && t.parts[0].c === at.c ? lit : null));
    return f !== p.f && isErr(engine.evalText(f, p.sid, p.r, p.c));
  }).length;
}
// The cells right over and under this one with the same formula, one row further each.
function alike(X, f, fix) {
  const { model, at } = X, cells = model.sheets[at.sid].cells;
  let r1 = at.r, r2 = at.r;
  const same = (r) => cells[addr(r, at.c)]?.f === moveFormula(f, r - at.r, 0);
  while (r1 > 0 && at.r - r1 < 50000 && same(r1 - 1)) r1--;
  while (r2 - at.r < 50000 && same(r2 + 1)) r2++;
  if (r1 === r2) return {};
  const values = [];
  for (let r = r1; r <= r2; r++) values.push([moveFormula(fix, r - at.r, 0)]);
  return { more: { range: `${addr(r1, at.c)}:${addr(r2, at.c)}`, ops: [{ op: "cells.set", sheet: at.sid, at: addr(r1, at.c), values }] } };
}

function explain(X, f) {
  const { engine, model, at, code } = X;
  const here = addr(at.r, at.c);
  const setF = (label, g, all = true) => ({ label, ops: [{ op: "cells.set", sheet: at.sid, at: here, values: [[g]] }], ...(all ? { alike: g } : {}) });
  const setCell = (label, p, v, fmt) => ({ label, ops: [{ op: "cells.set", sheet: p.sid, at: addr(p.r, p.c), values: [[fmt ? { v, fmt } : v]], ...(typeof v === "string" ? { raw: true } : {}) }] });
  const body = f.slice(1).trim();
  const x = /^#(ERROR!|NAME\?|NULL!)$/.test(code) ? X.words?.(f, at) : null;
  if (x) return { say: `These are words. As a formula it is ${x.say[0].toLowerCase()}${x.say.slice(1)}.`, fixes: [setF(`Use ${/^=[A-Z]+/.exec(x.f)?.[0] || "="}(…)`, x.f, false)] };
  let ast;
  try { ast = parse(f, { written: true }); } catch (e) { return unreadable(X, f, e, setF); }
  if (code === "#SPILL!") return inTheWay(X, f, ast);
  if (code === "#CYCLE!") return roundAndRound(X, f, ast, setF);
  if (code === "#ERROR!") return { say: "It takes too long to work out." };
  const ev = (n) => { const t = textOf(n); return t == null ? undefined : t === "" ? null : engine.evalText(t, at.sid, at.r, at.c); };
  const bad = (n) => { const v = ev(n); return isErr(v) && v.error === code; };
  // the smallest part that gives the error
  let n = ast;
  for (let deep = 0; deep < 60; deep++) {
    if (n.t === "fn" && LOCAL.has(n.name)) break;
    const kids = n.t === "group" || n.t === "neg" || n.t === "pct" ? [n.a] : n.t === "bin" ? [n.a, n.b] : n.t === "fn" ? n.args : [];
    const k = kids.find((x) => x && x.t !== "blank" && x.t !== "ref" && x.t !== "range" && bad(x));
    if (!k) break;
    n = k;
  }
  while (n.t === "group") n = n.a;
  const cellOf = (x) => { while (x?.t === "group") x = x.a; if (x?.t !== "ref") return null; const id = x.sheet == null ? at.sid : engine.sheetId(x.sheet); return id ? { sid: id, r: x.r, c: x.c } : null; };
  const typed = (p) => { const cell = p && model.sheets[p.sid]?.cells[addr(p.r, p.c)]; return !!cell && !cell.f && !engine.isSpill(p.sid, p.r, p.c); };
  const said = (x) => { const p = cellOf(x); return p ? X.where(p) : textOf(x, { plain: true }); };
  // nothing in the cell, with 0 to fall back on (what breaks() asks for)
  const blank = (say, wrap) => ({ ...setF(`Show nothing ${say}`, wrap('""')), zero: setF(`Show 0 ${say}`, wrap("0")) });
  const orNothing = (say) => [blank(say, (v) => `=IFERROR(${body},${v})`)];

  if (code === "#DIV/0!") {
    const by = n.t === "bin" && n.op === "/" ? n.b : n.t === "fn" && /^(MOD|QUOTIENT)$/.test(n.name) ? n.args[1] : null;
    if (by) {
      const p = cellOf(by), v = p && engine.value(p.sid, p.r, p.c), empty = p && (v == null || v === ""), t = said(by);
      if (by.t === "num") return { say: "It divides by 0, and nothing can be divided by 0." };
      return { say: `It divides by ${t}, which is ${empty ? "empty" : "0"}.`, go: p, fixes: [blank(`while ${t} is ${empty ? "empty" : "0"}`, (v) => `=IF(${textOf(by)}=0,${v},${body})`), { ...orNothing("when there's an error")[0], or: true }] };
    }
    if (n.t === "fn" && MEANS.test(n.name)) return { say: `${n.name === "AVERAGE" ? "There are no numbers" : "There are too few numbers"} in ${n.args.map(textOf).filter(Boolean).join(", ")}.`, fixes: orNothing("until there are") };
    if (n.t === "fn" && /^AVERAGEIFS?$/.test(n.name)) return { say: "No row fits what it asks for, so there's nothing to average.", fixes: orNothing("when no row fits") };
    return { say: PLAIN[code], fixes: orNothing("when there's an error") };
  }
  if (code === "#N/A" && n.t === "fn" && LOOKS.has(n.name)) return notFound(X, n, { ev, cellOf, typed, said, setF, setCell, blank, body, f });
  if (code === "#VALUE!") return wrongKind(X, n, { ev, cellOf, typed, setCell });
  if (code === "#NAME?") return noName(X, f, ast, setF);
  if (code === "#REF!") return pointsNowhere(X, f, ast, n, { ev, setF });
  if (code === "#NUM!" && n.t === "fn" && /^(SQRT|LN|LOG|LOG10)$/.test(n.name)) { const v = ev(n.args[0]); if (typeof v === "number" && v <= 0) return { say: `${n.name} needs a number above 0, and ${said(n.args[0])} is ${quoted(v)}.`, go: cellOf(n.args[0]) }; }
  if (code === "#NUM!" && n.t === "fn" && /^(IRR|XIRR|MIRR)$/.test(n.name)) return { say: `${n.name} needs at least one amount paid (below 0) and one received (above 0).` };
  if ((code === "#CALC!" || code === "#N/A") && n.t === "fn" && n.name === "FILTER") return { say: "No row fits what it asks for.", fixes: orNothing("when no row fits") };
  return null;
}

// ---------- a formula that can't be read
function unreadable(X, f, e, setF) {
  const said = /missing \)/.test(e?.message || "") ? "A bracket isn't closed" : null, open = (f.replace(/"(?:[^"]|"")*"/g, "").match(/\(/g) || []).length - (f.replace(/"(?:[^"]|"")*"/g, "").match(/\)/g) || []).length;
  const quotes = (f.match(/"/g) || []).length % 2 === 1;
  const tries = [];
  if (quotes) {
    // where the word ends: at the next comma or bracket, else at the end of the formula
    const q = f.lastIndexOf('"'), stop = f.slice(q + 1).search(/[,;)]/);
    for (const g of [stop > 0 ? `${f.slice(0, q + 1 + stop)}"${f.slice(q + 1 + stop)}` : null, `${f}"`, `${f}")`]) if (g) tries.push(["A quote isn't closed", g, "Close it"]);
  }
  if (open > 0) tries.push([open === 1 ? "A bracket isn't closed" : `${open} brackets aren't closed`, f.replace(/[,;\s]+$/, "") + ")".repeat(open), open === 1 ? "Close it" : "Close them"]);
  if (open < 0) { let g = f; for (let i = open; i < 0; i++) g = g.replace(/\)(?=[^)]*$)/, ""); tries.push([open === -1 ? "There's a bracket too many" : "There are brackets too many", g, "Take it out"]); }
  if (/[“”„]/.test(f)) tries.push(["It has curly quotes, and a formula needs straight ones", f.replace(/[“”„]/g, '"'), "Make them straight"]);
  if (/[-+*/&,^]\s*$/.test(f)) tries.push(["It ends in the middle", f.replace(/[-+*/&,^\s]+$/, ""), "Leave the end off"]);
  for (const [say, g, label] of tries) { try { parse(g); } catch { continue; } return { say: `${say}.`, fixes: [setF(label, g, false)] }; }
  return { say: said ? `${said}.` : PLAIN["#ERROR!"] };
}

// ---------- a lookup that found nothing
function notFound(X, n, { ev, cellOf, typed, said, setF, setCell, blank, body, f }) {
  const { engine, at, model } = X, p = cellOf(n.args[0]), want = p ? engine.value(p.sid, p.r, p.c) : ev(n.args[0]);
  let t = n.args[1];
  while (t?.t === "group") t = t.a;
  const g = t?.t === "range" || t?.t === "ref" ? within(engine, model, at.sid, t.t === "ref" ? { sheet: t.sheet, r1: t.r, c1: t.c, r2: t.r, c2: t.c } : t) : null;
  const orWord = { ...setF("Show “Not found” instead", `=IFNA(${body},"Not found")`), zero: setF("Show 0 instead", `=IFNA(${body},0)`) };
  if (want == null || want === "") return { say: `${said(n.args[0])}, what it looks for, is empty.`, go: p, fixes: [blank(`while ${said(n.args[0])} is empty`, (v) => `=IF(${textOf(n.args[0])}="",${v},${body})`)] };
  if (!g || isErr(want) || typeof want === "boolean") return { say: `${quoted(want)} isn't there.`, fixes: [orWord] };
  // the row or column it looks in
  const across = n.name === "HLOOKUP" || (n.name !== "VLOOKUP" && g.r1 === g.r2 && g.c2 > g.c1), list = [];
  if (across) for (let c = g.c1; c <= g.c2 && list.length < 60000; c++) list.push({ sid: g.sid, r: g.r1, c, v: engine.value(g.sid, g.r1, c) });
  else for (let r = g.r1; r <= g.r2 && list.length < 60000; r++) list.push({ sid: g.sid, r, c: g.c1, v: engine.value(g.sid, r, g.c1) });
  const place = `${g.sid === at.sid ? "" : `${sheetRef(X.nameOf(g.sid))}!`}${across ? rangeText({ ...t, r2: t.r1 ?? t.r, r1: t.r1 ?? t.r, c1: t.c1 ?? t.c, c2: t.c2 ?? t.c }) : rangeText({ r1: t.r1 ?? t.r, r2: t.r2 ?? t.r, c1: t.c1 ?? t.c, c2: t.c1 ?? t.c })}`;
  const have = list.filter((x) => x.v != null && x.v !== "" && !isErr(x.v));
  if (!have.length) return { say: `${place}, where it looks, is empty.`, go: { sid: g.sid, r: g.r1, c: g.c1 }, fixes: [orWord] };
  const norm = (v) => String(v).replace(/[\s\u00a0]+/g, " ").trim().toLowerCase();
  // the word itself is there (a lookup doesn't tell Fig from fig): nothing is wrong with how it's written
  const itself = have.find((x) => (typeof want === "string" ? typeof x.v === "string" && x.v.toLowerCase() === want.toLowerCase() : x.v === want));
  // a number here, the same digits as text there, or the other way round
  if (typeof want === "number") {
    const as = have.find((x) => typeof x.v === "string" && (norm(x.v) === String(want) || Number(norm(x.v)) === want));
    if (as) { const g2 = instead(f, n, 0, `${textOf(n.args[0])}&""`); return { say: `It looks for the number ${quoted(want)}, and ${X.where(as)} has it as text.`, go: as, fixes: [...(g2 ? [setF("Look for it as text", g2)] : []), orWord] }; }
  } else if (!itself) {
    const num = want.trim() !== "" && Number.isFinite(Number(want.trim())) ? Number(want.trim()) : null, as = num != null && have.find((x) => x.v === num);
    if (as) { const g2 = instead(f, n, 0, `VALUE(${textOf(n.args[0])})`); return { say: `${said(n.args[0])} is ${quoted(want)} as text, and ${X.where(as)} has it as a number.`, go: as, fixes: [...(typed(p) ? [setCell(`Make ${X.where(p)} a number`, p, num)] : g2 ? [setF("Look for it as a number", g2)] : []), orWord] }; }
    // only a space apart
    const near = have.find((x) => typeof x.v === "string" && norm(x.v) === norm(want));
    if (near) {
      const there = near.v !== near.v.replace(/[\s\u00a0]+/g, " ").trim(), one = there ? near : p;
      return { say: `${X.where(there ? near : p || near)} has a space ${/^[\s\u00a0]/.test(there ? near.v : want) ? "in front of" : "after"} ${quoted((there ? near.v : want).trim())}, so the two aren't the same.`, go: one, fixes: [...(one && typed(one) ? [setCell("Take the space off", one, String(there ? near.v : want).replace(/[\s\u00a0]+/g, " ").trim())] : []), orWord] };
    }
    const like = closest(want, [...new Set(have.map((x) => x.v).filter((v) => typeof v === "string"))]);
    if (like != null) { const q = have.find((x) => x.v === like); return { say: `${quoted(want)} isn't in ${place}. ${quoted(like)} is, in ${X.where(q)}.`, go: q, fixes: [...(typed(p) ? [setCell(`Make ${X.where(p)} ${quoted(like)}`, p, like)] : []), orWord] }; }
  }
  // the nearest smaller one was asked for, in a list that isn't in order, and the word itself is there
  if (itself) { const i = n.name === "VLOOKUP" || n.name === "HLOOKUP" ? 3 : n.name === "MATCH" ? 2 : -1, g2 = i > 0 && instead(f, n, i, i === 3 ? "FALSE" : "0"); return { say: `${quoted(want)} is in ${X.where(itself)}, but the formula goes through ${place} as if it were in order.`, go: itself, fixes: [...(g2 ? [setF("Look for the exact one", g2)] : []), orWord] }; }
  return { say: `${quoted(want)} isn't in ${place}.`, go: { sid: g.sid, r: g.r1, c: g.c1 }, fixes: [orWord] };
}
// The formula with argument i of this function written otherwise; null when its text can't be found again in it.
function instead(f, n, i, to) {
  const args = n.args.map((x) => textOf(x));
  if (args.some((x) => x == null)) return null;
  while (args.length < i) args.push("");
  const flat = (s) => s.replace(/\$/g, "").replace(/\s+/g, "").toUpperCase(), want = flat(textOf(n));
  // the function's own words in the formula, from its name to its closing bracket
  for (const m of f.matchAll(new RegExp(`\\b${n.name.replace(/\./g, "\\.")}\\s*\\(`, "gi"))) {
    let depth = 0, q = false, k = m.index + m[0].length - 1;
    const cuts = [k];
    for (; k < f.length; k++) {
      const ch = f[k];
      if (ch === '"') q = !q;
      else if (!q && (ch === "(" || ch === "{")) depth++;
      else if (!q && (ch === ")" || ch === "}")) { if (--depth === 0) break; }
      else if (!q && ch === "," && depth === 1) cuts.push(k);
    }
    if (flat(f.slice(m.index, k + 1)) !== want) continue;
    cuts.push(k);
    const parts = cuts.slice(0, -1).map((c, j) => f.slice(c + 1, cuts[j + 1]));
    while (parts.length < i) parts.push("");
    parts[i] = to;
    return `${f.slice(0, cuts[0] + 1)}${parts.join(",")}${f.slice(k)}`;
  }
  return null;
}

// ---------- text where a number goes
function wrongKind(X, n, { ev, cellOf, typed, setCell }) {
  const { engine, model, at } = X, doing = { "+": "added up", "-": "subtracted", "*": "multiplied", "/": "divided", "^": "raised" };
  const parts = n.t === "bin" && doing[n.op] ? [n.a, n.b] : n.t === "neg" || n.t === "pct" ? [n.a] : [];
  for (const x of parts) {
    const v = ev(x), p = cellOf(x);
    if (typeof v !== "string") continue;
    if (!p) return { say: `${quoted(v)} isn't a number, so it can't be ${doing[n.op] || "counted with"}.` };
    const word = X.where(p), can = doing[n.op] || "counted with";
    if (!v.trim()) return { say: `${word} looks empty, but holds ${v ? "a space" : "an empty text"}.`, go: p, fixes: typed(p) ? [{ label: `Empty ${word}`, ops: [{ op: "cells.clear", sheet: p.sid, range: addr(p.r, p.c) }] }] : [] };
    const cell = model.sheets[p.sid].cells[addr(p.r, p.c)], locale = model.book.locale || "en-US";
    const m = /^\s*([-+]?\d[\d.,\s\u00a0]*?)\s*([a-zA-Z%µ²³°/]{1,12}\.?)\s*$/.exec(v), read = numberIn(v, locale), unit = read == null && m ? numberIn(m[1], locale) : null;
    const fixes = !typed(p) ? [] : read != null ? [setCell(`Make ${word} the number ${quoted(read)}`, p, read)] : unit != null ? [setCell(`Make it ${quoted(unit)}, shown as ${v.trim()}`, p, unit, `${/[.,]\d+$/.test(m[1]) ? `0.${"0".repeat(/[.,](\d+)$/.exec(m[1])[1].length)}` : "0"}" ${m[2]}"`)] : [];
    return { say: `${word} holds ${quoted(v)}, which is text, so it can't be ${can}.`, go: p, fixes: cell ? fixes : [] };
  }
  if (n.t === "fn" && /^(VALUE|DATEVALUE|TIMEVALUE|NUMBERVALUE)$/.test(n.name)) { const v = ev(n.args[0]); if (typeof v === "string") return { say: `${v ? quoted(v) : "An empty text"} can't be read as a ${n.name === "DATEVALUE" ? "date" : n.name === "TIMEVALUE" ? "time" : "number"}.`, go: cellOf(n.args[0]) }; }
  // the first text among what a sum of products reads
  for (const g0 of refsIn(n)) {
    const g = within(engine, model, at.sid, g0);
    if (!g || g0.r1 === g0.r2 && g0.c1 === g0.c2) continue;
    for (let r = g.r1, k = 0; r <= g.r2 && k < 60000; r++) for (let c = g.c1; c <= g.c2; c++, k++) { const v = engine.value(g.sid, r, c); if (typeof v === "string" && v !== "" && n.name === "SUMPRODUCT") return { say: `${X.where({ sid: g.sid, r, c })} holds ${quoted(v)}, which is text, and SUMPRODUCT counts with numbers.`, go: { sid: g.sid, r, c } }; }
  }
  return null;
}
function numberIn(t, locale) {
  const read = amountIn(t, locale) || parseInput(String(t).trim(), locale);
  if (typeof read?.v === "number" && !isDateFormat(read.fmt)) return read.v;
  const s = String(t).replace(/[\s\u00a0]/g, "");
  return /^[-+]?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

// ---------- a name that isn't there
function noName(X, f, ast, setF) {
  const { model, engine } = X, names = Object.keys(model.book.names || {}), low = new Set(names.map((x) => x.toLowerCase()));
  let fn = null, word = null;
  const look = (n) => {
    if (!n || typeof n !== "object" || fn || word) return;
    if (n.t === "fn" && !FUNCS[n.name] && !FUNC_NAMES.includes(n.name) && !low.has(n.name.toLowerCase())) { fn = n.name; return; }
    if (n.t === "name" && !low.has(n.name.toLowerCase())) { word = n.name; return; }
    if (n.t === "fn" && LOCAL.has(n.name)) return;
    for (const k of Object.values(n)) if (Array.isArray(k)) k.flat().forEach(look); else if (k?.t) look(k);
  };
  look(ast);
  const change = (from, to) => f.split(/("(?:[^"]|"")*")/).map((s, i) => (i % 2 ? s : s.replace(new RegExp(`(?<![\\w.])${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w.])`, "gi"), to))).join("");
  if (fn) {
    // one that can't be here (IMPORTRANGE, IMAGE) says what to do instead; one of another program's, which it is here
    const told = noFunction(fn);
    if (/ isn't here: /.test(told)) return { say: told };
    const like = MEANT[fn] || closest(fn, FUNC_NAMES) || /Did you mean (\S+)\?/.exec(told)?.[1];
    return { say: `There's no function called ${fn}.${like ? ` ${like} is one.` : ""}`, fixes: like ? [setF(`Make it ${like}`, change(fn, like))] : [] };
  }
  if (word) {
    const like = closest(word, [...names, ...model.book.sheets.map((s) => s.name)].filter((x) => names.includes(x)));
    return { say: `${word} isn't a name here. Words in a formula go between quotes.`, fixes: [...(like ? [setF(`Make it ${like}`, change(word, like))] : []), setF(`Put quotes around it`, change(word, `"${word}"`))].slice(0, 2) };
  }
  return null;
}

// ---------- a place that isn't there
function pointsNowhere(X, f, ast, n, { ev, setF }) {
  const { model, engine } = X;
  if (/#REF!/.test(f)) return { say: "A cell, row, column or tab it read was deleted." };
  const gone = refsIn(ast).find((g) => g.sheet != null && !engine.sheetId(g.sheet));
  if (gone) {
    const like = closest(gone.sheet, model.book.sheets.map((s) => s.name)), from = sheetRef(gone.sheet), to = like && sheetRef(like);
    return { say: `There's no tab called “${gone.sheet}”.`, fixes: like ? [setF(`Read from “${like}”`, f.split(`${from}!`).join(`${to}!`).split(`'${gone.sheet}'!`).join(`${to}!`))] : [] };
  }
  if (n.t === "fn" && /^(VLOOKUP|HLOOKUP|INDEX)$/.test(n.name)) {
    const t = n.args[n.name === "INDEX" ? 0 : 1], k = ev(n.args[n.name === "INDEX" ? 1 : 2]);
    if (t?.t === "range" && typeof k === "number") {
      const cols = t.c2 - t.c1 + 1, rows = t.r2 - t.r1 + 1, what = n.name === "VLOOKUP" ? ["column", cols] : ["row", rows];
      if (k > what[1]) return { say: `It asks for ${what[0]} ${k} of ${textOf(t, { plain: true })}, which has ${what[1]}.` };
    }
  }
  return null;
}

// ---------- a list with no room
function inTheWay(X, f, ast) {
  const { engine, model, at } = X, g = engine.spillArea(at.sid, at.r, at.c);
  if (!g) return null;
  const S = model.sheets[at.sid], held = [];
  const b = engine.bounds(at.sid);
  for (let r = g.r1; r <= Math.min(g.r2, b.rows - 1) && held.length < 200; r++) for (let c = g.c1; c <= Math.min(g.c2, b.cols - 1); c++) { if (r === at.r && c === at.c) continue; const x = S.cells[addr(r, c)]; if (x && (x.f || (x.v != null && x.v !== ""))) held.push({ sid: at.sid, r, c, v: engine.value(at.sid, r, c) }); }
  const size = `${g.r2 - g.r1 + 1} ${g.r2 === g.r1 ? "row" : "rows"}${g.c2 > g.c1 ? ` and ${g.c2 - g.c1 + 1} columns` : ""}`;
  if (!held.length) return { say: g.r2 >= MAX_ROWS || g.c2 >= MAX_COLS ? "Its result goes past the end of the sheet." : `Its result takes ${size}, and there's no room for them here: merged cells, a table or another list is in the way.` };
  const one = held[0], n = held.length;
  return { say: `Its result takes ${size}, and ${n === 1 ? `${addr(one.r, one.c)} is in the way: it holds ${quoted(isErr(one.v) ? one.v.error : one.v)}` : `${n === 200 ? "200 or more" : n} cells are in the way, ${addr(one.r, one.c)} first`}.`, go: one };
}

// ---------- a formula that reads itself
function roundAndRound(X, f, ast, setF) {
  const { engine, model, at } = X, a = addr(at.r, at.c);
  const self = refsIn(ast).find((g0) => { const g = g0.sheet == null || engine.sheetId(g0.sheet) === at.sid; return g && at.r >= g0.r1 && at.r <= g0.r2 && at.c >= g0.c1 && at.c <= g0.c2; });
  if (self) {
    if (self.r1 === self.r2 && self.c1 === self.c2) return { say: `The formula in ${a} reads ${a} itself.` };
    // the total under (or beside) what it adds up: up to the cell before it
    const cut = self.c1 === self.c2 && self.r2 === at.r ? { ...self, r2: at.r - 1 } : self.r1 === self.r2 && self.c2 === at.c ? { ...self, c2: at.c - 1 } : null;
    const from = rangeText(self), to = cut && rangeText(cut);
    const g = to && f.replace(new RegExp(from.split(":").map((x) => x.replace(/([A-Z]+)(\d+)/, "\\$?$1\\$?$2")).join("\\s*:\\s*"), "i"), to);
    return { say: `${a} is in ${from}, which it counts itself, so it never gets done.`, fixes: g && g !== f ? [setF(`Count ${to}`, g, false)] : [] };
  }
  // through other cells, the shortest way round
  const key = (p) => `${p.sid} ${p.r} ${p.c}`, from = new Map([[key(at), null]]), queue = [at];
  for (let i = 0; i < queue.length && i < 5000; i++) {
    const p = queue[i], t = model.sheets[p.sid]?.cells[addr(p.r, p.c)]?.f;
    let tree;
    try { tree = t && parse(t); } catch { continue; }
    for (const g0 of tree ? refsIn(tree) : []) {
      const g = within(engine, model, p.sid, g0);
      if (!g || (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 20000) continue;
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
        const q = { sid: g.sid, r, c };
        if (key(q) === key(at)) { const way = []; for (let x = p; x; x = from.get(key(x))) way.unshift(X.where(x)); return { say: `${way.map((x, i) => `${x} reads ${way[i + 1] || X.where(at)}`).slice(0, 4).join(", ")}${way.length > 4 ? ", and so on" : ""}: they go round and round.`, go: p }; }
        if (!from.has(key(q)) && model.sheets[q.sid].cells[addr(r, c)]?.f) { from.set(key(q), p); queue.push(q); }
      }
    }
  }
  return null;
}
