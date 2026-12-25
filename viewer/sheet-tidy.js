// What's off in a sheet that came from a file, and the fixes, each a set of ops the page applies as one step that one
// Undo takes back. Nothing here changes anything by itself.
//
//   findIssues(model, sid, value, {locale}) -> [{kind, text, label, ops, cells}]   only what is there:
//     repeats  rows that are there twice (every cell the same as an earlier row): Remove the repeats
//     spaces   words with spaces before or after them ("Utrecht "): Take them off
//     text     numbers kept as text in a column of numbers ("120" written as words): Make them numbers
//     twoways  1.234 or 1,234 kept as text where nothing in the column says which mark is the decimal one: a choice,
//              read as thousands or as decimals (choices: [{label, ops}] in place of label and ops)
//     total    a total typed as a number under a column of numbers, which won't follow when a number above changes:
//              Make it a sum
//     names    one name written more ways than one in a column of names ("north" beside North, "WEST", "N."): Write
//              them one way, the way most cells do
//     dates    a date kept as text in a column of dates ("28-03-2026"): Make it a date, read as the column writes days
//   issueSteps(the same)   a generator of the same work in short pieces, its return value the list: for a big sheet on the
//                          page, which goes on between them
//   An issue whose fix changes a typed total, or what one should say, has warn: the words to ask with first.
//   repeatsIn(model, sid, g, value, cols)  the rows of g that repeat an earlier one in the columns cols: Remove duplicates
//   splitPlan(model, sid, g, value, sep)   Split into columns: the column of g cut at sep (or the one most cells have)
// The page asks before a fix that would change a formula's value (sheet-sort.js valueChanges says which).
import { parseInput, isDateFormat, formatValue, textDay, readsAsDay, LOCALES, loc } from "./sheet-format.js";
import { proof, bare, NUMBER, amountIn, asWritten } from "./sheet-read.js";
import { addr, rangeText, colName } from "./sheet-formula.js";
import { linesOf } from "./sheet-lines.js";

const empty = (v) => v == null || v === "";
// Words that only look like a number, and stay words: a leading zero or a + (0612345678, 000123, 01234, +31 6...), digits
// apart with spaces, 1.234 or 1,234 (a thousand, or one and a bit), a date that could be day or month first (03-04-2026).
const either = (t) => { const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}$/.exec(t); return !!m && +m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2]; };
// words written back as the words they are: with ' when typing them would make a number, a date or a formula of them
const asWords = (t, locale) => { const p = parseInput(t, locale); return p.v === t && !p.f ? t : `'${t}`; };
export const keepsText = (t) => either(t) || /^[+(]|^-?0\d/.test(t) || /\d\s+\d/.test(t) || /^[+-]?\d{1,3}[.,]\d{3}$/.test(t);
export const count = (n) => n.toLocaleString("en-US");
const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

// The used block of a tab: from A1 to the last row and column with something in them.
export function usedBlock(model, sid) {
  let r2 = -1, c2 = -1;
  for (const a of Object.keys(model.sheets[sid]?.cells || {})) {
    const m = /^([A-Z]+)(\d+)$/.exec(a);
    if (!m) continue;
    let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
    r2 = Math.max(r2, Number(m[2]) - 1); c2 = Math.max(c2, c - 1);
  }
  return r2 < 0 ? null : { r1: 0, c1: 0, r2, c2 };
}

// rows.delete ops for these rows, from the bottom up, rows next to each other in one op
export function deleteRows(sid, rows) {
  const list = [...new Set(rows)].sort((a, b) => b - a), ops = [];
  for (let i = 0; i < list.length;) {
    let j = i; while (j + 1 < list.length && list[j + 1] === list[j] - 1) j++;
    ops.push({ op: "rows.delete", sheet: sid, at: String(list[j] + 1), count: j - i + 1 });
    i = j + 1;
  }
  return ops;
}

// The rows of g (under its names) that repeat an earlier row, judged by the columns cols (all of g's by default) and by
// what their cells hold, a formula by what it comes to: Anna and anna are the same, 1 and the text 1 are not. Rows with
// nothing in them don't count, nor those that only show what a formula above spreads over them. listed: a list's own rows
// only, not its totals nor the formulas filled down under it.
export function repeatsIn(model, sid, g, value, cols = null) { return drain(repeatSteps(model, sid, g, value, cols)); }
const drain = (steps) => { for (;;) { const x = steps.next(); if (x.done) return x.value; } };
const PIECE = 1500;       // rows between two pieces
const heldAs = (v) => JSON.stringify(typeof v === "string" ? v.toLowerCase() : typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(15)) : v ?? "");
function* repeatSteps(model, sid, g, value, cols = null, L = null, listed = false) {
  const S = model.sheets[sid]; L ||= linesOf(S, g, value, true);
  const from = L.head != null ? L.head + 1 : g.r1;
  const by = cols || Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => g.c1 + i);
  const seen = new Map(), out = [], sums = new Set(listed ? L.totals || [] : []);
  for (let r = from; r <= g.r2; r++) {
    if (!((r - from + 1) % PIECE)) yield;
    if (sums.has(r)) continue;
    let own = false;
    const cells = by.map((c) => { const cell = S.cells[addr(r, c)], v = value(r, c); if (cell && !empty(v) && !(listed && cell.f)) own = true; return heldAs(v); });
    if (!own) continue;
    const k = cells.join("\u0001");
    if (seen.has(k)) out.push({ r, first: seen.get(k) }); else seen.set(k, r);
  }
  return out;
}

export function findIssues(model, sid, value, opt) { return drain(issueSteps(model, sid, value, opt)); }
export function* issueSteps(model, sid, value, { locale = model.book?.locale } = {}) {
  const S = model.sheets[sid], g = usedBlock(model, sid);
  if (!S || !g) return [];
  const out = [], L = linesOf(S, g, value, true), from = L.head != null ? L.head + 1 : g.r1;

  yield;
  const reps = yield* repeatSteps(model, sid, g, value, null, L, true);
  yield;
  if (reps.length) out.push({ kind: "repeats", text: `${reps.length === 1 ? "A row is" : `${count(reps.length)} rows are`} there twice (row ${reps.slice(0, 3).map((x) => x.r + 1).join(", ")}${reps.length > 3 ? "…" : ""})`, label: reps.length === 1 ? "Remove it" : "Remove them", cells: reps.map((x) => x.r), ops: deleteRows(sid, reps.map((x) => x.r)) });

  const spaced = [];
  for (const [a, cell] of Object.entries(S.cells)) if (!cell.f && typeof cell.v === "string" && cell.v.trim() && cell.v !== cell.v.trim()) spaced.push([a, cell]);
  if (spaced.length) out.push({ kind: "spaces", text: `Spaces around the words in ${plural(spaced.length, "cell")} (“${spaced[0][1].v}”)`, label: "Take them off", cells: spaced.map(([a]) => a), ops: spaced.map(([a, cell]) => ({ op: "cells.set", sheet: sid, at: a, values: [[asWords(cell.v.trim(), locale)]] })) });

  // one name written more ways than one, in a column of names that come back (a region a row): "north" and "WEST" beside
  // North and West, "N." for North when it is the one name that starts so. The way most cells write it stays; spaces
  // around a word are the spaces fix's.
  const same = (t) => t.trim().replace(/\s+/g, " ").toLowerCase(), looks = (t) => (/^\p{Lu}/u.test(t) && t !== t.toUpperCase() ? 1 : 0);
  const renamed = [], totalRows = new Set(L.totals || []), into = (list, more) => { for (const x of more) list.push(x); };
  for (let c = g.c1; c <= g.c2; c++) {
    const cells = [];
    for (let r = from; r <= g.r2; r++) { if (!((r - from + 1) % (PIECE * 5))) yield; if (totalRows.has(r)) continue; const cell = S.cells[addr(r, c)]; if (cell && !cell.f && typeof cell.v === "string" && cell.v.trim()) cells.push({ a: addr(r, c), v: cell.v }); }
    const by = new Map();
    for (const x of cells) { const k = same(x.v), was = by.get(k); if (was) was.push(x); else by.set(k, [x]); }
    if (cells.length < 4 || by.size * 2 > cells.length || by.size > 40) continue;       // free text, not names that come back
    const main = new Map();
    for (const [k, xs] of by) { const n = new Map(); for (const x of xs) n.set(x.v.trim(), (n.get(x.v.trim()) || 0) + 1); main.set(k, [...n].sort((a, b) => b[1] - a[1] || looks(b[0]) - looks(a[0]))[0][0]); }
    for (const [k, xs] of [...by]) {
      const m = /^(\p{L}{1,4})(\.?)$/u.exec(k);
      if (!m || xs.length > 2 || (!m[2] && k.length > 1)) continue;
      const long = [...by.keys()].filter((o) => o !== k && o.startsWith(m[1]) && by.get(o).length > xs.length);
      if (long.length === 1) { for (const x of xs) renamed.push({ ...x, to: main.get(long[0]) }); by.delete(k); }
    }
    for (const [k, xs] of by) for (const x of xs) if (x.v.trim() === x.v && x.v !== main.get(k)) renamed.push({ ...x, to: main.get(k) });
  }
  if (renamed.length) {
    const ways = [...new Map(renamed.map((x) => [x.v, `“${x.v}” for ${x.to}`])).values()];
    // asked first, always: what each cell becomes changes what counts together
    const becomes = renamed.slice(0, 3).map((x) => `“${x.v}” (${x.a}) becomes ${x.to}`).join(", ") + (renamed.length > 3 ? `, and ${count(renamed.length - 3)} more` : "");
    out.push({ kind: "names", warn: becomes, text: `${renamed.length === 1 ? "A name is" : `${count(renamed.length)} names are`} written another way than the rest of their column (${ways.slice(0, 3).join(", ")}${ways.length > 3 ? "…" : ""}), so ${renamed.length === 1 ? "it counts" : "they count"} apart`, label: "Write them one way", cells: renamed.map((x) => x.a), ops: renamed.map((x) => ({ op: "cells.set", sheet: sid, at: x.a, values: [[asWords(x.to, locale)]] })) });
  }

  // a typed total: a row that says total, with a plain number under a column of numbers (what it reads and adds up to)
  const show = (v, fmt) => formatValue(v, fmt, locale).text;
  const typed = [];
  for (const r of totalRows) {
    if (r <= from) continue;
    for (let c = g.c1; c <= g.c2; c++) {
      const cell = S.cells[addr(r, c)];
      if (!cell || cell.f || typeof cell.v !== "number") continue;
      let top = r - 1, n = 0, sum = 0;
      while (top >= from && !totalRows.has(top)) { const v = value(top, c); if (typeof v === "number") { n++; sum += v; } top--; }
      if (n >= 2) typed.push({ r, c, a: addr(r, c), says: cell.v, sum, top: top + 1, fmt: cell.fmt, label: String(value(r, g.c1) ?? "").trim() || "Total" });
    }
  }
  const near = (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a));
  // what removing these rows does to a typed total that counts them: it still says what it said
  const totalsAfter = (rows) => typed.flatMap((t) => {
    const out = rows.filter((r) => r >= t.top && r < t.r).reduce((x, r) => { const v = value(r, t.c); return typeof v === "number" ? x + v : x; }, 0);
    return out ? [`“${t.label}” (${t.a}) is typed, so it will still say ${show(t.says, t.fmt)} while the rows above add up to ${show(t.sum - out, t.fmt)}`] : [];
  });
  if (out[0]?.kind === "repeats") { const w = totalsAfter(out[0].cells); if (w.length) out[0].warn = w.join("; "); }

  // a column whose data are mostly numbers, with some written as text. Never what only looks like a number: a leading
  // zero (0612345678, 000123, 01234) or a + is a phone number, an id or a postcode; digits apart with spaces are one too;
  // nor a column named as codes. Each is read the way its column writes numbers (12,50 proves a decimal comma, 1,234.50
  // a decimal point): 1.234 in a column of 12,50 is 1234. Where nothing proves it, 1.234 and 1,234 are a question.
  const asText = [], twoWays = [], CODES = /phone|tel|mobile|gsm|postcode|post code|zip|code|\bid\b|\bnr\b|number|nummer|sku|iban|account|rekening|kvk|btw|vat/i;
  const byMark = (mark) => (mark === loc(locale).dec ? locale : Object.keys(LOCALES).find((l) => loc(l).dec === mark));
  // A tab may hold more lists under each other: the rows further down that name columns too, words only and two of them at
  // least, after an empty row or a title alone in its row. (A word alone in its row, Running costs, is a part of the list.)
  const held = (r, c) => { const cell = S.cells[addr(r, c)]; return cell && (cell.f || !empty(cell.v)) ? cell : null; }, word = (cell) => !cell.f && typeof cell.v === "string" && cell.v.trim().length <= 40 && !NUMBER.test(bare(cell.v.trim()));
  const wordsOnly = (r, most) => { let n = 0; for (let c = g.c1; c <= g.c2 && n <= most; c++) { const cell = held(r, c); if (cell && !word(cell)) return -1; if (cell) n++; } return n; };
  const heads = [];
  for (let r = from + 1; r <= g.r2; r++) {
    if (!((r - from) % PIECE)) yield;
    const above = wordsOnly(r - 1, 1);
    if (above >= 0 && above < 2 && wordsOnly(r, Infinity) > 1) heads.push(r);
  }
  for (let c = g.c1; c <= g.c2; c++) {
    let numbers = 0, dates = 0; const seen = [], dec = { ",": 0, ".": 0 };
    // each piece of the column under the name it has there
    const parts = [{ top: from, name: L.head != null ? value(L.head, c) : "" }];
    for (const h of heads) if (held(h, c)) parts.push({ top: h + 1, name: held(h, c).v });
    for (const [i, part] of parts.entries()) {
      if (CODES.test(String(part.name ?? ""))) continue;
      const was = [numbers, dates, seen.length, dec[","], dec["."]], last = i + 1 < parts.length ? parts[i + 1].top - 2 : g.r2;
      let ids = false;
      for (let r = part.top; r <= last; r++) {
        if (!((r - from + 1) % (PIECE * 5))) yield;
        const cell = S.cells[addr(r, c)];
        if (!cell || cell.f || empty(cell.v)) continue;
        if (typeof cell.v === "number") { numbers++; if (isDateFormat(cell.fmt)) dates++; continue; }
        if (typeof cell.v !== "string" || totalRows.has(r)) continue;
        const t = cell.v.trim();
        // (27.96) is an amount below nothing, not a phone's (020)
        const below = /^\((?!0\d)[€$£]?\s?\d[\d.,]*\)$/.test(t);
        if (!below && (either(t) || /^[+(]|^-?0\d/.test(t) || /\d\s+\d/.test(t))) { if (!either(t) && /^[+(]|^-?0\d+$|^0\d[\d\s]*$/.test(t)) { ids = true; break; } continue; }      // one id with a leading zero: all of them there are ids
        const b = bare(t), p = NUMBER.test(b) ? proof(b) : null;
        if (p) dec[p]++;
        seen.push({ a: addr(r, c), t, p, shaped: NUMBER.test(b), was: cell.v });
      }
      if (ids) [numbers, dates, seen.length, dec[","], dec["."]] = was;
    }
    const mark = dec[","] && dec["."] ? null : dec[","] ? "," : dec["."] ? "." : null;
    const words = [], unsure = [];
    let k = 0;
    for (const x of seen) {
      if (!(++k % PIECE)) yield;
      if (x.shaped && x.p === "" && !mark) { unsure.push(x); continue; }
      const by = !x.shaped ? locale : x.p === "" ? byMark(mark) : x.p ? byMark(x.p) : locale;
      const t = asWritten(x.t, by), p = amountIn(t, by) || parseInput(t, by);
      // (a date only the other way round than the sheet's language, 28-03-2026 in English, is read below as its column writes days)
      if (isDateFormat(p.fmt) && !readsAsDay(x.t, by)) continue;
      if (typeof p.v === "number" && !p.text && (!isDateFormat(p.fmt) || dates * 2 > numbers)) words.push({ ...x, p });
    }
    const all = numbers + words.length + unsure.length;
    if (words.length && all >= 2 && words.length < all && (numbers >= words.length || words.length >= 2)) into(asText, words);
    else if (words.length >= 2 && !numbers) into(asText, words);
    if (unsure.length && all >= 2) into(twoWays, unsure);
  }
  const put = (list) => list.map((x) => ({ op: "cells.set", sheet: sid, at: x.a, values: [[x.p.v]] })).concat(list.filter((x) => x.p.fmt).map((x) => ({ op: "cells.format", sheet: sid, range: x.a, fmt: x.p.fmt })));
  if (asText.length) out.push({ kind: "text", text: `${asText.length === 1 ? "A number is" : `${count(asText.length)} numbers are`} kept as text (“${(asText.find((x) => !isDateFormat(x.p.fmt)) || asText[0]).was}”), so sums and charts leave ${asText.length === 1 ? "it" : "them"} out`, label: asText.length === 1 ? "Make it a number" : "Make them numbers", cells: asText.map((x) => x.a), ops: put(asText) });
  // a date kept as text among days: read the way the column writes them (d-m when its format puts the day first)
  const days = [], taken = new Set(asText.map((x) => x.a));
  for (let c = g.c1; c <= g.c2; c++) {
    let n = 0; const fmts = new Map(), texts = [];
    for (let r = from; r <= g.r2; r++) {
      if (!((r - from + 1) % (PIECE * 5))) yield;
      const cell = S.cells[addr(r, c)];
      if (!cell || cell.f || empty(cell.v)) continue;
      if (typeof cell.v === "number" && isDateFormat(cell.fmt)) { n++; fmts.set(cell.fmt, (fmts.get(cell.fmt) || 0) + 1); }
      else if (typeof cell.v === "string" && !taken.has(addr(r, c))) texts.push({ a: addr(r, c), was: cell.v });
    }
    const fmt = [...fmts].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (n < 2 || !fmt) continue;
    const dmy = /^\W*d/i.test(fmt) ? true : /^\W*m/i.test(fmt) ? false : null;
    for (const x of texts) { const day = textDay(x.was, locale, dmy); if (day != null) days.push({ ...x, day, fmt }); }
  }
  if (days.length) out.push({ kind: "dates", warn: days.slice(0, 3).map((x) => `“${x.was}” (${x.a}) becomes ${show(x.day, x.fmt)}`).join(", ") + (days.length > 3 ? `, and ${count(days.length - 3)} more` : ""), text: `${days.length === 1 ? "A date is" : `${count(days.length)} dates are`} kept as text (“${days[0].was}”), so ${days.length === 1 ? "it falls" : "they fall"} in no month`, label: days.length === 1 ? "Make it a date" : "Make them dates", cells: days.map((x) => x.a), ops: days.flatMap((x) => [{ op: "cells.set", sheet: sid, at: x.a, values: [[x.day]] }, { op: "cells.format", sheet: sid, range: x.a, fmt: x.fmt }]) });

  if (twoWays.length) {
    // the mark in 1.234 as what stands between thousands, or as the decimal one
    const read = (x, thousands) => ({ ...x, p: parseInput(x.t, byMark(thousands ? (x.t.includes(".") ? "," : ".") : x.t.includes(".") ? "." : ",")) });
    const n = twoWays.length;
    out.push({ kind: "twoways", text: `${n === 1 ? "A number" : `${count(n)} numbers`} can be read two ways (“${twoWays[0].was}”): a thousand and more, or one and a bit`, cells: twoWays.map((x) => x.a),
      choices: [{ label: "Read as thousands", ops: put(twoWays.map((x) => read(x, true))) }, { label: "Read as decimals", ops: put(twoWays.map((x) => read(x, false))) }] });
  }

  // a total typed as a number, which won't follow a change above it; when the rows add up to something else, the sum
  // changes what it says, and that is asked first
  for (const t of typed) {
    const same = near(t.sum, t.says), range = rangeText({ r1: t.top, c1: t.c, r2: t.r - 1, c2: t.c });
    out.push({ kind: "total", text: `The total in ${t.a} is typed, so it won't follow a change above it${same ? "" : `; the rows above add up to ${show(t.sum, t.fmt)}, it says ${show(t.says, t.fmt)}`}`, label: "Make it a sum", cells: [t.a], ops: [{ op: "cells.set", sheet: sid, at: t.a, values: [[`=SUM(${range})`]] }], ...(same ? {} : { warn: `“${t.label}” (${t.a}) goes from ${show(t.says, t.fmt)} to ${show(t.sum, t.fmt)}` }) });
  }
  return out;
}

// Split into columns: the cells of g's first column cut at sep, the parts into new columns put in to its right (as many
// as the most parts any cell has, less one). sep: "," ";" "\t" "|" or " "; null takes the one most cells have.
const SEPS = [["\t", "tabs"], [";", "semicolons"], ["|", "bars"], [",", "commas"], [" ", "spaces"]];
export function splitPlan(model, sid, g, value, sep = null, { locale = model.book?.locale } = {}) {
  const S = model.sheets[sid], c = g.c1, texts = [];
  for (let r = g.r1; r <= g.r2; r++) { const cell = S.cells[addr(r, c)]; if (cell && !cell.f && typeof cell.v === "string") texts.push([r, cell.v]); }
  if (!sep) {
    let best = null;
    for (const [s] of SEPS) { const n = texts.filter(([, t]) => t.trim().includes(s)).length; if (n && (!best || n > best.n)) best = { s, n }; }
    sep = best?.s;
  }
  if (!sep) return { sep: null, ops: [], cols: 0, why: texts.length ? "No cell here has a comma, a semicolon, a tab or a space to split at" : "There are no words here to split" };
  const cut = (t) => (sep === " " ? t.trim().split(/\s+/) : t.split(sep).map((x) => x.trim()));
  const parts = texts.map(([r, t]) => [r, cut(t)]), cols = Math.max(...parts.map(([, p]) => p.length));
  if (cols < 2) return { sep, ops: [], cols: 1, why: "No cell here has more than one part" };
  const ops = [{ op: "cols.insert", sheet: sid, at: colName(c + 1), count: cols - 1 }];
  // a new column with one part that only looks like a number (01234) is codes all the way down: 1012 there stays words
  // too, as does the 1012 of a Dutch postcode cut at its space (1012 AB)
  const codes = new Set();
  for (const [, p] of parts) p.forEach((x, i) => { if (/^0\d+$/.test(x) || (/^[1-9]\d{3}$/.test(x) && /^[A-Z]{2}$/.test(p[i + 1] || ""))) codes.add(i); });
  for (const [r, p] of parts) {
    // a part that only looks like a number stays the words it is, written with ' as one types it so
    const row = p.map((x, i) => { if (keepsText(x) || (codes.has(i) && /^\d+$/.test(x))) return `'${x}`; const v = parseInput(x, locale); return typeof v.v === "number" && !v.fmt ? v.v : x; });
    while (row.length < cols) row.push("");
    ops.push({ op: "cells.set", sheet: sid, at: addr(r, c), values: [row] });
  }
  return { sep, name: SEPS.find(([s]) => s === sep)[1], ops, cols, rows: parts.length };
}
