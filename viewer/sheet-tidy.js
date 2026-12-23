// What's off in a sheet that came from a file, and the fixes, each a set of ops the page applies as one step that one
// Undo takes back. Nothing here changes anything by itself.
//
//   findIssues(model, sid, value, {locale}) -> [{kind, text, label, ops, cells}]   only what is there:
//     repeats  rows that are there twice (every cell the same as an earlier row): Remove the repeats
//     spaces   words with spaces before or after them ("Utrecht "): Take them off
//     text     numbers kept as text in a column of numbers ("120" written as words): Make them numbers
//     total    a total typed as a number under a column of numbers, which won't follow when a number above changes:
//              Make it a sum
//   repeatsIn(model, sid, g, value, cols)  the rows of g that repeat an earlier one in the columns cols: Remove duplicates
//   splitPlan(model, sid, g, value, sep)   Split into columns: the column of g cut at sep (or the one most cells have)
// The page asks before a fix that would change a formula's value (sheet-sort.js valueChanges says which).
import { parseInput, isDateFormat } from "./sheet-format.js";
import { addr, rangeText, colName } from "./sheet-formula.js";
import { linesOf } from "./sheet-lines.js";

const empty = (v) => v == null || v === "";
// Words that only look like a number, and stay words: a leading zero or a + (0612345678, 000123, 01234, +31 6...), digits
// apart with spaces, 1.234 or 1,234 (a thousand, or one and a bit), a date that could be day or month first (03-04-2026).
const either = (t) => { const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}$/.exec(t); return !!m && +m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2]; };
// words written back as the words they are: with ' when typing them would make a number, a date or a formula of them
const asWords = (t, locale) => { const p = parseInput(t, locale); return p.v === t && !p.f ? t : `'${t}`; };
export const keepsText = (t) => either(t) || /^[+(]|^-?0\d/.test(t) || /\d\s+\d/.test(t) || /^[+-]?\d{1,3}[.,]\d{3}$/.test(t);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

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

// The rows of g (under its names) that repeat an earlier row, judged by the columns cols (all of g's by default); empty
// rows don't count.
export function repeatsIn(model, sid, g, value, cols = null) {
  const S = model.sheets[sid], L = linesOf(S, g, value, true), from = L.head != null ? L.head + 1 : g.r1;
  const by = cols || Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => g.c1 + i);
  const seen = new Map(), out = [];
  for (let r = from; r <= g.r2; r++) {
    const cells = by.map((c) => { const cell = S.cells[addr(r, c)]; return cell?.f ? `=${cell.f}` : JSON.stringify(cell?.v ?? null); });
    if (cells.every((x) => x === "null")) continue;
    const k = cells.join("\u0001");
    if (seen.has(k)) out.push({ r, first: seen.get(k) }); else seen.set(k, r);
  }
  return out;
}

export function findIssues(model, sid, value, { locale = model.book?.locale } = {}) {
  const S = model.sheets[sid], g = usedBlock(model, sid);
  if (!S || !g) return [];
  const out = [], L = linesOf(S, g, value, true), from = L.head != null ? L.head + 1 : g.r1;

  const reps = repeatsIn(model, sid, g, value);
  if (reps.length) out.push({ kind: "repeats", text: `${reps.length === 1 ? "A row is" : `${reps.length} rows are`} there twice (row ${reps.slice(0, 3).map((x) => x.r + 1).join(", ")}${reps.length > 3 ? "…" : ""})`, label: reps.length === 1 ? "Remove it" : "Remove them", cells: reps.map((x) => x.r), ops: deleteRows(sid, reps.map((x) => x.r)) });

  const spaced = [];
  for (const [a, cell] of Object.entries(S.cells)) if (!cell.f && typeof cell.v === "string" && cell.v.trim() && cell.v !== cell.v.trim()) spaced.push([a, cell]);
  if (spaced.length) out.push({ kind: "spaces", text: `Spaces around the words in ${plural(spaced.length, "cell")} (“${spaced[0][1].v}”)`, label: "Take them off", cells: spaced.map(([a]) => a), ops: spaced.map(([a, cell]) => ({ op: "cells.set", sheet: sid, at: a, values: [[asWords(cell.v.trim(), locale)]] })) });

  // a column whose data are mostly numbers, with some written as text. Never what only looks like a number: a leading
  // zero (0612345678, 000123, 01234) or a + is a phone number, an id or a postcode; digits apart with spaces are one too;
  // 1.234 or 1,234 could be a thousand or one and a bit, and isn't guessed; nor a column named as codes.
  const asText = [], CODES = /phone|tel|mobile|gsm|postcode|post code|zip|code|\bid\b|\bnr\b|number|nummer|sku|iban|account|rekening|kvk|btw|vat/i;
  for (let c = g.c1; c <= g.c2; c++) {
    if (L.head != null && CODES.test(String(value(L.head, c) ?? ""))) continue;
    let numbers = 0, dates = 0; const words = [];
    for (let r = from; r <= g.r2; r++) {
      const cell = S.cells[addr(r, c)];
      if (!cell || cell.f || empty(cell.v)) continue;
      if (typeof cell.v === "number") { numbers++; if (isDateFormat(cell.fmt)) dates++; continue; }
      if (typeof cell.v !== "string" || L.totals?.includes(r)) continue;
      if (keepsText(cell.v.trim())) { if (!either(cell.v.trim()) && /^[+(]|^-?0\d+$|^0\d[\d\s]*$/.test(cell.v.trim())) { words.length = 0; break; } continue; }      // one id with a leading zero: the column is ids
      const p = parseInput(cell.v.trim(), locale);
      if (typeof p.v === "number" && !p.text && (!isDateFormat(p.fmt) || dates * 2 > numbers)) words.push({ a: addr(r, c), p, was: cell.v });
    }
    if (words.length && numbers + words.length >= 2 && words.length < numbers + words.length && (numbers >= words.length || words.length >= 2)) asText.push(...words);
    else if (words.length >= 2 && !numbers) asText.push(...words);
  }
  if (asText.length) out.push({ kind: "text", text: `${asText.length === 1 ? "A number is" : `${asText.length} numbers are`} kept as text (“${asText[0].was}”), so sums and charts leave ${asText.length === 1 ? "it" : "them"} out`, label: asText.length === 1 ? "Make it a number" : "Make them numbers", cells: asText.map((x) => x.a), ops: asText.map((x) => ({ op: "cells.set", sheet: sid, at: x.a, values: [[x.p.v]] })).concat(asText.filter((x) => x.p.fmt).map((x) => ({ op: "cells.format", sheet: sid, range: x.a, fmt: x.p.fmt }))) });

  // a total typed as a number: a row that says total, with a plain number under a column of numbers
  for (const r of L.totals || []) {
    if (r <= from) continue;
    for (let c = g.c1; c <= g.c2; c++) {
      const cell = S.cells[addr(r, c)];
      if (!cell || cell.f || typeof cell.v !== "number") continue;
      let top = r - 1, n = 0, sum = 0;
      while (top >= from && !L.totals.includes(top)) { const v = value(top, c); if (typeof v === "number") { n++; sum += v; } top--; }
      if (n < 2) continue;
      const range = rangeText({ r1: top + 1, c1: c, r2: r - 1, c2: c }), same = Math.abs(sum - cell.v) < 1e-9 * Math.max(1, Math.abs(sum));
      out.push({ kind: "total", text: `The total in ${addr(r, c)} is typed, so it won't follow a change above it${same ? "" : `; the rows above add up to ${Math.round(sum * 100) / 100}, it says ${cell.v}`}`, label: "Make it a sum", cells: [addr(r, c)], ops: [{ op: "cells.set", sheet: sid, at: addr(r, c), values: [[`=SUM(${range})`]] }] });
    }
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
  for (const [r, p] of parts) {
    // a part that only looks like a number stays the words it is, written with ' as one types it so
    const row = p.map((x) => { if (keepsText(x)) return `'${x}`; const v = parseInput(x, locale); return typeof v.v === "number" && !v.fmt ? v.v : x; });
    while (row.length < cols) row.push("");
    ops.push({ op: "cells.set", sheet: sid, at: addr(r, c), values: [row] });
  }
  return { sep, name: SEPS.find(([s]) => s === sep)[1], ops, cols, rows: parts.length };
}
