// OpenRender sheets: what the cells of a CSV file, a web address or a filled range stand for. Shared by the page and the
// server. No server imports.
//
//   readColumns(rows, locale, {order}) -> {rows, said, unsure, lang?}
//   proof(figures), bare(text), NUMBER: what a cell's figures prove about its decimal mark (for viewer/sheet-tidy.js too)
//
// rows     lists of texts in (numbers, TRUE and null go through as they are); each text a cell can be read for comes back
//          as {v, fmt?}, every other one as it was, for the cell to read by itself.
// said     what a person should know: ["Column B: 1.234 was read as 1.234, not as 1,234", ...]
// unsure   [{column: "Column A", example: "03-04-2026"}]: dates no cell of their column says the order of; read as order
//          says ("dmy" or "mdy") when it is given, else as the sheet's language does
// lang     the language the file writes numbers in, when every number that proves a mark proves a decimal comma: fr-FR
//          with 1 234,50, de-DE with dates like 03.01.2026, else nl-NL (1.234,50). Not there for a decimal point.
// A date keeps the file's way of writing it: 03-01-2026 read with the day first shows and goes out as 03-01-2026.
//
// A column is read one way. 12,50 proves a decimal comma, 12.50 a decimal point, 1,234,567 and 1.234.567 what stands
// between thousands, 13/02/2026 that the day comes first and 02/13/2026 the month. What nothing proves is read as the
// sheet's own language does, and said. When two cells prove the opposite, those that can be read both ways stay text
// (numbers), or all of them do (dates).

import { LOCALES, loc, parseInput, parseDate, isDateFormat } from "./sheet-format.js";
import { colName } from "./sheet-formula.js";
import { linesOf } from "./sheet-lines.js";

// The figures of a cell without what stands around them: $, %, brackets and a sign.
export const bare = (t) => t.replace(/^[($€£¥\s+\u2212-]+|[)%$€£¥\s]+$/g, "").replace(/(\d)\s(?=\d{3}(\D|$))/g, "$1");
export const NUMBER = /^(?:\d+[.,]?\d*|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/;       // in one way of writing or the other: no 10.0.0.1
// what a cell's figures prove about the mark before the decimals: "," or ".", "" when either could be, null when neither
export function proof(b) {
  const comma = /^\d+,\d*$/.test(b) ? (/^(?:[1-9]\d{0,2}),\d{3}$/.test(b) ? "" : ",") : /^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(b) || /^[1-9]\d{0,2}(?:\.\d{3}){2,}$/.test(b) ? "," : null;
  if (comma != null) return comma;
  return /^\d+\.\d*$/.test(b) ? (/^(?:[1-9]\d{0,2})\.\d{3}$/.test(b) ? "" : ".") : /^[1-9]\d{0,2}(?:,\d{3})+\.\d+$/.test(b) || /^[1-9]\d{0,2}(?:,\d{3}){2,}$/.test(b) ? "." : null;
}
const DAY = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?=$|[T\s])/;
// (1) and (20) are notes and (020) an area code, unless the column is one of numbers
const SMALL = /^\(\d{1,2}\)$/;

// All of it in one text: the first three, and how many more there are.
export const saidOf = (said) => (said?.length ? `${said.slice(0, 3).join(". ")}.${said.length > 3 ? ` And ${said.length - 3} more columns like that.` : ""}` : "");

// The format a date is written in in the file: 03-01-2026 with the day first is dd-mm-yyyy, 3/4/2026 14:05 d/m/yyyy hh:mm.
function ownFormat(t, dmy) {
  const m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?:(?:T|\s+)\d{1,2}:\d{2}(?::\d{2})?\s*([ap]m)?)?$/i.exec(t);
  if (!m) return null;
  const part = (x, k) => (x.length === 2 ? k + k : k), [a, b] = dmy ? ["d", "m"] : ["m", "d"];
  return `${part(m[1], a)}${m[2]}${part(m[3], b)}${m[2]}${m[4].length === 4 ? "yyyy" : "yy"}${m[5] ? " h:mm AM/PM" : /:/.test(t) ? " hh:mm" : ""}`;
}
// 03.04.2026: with points it is the day first everywhere, and shows as 03.04.2026, not as 4/3/2026 in an English sheet
const POINTS = /^\d{1,2}\.\d{1,2}\.\d{4}(?=$|[T\s])/;

export function readColumns(rows, locale = "en-US", { order: asked = null } = {}) {
  const L = loc(locale), said = [], unsure = [], out = rows.map((r) => r.slice());
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  // the title lines and the row of names over the data, read as sort and Make table read them: a cell that reads as a
  // number or a date counts as one
  const lines = linesOf({ cells: {} }, { r1: 0, c1: 0, r2: Math.max(0, rows.length - 1), c2: Math.max(0, width - 1) }, (r, c) => {
    const v = rows[r]?.[c];
    if (typeof v !== "string") return v;
    const t = v.trim();
    return !t ? null : DAY.test(t) || NUMBER.test(bare(t)) ? 0 : t;
  }, true);
  const head = lines.head, top = head != null ? head + 1 : Math.min(lines.from, 1);      // no names: the first row may still be them
  // A column that proves nothing about its decimal mark (1.234 and 12 only) is read the way the file's other columns
  // prove, when they all agree: a semicolon file with 12,50 in its prices has 1.234 items, not one and a bit.
  const marks = new Set();
  for (let c = 0; c < width; c++) for (let r = top; r < rows.length; r++) {
    const v = rows[r][c];
    if (typeof v !== "string" || DAY.test(v.trim())) continue;
    const b = bare(v.trim());
    if (NUMBER.test(b)) { const p = proof(b); if (p) marks.add(p); }
  }
  const fileMark = marks.size === 1 ? [...marks][0] : null;
  let lang;
  if (fileMark === ",") {
    const seps = { ".": 0, "/": 0, "-": 0 };
    let spaced = 0;
    for (let r = top; r < rows.length; r++) for (const v of rows[r]) { if (typeof v !== "string") continue; const m = /^\d{1,2}([/.-])\d{1,2}\1(?:\d{4}|\d\d)(?=$|[T\s])/.exec(v.trim()); if (m) seps[m[1]] = (seps[m[1]] || 0) + 1; else if (/\d \d{3},\d/.test(v)) spaced++; }
    lang = spaced ? "fr-FR" : seps["."] > seps["/"] + seps["-"] ? "de-DE" : "nl-NL";
  }
  for (let r = top; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) {
    const t = typeof rows[r][c] === "string" ? rows[r][c].trim() : "";
    if (!POINTS.test(t)) continue;
    const p = parseDate(t, locale, true), fmt = p && ownFormat(t, true);
    if (fmt) out[r][c] = { v: p.v, fmt };
  }
  for (let c = 0; c < width; c++) {
    const named = head != null && typeof rows[head][c] === "string" && rows[head][c].trim();
    const name = named ? `“${rows[head][c].trim()}”` : `Column ${colName(c)}`, dec = { ",": 0, ".": 0, "": null }, day = { dmy: 0, mdy: 0, "": null };
    let texts = 0, figures = 0, dates = 0, plain = 0, minus = null;
    for (let r = 0; r < rows.length; r++) {
      const v = rows[r][c];
      if (typeof v === "number") { plain++; continue; }
      if (typeof v !== "string" || !v.trim()) continue;
      const t = v.trim(), m = DAY.exec(t);
      if (r < top) continue;                           // a title over the table, the names
      texts++;
      if (m) {
        const a = +m[1], b = +m[3];
        if (a > 12 && b >= 1 && b <= 12 && a <= 31) day.dmy++; else if (b > 12 && a >= 1 && a <= 12 && b <= 31) day.mdy++; else if (a !== b && a && b && a <= 12 && b <= 12) day[""] ??= t;
        dates++;
        continue;
      }
      const b = bare(t);
      if (!NUMBER.test(b)) { if (/^\d[\d.,]*-$/.test(t)) minus ??= t; continue; }
      figures++;
      if (!/^\(/.test(t)) plain++;
      const p = proof(b);
      if (p === "") dec[""] ??= b; else if (p) dec[p]++;
    }
    const mostly = (n) => n > 0 && n * 5 >= texts * 4;       // a list of notes with "2,5" in it proves nothing

    // the numbers
    const both = dec[","] && dec["."], mark = !mostly(figures) ? null : both ? "both" : dec[","] ? "," : dec["."] ? "." : dec[""] && fileMark ? fileMark : "";
    const other = mark && mark !== "both" && mark !== L.dec ? [locale, ...Object.keys(LOCALES)].find((l) => loc(l).dec === mark) : null;
    if (!dec[","] && !dec["."] && dec[""] && fileMark && mostly(figures)) said.push(`${name}: ${dec[""]} was read the way the file's other columns write numbers, with a decimal ${fileMark === "," ? "comma" : "point"}`);
    else if (mark === "both" && dec[""]) said.push(`${name} has both 1,5 and 1.5, so ${dec[""]} could be read two ways and stays text`);
    else if (mark === "" && dec[""]) { const p = parseInput(dec[""], locale); if (typeof p.v === "number") said.push(`${name}: the ${dec[""].includes(",") ? "comma" : "point"} in ${dec[""]} was read as the ${dec[""].includes(L.dec) ? "decimal" : "thousands"} mark. Nothing in the column says which it is`); }
    if (minus) said.push(`${name}: ${minus} stays text, with its minus sign at the end`);

    // the dates
    let order = day.dmy && day.mdy ? "both" : day.dmy ? true : day.mdy ? false : null;
    if (order === "both") said.push(`${name} has dates with the day first and with the month first, so they stay text`);
    else if (order == null && day[""]) {
      const example = day[""].split(/[T\s]/)[0];
      if (asked === "dmy" || asked === "mdy") order = asked === "dmy";
      else { unsure.push({ column: name, example }); said.push(`${name}: ${example} was read with the ${L.dmy ? "day" : "month"} first. No date in the column says which it is`); }
    }
    const dated = order === true || order === false ? order : day[""] ? L.dmy : null;

    if (!other && mark !== "both" && dated == null && !plain) continue;
    for (let r = top; r < rows.length; r++) {
      const v = rows[r][c];
      if (typeof v !== "string" || !v.trim()) continue;
      const t = v.trim();
      if (DAY.test(t)) {
        if (order === "both") out[r][c] = { v };
        else if (dated != null) { const p = parseDate(t, locale, dated); if (p) out[r][c] = { v: p.v, fmt: ownFormat(t, dated) || p.fmt }; else if (dated !== L.dmy) out[r][c] = { v }; }
        continue;
      }
      if (SMALL.test(t)) { if (plain > 1 && mostly(figures) && !/^\(0\d/.test(t)) out[r][c] = { v: -Number(t.slice(1, -1)) || 0 }; continue; }
      const b = bare(t);
      if (!NUMBER.test(b)) continue;
      const p = proof(b), by = mark === "both" ? (p === "" ? "text" : p && p !== L.dec ? Object.keys(LOCALES).find((l) => loc(l).dec === p) : null) : other;
      if (by === "text") { out[r][c] = { v }; continue; }
      if (!by) continue;
      const x = parseInput(t, loc(by).dec === "," && /\d\s\d{3}/.test(t) ? "fr-FR" : by);
      out[r][c] = typeof x.v === "number" && !isDateFormat(x.fmt) ? { v: x.v, ...(x.fmt ? { fmt: x.fmt } : {}) } : { v };
    }
  }
  return { rows: out, said, unsure, ...(lang ? { lang } : {}) };
}
