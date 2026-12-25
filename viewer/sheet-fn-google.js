// OpenRender sheets: functions Google Sheets has and Excel has not, GETPIVOTDATA on a pivot table of ours, and what to do
// instead of the ones that can't be here. See sheet-values.js for what a function gets.

import { F, def, E, Ref, isErr, isRef, many, toArr, scalar, toNum, toBool, toStr, nums, lift, firstErr, compareValues } from "./sheet-values.js";
import { eachMatch, cellsOf } from "./sheet-kept.js";
import { formatValue } from "./sheet-format.js";
import { readPivot } from "./sheet-pivot.js";

// ---------- the operators by name

const op = (name, o, desc) => def(name, "value1, value2", desc, lift(([a, b], X) => X.op(o, a, b), 2), { is: o });
op("ADD", "+", "The sum of two numbers, as + gives it.");
op("MINUS", "-", "The difference between two numbers, as - gives it.");
op("MULTIPLY", "*", "The product of two numbers, as * gives it.");
op("DIVIDE", "/", "One number divided by another, as / gives it.");
op("POW", "^", "A number to a power, as ^ gives it.");
op("EQ", "=", "TRUE when two values are equal, as = gives it.");
op("NE", "<>", "TRUE when two values differ, as <> gives it.");
op("GT", ">", "TRUE when the first value is larger, as > gives it.");
op("GTE", ">=", "TRUE when the first value is larger or equal, as >= gives it.");
op("LT", "<", "TRUE when the first value is smaller, as < gives it.");
op("LTE", "<=", "TRUE when the first value is smaller or equal, as <= gives it.");
const one = (name, desc, fn, opts) => def(name, "value", desc, lift(([v], X) => { const n = toNum(v, X.locale); return isErr(n) ? n : fn(n); }), opts);
one("UMINUS", "The number with its sign turned round.", (n) => -n, { shows: [0] });
one("UPLUS", "The number as it is.", (n) => n, { shows: [0] });
one("UNARY_PERCENT", "The number as a percentage: 93 is 93%.", (n) => n / 100, { shows: "percent" });

// ---------- a number's look: the value stays, how it shows changes

const looks = (name, desc, shows) => def(name, "value", desc, lift(([v]) => v), shows && { shows });
looks("TO_DATE", "A number as the date it stands for.", "moment");
looks("TO_PERCENT", "A number shown as a percentage.", "percent");
looks("TO_DOLLARS", "A number shown as an amount of money.", "money");
looks("TO_PURE_NUMBER", "A date, an amount or a percentage as a plain number.");
def("TO_TEXT", "value", "A value as the text its cell shows.", (a, X) => {
  const g = isRef(a[0]) ? a[0] : null;
  const text = (v, r, c) => (v == null || isErr(v) || typeof v === "string" ? v ?? "" : typeof v === "number" ? formatValue(v, (g && X.fmtOf(g.sheet, g.r1 + r, g.c1 + c)) || "General", X.locale).text : toStr(v, X.locale));
  return many(a[0]) ? toArr(a[0], X).map((row, r) => row.map((v, c) => text(v, r, c))) : text(scalar(a[0], X), 0, 0);
});
// 25,569 is 1 January 1970; what is under a thousandth of a second goes
def("EPOCHTODATE", "timestamp, [unit]", "The date and time (UTC) of a Unix timestamp. Unit: 1 seconds, 2 milliseconds, 3 microseconds.", lift(([t, u], X) => {
  const n = toNum(t, X.locale), unit = u == null ? 1 : toNum(u, X.locale); if (firstErr(n, unit)) return firstErr(n, unit);
  const per = [0, 1000, 1, 1e-3][Math.trunc(unit)];
  return n < 0 || !per ? E.NUM : 25569 + Math.floor(n * per) / 86400000;
}, 2), { shows: "datetime" });

// ---------- counting and averages

def("ISBETWEEN", "value, lower, upper, [lower_included], [upper_included]", "TRUE when a value lies between two others; each end counts unless you say FALSE.", lift(([v, lo, hi, a, b], X) => {
  const withLo = a == null ? true : toBool(a), withHi = b == null ? true : toBool(b), bad = firstErr(v, lo, hi, withLo, withHi); if (bad) return bad;
  return X.op(withLo ? ">=" : ">", v, lo) === true && X.op(withHi ? "<=" : "<", v, hi) === true;      // to the 15 digits a number shows, as >= has it
}, 5));
def("COUNTUNIQUEIFS", "range, criteria_range1, criterion1, [criteria_range2, criterion2, …]", "How many different values there are where every condition holds.", (a, X) => {
  const t = cellsOf(a[0], X);
  const seen = new Set();
  const gone = eachMatch(a, X, 1, (r, c) => { const v = t[r]?.[c]; if (v != null) seen.add(typeof v === "string" ? "s" + v.toLowerCase() : v); });
  if (gone !== undefined) return gone;
  return seen.size;
});
def("AVERAGE.WEIGHTED", "values, weights, [values2, weights2, …]", "The average in which each value counts as much as its weight.", (a, X) => {
  let sum = 0, all = 0;
  if (a.length % 2) return E.VALUE;
  for (let i = 0; i < a.length; i += 2) {
    const v = toArr(a[i], X).flat(), w = toArr(a[i + 1], X).flat();
    if (v.length !== w.length) return E.VALUE;
    for (let k = 0; k < v.length; k++) {
      if (firstErr(v[k], w[k])) return firstErr(v[k], w[k]);
      if (typeof v[k] !== "number" || typeof w[k] !== "number") continue;
      if (w[k] < 0) return E.NUM;
      sum += v[k] * w[k]; all += w[k];
    }
  }
  return all ? sum / all : E.DIV0;
}, { shows: [0] });
def("MARGINOFERROR", "range, confidence", "How far the average of these values may be off, at a confidence like 0.95.", (a, X) => {
  const n = nums([a[0]], X), c = toNum(scalar(a[1], X), X.locale); if (firstErr(n, c)) return firstErr(n, c);
  const sd = F.STDEV.fn([[n]], X);
  return isErr(sd) ? sd : F["CONFIDENCE.T"].fn([1 - c, sd, n.length], X);
});

// ---------- a figure out of a pivot table

// What rows of one pivot add up to: a sum of sums, the largest of the largest. An average of averages is no figure of it.
const ADDED = { sum: (n) => n.reduce((s, x) => s + x, 0), max: (n) => Math.max(...n), min: (n) => Math.min(...n) };
for (const k of ["count", "counta", "percent"]) ADDED[k] = ADDED.sum;
def("GETPIVOTDATA", "value_name, pivot_cell, [field1, item1, …]", "A figure of a pivot table by its fields and items, wherever the table has it.", (a, X) => {
  const t = isRef(a[1]) ? X.filledBy(a[1]) : null, spec = t && readPivot(t.f);
  if (!spec || !spec.values.length) return E.REF;
  X.uses(new Ref(a[1].sheet, t.r1, t.c1, t.r2, t.c2));
  const low = (v) => toStr(v, X.locale).trim().toLowerCase();
  const sid = spec.sheet == null ? a[1].sheet : X.sheets().find((s) => s.name.toLowerCase() === spec.sheet.toLowerCase())?.id;
  const nameOf = (f) => (sid ? low(X.cellOf(new Ref(sid, spec.r1, f.c))) : "");
  const [head, ...lines] = t.v, lead = Math.max(1, spec.rows.length), want = low(scalar(a[0], X));
  let k = spec.values.findIndex((f, i) => [low(head[lead + i]), nameOf(f)].includes(want)), rows = spec.rows.length ? lines.slice(0, -1) : lines, asked = false;
  if (k < 0) return E.REF;
  const by = spec.col ? spec.values[0].by : spec.values[k].by;
  if (spec.col) k = 0;
  k += lead;
  const same = (v, item) => compareValues(v ?? "", item ?? "") === 0 || (typeof v === "number" && typeof item === "string" && toNum(item, X.locale) === v);
  for (let i = 2; i < a.length; i += 2) {
    const field = low(scalar(a[i], X)), item = scalar(a[i + 1], X); if (isErr(item)) return item;
    const at = spec.rows.findIndex((f, n) => nameOf(f) === field || low(head[n]) === field);
    if (at >= 0) { asked = true; rows = rows.filter((r) => same(r[at], item)); }
    else if (spec.col && nameOf(spec.col) === field) { k = head.findIndex((h, n) => n > lead && same(h, item)); if (k < 0) return E.REF; }
    else return E.REF;
  }
  if (!asked) return lines.at(-1)[k] ?? null;
  if (rows.length < 2) return rows.length ? rows[0][k] ?? null : E.REF;
  const n = rows.map((r) => r[k]).filter((v) => typeof v === "number");
  return Object.hasOwn(ADDED, by) ? (n.length ? ADDED[by](n) : 0) : E.REF;
});

// ---------- the functions that can't be here

const WEB = "it reads a web page. Ask your agent to fetch it", PRICES = "there are no live prices. Ask your agent to fetch them, or type them in", WORDS = "ask your agent, with the cells selected", FILL = "the cell's menu has “Fill from the web or a file”";
const ABSENT = {
  IMPORTRANGE: "it reads another Google Sheet. Bring that file in, or copy its cells to a tab here",
  IMPORTDATA: FILL, IMPORTCSV: FILL, IMPORTTEXT: FILL,
  IMPORTXML: WEB, IMPORTHTML: WEB, IMPORTFEED: WEB, WEBSERVICE: WEB, FILTERXML: "TEXTSPLIT, TEXTAFTER or REGEXEXTRACT take a piece out of a text",
  GOOGLEFINANCE: PRICES, STOCKHISTORY: PRICES,
  GOOGLETRANSLATE: WORDS, TRANSLATE: WORDS, DETECTLANGUAGE: WORDS, AI: WORDS, GEMINI: WORDS, COPILOT: WORDS,
  IMAGE: "a cell here holds no picture",
  "FORECAST.ETS": "FORECAST.LINEAR and TREND go on along a straight line", "FORECAST.ETS.SEASONALITY": "FORECAST.LINEAR and TREND go on along a straight line", "FORECAST.ETS.CONFINT": "FORECAST.LINEAR and TREND go on along a straight line", "FORECAST.ETS.STAT": "FORECAST.LINEAR and TREND go on along a straight line",
  CUBEVALUE: "it reads a data model, which a sheet here hasn't", CUBEMEMBER: "it reads a data model, which a sheet here hasn't", RTD: "it reads a program on your computer", CALL: "it runs a program on your computer",
};
const SAME_AS = { AVG: "AVERAGE", MEAN: "AVERAGE", STDDEV: "STDEV", LENGTH: "LEN", SUBSTR: "MID", SUBSTRING: "MID", UCASE: "UPPER", LCASE: "LOWER", CEIL: "CEILING", DATEADD: "EDATE", ISNULL: "ISBLANK", COUNTDISTINCT: "COUNTUNIQUE", REPLACEALL: "SUBSTITUTE", NVL: "IFNA" };
// what Excel calls them in Dutch, German and French
const ABROAD = {
  IF: "ALS WENN SI", SUM: "SOM SUMME SOMME", AVERAGE: "GEMIDDELDE MITTELWERT MOYENNE", COUNT: "AANTAL ANZAHL NB", COUNTA: "AANTALARG ANZAHL2 NBVAL", SUMIF: "SOM.ALS SUMMEWENN SOMME.SI", SUMIFS: "SOMMEN.ALS SUMMEWENNS SOMME.SI.ENS",
  COUNTIF: "AANTAL.ALS ZÄHLENWENN NB.SI", COUNTIFS: "AANTALLEN.ALS ZÄHLENWENNS NB.SI.ENS", VLOOKUP: "VERT.ZOEKEN SVERWEIS RECHERCHEV", XLOOKUP: "X.ZOEKEN XVERWEIS RECHERCHEX", MATCH: "VERGELIJKEN VERGLEICH EQUIV", IFERROR: "ALS.FOUT WENNFEHLER SIERREUR",
  ROUND: "AFRONDEN RUNDEN ARRONDI", TODAY: "VANDAAG HEUTE AUJOURDHUI", DATE: "DATUM", YEAR: "JAAR JAHR ANNEE", MONTH: "MAAND MONAT MOIS", DAY: "DAG TAG JOUR", AND: "EN UND ET", OR: "OF ODER OU", NOT: "NIET NICHT NON", TEXT: "TEKST TEXTE", LEFT: "LINKS GAUCHE", RIGHT: "RECHTS DROITE", LEN: "LENGTE LÄNGE NBCAR",
};
for (const [name, words] of Object.entries(ABROAD)) for (const w of words.split(" ")) SAME_AS[w] = name;
// How many letters to change, put in or take out to make one word of the other.
function apart(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))); row = next; }
  return row[b.length];
}
// What a cell with a function that isn't here says: why, and what to do instead or which one was meant.
export function noFunction(name, names = Object.keys(F)) {
  const n = String(name).toUpperCase();
  if (Object.hasOwn(ABSENT, n)) return `${n} isn't here: ${ABSENT[n]}.`;
  let best = Object.hasOwn(SAME_AS, n) ? SAME_AS[n] : null;
  if (!best) {
    const most = n.length < 5 ? 1 : 2, near = names.map((x) => [apart(n, x), x]).filter(([k]) => k <= most).sort((x, y) => x[0] - y[0] || x[1].localeCompare(y[1]));
    best = near[0]?.[1] || (n.length > 2 ? names.filter((x) => x.startsWith(n)).sort((x, y) => x.length - y.length)[0] : null);
  }
  return `There's no function called ${n}.${best ? ` Did you mean ${best}?` : ""}`;
}
