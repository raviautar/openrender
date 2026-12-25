// OpenRender sheets: what the cells of a CSV file, a web address or a filled range stand for. Shared by the page and the
// server. No server imports.
//
//   readColumns(rows, locale, {order}) -> {rows, said, unsure, lang?}
//   proof(figures), bare(text), NUMBER: what a cell's figures prove about its decimal mark (for viewer/sheet-tidy.js too)
//   asWritten(text, locale): 1'234.50 and 400,- as that language writes them
//
// rows     lists of texts in (numbers, TRUE and null go through as they are); each text a cell can be read for comes back
//          as {v, fmt?}, every other one as it was, for the cell to read by itself.
// said     what a person should know: ["Column B: 1.234 was read as 1.234, not as 1,234", ...]
// unsure   [{column: "Column A", example: "03-04-2026"}]: dates no cell of their column says the order of; read as order
//          says ("dmy" or "mdy") when it is given, else as the sheet's language does. None where the file proves a decimal
//          comma: there the day comes first
// lang     the language the file writes numbers in, when every number that proves a mark proves a decimal comma: fr-FR
//          with 1 234,50, de-DE with dates like 03.01.2026, else nl-NL (1.234,50). Not there for a decimal point.
// A date keeps the file's way of writing it: 03-01-2026 read with the day first shows and goes out as 03-01-2026.
//
// A column is read one way. 12,50 proves a decimal comma, 12.50 a decimal point, 1,234,567 and 1.234.567 what stands
// between thousands, 13/02/2026 that the day comes first and 02/13/2026 the month. What nothing proves is read as the
// sheet's own language does, and said. When two cells prove the opposite, those that can be read both ways stay text
// (numbers), or all of them do (dates).

import { LOCALES, loc, parseInput, parseDate, isDateFormat, yearShown } from "./sheet-format.js";
import { colName } from "./sheet-formula.js";
import { linesOf } from "./sheet-lines.js";
import { READ } from "./sheet-op-parts.js";

// An amount written with its currency's code, EUR 306.00 or 306,00 EUR, and one with its minus at the end, 1.234,50- as SAP
// writes them. A cell by itself keeps such words; in a column of numbers they are amounts like the others.
const CODE = "(?:EUR|USD|GBP|CHF|SEK|NOK|DKK|PLN|CZK|HUF|RON|TRY|JPY|CNY|INR|CAD|AUD|NZD|SGD|HKD|ZAR|BRL|MXN|AED|kr|z\u0142)";
const BEFORE = new RegExp(`^([-\u2212+(]?)\\s*(${CODE})\\s?([-\u2212]?[\\d.,\\s]+)(\\)?)$`), AFTER = new RegExp(`^([-\u2212+(]?[\\d.,\\s]+?)(\\s?)(${CODE})(\\)?)$`), LATE = /^(\D{0,2}\d(?:[\d.,]*\d)?)\s?[-\u2212]$/;
export function amountIn(text, locale) {
  const t = String(text).trim();
  let m;
  const inr = rupees(t);
  if (inr && (inr.lakh || inr.before || inr.after)) return { v: inr.v, fmt: rupeeFormat(inr, locale) };
  if ((m = LATE.exec(t))) { const p = parseInput(m[1], locale); return typeof p.v === "number" && p.v >= 0 && !isDateFormat(p.fmt) ? { ...p, v: p.v && -p.v } : null; }
  const code = (m = BEFORE.exec(t)) ? m[2] : (m = AFTER.exec(t)) ? m[3] : null;
  if (!code) return null;
  const front = m[2] === code, body = (front ? m[1] + m[3] + (m[4] || "") : m[1] + (m[4] || "")).replace(/\s+(?=\)?$)/, ""), p = parseInput(body, locale);
  if (typeof p.v !== "number" || isDateFormat(p.fmt)) return null;
  const digits = /\.0+$/.exec(p.fmt || "")?.[0] || (Number.isInteger(p.v) && !/[.,]\d{1,2}\)?$/.test(body) ? "" : ".00");
  return { v: p.v, fmt: front ? `"${code}" #,##0${digits}` : `#,##0${digits} "${code}"` };
}
// Amounts as India writes them: 12,34,567.50, three figures at the end and pairs before them, by themselves or with ₹, Rs.
// or INR, and 1,200/- for a whole one. lakh: only India writes it so; west: 1,234,567, as it doesn't.
const RUPEES = /^([-\u2212+(]?)\s*((?:₹|(?:Rs\.?|INR)(?=[\s\d-]))\s*)?([-\u2212]?)(\d[\d,]*)(\.\d+)?(?:\s?\/-)?(\s?(?:₹|INR))?(\)?)$/i, RUPEE = /₹|(?<![\p{L}])(?:Rs|INR)(?![\p{L}])|^\D{0,3}\d{1,2}(?:,\d\d)+,\d{3}(?!\d)/iu;
function rupees(t) {
  const m = t.length < 40 && RUPEE.test(t) || /^[-\u2212+(]?\d[\d,.]*\)?$/.test(t) ? RUPEES.exec(t) : null;
  if (!m || (m[1] === "(") !== (m[7] === ")") || (m[2] && m[6])) return null;
  // (1.250 is a thousand and more, written the European way: money has no three decimals, unless 1,250.500 says so)
  if (m[5]?.length === 4 && !m[4].includes(",")) return null;
  const lakh = /^\d{1,2}(?:,\d\d)+,\d{3}$/.test(m[4]), west = /^\d{3},\d{3}$|^\d{1,3}(?:,\d{3}){2,}$/.test(m[4]);
  if (!lakh && !west && !/^\d{1,2},\d{3}$|^\d+$/.test(m[4])) return null;
  const n = Number(m[4].replaceAll(",", "") + (m[5] || "")), below = m[1] === "(" || /[-\u2212]/.test(m[1] + m[3]);
  return { v: below && n ? -n : n, places: m[5] ? m[5].length - 1 : 0, before: (m[2] || "").replace(/\s+$/, " "), after: m[6] || "", lakh, west };
}
// Shown the same way: from a lakh up in pairs (12,34,567), where the sheet writes a decimal point; else as its language does.
function rupeeFormat({ before, after, places, west }, locale) {
  const q = (x) => (x ? `"${x}"` : ""), as = (f) => q(before) + f + (places ? `.${"0".repeat(places)}` : "") + q(after);
  return loc(locale).dec === "." && !west ? `[>=10000000]${as("##\\,##\\,##\\,##0")};[>=100000]${as("##\\,##\\,##0")};${as("#,##0")}` : as("#,##0");
}
// A column of them, in a file brought in: 99,999 is that many also where a comma is the decimal mark, and 950 shows as the
// others do. -> which rows, or null: not one that says rupees or pairs, words between them, or 1,234,567 beside 12,34,567.
function rupeeColumn(rows, c, top) {
  let is = false;
  for (let r = top; r < rows.length && !is; r++) is = typeof rows[r][c] === "string" && RUPEE.test(rows[r][c].trim());
  if (!is) return null;
  const hits = [];
  let texts = 0, lakh = false, west = false, sign = false, places = 0;
  for (let r = top; r < rows.length; r++) {
    const t = typeof rows[r][c] === "string" ? rows[r][c].trim() : "";
    if (!t || NOTHING.test(t)) continue;
    texts++;
    const x = rupees(t);
    if (!x) { if (/\.\d{3}(?!\d)/.test(t)) return null; continue; }      // (thousands with a point: not the way India writes them)
    lakh ||= x.lakh; west ||= x.west; sign ||= !!(x.before || x.after); places = Math.max(places, x.places);
    hits.push([r, x]);
  }
  return hits.length && hits.length * 5 >= texts * 4 && (lakh || sign) && !(lakh && west) ? hits.map(([r, x]) => [r, { ...x, places, west }]) : null;
}
// 400,- and 50.- are whole amounts: the dash (or the longer one) stands for the cents, it is no minus.
const NOCENTS = new RegExp(`(?<=\\d[.,])[-\u2010-\u2015\u2212]{1,2}(?=\\s?(?:[€£]|${CODE})?\\)?$)`);
const DASHED = /\d[.,][-\u2010-\u2015\u2212]/;
// The figures of a cell without what stands around them: $, %, brackets, a sign and a currency's code. Without what stands
// between thousands too when that is a space or, as the Swiss write it, an apostrophe (1'234.50).
const AROUND = new RegExp(`^([-\u2212+(]?)\\s*${CODE}\\s?(?=[-\u2212]?\\d)|(?<=\\d)\\s?${CODE}(?=\\)?$)`, "g");
export const bare = (t) => t.length > 400 ? "" : /^\d+(?:[.,]\d+)?$/.test(t) ? t : (DASHED.test(t) ? t.replace(NOCENTS, "00") : t).replace(AROUND, "$1").replace(/(?<=\d)\s?[-\u2212]$/, "").replace(/^[($€£¥\s+\u2212-]+|[)%$€£¥\s]+$/g, "").replace(/(\d)[\s'\u2019](?=\d{3}(\D|$))/g, "$1");
export const NUMBER = /^(?:\d+[.,]?\d*|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/;       // in one way of writing or the other: no 10.0.0.1
// what a cell's figures prove about the mark before the decimals: "," or ".", "" when either could be, null when neither
export function proof(b) {
  const comma = /^\d+,\d*$/.test(b) ? (/^(?:[1-9]\d{0,2}),\d{3}$/.test(b) ? "" : ",") : /^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(b) || /^[1-9]\d{0,2}(?:\.\d{3}){2,}$/.test(b) ? "," : null;
  if (comma != null) return comma;
  return /^\d+\.\d*$/.test(b) ? (/^(?:[1-9]\d{0,2})\.\d{3}$/.test(b) ? "" : ".") : /^[1-9]\d{0,2}(?:,\d{3})+\.\d+$/.test(b) || /^[1-9]\d{0,2}(?:,\d{3}){2,}$/.test(b) ? "." : null;
}
// Nobody writes an amount of money with three decimals: € 1.250 is a thousand and more, whatever the sheet's language does
// with a point, so a cell like that says how its column writes numbers where no other cell does. Not $1.250 and its like:
// where those are the money the point is the decimal mark, and a gallon is $3.459.
const SIGNED = new RegExp(`[$€£¥]|${CODE}`), POINTED = /[$£]|USD|GBP|CAD|AUD|NZD|SGD|HKD/;
const cash = (t, b) => (SIGNED.test(t) ? (!b.includes(".") ? "." : POINTED.test(t) ? null : ",") : null);
// What a cell of an amounts column says when there is no amount: it counts neither for nor against numbers.
const NOTHING = /^(?:[-\u2010-\u2015\u2212.?/]+|n\/[abvdr]|n\.\s?[abdr]\.?|n\.?v\.?t\.?|k\.\s?a\.?|s\.\s?o\.?|n[ab]|none|null|nil|nan|nihil|geen|keine?|aucune?|unknown|onbekend|unbekannt|tb[ac]|n\.?t\.?b\.?|#n\/?[abv]|#nv)$/i;
// An amount as the language l writes it, for it to read: 1'234.50 and 400,- by themselves, and spaced: 1 234 and 12 500,75
// too, thousands apart with a space (a plain one, or one of the two no line breaks at).
const APART = /^[-+\u2212($€£¥\sA-Za-z\u0142]*[1-9]\d{0,2}(?:\s\d{3})+(?![\d\s])/;
const TICK = /\d['\u2019]\d{3}(?!\d)/;
export function asWritten(t, l, spaced = false) {
  const g = `$1${loc(l).group}`, x = TICK.test(t) ? t.replace(/(\d)['\u2019](?=\d{3}(?!\d))/g, g) : t;
  const y = spaced ? x.replace(/(\d)\s(?=\d{3}(?:\D|$))/g, g) : x;
  return DASHED.test(y) ? y.replace(NOCENTS, "00") : y;
}
// An amount with its side of the books behind it, 1.234,50 S (Soll) and 99,00 H (Haben), 12.50 DR and CR, D and C: which of the
// two is the minus depends on whose books they are, so it stays text and is said. 38 D and 3 H by themselves are no amounts.
const SIDE = /^\D{0,4}\d[\d.,\s'\u2019]*?([.,]\d\d)?\s?(S|H|D|C|DR|CR|Dr|Cr)\.?$/;
const OTHER = { S: "H", H: "S", D: "C", C: "D" };
// TRUE and FALSE as Excel writes them in a CSV in Dutch, German and French.
const YES = { WAAR: "ONWAAR", WAHR: "FALSCH", VRAI: "FAUX" };
const DAY = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?=$|[T\s])/;
// (1) and (20) are notes and (020) an area code, unless the column is one of numbers
const SMALL = /^\(\d{1,2}\)$/;

// A column named as codes, in the languages a sheet can be in: Zip, Order no., customerId, Telefoonnummer, PLZ, N° de client.
// (Number of pieces is a count.)
const CODED = /(?:^|[^\p{L}])(?:ids?|nos?|nrs?|num|n[°º]|t[eé]l|plz|sku|ean)(?![\p{L}])|nr(?![\p{L}])|#|code|zip|phone|telefo|téléph|mobil|fax|nummer|num[eé]ro|postleitzahl|rekening|konto|account|compte|identif|kennung|kennziffer|matricule|number(?! of)/iu;
const saysCodes = (name) => CODED.test(name.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2"));

// All of it in one text: the first three, and how many more there are.
export const saidOf = (said) => (said?.length ? `${said.slice(0, 3).join(". ")}.${said.length > 3 ? ` And ${said.length - 3} more columns like that.` : ""}` : "");

// The format a date is written in in the file: 03-01-2026 with the day first is dd-mm-yyyy, 3/4/2026 14:05 d/m/yyyy hh:mm.
function ownFormat(t, dmy, day) {
  const m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?:(?:T|\s+)\d{1,2}:\d{2}(?::\d{2})?\s*([ap]m)?)?$/i.exec(t);
  if (!m) return null;
  const part = (x, k) => (x.length === 2 ? k + k : k), [a, b] = dmy ? ["d", "m"] : ["m", "d"];
  return `${part(m[1], a)}${m[2]}${part(m[3], b)}${m[2]}${yearShown(m[4], day)}${m[5] ? " h:mm AM/PM" : /:/.test(t) ? " hh:mm" : ""}`;
}
// 03.04.2026: with points it is the day first everywhere, and shows as 03.04.2026, not as 4/3/2026 in an English sheet
const POINTS = /^\d{1,2}\.\d{1,2}\.\d{4}(?=$|[T\s])/;

// A column whose every number is written with as many decimals (3.20, 131.20, 12.50) shows them so, not as 3.2 and 131.2.
const TAIL = /[.,](\d{1,6})$/, WRITTEN = /^[-+]?(?:\d+|\d{1,3}(?:[.,\s\u00a0\u202f'\u2019]\d{3})+)[.,]\d{1,6}$/;
function keepPlaces(rows, out, top, width, locale) {
  for (let c = 0; c < width; c++) {
    let n = 0, d = 0, nil = false;
    for (let r = top; r < rows.length; r++) {
      const v = rows[r][c];
      if (typeof v === "number") { d = -1; break; }
      if (typeof v !== "string") continue;
      const t = v.trim();
      if (!t || !/\d$/.test(t) || !WRITTEN.test(t)) { if (/^[-+]?\d+$/.test(t)) { d = -1; break; } continue; }      // (words, a code or money between them don't count)
      const k = TAIL.exec(t)[1].length;
      if (d && k !== d) { d = -1; break; }
      d = k; n++; if (t.endsWith("0")) nil = true;
    }
    if (d < 1 || n < 2 || !nil) continue;
    const fmt = "0." + "0".repeat(d);
    for (let r = top; r < rows.length; r++) {
      const v = rows[r][c], got = out[r][c];
      if (typeof v !== "string" || !WRITTEN.test(v.trim()) || got?.fmt) continue;
      const x = typeof got === "object" && got ? got.v : parseInput(v.trim(), locale).v;
      // (1,234 may be a thousand and more: only where its last figures were read as decimals)
      if (typeof x === "number" && Math.round(Math.abs(x) * 10 ** d) === Number(v.replace(/\D/g, "")) && !(typeof got !== "object" && parseInput(v.trim(), locale).fmt)) out[r][c] = { v: x, fmt };
    }
  }
}

// Times with their zone, as the exports of web tools have them (2026-01-31T23:30:00Z, 2026-01-31 23:30:00 +0100): a column
// of them comes in as the times the file writes, and said is which: UTC, or a place's own time (+01:00 in winter, +02:00
// in summer). Of more than one zone they stay text, as nothing puts them in order without changing them. Only for a file
// brought in (places): what a sheet fills from an address stays as it was.
const ZONED = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d(?:[.,]\d+)?)?) ?(Z|UTC|GMT|[+-]\d\d:?\d\d)$/i;
function zonedTimes(rows, out, top, width, said, nameOf) {
  for (let c = 0; c < width; c++) {
    const zones = new Set(), hits = [];
    let texts = 0;
    for (let r = top; r < rows.length; r++) {
      const v = rows[r][c], t = typeof v === "string" ? v.trim() : "";
      if (!t || NOTHING.test(t)) continue;
      texts++;
      const m = t.length > 16 && t.length < 40 ? ZONED.exec(t) : null;
      if (!m) { if (texts > 20 && !hits.length) break; continue; }
      const z = /^\d/.test(m[3].slice(1)) ? (m[3][0] === "-" ? -1 : 1) * (Number(m[3].slice(1, 3)) * 60 + Number(m[3].slice(-2))) : 0;
      zones.add(/^\d/.test(m[3].slice(1)) && z ? z : "UTC");
      hits.push([r, `${m[1]} ${m[2].replace(",", ".")}`, t]);
    }
    if (!hits.length || hits.length * 5 < texts * 4) continue;
    const own = [...zones].filter((z) => z !== "UTC"), utc = zones.has("UTC");
    if (own.length && (utc ? !own.every((z) => z === 60) : Math.max(...own) - Math.min(...own) > 60)) { said.push(`${nameOf(c)} has times of more than one time zone, so they stay text`); continue; }
    let shown = null;
    for (const [r, t, was] of hits) { const p = parseInput(t, "en-US"); if (typeof p.v !== "number") continue; out[r][c] = { v: p.v, fmt: p.fmt }; shown ??= [was, t.slice(0, 16)]; }
    if (shown) said.push(`${nameOf(c)}: ${shown[0]} was read as ${shown[1]}, ${own.length ? "the local time" : "the time in UTC"} as the file writes it`);
  }
}

export function readColumns(rows, locale = "en-US", { order: asked = null, places = false } = {}) {
  const L = loc(locale), said = [], unsure = [], out = rows.map((r) => r.slice());
  // a cell's figures, null when it is no number: asked for more than once, worked out once (the text of r, c trimmed)
  const known = rows.map(() => []), figuresOf = (r, c, t) => { const was = known[r][c]; if (was !== undefined) return was; const b = bare(t); return (known[r][c] = NUMBER.test(b) ? b : null); };
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  // the title lines and the row of names over the data, read as sort and Make table read them: a cell that reads as a
  // number or a date counts as one
  const lines = linesOf({ cells: {} }, { r1: 0, c1: 0, r2: Math.max(0, rows.length - 1), c2: Math.max(0, width - 1) }, (r, c) => {
    const v = rows[r]?.[c];
    if (typeof v !== "string") return v;
    const t = v.trim();
    return !t ? null : DAY.test(t) || figuresOf(r, c, t) != null || (places && RUPEE.test(t) && rupees(t)) ? 0 : t;
  }, true);
  const head = lines.head, top = head != null ? head + 1 : Math.min(lines.from, 1);      // no names: the first row may still be them
  const india = new Set();
  for (let c = 0; places && c < width; c++) { const hits = rupeeColumn(rows, c, top); if (hits) { india.add(c); for (const [r, x] of hits) out[r][c] = { v: x.v, fmt: rupeeFormat(x, locale) }; } }
  // A column that proves nothing about its decimal mark (1.234 and 12 only) is read the way the file's other columns
  // prove, when they all agree: a semicolon file with 12,50 in its prices has 1.234 items, not one and a bit.
  const marks = new Set(), money3 = new Set();
  if (india.size) marks.add(".");
  for (let c = 0; c < width; c++) if (!india.has(c)) for (let r = top; r < rows.length; r++) {
    const v = rows[r][c];
    if (typeof v !== "string" || DAY.test(v.trim())) continue;
    const b = figuresOf(r, c, v.trim());
    if (b != null) { const p = proof(b), k = p || p !== "" ? p : cash(v, b); if (k) (p ? marks : money3).add(k); }
  }
  const fileMark = marks.size === 1 ? [...marks][0] : !marks.size && money3.size === 1 ? [...money3][0] : null;
  let lang;
  if (fileMark === ",") {
    const seps = { ".": 0, "/": 0, "-": 0 };
    let spaced = 0;
    for (let r = top; r < rows.length; r++) for (const v of rows[r]) { if (typeof v !== "string") continue; const m = /^\d{1,2}([/.-])\d{1,2}\1(?:\d{4}|\d\d)(?=$|[T\s])/.exec(v.trim()); if (m) seps[m[1]] = (seps[m[1]] || 0) + 1; else if (/\d\s\d{3},\d/.test(v)) spaced++; }
    lang = spaced ? "fr-FR" : seps["."] > seps["/"] + seps["-"] ? "de-DE" : "nl-NL";
  }
  for (let r = top; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) {
    const t = typeof rows[r][c] === "string" ? rows[r][c].trim() : "";
    if (!POINTS.test(t)) continue;
    const p = parseDate(t, locale, true), fmt = p && ownFormat(t, true, p.v);
    if (fmt) out[r][c] = { v: p.v, fmt };
  }
  for (let c = 0; c < width; c++) {
    if (india.has(c)) continue;
    const named = head != null && typeof rows[head][c] === "string" && rows[head][c].trim();
    const name = named ? `“${rows[head][c].trim()}”` : `Column ${colName(c)}`, dec = { ",": 0, ".": 0, "": null }, day = { dmy: 0, mdy: 0, "": null };
    const coins = new Map();      // what its € 1.250 say -> the first of them
    const lengths = new Set();      // how many digits its numbers have, where one is apart with spaces
    let apart = 0, tel = false, ticks = false;      // (ticks: one that has to be written otherwise first, asWritten)
    const sides = new Map(), words = new Set();      // S -> 1.234,50 S; the texts it has, two of them and one more at most
    let sided = 0, cents = false;
    let texts = 0, figures = 0, dates = 0, plain = 0, digits = 0, minus = null, zeros = null, zeroed = 0, whole = 0, long = new Map();
    for (let r = 0; r < rows.length; r++) {
      const v = rows[r][c];
      if (typeof v === "number") { plain++; if (r >= top && Number.isInteger(v) && v >= 0) { whole++; const n = String(v).length; long.set(n, (long.get(n) || 0) + 1); } continue; }
      if (typeof v !== "string" || !v.trim()) continue;
      // ('07773: a code, with the mark that keeps it as written: viewer/sheet-io.js)
      const t = v.trim().replace(/^'(?=0\d+$)/, ""), m = DAY.exec(t);
      if (r < top) continue;                           // a title over the table, the names
      if (NOTHING.test(t)) continue;
      texts++;
      if (words.size < 3) words.add(t);
      const side = SIDE.exec(t);
      if (side) { const k = side[2].toUpperCase(); sided++; if (side[1]) cents = true; if (!sides.has(k)) sides.set(k, t); }
      if (/^\(?(?:0\d|\+\s?\d[\d\s]{8,}$)/.test(t)) tel = true;
      if (m) {
        const a = +m[1], b = +m[3];
        if (a > 12 && b >= 1 && b <= 12 && a <= 31) day.dmy++; else if (b > 12 && a >= 1 && a <= 12 && b <= 31) day.mdy++; else if (a !== b && a && b && a <= 12 && b <= 12) day[""] ??= t;
        dates++;
        continue;
      }
      if (/^\d+$/.test(t)) { digits++; long.set(t.length, (long.get(t.length) || 0) + 1); if (/^0\d/.test(t)) { zeros ??= t; zeroed++; } }
      const b = t.length === v.trim().length ? figuresOf(r, c, t) : t;      // ('0123 is its digits)
      if (b == null) continue;
      if (TICK.test(t) || NOCENTS.test(t)) ticks = true;
      if (LATE.test(asWritten(t, "en-US"))) minus ??= t;
      figures++;
      if (APART.test(t)) apart++;
      lengths.add(/[.,]/.test(b) ? 0 : b.length);
      if (!/^\(/.test(t)) plain++;
      const p = proof(b);
      if (p === "") { dec[""] ??= b; const k = cash(t, b); if (k && !coins.has(k)) coins.set(k, t); } else if (p) dec[p]++;
    }
    const mostly = (n) => n > 0 && n * 5 >= texts * 4;       // a list of notes with "2,5" in it proves nothing
    const enough = mostly(figures) || (figures > 1 && figures * 2 >= texts);      // (amounts with "on request" between them are still amounts)
    // digits apart with spaces are thousands, but not phone numbers (one starts with a 0 or a +) nor ids (nine digits or
    // more and all as long: 552 100 554)
    const spaces = enough && apart > 0 && !tel && (lengths.size > 1 || Math.max(...lengths) < 9);
    // whole numbers as long as each other, and one that starts with a 0: codes (a postcode, an item), all of them kept as
    // written, or 07773 is a word and 89232 a number, and they sort and match apart (89232 may be a number here already).
    // One alone (10, 07, 12) is a number someone wrote so, unless the column is named as codes: the others go on counting
    const codes = digits + whole;
    if (zeros && codes > 1 && digits === figures && plain === digits + whole && codes * 5 >= (texts + whole) * 4 && long.get(zeros.length) * 5 >= codes * 4 && (zeroed > 1 || (named && saysCodes(rows[head][c])))) {
      let others = false;
      for (let r = top; r < rows.length; r++) { const w = rows[r][c], v = typeof w === "number" ? String(w) : typeof w === "string" ? w.trim().replace(/^'(?=0\d+$)/, "") : w; if (typeof v === "string" && /^\d+$/.test(v.trim())) { if (!/^0\d/.test(v.trim())) others = true; out[r][c] = { v: v.trim() }; } }
      if (others) said.push(`${name} has codes that start with a 0 (${zeros}), so all of it stays as written`);
      continue;
    }

    // the numbers
    const both = dec[","] && dec["."], own = both ? "both" : dec[","] ? "," : dec["."] ? "." : null, coin = coins.size === 1 ? [...coins.keys()][0] : null, mark = !enough ? null : own || (dec[""] && (fileMark || coin)) || "";
    const writes = (k) => (k && k !== "both" && k !== L.dec ? [locale, ...Object.keys(LOCALES)].find((l) => loc(l).dec === k) : null), other = writes(mark);
    // among words too, 1.234 is never read against what the file proves
    const stray = !enough && dec[""] ? writes(own || fileMark) : null;
    if (!own && coin && mark === coin && enough) said.push(`${name}: ${coins.get(coin)} was read as a thousand and more, as money has no three decimals`);
    else if (!own && dec[""] && fileMark && enough) said.push(`${name}: ${dec[""]} was read the way the file's other columns write numbers, with a decimal ${fileMark === "," ? "comma" : "point"}`);
    else if (mark === "both" && dec[""]) said.push(`${name} has both 1,5 and 1.5, so ${dec[""]} could be read two ways and stays text`);
    else if (mark === "" && dec[""]) { const p = parseInput(dec[""], locale); if (typeof p.v === "number") said.push(`${name}: the ${dec[""].includes(",") ? "comma" : "point"} in ${dec[""]} was read as the ${dec[""].includes(L.dec) ? "decimal" : "thousands"} mark. Nothing in the column says which it is`); }

    if (minus && mostly(figures)) said.push(`${name}: ${minus} was read as a negative number, for the minus at its end`);

    if (sided > 1 && sided * 2 >= texts && [...sides.keys()].some((k) => k.length > 1 || (cents && sides.has(OTHER[k])))) said.push(`${name}: ${[...sides.values()].slice(0, 2).join(" and ")} stay text and a sum leaves them out, as nothing says which side counts as minus`);

    // TRUE and FALSE in another language: a column of nothing else
    const yes = words.size && words.size < 3 && Object.keys(YES).find((y) => [...words].every((w) => w === y || w === YES[y]));
    if (yes && (words.size === 2 || lang || L.dec === ",")) {
      for (let r = top; r < rows.length; r++) { const t = typeof rows[r][c] === "string" ? rows[r][c].trim() : ""; if (words.has(t)) out[r][c] = { v: t === yes }; }
      said.push(`${name}: ${[yes, YES[yes]].filter((w) => words.has(w)).join(" and ")} came in as ${[words.has(yes) && "TRUE", words.has(YES[yes]) && "FALSE"].filter(Boolean).join(" and ")}`);
      continue;
    }

    // the dates
    let order = day.dmy && day.mdy ? "both" : day.dmy ? true : day.mdy ? false : null;
    if (order === "both") said.push(`${name} has dates with the day first and with the month first, so they stay text`);
    else if (order == null && day[""]) {
      const example = day[""].split(/[T\s]/)[0];
      if (asked === "dmy" || asked === "mdy") order = asked === "dmy";
      else if (lang) order = true;      // who writes a decimal comma writes the day first
      else { unsure.push({ column: name, example }); said.push(`${name}: ${example} was read with the ${L.dmy ? "day" : "month"} first. No date in the column says which it is`); }
    }
    const dated = order === true || order === false ? order : day[""] ? L.dmy : null;

    if (!other && !stray && !spaces && !ticks && mark !== "both" && dated == null && !plain) continue;
    for (let r = top; r < rows.length; r++) {
      const v = rows[r][c];
      if (typeof v !== "string" || !v.trim()) continue;
      const t = v.trim();
      if (DAY.test(t)) {
        if (order === "both") out[r][c] = { v };
        else if (dated != null) { const p = parseDate(t, locale, dated); if (p) out[r][c] = { v: p.v, fmt: ownFormat(t, dated, p.v) || p.fmt }; else if (dated !== L.dmy) out[r][c] = { v }; }
        continue;
      }
      if (SMALL.test(t)) { if (plain > 1 && mostly(figures) && !/^\(0\d/.test(t)) out[r][c] = { v: -Number(t.slice(1, -1)) || 0 }; continue; }
      const b = figuresOf(r, c, t);
      if (b == null) continue;
      const p = proof(b), by = mark === "both" ? (p === "" ? "text" : writes(p)) : p === "" ? other || stray : other;
      if (by === "text") { out[r][c] = { v }; continue; }
      const l = by || locale, one = asWritten(t, l, (by || spaces) && APART.test(t)), money = mostly(figures) ? amountIn(one, l) : null;
      if (money) { out[r][c] = money; continue; }
      if (!by && one === t) continue;
      const x = parseInput(one, l);
      out[r][c] = typeof x.v === "number" && !isDateFormat(x.fmt) ? { v: x.v, ...(x.fmt ? { fmt: x.fmt } : {}) } : { v };
    }
  }
  if (places) keepPlaces(rows, out, top, width, locale);
  if (places) zonedTimes(rows, out, top, width, said, (c) => (head != null && typeof rows[head][c] === "string" && rows[head][c].trim() ? `“${rows[head][c].trim()}”` : `Column ${colName(c)}`));
  return { rows: out, said, unsure, ...(lang ? { lang } : {}) };
}

READ.columns = readColumns;
