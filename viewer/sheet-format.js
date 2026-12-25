// OpenRender sheets: dates as serial numbers, number formats, and what a typed value means. Shared by the page and
// the server.
//
//   toSerial(y, m, d) / fromSerial(n) -> {y, m, d, H, M, S, wd}   days since 1899-12-30, as spreadsheets count them
//   formatValue(value, fmt, locale, names?) -> {text, color?, gap?}     (names: "en", whose days and months) Excel-style patterns: 0.00, #,##0, 0%, $#,##0.00,
//                                                                 yyyy-mm-dd, mmm d, h:mm AM/PM, "text";[Red]-0 ...
//                                                                 gap: the room of a "* " is after this many letters, so the € of an accounting format
//                                                                 stands at the left of the cell and its number at the right
//   parseInput(text, locale) -> {v, fmt?} | {f}                   a number, percent, currency, date, time, boolean
//                                                                 or text, as a person typed it; "=" starts a formula
//   displayGeneral(n)                                             a number with no format: up to 10 significant digits
//   fullNumber(n)                                                 a number in full: 15 significant digits

import { dict } from "./own.js";

const DAY_MS = 86400000;
const EPOCH = Date.UTC(1899, 11, 30);
// the day after the last one a sheet counts, 31 December 9999
export const MAX_SERIAL = 2958466;

export function toSerial(y, m, d, H = 0, M = 0, S = 0) {
  return (Date.UTC(y, m - 1, d) - EPOCH) / DAY_MS + (H * 3600 + M * 60 + S) / 86400;
}
export function fromSerial(n) {
  const days = Math.floor(n + 1e-9);
  let secs = Math.round((n - days) * 86400);
  const t = new Date(EPOCH + days * DAY_MS);
  if (secs >= 86400) secs = 86399;
  return {
    y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: t.getUTCDay(),
    H: Math.floor(secs / 3600), M: Math.floor((secs % 3600) / 60), S: secs % 60,
  };
}
// The same for what a person reads: day 0, which an empty cell is, is the day before 1 January 1900, as in Excel, so the
// month of an empty cell is not a December.
export function dayParts(n) { const t = fromSerial(n); return n >= 0 && n < 1 ? { ...t, y: 1900, m: 1, d: 0 } : t; }

// Today in a time zone, as {y, m, d, H, M, S}.
export function nowIn(timeZone, at = Date.now()) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timeZone || undefined, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" }).formatToParts(new Date(at));
    const g = (k) => Number(parts.find((p) => p.type === k)?.value);
    return { y: g("year"), m: g("month"), d: g("day"), H: g("hour") % 24, M: g("minute"), S: g("second") };
  } catch {
    const d = new Date(at);
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), H: d.getHours(), M: d.getMinutes(), S: d.getSeconds() };
  }
}

// Today in a time zone, as a serial day number.
export function todayIn(timeZone) { const t = nowIn(timeZone); return toSerial(t.y, t.m, t.d); }

// ---------- locales

export const LOCALES = dict({
  "en-US": { label: "English (United States)", dec: ".", group: ",", cur: "$", date: "m/d/yyyy", dmy: false },
  "en-GB": { label: "English (United Kingdom)", dec: ".", group: ",", cur: "£", date: "dd/mm/yyyy", dmy: true },
  "nl-NL": { label: "Nederlands (Nederland)", dec: ",", group: ".", cur: "€", date: "d-m-yyyy", dmy: true },
  "de-DE": { label: "Deutsch (Deutschland)", dec: ",", group: ".", cur: "€", date: "dd.mm.yyyy", dmy: true },
  "fr-FR": { label: "Français (France)", dec: ",", group: " ", cur: "€", date: "dd/mm/yyyy", dmy: true },
});
export const loc = (l) => LOCALES[l] || LOCALES["en-US"];

// Names of months and days, in full and short, as Excel writes them in that language. Written out here: a browser's own
// differ from the server's.
const names = (months, mmm, days, ddd) => ({ months: months.split(" "), mmm: mmm.split(" "), days: days.split(" "), ddd: ddd.split(" ") });
const NAMES = dict({
  en: names("January February March April May June July August September October November December", "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec", "Sunday Monday Tuesday Wednesday Thursday Friday Saturday", "Sun Mon Tue Wed Thu Fri Sat"),
  nl: names("januari februari maart april mei juni juli augustus september oktober november december", "jan feb mrt apr mei jun jul aug sep okt nov dec", "zondag maandag dinsdag woensdag donderdag vrijdag zaterdag", "zo ma di wo do vr za"),
  de: names("Januar Februar M\u00e4rz April Mai Juni Juli August September Oktober November Dezember", "Jan Feb Mrz Apr Mai Jun Jul Aug Sep Okt Nov Dez", "Sonntag Montag Dienstag Mittwoch Donnerstag Freitag Samstag", "So Mo Di Mi Do Fr Sa"),
  fr: names("janvier f\u00e9vrier mars avril mai juin juillet ao\u00fbt septembre octobre novembre d\u00e9cembre", "janv f\u00e9vr mars avr mai juin juil ao\u00fbt sept oct nov d\u00e9c", "dimanche lundi mardi mercredi jeudi vendredi samedi", "dim lun mar mer jeu ven sam"),
});
export const langOf = (locale) => (loc(locale) === LOCALES[locale] ? locale.slice(0, 2) : "en");
// The lists a row of days or months goes on in when it is filled, in small letters: the workbook's language's, then English.
export const dayAndMonthNames = (locale) => [NAMES[langOf(locale)], NAMES.en].flatMap((x) => [x.ddd, x.days, x.mmm, x.months]).map((list) => list.map((w) => w.toLowerCase()));
// The languages a format can ask for with Windows' number for them ([$-413]mmmm is Dutch). One of ours has its names above, another its
// names from the browser.
const LCIDS = { 0x05: "cs", 0x06: "da", 0x07: "de", 0x08: "el", 0x09: "en", 0x0a: "es", 0x0b: "fi", 0x0c: "fr", 0x0e: "hu", 0x10: "it", 0x13: "nl", 0x14: "nb", 0x15: "pl", 0x16: "pt", 0x18: "ro", 0x19: "ru", 0x1d: "sv", 0x1f: "tr", 0x22: "uk" };
function formatLang(code) {
  if (/^[a-z]{2}(-|$)/i.test(code)) return code.slice(0, 2).toLowerCase();
  const n = parseInt(code, 16) & 0xffff;
  return n >= 0xf000 ? null : LCIDS[n & 0x3ff] || null;      // F800 and F400: the computer's own date and time
}
function namesIn(lang) {
  if (NAMES[lang]) return NAMES[lang];
  const list = (n, opts, at) => { const f = new Intl.DateTimeFormat(lang, { ...opts, timeZone: "UTC" }), key = Object.keys(opts)[0]; return Array.from({ length: n }, (_, i) => f.formatToParts(at(i)).find((p) => p.type === key).value.replace(/\.$/, "")); };
  const month = (i) => Date.UTC(2026, i, 15), day = (i) => Date.UTC(2026, 0, 4 + i);      // 4 January 2026 is a Sunday
  try { return (NAMES[lang] = { months: list(12, { month: "long", day: "numeric" }, month), mmm: list(12, { month: "short", day: "numeric" }, month), days: list(7, { weekday: "long" }, day), ddd: list(7, { weekday: "short" }, day) }); } catch { return NAMES.en; }
}
// Without accents, in small letters: how names of months are looked up and texts are put in order.
export const plainLetters = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u00df\u00e6\u0153\u00f8\u0111\u0142\u0131\u2018\u2019\u201c\u201d\u2010-\u2014\u00a0\u202f]/g, (c) => PLAIN[c]);
const PLAIN = { "\u00df": "ss", "\u00e6": "ae", "\u0153": "oe", "\u00f8": "o", "\u0111": "d", "\u0142": "l", "\u0131": "i", "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u00a0": " ", "\u202f": " " };
// a month's name in any of the four languages, in full or short -> 1 to 12
const MONTH_NO = new Map([["sept", 9], ["mar", 3], ["maa", 3], ["juill", 7], ["janner", 1]]);
for (const { months, mmm } of Object.values(NAMES)) for (const list of [months, mmm]) list.forEach((m, i) => MONTH_NO.set(plainLetters(m), i + 1));

// ---------- rounding

// |n| in units of 10^-places, rounded "half" (away from zero), "up" or "down", as a BigInt. It rounds the decimal digits
// a person sees, 15 of them as spreadsheets count (1.005 is 1.005, not the 1.00499999999999989 it is stored as), or
// every digit the number has where the 15 end before the place. ROUND and what a format shows both come from here.
function roundUnits(n, places, how = "half") {
  const a = Math.abs(n);
  let [m, e] = a.toExponential(14).split("e");
  if (Number(e) + places + 1 >= 15) [m, e] = a.toExponential().split("e");
  const ds = m.replace(".", ""), keep = Number(e) + places + 1;
  const rest = keep < 0 ? "0" + ds : ds.slice(keep);
  const more = how === "half" ? rest[0] >= "5" : how === "up" && /[1-9]/.test(rest);
  return BigInt(keep > 0 ? ds.slice(0, keep).padEnd(keep, "0") : "0") + (more ? 1n : 0n);
}
export function roundTo(n, places, how = "half") {
  if (!n || !Number.isFinite(n) || places > 330) return n;
  if (places < -310) return 0;
  return Math.sign(n) * Number(`${roundUnits(n, places, how)}e${-places}`) || 0;
}
// |n| times 10^shift with this many decimals, as [whole digits, decimal digits].
function fixedDigits(n, decs, shift = 0) {
  const s = String(roundUnits(n, decs + shift)).padStart(decs + 1, "0");
  return [s.slice(0, s.length - decs), s.slice(s.length - decs)];
}

// ---------- General: no format

export function displayGeneral(n, locale) {
  if (!Number.isFinite(n)) return "#NUM!";
  let s;
  if (n === 0) s = "0";
  else if (Math.abs(n) >= 1e11 || Math.abs(n) < 1e-9) s = n.toExponential(5).replace(/\.?0+e/, "E").replace("e", "E").replace(/E\+?/, (x) => (x.includes("-") ? x : "E+"));
  else if (Number.isInteger(n)) s = String(n);
  else s = String(Number(n.toPrecision(10)));
  if (s.includes("e")) s = Number(n.toPrecision(6)).toExponential().toUpperCase();
  const L = loc(locale);
  return L.dec === "." ? s : s.replace(".", L.dec);
}

// A number in full, with the 15 digits spreadsheets keep: what text holds (=A1&"") and what a cell's editor shows.
export function fullNumber(n, locale) {
  if (!Number.isFinite(n)) return "#NUM!";
  const s = String(Number.isSafeInteger(n) ? n : Number(n.toPrecision(15))).toUpperCase();
  return loc(locale).dec === "." ? s : s.replace(".", loc(locale).dec);
}

// ---------- number formats

const fmtCache = new Map();

function splitSections(fmt) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '"') q = !q;
    if (ch === "\\" && !q) { cur += ch + (fmt[i + 1] || ""); i++; continue; }
    if (ch === ";" && !q) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

// a section without its texts and its brackets, [h] [m] [s] (time that runs past 24 hours or 60 minutes) kept
const bare = (sec) => sec.replace(/"[^"]*"|\\.|\[(?!(?:h+|m+|s+)\])[^\]]*\]/gi, "");
const isDateFmt = (sec) => /[yd]|(?<![#0?.,])m|[hs]|AM\/PM|A\/P/i.test(bare(sec));

// Words written into a number's format without quotes (#,##0 USD, 0 days) are words, not parts of a date. A 0 after the
// seconds (ss.00) is the date's own.
const NUMBER = /[#?]|(?<!s[.,]?0*)0/i;
const quoteWords = (sec) => (NUMBER.test(bare(sec)) ? sec.replace(/"[^"]*"|\\.|[_*].|\[[^\]]*\]|E(?=[+-])|[a-z]+/gi, (m) => (/^[a-z]+$/i.test(m) && !/^(E|General)$/i.test(m) ? `"${m}"` : m)) : sec);

// A format's code as Excel in Dutch, German or French has it (dd-mm-jjjj uu:mm, TT.MM.JJJJ, jj/mm/aaaa, #.##0,00), as the
// English one, which is what is kept: for TEXT and the Custom format box. English codes go on working in every workbook,
// since files and agents write those. Where marks can mean two things, #,##0 and #.##0 are thousands and 0.00 and 0,00
// decimals; point: a code with one point and no comma has the English one (#.### is up to three decimals).
const COLOR_WORDS = dict({ rood: "red", rot: "red", rouge: "red", blauw: "blue", blau: "blue", bleu: "blue", groen: "green", "gr\u00fcn": "green", vert: "green", zwart: "black", schwarz: "black", noir: "black", wit: "white", "wei\u00df": "white", blanc: "white", geel: "yellow", gelb: "yellow", jaune: "yellow", cyaan: "cyan", zyan: "cyan" });
const LITERAL = String.raw`"[^"]*"?|\\.|[_*].`, codes = new Map();
export function englishCode(fmt, locale, { point = false } = {}) {
  if (fmt.length > 255 || fmt === "@" || fmt === "General") return fmt;
  const key = `${locale}${point ? "." : ""} ${fmt}`, had = codes.get(key);
  if (had != null) return had;
  const lang = langOf(locale), general = lang === "nl" ? /^standaard$/i : lang === "en" ? null : /^standard$/i;
  const code = splitSections(fmt).map((sec) => {
    sec = sec.replace(new RegExp(`${LITERAL}|\\[([^\\]$]*)\\]|\\p{L}+`, "gu"), (m, inside) => {
      if (inside == null) return general?.test(m) ? "General" : m;
      const word = inside.toLowerCase();
      if (/^u+$/.test(word)) return `[${word.replace(/u/g, "h")}]`;
      return `[${COLOR_WORDS[word] || inside.replace(/^(?:kleur|farbe|couleur)(?= *\d)/i, "color").replace(/^([<>=]+-?\d*),(?=\d)/, "$1.")}]`;
    });
    return NUMBER.test(bare(sec)) ? englishMarks(sec, lang, point) : englishLetters(sec, lang);
  }).join(";");
  if (codes.size >= 500) codes.clear();
  codes.set(key, code);
  return code;
}
// Only words made of a code's letters are read (JJJJMMTT, not jaar or the T in yyyy-mm-ddThh:mm), and only for a part the
// format doesn't already have in English.
function englishLetters(sec, lang) {
  const word = /^(?:([dmyhsjtua])\1*|(?:([dmyhsjtua])\2+)+)$/i, all = new RegExp(`${LITERAL}|\\[[^\\]]*\\]|AM\\/PM|A\\/P|(?<=s),(?=0)|\\p{L}+`, "giu");
  const used = (sec.match(all) || []).filter((w) => word.test(w)).join(" ").toLowerCase(), has = (x) => used.includes(x), to = {};
  if (has("t") && !has("d")) to.t = "d";
  if (has("u") && !has("h")) to.u = "h";
  // j is the year, but in French the day
  if (has("j")) to.j = !to.t && !has("d") && (has("y") || has("aa") || lang === "fr") ? "d" : has("y") ? "j" : "y";
  if (has("aa") && !has("y") && (lang === "fr" || to.j === "d")) to.a = "y";
  return sec.replace(all, (m) => (m === "," ? "." : word.test(m) && !/^a$/i.test(m) ? m.replace(/[tuja]/gi, (x) => to[x.toLowerCase()] || x) : m));
}
function englishMarks(sec, lang, point) {
  if (fractionAt(sec)) return sec;
  const at = /[0#?](?:[0#?., \u00a0\u202f]*[0#?])?[.,]*/.exec(sec.replace(new RegExp(`${LITERAL}|\\[[^\\]]*\\]|E[+-][0#]+`, "gi"), (t) => "\0".repeat(t.length)));
  if (!at) return sec;
  const p = at[0], core = p.replace(/[.,]+$/, ""), put = (x) => sec.slice(0, at.index) + x + sec.slice(at.index + p.length);
  const spaces = /(?<=[#?])[ \u00a0\u202f](?=[0#?]{3}(?![0#?]))/g;
  if (lang === "fr" && spaces.test(core)) return put(p.replace(/,/g, ".").replace(spaces, ","));
  const commas = core.split(",").length - 1, points = core.split(".").length - 1;
  const own = /\..*,/.test(core)                                         // #.##0,00: English has no such code
    || lang !== "en" && (commas ? commas === 1 && !points && !/[#?],[#?]{2}[0#?]$/.test(core) : points > 1 || !point && /[#?]\.[#?]{2}[0#?]$/.test(core));
  return own ? put(p.replace(/[.,]/g, (x) => (x === "." ? "," : "."))) : sec;
}

function compile(fmt) {
  if (fmt.length > 255) fmt = "General";
  let hit = fmtCache.get(fmt);
  if (hit) return hit;
  const secs = splitSections(fmt).map((raw) => {
    let color = null, cond = null;
    let s = raw.replace(/\[(red|blue|green|black|white|yellow|magenta|cyan|color\s*\d+)\]/gi, (m, c) => { color = c.toLowerCase(); return ""; });
    s = s.replace(/\[([<>=]{1,2})(-?[\d.]+)\]/, (m, op, v) => { cond = { op, v: Number(v) }; return ""; });
    let lang = null;
    s = s.replace(/\[\$([^\]-]*)(?:-([^\]]*))?\]/g, (m, sym, code) => { if (code) lang = formatLang(code); return `"${sym}"`; });
    s = quoteWords(s);
    return { raw: s, color, cond, lang, date: isDateFmt(s), text: s.includes("@") };
  });
  hit = { secs, text: secs.length > 3 ? secs[3] : secs.find((x) => x.text) || null };
  fmtCache.set(fmt, hit);
  return hit;
}

export function isDateFormat(fmt) {
  if (!fmt || fmt === "General" || fmt === "@") return false;
  return compile(fmt).secs[0].date;
}
// "date" for a format that shows a day (with or without a time), "time" for a clock time or a length of time, else null.
export function dateKind(fmt) {
  if (!isDateFormat(fmt)) return null;
  const s = bare(compile(fmt).secs[0].raw).replace(/AM\/PM|A\/P/gi, "h");
  return /[yd]/i.test(s) || !/[hs]/i.test(s) && !/\[m+\]/i.test(s) ? "date" : "time";
}
// b is the format a with decimals: $#,##0 and $#,##0.00.
export const finer = (a, b) => b !== a && typeof b === "string" && b.replace(/0\.0+/g, "0") === a;
// The format for a time taken from another, both with a time in them ([h]:mm, with seconds when one shows them), or null.
export function elapsedFormat(a, b = a) {
  const parts = [a, b].map((f) => (dateKind(f) ? bare(compile(f).secs[0].raw).replace(/AM\/PM|A\/P/gi, "h") : ""));
  return parts.every((s) => /[hs]/i.test(s)) ? (parts.some((s) => /s/i.test(s)) ? "[h]:mm:ss" : "[h]:mm") : null;
}
export function isPercentFormat(fmt) { return !!fmt && /%/.test(String(fmt).replace(/"[^"]*"|\\./g, "")); }

// |n| in a numeric section, as {text, zero}: zero when every digit shown is 0. The section is read into pieces: {lit}
// text, {d} a digit place (0 # ?), {dot}, {exp} and {general}. Digits go into the places right to left, around any text
// between them (000-00-0000), and what is left over goes into the first place. gap: where the section leaves room (* ).
function numberPart(n, s, locale) {
  const L = loc(locale);
  const at = fractionAt(s);
  if (at) return fractionPart(Math.abs(n), s.slice(0, at.index), at[2], s.slice(at.index + at[0].length), locale);
  const ps = [];
  let shift = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') { const j = s.indexOf('"', i + 1); ps.push({ lit: s.slice(i + 1, j < 0 ? s.length : j) }); i = j < 0 ? s.length : j; continue; }
    if (ch === "\\") { ps.push({ lit: s[++i] || "" }); continue; }
    if (ch === "_") { ps.push({ lit: " " }); i++; continue; }
    if (ch === "*") { if (s[++i] === " ") ps.push({ lit: "", gap: true }); continue; }
    const word = /^(?:general|E[+-][0#]+)/i.exec(s.slice(i));
    if (word) { ps.push(/^g/i.test(word[0]) ? { general: true } : { exp: word[0] }); i += word[0].length - 1; continue; }
    if (ch === "%") shift += 2;
    if (ch === "0" || ch === "#" || ch === "?") ps.push({ d: ch });
    else if (ch === "." && !ps.some((p) => p.dot)) ps.push({ dot: true });
    else ps.push(ch === "," ? { comma: true } : { lit: ch });
  }
  const show = () => ps.map((p) => p.lit ?? "").join(""), room = ps.findIndex((p) => p.gap), gap = () => (room < 0 ? undefined : ps.slice(0, room).map((p) => p.lit ?? "").join("").length);
  if (ps.some((p) => p.general)) { for (const p of ps) if (p.general) p.lit = displayGeneral(Math.abs(n), locale); return { text: show(), zero: n === 0, gap: gap() }; }
  const places = ps.filter((p) => p.d);
  if (!places.length) { for (const p of ps) if (p.comma) p.lit = ","; else if (p.dot) p.lit = "."; return { text: show(), zero: false, gap: gap() }; }
  // a comma between two digit places groups by thousands; commas right after the last one each divide by 1000
  const last = ps.indexOf(places[places.length - 1]);
  let grouping = false;
  for (let k = last + 1; ps[k]?.comma; k++) { shift -= 3; ps[k].lit = ""; }
  const dot = ps.findIndex((p) => p.dot);
  for (let k = dot - 1; dot > 0 && ps[k]?.comma; k--) { shift -= 3; ps[k].lit = ""; }
  for (const [k, p] of ps.entries()) if (p.comma && p.lit == null) { if (k < last && k > ps.indexOf(places[0])) { grouping = true; p.lit = ""; } else p.lit = ","; }
  const whole = [], decs = [];
  for (const [k, p] of ps.entries()) if (p.d) (dot >= 0 && k > dot ? decs : whole).push(p);
  const sci = ps.find((p) => p.exp);
  let is, ds;
  if (sci) {
    let exp = n === 0 ? 0 : Number(n.toExponential(14).split("e")[1]) + shift;
    [is, ds] = fixedDigits(n, decs.length, shift - exp);
    if (is === "10") { exp++; is = "1"; }
    sci.lit = "E" + (exp < 0 ? "-" : sci.exp[1] === "+" ? "+" : "") + String(Math.abs(exp)).padStart(sci.exp.length - 2, "0");
  } else [is, ds] = fixedDigits(n, decs.length, shift);
  const zero = /^0*$/.test(is + ds);
  if (is === "0") is = "";
  whole.forEach((p, k) => {
    const at = whole.length - 1 - k;         // how many places stand to its right
    const digits = k ? is[is.length - 1 - at] ?? "" : is.slice(0, Math.max(0, is.length - at));
    p.lit = "";
    const text = digits || (p.d === "0" ? "0" : "");
    for (let x = 0; x < text.length; x++) { const right = at + text.length - 1 - x; p.lit += text[x] + (grouping && right && right % 3 === 0 ? L.group : ""); }
  });
  // optional decimals (#) drop trailing zeros
  let keep = decs.length;
  while (keep && decs[keep - 1].d !== "0" && ds[keep - 1] === "0") keep--;
  decs.forEach((p, k) => { p.lit = k < keep ? ds[k] : ""; });
  if (dot >= 0) ps[dot].lit = (whole.length ? "" : is) + (keep ? L.dec : "");
  return { text: show(), zero, gap: gap() };
}

// where the fraction stands in a section, with its text in quotes blanked out
const fractionAt = (s) => /([0#?]+)\s*\/\s*([0-9#?]+)/.exec(s.replace(/"[^"]*"|\\./g, (t) => "\0".repeat(t.length)));
// |n| as a fraction: # ?/? the nearest with as many digits below the line as places (up to 3), # ?/8 in eighths. Whole
// numbers go before it when the format has a place for them, and a whole number shows no fraction.
function fractionPart(n, before, below, after, locale) {
  const mixed = /[0#?]/.test(before.replace(/"[^"]*"|\\./g, "")), set = /[1-9]/.test(below) ? Number(below.replace(/[#?]/g, "0")) : 0;
  let whole = mixed ? Math.floor(n) : 0, rest = n - whole, d = set || 1, up = Math.round(rest * d);
  if (!set) for (let x = 2, most = 10 ** Math.min(3, below.length) - 1; x <= most; x++) {
    const u = Math.round(rest * x);
    if (Math.abs(rest - u / x) < Math.abs(rest - up / d) - 1e-12) { d = x; up = u; }
  }
  if (mixed && up === d) { whole++; up = 0; }
  const lead = numberPart(whole, mixed && !whole && !up ? before.replace(/[#?](?=[^0#?]*$)/, "0") : before, locale).text;
  return { text: ((mixed && !up ? lead.trimEnd() : lead + up + "/" + d) + numberPart(0, after, locale).text).trim(), zero: !whole && !up };
}

function datePart(n, s, lang) {
  const named = namesIn(lang), ampm = /AM\/PM|A\/P/i.test(s);
  const out = [];
  let i = 0;
  const tokens = [];
  while (i < s.length) {
    const rest = s.slice(i);
    if (s[i] === '"') { const j = s.indexOf('"', i + 1); tokens.push({ lit: s.slice(i + 1, j < 0 ? s.length : j) }); i = j < 0 ? s.length : j + 1; continue; }
    if (s[i] === "\\") { tokens.push({ lit: s[i + 1] || "" }); i += 2; continue; }
    const m = /^(yyyy|yyy|yy|y|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM|am\/pm|A\/P|a\/p|\.0+|\[h+\]|\[m+\]|\[s+\])/i.exec(rest);
    if (m) { tokens.push({ k: m[0] }); i += m[0].length; continue; }
    tokens.push({ lit: s[i] }); i++;
  }
  // m after h or before s is minutes
  for (let k = 0; k < tokens.length; k++) {
    const tk = tokens[k].k;
    if (!tk || !/^m{1,2}$/i.test(tk)) continue;
    const prev = tokens.slice(0, k).reverse().find((x) => x.k);
    const next = tokens.slice(k + 1).find((x) => x.k);
    if ((prev && /^\[?h/i.test(prev.k)) || (next && /^\[?s/i.test(next.k))) tokens[k].min = true;
  }
  // with parts of a second in the format it counts those, else whole seconds
  const per = Math.pow(10, (tokens.find((x) => x.k?.startsWith("."))?.k.length || 1) - 1);
  const units = Math.round(n * 86400 * per), secs = Math.floor(units / per);
  const t = dayParts(per > 1 ? secs / 86400 : n);
  for (const tk of tokens) {
    if (tk.lit != null) { out.push(tk.lit); continue; }
    const k = tk.k, lk = k.toLowerCase();
    if (tk.min) { out.push(lk === "mm" ? String(t.M).padStart(2, "0") : String(t.M)); continue; }
    if (lk === "yyyy" || lk === "yyy") out.push(String(t.y));
    else if (lk === "yy" || lk === "y") out.push(String(t.y % 100).padStart(2, "0"));
    else if (lk === "mmmmm") out.push(named.months[t.m - 1][0]);
    else if (lk === "mmmm") out.push(named.months[t.m - 1]);
    else if (lk === "mmm") out.push(named.mmm[t.m - 1]);
    else if (lk === "mm") out.push(String(t.m).padStart(2, "0"));
    else if (lk === "m") out.push(String(t.m));
    else if (lk === "dddd") out.push(named.days[t.wd]);
    else if (lk === "ddd") out.push(named.ddd[t.wd]);
    else if (lk === "dd") out.push(String(t.d).padStart(2, "0"));
    else if (lk === "d") out.push(String(t.d));
    else if (lk === "hh" || lk === "h") { const h = ampm ? ((t.H + 11) % 12) + 1 : t.H; out.push(lk === "hh" ? String(h).padStart(2, "0") : String(h)); }
    else if (lk[0] === "[") out.push(String(Math.floor(secs / (lk[1] === "h" ? 3600 : lk[1] === "m" ? 60 : 1))).padStart(lk.length - 2, "0"));
    else if (lk === "ss" || lk === "s") out.push(lk === "ss" ? String(t.S).padStart(2, "0") : String(t.S));
    else if (lk === "am/pm") out.push(t.H < 12 ? "AM" : "PM");
    else if (lk === "a/p") out.push(t.H < 12 ? "A" : "P");
    else if (lk.startsWith(".")) out.push("." + String(units % per).padStart(lk.length - 1, "0"));
  }
  return out.join("");
}

function textSection(v, s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') { const j = s.indexOf('"', i + 1); out += s.slice(i + 1, j < 0 ? s.length : j); i = j < 0 ? s.length : j; continue; }
    if (ch === "\\") { out += s[i + 1] || ""; i++; continue; }
    if (ch === "_" || ch === "*") { i++; continue; }      // (room beside the words: none is needed)
    out += ch === "@" ? v : ch;
  }
  return out;
}

const COLORS = { red: "#d0302f", blue: "#2a5bd7", green: "#1e8a4c", black: null, white: "#fff", yellow: "#a17c00", magenta: "#c03a83", cyan: "#0e6d80" };

// value: number, string, boolean, null or {error}. -> {text, color?}
export function formatValue(v, fmt, locale = "en-US", names = null) {
  if (v == null || v === "") return { text: "" };
  if (typeof v === "object" && v.error) return { text: v.error, error: true };
  if (typeof v === "boolean") return { text: v ? "TRUE" : "FALSE" };
  const L = loc(locale);
  // Longer than Excel takes (255): only a file made to be slow has one, and reading it costs time for each cell shown.
  if (!fmt || fmt === "General" || fmt.length > 255) {
    if (typeof v === "number") return { text: displayGeneral(v, locale) };
    return { text: String(v) };
  }
  if (fmt === "@") return { text: typeof v === "number" ? displayGeneral(v, locale) : String(v) };
  const c = compile(fmt);
  if (typeof v === "string") {
    return c.text ? { text: textSection(v, c.text.raw), color: COLORS[c.text.color] || undefined } : { text: v };
  }
  let sec, n = v, neg = false;
  const sx = c.secs.filter((x) => !x.text || c.secs.length > 3);
  const conds = sx.some((x) => x.cond);
  if (conds) {
    const test = (cd) => cd && (cd.op === ">" ? n > cd.v : cd.op === ">=" ? n >= cd.v : cd.op === "<" ? n < cd.v : cd.op === "<=" ? n <= cd.v : cd.op === "=" ? n === cd.v : n !== cd.v);
    sec = sx.find((x) => test(x.cond)) || sx.find((x) => !x.cond) || sx[0];
    // the minus sign stays, unless the section is for negative numbers alone and writes its own
    neg = n < 0 && !(sec.cond && /^</.test(sec.cond.op) && sec.cond.v <= 0 && /[-(]/.test(sec.raw));
  } else if (n < 0 && sx.length >= 2) { sec = sx[1]; n = -n; }
  else if (n === 0 && sx.length >= 3) sec = sx[2];
  else { sec = sx[0]; if (n < 0) neg = true; }
  let text, gap;
  if (sec.date) {
    // a length of time may be negative, a date or a clock time not
    const back = n < 0 && /\[[hms]+\]/i.test(sec.raw);
    if ((n < 0 && !back) || n >= MAX_SERIAL) return { text: "#NUM!", error: true };
    const lang = sec.lang || names || langOf(locale);
    text = back ? "-" + datePart(-n, sec.raw, lang) : datePart(n, sec.raw, lang);
  } else {
    const part = numberPart(n, sec.raw, locale);
    const minus = neg && !part.zero && /[0-9]/.test(part.text);
    text = minus ? "-" + part.text : part.text;
    if (part.gap != null) gap = part.gap + (minus ? 1 : 0);
  }
  return { text, color: COLORS[sec.color] || undefined, ...(gap != null ? { gap } : {}) };
}

// ---------- the formats the menus offer

export const FORMATS = {
  number: [["0", "1235"], ["0.0", "1234.6"], ["0.00", "1234.57"], ["#,##0", "1,235"], ["#,##0.00", "1,234.57"], ["0.00E+00", "1.23E+03"]],
  percent: [["0%", "12%"], ["0.0%", "12.3%"], ["0.00%", "12.35%"]],
  currency: [["$#,##0.00", "$1,234.57"], ["$#,##0", "$1,235"], ["€#,##0.00", "€1,234.57"], ["£#,##0.00", "£1,234.57"], ["¥#,##0", "¥1,235"], ["$#,##0.00;($#,##0.00)", "($1,234.57)"]],
  // (the sign at the left of the cell, the number at the right, a dash for nothing)
  accounting: ["$", "€", "£"].map((c) => [`_(${c}* #,##0.00_);_(${c}* (#,##0.00);_(${c}* "-"??_);_(@_)`, `${c}1,234.57`]),
  date: [["m/d/yyyy", "12/10/2026"], ["yyyy-mm-dd", "2026-12-10"], ["d/m/yyyy", "10/12/2026"], ["mmm d, yyyy", "Dec 10, 2026"], ["mmmm d, yyyy", "December 10, 2026"], ["dddd, mmmm d, yyyy", "Thursday, December 10, 2026"], ["mmm yyyy", "Dec 2026"], ["h:mm AM/PM", "3:45 PM"], ["hh:mm", "15:45"], ["hh:mm:ss", "15:45:30"], ["m/d/yyyy h:mm AM/PM", "12/10/2026 3:45 PM"], ["yyyy-mm-dd hh:mm", "2026-12-10 15:45"]],
};

// More or fewer decimals for a format (null: General): the toolbar's .0 and .00 buttons.
export function changeDecimals(fmt, by, value) {
  if (!fmt || fmt === "General") {
    if (by < 0 && typeof value === "number") {
      const d = Math.max(0, (displayGeneral(value).split(".")[1] || "").length - 1);
      return d ? "0." + "0".repeat(d) : "0";
    }
    const d = typeof value === "number" ? (displayGeneral(value).split(".")[1] || "").length : 0;
    return "0." + "0".repeat(Math.max(1, d + Math.max(0, by)));
  }
  if (isDateFormat(fmt)) return fmt;
  return splitSections(fmt).map((full) => {
    if (fractionAt(full)) return full;
    const tail = /E[+-][0#]+.*$/is.exec(full)?.[0] || "";      // the exponent has no decimals
    const sec = full.slice(0, full.length - tail.length), at = (t) => t + tail;
    const last = sec.search(/[0#](?!.*[0#])/s);
    if (last < 0) return full;
    const dot = sec.lastIndexOf(".", last);
    const hasDot = dot >= 0 && /^[0#]*$/.test(sec.slice(dot + 1, last + 1));
    if (by > 0) return at(sec.slice(0, last + 1) + (hasDot ? "0" : ".0") + sec.slice(last + 1));
    if (!hasDot) return full;
    const decs = last - dot;
    return at(sec.slice(0, decs <= 1 ? dot : last) + sec.slice(last + 1));
  }).join(";");
}

// Names of months, or of days of the week, all of them: -> a compare that puts them in the year's or the week's order,
// else null. In English and in the sheet's own language, short or in full.
const calendars = new Map();
function calendar(locale) {
  if (calendars.has(locale)) return calendars.get(locale);
  const lists = [new Map(), new Map()], key = (s) => s.toLowerCase().replace(/\.$/, "");
  for (const l of ["en-US", locale]) for (const style of ["short", "long"]) try {
    const name = (what, t) => key(new Intl.DateTimeFormat(l, { [what]: style, timeZone: "UTC" }).format(t));
    for (let m = 0; m < 12; m++) lists[0].set(name("month", Date.UTC(2026, m, 15)), m);
    for (let d = 0; d < 7; d++) lists[1].set(name("weekday", Date.UTC(2026, 0, 4 + d)), locale === "en-US" ? d : (d + 6) % 7);      // 4 January 2026 is a Sunday
  } catch {}
  for (const { months, mmm, days, ddd } of [NAMES.en, NAMES[langOf(locale)]]) {
    for (const list of [months, mmm]) list.forEach((x, m) => lists[0].set(key(x), m));
    for (const list of [days, ddd]) list.forEach((x, d) => lists[1].set(key(x), locale === "en-US" ? d : (d + 6) % 7));
  }
  lists[0].set("sept", 8);
  calendars.set(locale, lists);
  return lists;
}
export function calendarOrder(labels, locale = "en-US") {
  const at = (list, v) => (typeof v === "string" ? list.get(v.trim().toLowerCase().replace(/\.$/, "")) : undefined);
  const list = labels.length > 1 ? calendar(locale).find((x) => labels.every((v) => at(x, v) != null)) : null;
  return list ? (a, b) => at(list, a) - at(list, b) : null;
}

// ---------- what a typed value means

const okDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() && y >= 1900 && y <= 9999;

export function parseNumber(s, locale = "en-US") {
  const L = loc(locale);
  let t = String(s).trim().replace(/^\u2212/, "-");              // a minus sign as it is printed
  if (!t || t.length > 400) return null;
  // what stands between thousands never comes after the decimals' mark, nor after a 0 in front: 1.234,567 and 0,875 are no numbers in English
  const g = L.group === " " ? "\\s" : `\\${L.group}`;
  if (new RegExp(`\\${L.dec}.*${g}|^[+-]?0+${g}\\d`).test(t)) return null;
  t = t.replace(new RegExp(`${g}(?=\\d{3}(\\D|$))`, "g"), "");
  if (L.dec === ",") t = t.replace(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// A year in two figures: 00 to 29 are 2000 to 2029, 30 to 99 are 1930 to 1999, as Excel reads them.
const fullYear = (s) => (s.length > 2 ? +s : +s + (+s < 30 ? 2000 : 1900));
// How such a day shows its year: as it was written, but in full before 2000, so 31-12-30 is seen to be in 1930.
export const yearShown = (written, day) => (written.length > 2 || day < toSerial(2000, 1, 1) ? "yyyy" : "yy");
const pad = (s, k) => (/^0\d/.test(s) ? k + k : k);
const LETTERS = "([\\p{L}]{3,10})";
const DAY_FIRST = new RegExp(`^(\\d{1,2})(\\.? |\\.|[-/])${LETTERS}(?:\\.?,? |\\.|[-/])(\\d{4}|\\d{2})$`, "u"), NAME_FIRST = new RegExp(`^${LETTERS}(?:\\.? |-)(\\d{1,2})(?:,? |-)(\\d{4})$`, "u");
const DAY_NAME = new RegExp(`^(\\d{1,2})\\.?[-/ ]?${LETTERS}\\.?(?:[-/, ]*(\\d{4}|\\d{2}))?$`, "u"), NAME_DAY = new RegExp(`^${LETTERS}\\.?[- ]?(\\d{1,2})$`, "u"), NAME_YEAR = new RegExp(`^${LETTERS}\\.?[-/, ]+(\\d{4})$`, "u");
const CLOCK = /(?:^|\s|T)(\d{1,2})(?::(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?(?:\s*(am|pm))?$/i, ANY_CLOCK = /(?:^|\s|T)(\d{1,4})(?::(\d{1,2})(?::(\d{1,2})(?:[.,](\d{1,9}))?)?)?(?: ?(am|pm))?$/i;

// The day and the time a text says -> {day, time, fmt} (day and time null when it doesn't name one), or null when it says
// neither. The one reader of dates: for what is typed or pasted, for text in a formula and for DATEVALUE.
// dmy: whether the day comes before the month, when something else than the locale says so. With points between them it
// always does, and the year has four figures: 10.1.12 is a version, except where dates are written so.
// loose: in a formula, where a text is asked for its day: also without a year (5-Jul, March 1: this year's), a month with
// its year (Feb 2011) and without anything between (1March). Typed, those stay text: 1-2, MARCH1 and 3/2026 are codes too.
export function readDate(text, locale = "en-US", { dmy = null, loose = false } = {}) {
  let t = String(text).trim();
  if (t.length > 60 || !/\d/.test(t)) return null;
  t = t.replace(/\s+/g, " ");
  const L = loc(locale), month = (s) => MONTH_NO.get(plainLetters(s)) || 0;
  let m, time = null, hours = "", day = null, fmt = null;
  const at = (loose ? ANY_CLOCK : CLOCK).exec(t);
  if (at && (at[2] || at[5])) {
    const half = (at[5] || "")[0]?.toLowerCase();
    let H = +at[1];
    const M = +(at[2] || 0), S = +(at[3] || 0);
    if (M > 59 || S > 59 || (half ? H > 12 : H > 23 && !loose)) return null;
    if (half) H = (H % 12) + (half === "p" ? 12 : 0);
    time = (H * 3600 + M * 60 + S + +`0.${at[4] || 0}`) / 86400;
    hours = half ? "h:mm AM/PM" : at[3] ? "hh:mm:ss" : "hh:mm";
    t = t.slice(0, at.index).trim();
  }
  if (t) {
    let y, mo, d;
    if ((m = (loose ? /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/ : /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/).exec(t))) { [y, mo, d] = [+m[1], +m[3], +m[4]]; fmt = m[2] === "/" ? "yyyy/mm/dd" : "yyyy-mm-dd"; }
    else if ((m = /^(\d{1,2})([/.-])(\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t))) {
      const points = t.includes(".");
      if (points && m[4].length < 4 && !L.date.includes(".")) return null;
      y = fullYear(m[4]); [d, mo] = points || (dmy ?? L.dmy) ? [+m[1], +m[3]] : [+m[3], +m[1]];
      if (loose && mo > 12 && d <= 12) [d, mo] = [mo, d];
      fmt = L.date;
    } else if ((m = DAY_FIRST.exec(t)) && (mo = month(m[3]))) {
      const by = m[2][0] === "." ? ". " : m[2] === " " ? " " : m[2];
      d = +m[1]; y = fullYear(m[4]); fmt = by === "-" || by === "/" ? `${pad(m[1], "d")}${by}mmm${by}${yearShown(m[4], toSerial(y, mo, d))}` : `d${by}mmm yyyy`;
    } else if ((m = NAME_FIRST.exec(t)) && (mo = month(m[1]))) { d = +m[2]; y = +m[3]; fmt = "mmm d, yyyy"; }
    else if (!loose) return null;
    else if ((m = /^(\d{1,2})[-/](\d{4})$/.exec(t))) [y, mo, d] = [+m[2], +m[1], 1];
    else if ((m = /^(\d{1,2})[-/](\d{1,2})$/.exec(t))) { y = yearNow(); [d, mo] = L.dmy ? [+m[1], +m[2]] : [+m[2], +m[1]]; }
    else if ((m = DAY_NAME.exec(t)) && (mo = month(m[2]))) { d = +m[1]; y = m[3] ? fullYear(m[3]) : yearNow(); }
    else if ((m = NAME_DAY.exec(t)) && (mo = month(m[1]))) { d = +m[2]; y = yearNow(); }
    else if ((m = NAME_YEAR.exec(t)) && (mo = month(m[1]))) { d = 1; y = +m[2]; }
    else return null;
    if (!okDate(y, mo, d)) return null;
    day = toSerial(y, mo, d);
  }
  return day == null && time == null ? null : { day, time, fmt: [fmt, day != null && hours === "hh:mm:ss" ? "hh:mm" : hours].filter(Boolean).join(" ") };
}

export function parseDate(s, locale = "en-US", dmy = null) {
  const t = String(s).trim();
  // 24 hours and more is a length of time, not a clock's: 25:30 is a day and an hour and a half
  const m = /^(\d{2,4}):([0-5]\d)(?::([0-5]\d))?$/.exec(t);
  if (m && m[1] >= 24) return { v: (m[1] * 3600 + m[2] * 60 + Number(m[3] || 0)) / 86400, fmt: m[3] ? "[h]:mm:ss" : "[h]:mm" };
  const x = readDate(t, locale, { dmy });
  return x && { v: (x.day || 0) + (x.time || 0), fmt: x.fmt };
}

// A day someone types without its year, or a month with it, a space between (3 Mar, March 3, Jan 2026), as Excel and Google
// Sheets take them: this year's, the first of the month. Only for what is typed in a cell: in a file it stays as written,
// and MARCH1, 1-2 and 3/2026 are codes too. null for anything else.
export function typedDay(text, locale = "en-US") {
  const t = String(text).trim().replace(/\s+/g, " "), day = /^(\d{1,2})\.? \p{L}{3,10}\.?$/u.test(t), name = /^\p{L}{3,10}\.? (\d{1,2}|\d{4})$/u.test(t);
  const d = day || name ? readDate(t, locale, { loose: true }) : null;
  return d?.day == null || d.time != null ? null : { v: d.day, fmt: / \d{4}$/.test(t) ? "mmm yyyy" : day ? "d mmm" : "mmm d" };
}

// The number a text stands for in a formula (="05"+1, MONTH("5-Jul"), VALUE("(5)")), or null: what it is when it is typed,
// and besides that what is kept as typed in a cell for its look, a number with a 0 in front, a day without its year.
export function textNumber(s, locale = reading) {
  const t = String(s).trim(), p = parseInput(t.startsWith("=") || t.startsWith("'") ? "" : t, locale);
  if (typeof p.v === "number") return p.v;
  if (!/\d/.test(t)) return null;
  const n = parseNumber(t, locale);
  if (n != null) return n;
  let m = /^\((\d+)\)$/.exec(t);
  if (m) return -m[1];
  if ((m = /^(-?)(\d{1,9}) (\d{1,5})\/(\d{1,5})$/.exec(t)) && +m[4]) return (m[1] ? -1 : 1) * (+m[2] + m[3] / m[4]);
  // 3-5 and 1/2 in a sum are more often a score or a half than a day of this year
  const d = /\p{L}/u.test(t) ? readDate(t, locale, { loose: true }) : null;
  return d && (d.day || 0) + (d.time || 0);
}

// What a person typed: {f} for a formula, {v, fmt?} for a value. Text that starts with ' stays text.
// No locale given: that of the sheet whose formula is being worked out (sheet-engine.js says which).
// clock() gives its day of today, for a date in a formula that leaves out the year.
let reading = "en-US", clock = null;
export const readAs = (locale, now = null) => { reading = locale || "en-US"; clock = now; };
export const readingAs = () => reading;
const yearNow = () => fromSerial(clock ? clock() : todayIn()).y;
export function parseInput(text, locale = reading) {
  const s = String(text ?? "");
  if (s === "") return { v: null };
  if (s.startsWith("=") && s.length > 1) return { f: s };
  if (s.startsWith("'")) return { v: s.slice(1), fmt: undefined, text: true };
  let t = s.trim();
  if (/^(true|false)$/i.test(t)) return { v: t.toLowerCase() === "true" };
  // digits that start with a 0 (a phone number, a postcode, an id: 0612345678, 01234) stay as typed, the 0 with them
  if (/^0\d+$/.test(t)) return { v: t, text: true };
  if (t.length > 400) return { v: s };      // no number, date or amount is that long
  const L = loc(locale);
  let n = parseNumber(t, locale);
  if (n != null) {
    // typed with thousands separators: it keeps them (1.0845 has none: a rate, with the point as its decimal mark)
    const grouped = L.dec === "," ? new RegExp(`\\d\\${L.group === " " ? "s" : L.group}\\d{3}(?!\\d)`).test(t) : /\d,\d{3}(?!\d)/.test(t);
    if (!grouped) return { v: n };
    const decs = (t.split(L.dec)[1] || "").replace(/\D/g, "").length;
    return { v: n, fmt: decs ? "#,##0." + "0".repeat(Math.min(decs, 10)) : "#,##0" };
  }
  let m;
  // an amount of money typed without cents has none
  const cents = (s) => (s.includes(L.dec) || !Number.isInteger(n) ? ".00" : "");
  if ((m = /^([+-]?)(.*?)\s*%$/.exec(t = t.replace(/^\u2212/, "-"))) && (n = parseNumber(m[2], locale)) != null) {
    const decs = (m[2].split(L.dec)[1] || "").length;
    return { v: (m[1] === "-" ? -n : n) / 100, fmt: decs ? "0." + "0".repeat(decs) + "%" : "0%" };
  }
  // € 12,50 keeps its space: the way it was written is how it shows
  if ((m = /^(-?)\s*([$€£¥])(\s*)([-\u2212]?[\d.,\s]+)$/.exec(t)) && (n = parseNumber(m[4], locale)) != null) {
    const neg = m[1] === "-" || n < 0;
    return { v: neg ? -Math.abs(n) : n, fmt: `${m[2]}${m[3] ? " " : ""}#,##0${cents(m[4])}` };
  }
  if ((m = /^(-?[\d.,\s]+)\s*([€£])$/.exec(t)) && (n = parseNumber(m[1], locale)) != null) return { v: n, fmt: `#,##0${cents(m[1])} ${m[2]}` };
  // as the sheet's language reads a date; the other way only when that can't be a day (14-3-2025 typed in English)
  const d = parseDate(t, locale), o = !d && DAYLIKE.test(t) && parseDate(t, locale, !L.dmy);
  if (d) return d;
  if (o) { const [a, b, y] = t.split(/[/.-]/), sep = t.match(/[/.-]/)[0], two = (x) => (x.length > 1 && x[0] === "0" ? "dd" : "d");
    return { ...o, fmt: L.dmy ? `${two(a).replace(/d/g, "m")}${sep}${two(b)}${sep}${yearShown(y, o.v)}` : `${two(a)}${sep}${two(b).replace(/d/g, "m")}${sep}${yearShown(y, o.v)}` }; }
  // an amount in brackets is a negative one, as in bookkeeping: (500), ($1,200.50), $(40). (1) is a note and (020) an area code.
  if (/^\((\d|0\d+)\)$/.test(t) && t !== "(0)") return { v: s };
  if ((m = /^([$€£¥]?)\s*\(([^()+-]*\d[^()+-]*)\)\s*([€£]?)$/.exec(t))) {
    const p = parseInput(`${m[1]}${m[2]}${m[3]}`, locale);
    if (typeof p.v === "number" && !isDateFormat(p.fmt)) return { ...p, v: p.v && -p.v };
  }
  return { v: s };
}

// A cell's text in its editor: the formula, or the value as it reads in its format when that format is a date.
export function editText(cell, locale = "en-US") {
  if (!cell) return "";
  if (cell.f) return cell.f;
  const v = cell.v;
  if (v == null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") {
    if (cell.fmt && isDateFormat(cell.fmt)) {
      if (dateKind(cell.fmt) === "time" && (v < 0 || v >= 1)) {      // no clock shows it
        const s = Math.round(v * 86400), p = (n) => String(n).padStart(2, "0");
        return v >= 1 && /\[h+\]/i.test(cell.fmt) && s < 36e6 && Math.abs(v * 86400 - s) < 1e-4 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}${s % 60 ? `:${p(s % 60)}` : ""}` : fullNumber(v, locale);
      }
      // no day that can be typed: a 0 shown as a date
      if (dateKind(cell.fmt) === "date" && v < 2) return fullNumber(v, locale);
      const t = fromSerial(v);
      const hasTime = Math.abs(v - Math.floor(v)) > 1e-9;
      const ds = cell.fmt.match(/[hs]/i) && !cell.fmt.match(/[yd]/i) ? "" : formatValue(v, "yyyy-mm-dd").text;
      const ts = hasTime || /[hs]/i.test(cell.fmt) ? `${t.H}:${String(t.M).padStart(2, "0")}${t.S ? ":" + String(t.S).padStart(2, "0") : ""}` : "";
      return [ds, ts].filter(Boolean).join(" ");
    }
    if (cell.fmt && isPercentFormat(cell.fmt)) return fullNumber(Number((v * 100).toPrecision(15)), locale) + "%";
    return fullNumber(v, locale);
  }
  const s = String(v);
  // Text that would read as something else keeps its quote mark.
  const p = parseInput(s, locale);
  return p.f || (p.v !== s && !p.text) ? "'" + s : s;
}

// A date typed as text ("28-03-2026", "2026-03-28") as the day it is (a serial), or null: read the way its column writes
// dates (dmy true or false), else as the sheet's language does, the other way only when that can't be a day.
const DAYLIKE = /^\s*\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\s*$/;
// a date as the sheet's language reads it, not only the other way round
export const readsAsDay = (t, locale) => !!parseDate(String(t).trim(), locale);
export function textDay(v, locale = "en-US", dmy = null) {
  if (typeof v !== "string" || !DAYLIKE.test(v)) return null;
  // the way its column writes dates (dmy), else the sheet's language; the other way only when that can't be a day (28-03-2026)
  const p = (dmy != null && parseDate(v, locale, dmy)) || parseDate(v, locale) || parseDate(v, locale, true) || parseDate(v, locale, false);
  return p && Number.isFinite(p.v) ? Math.floor(p.v) : null;
}
