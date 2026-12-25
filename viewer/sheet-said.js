// What someone types about a table in plain words, as what the sheet can do with it: a chart, a colour rule, a filter or a
// formula. No language model: it knows the table's own column names, the words that stand in its columns, and how people
// say more than, last month, by region, without an email. A word it can't place makes it give up and say which one, never
// guess: then the question is the person's agent's. No DOM, no Node.
//
//   readTable(engine, model, sid, g) -> T          the table in g (0-based, its names in the first row), read once
//   said(text, T, {want, today, col, was}) -> {kind, say, ...} or {left: "the word", why}
//     want    "chart", "rule", "filter" or "formula": where it was typed. col: the column the person stands in, which
//             is meant when a number or an "is empty" names none. today: a serial.
//     was     a chart that is there, {type, label, numbers, group, top}: the words change it ("as a line", "by month",
//             "add cost", "the ten largest", "all of them"), and what they don't speak of stays
//     chart   {kind: "chart", type, range, group?, top?}
//     rule    {kind: "rule", range, rule: for cf.add}
//     filter  {kind: "filter", filters: [[column, {values} | {op, value, value2?}]], sort?: [{c, desc?}]}
//     formula {kind: "formula", f}
//     say     in words what it will do, with the table's own names
import "./sheet-fns.js";      // what it writes comes from what the cells show: with every function in, or not at all
import { addr, colName, rangeText, sheetRef } from "./sheet-formula.js";
import { fromSerial, toSerial, isDateFormat, dayAndMonthNames, parseNumber, readDate } from "./sheet-format.js";
import { leadScore } from "./sheet-lead.js";
import { dataRows } from "./sheet-table.js";

const fold = (t) => String(t ?? "").trim().replace(/[\s_]+/g, " ").toLowerCase();

export function readTable(engine, model, sid, g) {
  const S = model.sheets[sid], locale = model.book.locale || "en-US";
  const rows = dataRows(engine, sid, S, g, g.r1 + 1), cols = [];
  for (let c = g.c1; c <= g.c2; c++) {
    const name = String(engine.show(sid, g.r1, c).text || "").trim();
    if (!name) continue;
    let n = 0, days = 0, words = 0, empty = 0;
    const values = new Map();      // a word as compared -> the ways it is written: "Paid" and "paid " are one
    // (a date is a number with a date's look: how the first hundreds and some of the rest look says it for all)
    let looked = 0, seen = 0;
    for (const r of rows) {
      const v = engine.value(sid, r, c);
      if (v == null || v === "") empty++;
      else if (typeof v === "number") { n++; if (looked < 300 || n % 97 === 0) { looked++; if (isDateFormat(engine.show(sid, r, c).fmt)) seen++; } }
      else if (typeof v === "string") { words++; const k = fold(v), was = values.get(k); if (!was) values.set(k, [v]); else if (!was.some((y) => y.toLowerCase() === v.toLowerCase())) was.push(v); }
    }
    days = looked ? Math.round((seen / looked) * n) : 0;
    const kind = days > words && days * 2 >= n ? "date" : n > words ? "number" : "text";
    cols.push({ c, name, kind, empty, words: kind === "text" ? 0 : words, values: kind === "text" ? values : new Map(), unit: /[$€£¥]/.exec(engine.show(sid, rows[0] ?? g.r1 + 1, c).text || "")?.[0] || "" });
  }
  const s = model.book.sheets.find((x) => x.id === sid);
  const read = (c) => rows.map((r) => engine.value(sid, r, c)).filter((v) => typeof v === "number"), r2 = rows.at(-1) ?? g.r2;
  // what stands between the rows and is none of them: total, the first row that adds up others (by its number on the sheet),
  // and gap, whether a row is empty
  let total = 0, gap = false;
  for (let r = g.r1 + 1, k = 0; r <= r2; r++) {
    if (rows[k] === r) { k++; continue; }
    let any = false;
    for (let c = g.c1; c <= g.c2 && !any; c++) { const v = engine.value(sid, r, c); any = v != null && v !== ""; }
    if (!any) gap = true; else total ||= r + 1;
  }
  return { sid, sheet: s?.name || "", read, g, r1: g.r1 + 1, r2, rows: rows.length, total, gap, cols, locale };
}

// ---------- the words

const OPS = [
  [["is more than", "more than", "is over", "over", "above", "is above", "greater than", "is greater than", "bigger than", "larger than", "higher than", "exceeds", "exceeding", ">"], "gt"],
  [["at least", "is at least", "minimum", "or more than", ">=", "≥", "no less than", "not less than", "not under", "not below"], "gte"],
  [["is less than", "less than", "is under", "under", "below", "is below", "lower than", "smaller than", "fewer than", "<"], "lt"],
  [["at most", "is at most", "maximum", "<=", "≤", "up to", "no more than", "not more than", "not over", "not above"], "lte"],
  [["after", "is after", "later than"], "after"], [["since", "starting"], "since"], [["from"], "from"], [["before", "is before", "earlier than"], "before"], [["until", "till", "through", "to"], "until"],
  [["is not", "isn't", "isnt", "are not", "aren't", "is no", "not", "other than", "except", "excluding", "<>", "!=", "≠", "not equal to", "is not equal to"], "ne"],
  [["is", "are", "equals", "is equal to", "equal to", "=", "==", "was", "were"], "is"],
  [["between", "is between"], "between"],
  [["contains", "contain", "containing", "includes", "has the word", "with the word", "mentions", "mentioning"], "contains"],
  [["is empty", "empty", "is blank", "blank", "is missing", "missing", "are empty", "are blank", "are missing", "not filled in", "is not filled in", "has no", "have no", "without", "without a", "without an", "with no", "no"], "empty"],
  [["is not empty", "not empty", "isn't empty", "is not blank", "not blank", "filled in", "is filled in", "is filled", "is not missing", "has a", "has an", "have a"], "notEmpty"],
];
const AGG = { total: "sum", totals: "sum", sum: "sum", "sum of": "sum", "total of": "sum", "add up": "sum", average: "average", "average of": "average", mean: "average", avg: "average", count: "count", "count of": "count", "number of": "count", "how many": "count", highest: "max", largest: "max", biggest: "max", maximum: "max", max: "max", "most expensive": "max", lowest: "min", smallest: "min", minimum: "min", min: "min", cheapest: "min" };
const TYPES = { line: "line", lines: "line", trend: "line", bar: "bar", bars: "bar", column: "bar", columns: "bar", "stacked bar": "stacked", "stacked column": "stacked", stacked: "stacked", pie: "pie", donut: "donut", doughnut: "donut", ring: "donut", area: "area", scatter: "scatter", histogram: "histogram", spread: "histogram", horizontal: "column", "bars across": "column", "horizontal bar": "column" };
const COLOURS = { red: "#fde2e1", green: "#dcf3e4", yellow: "#fef3c7", orange: "#fde8d0", blue: "#dbeafe", purple: "#ece4fd", pink: "#fce7f3", grey: "#e9ebee", gray: "#e9ebee" };
const FILL = new Set(("a an the of in for with where whose that which when who me my please only just all every each to and then their its it s this as at on have has having be them those these there show give make draw plot create add chart graph diagram "
  + "colour color colours colors coloured colored highlight highlighted mark marked fill filled shade paint cells cell text value values row rows line lines record records entry entries item items filter filtered list find see display want would like i us our need get keep whole entire").split(" "));
const MONEY_WORDS = /^(sales|revenue|turnover|takings|money)$/;
const NUMS = { k: 1e3, thousand: 1e3, m: 1e6, mln: 1e6, million: 1e6 };

// The text as words: quoted ones whole, signs of their own.
function wordsOf(text) {
  const out = [];
  for (const m of String(text).matchAll(/[“"]([^”"]+)[”"]|[‘']([^’']+)[’'](?=\s|$)|(<=|>=|<>|!=|==|[<>=≤≥≠])|([^\s<>=≤≥≠“”"]+)/gu)) {
    const quoted = m[1] ?? m[2];
    if (quoted != null) { out.push({ t: quoted, q: true }); continue; }
    if (m[3]) { out.push({ t: m[3] }); continue; }
    const t = m[4].replace(/^[(\[]+|[)\],;:?!]+$/g, "").replace(/\.$/, "").replace(/[’]/g, "'"), comma = /,$/.test(m[4]);
    if (t) out.push({ t, comma });
  }
  return out;
}

// "top 10", "ten largest", "largest ten", "3 lowest": how many, below nothing for the smallest.
const COUNTS = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
function topOf(p) {
  const m = /^(?:only |the )?(?:(top|highest|largest|biggest|best|most|bottom|lowest|smallest|worst|least) ([a-z]+|\d+)|([a-z]+|\d+) (highest|largest|biggest|best|lowest|smallest|worst))$/.exec(p);
  const t = m && (m[2] || m[3]), n = !m ? 0 : /^\d+$/.test(t) ? Number(t) : COUNTS.indexOf(t) + 1;
  return n > 0 && n <= 1000 ? { top: /^(bottom|lowest|smallest|worst|least)$/.test(m[1] || m[4]) ? -n : n } : null;
}

const singular = (t) => (/(?:ss|us|is)$/.test(t) ? t : /ies$/.test(t) ? t.replace(/ies$/, "y") : /(?:ch|sh|x|z)es$/.test(t) ? t.replace(/es$/, "") : t.replace(/s$/, ""));
const sameWords = (a, b) => a === b || singular(a) === singular(b);

const monthStart = (y, m) => toSerial(y + Math.floor((m - 1) / 12), ((m - 1) % 12 + 12) % 12 + 1, 1);
const span = (from, to, f, f2, name) => ({ from, to, f, f2, name });      // from up to, not with, to; f and f2 the same as formulas

// A stretch of days said in words, beginning at word i: {from, to, f, f2, name, n: words used}, or null.
function daysAt(W, i, today, locale) {
  const t = fromSerial(today), w = (k) => fold(W[i + k]?.t), two = `${w(0)} ${w(1)}`, d = (s) => { const x = fromSerial(s); return `DATE(${x.y},${x.m},${x.d})`; };
  const fixed = (from, to, name, n) => ({ ...span(from, to, d(from), d(to), name), n });
  if (w(0) === "today") return { ...span(today, today + 1, "TODAY()", "TODAY()+1", "today"), n: 1 };
  if (w(0) === "yesterday") return { ...span(today - 1, today, "TODAY()-1", "TODAY()", "yesterday"), n: 1 };
  if (w(0) === "tomorrow") return { ...span(today + 1, today + 2, "TODAY()+1", "TODAY()+2", "tomorrow"), n: 1 };
  if (/^(older|newer) than$/.test(two) && /^\d+$/.test(w(2)) && /^(days?|weeks?|months?)$/.test(w(3))) {
    const n = Number(w(2)), unit = singular(w(3)), old = w(0) === "older", at = unit === "month" ? toSerial(t.y, t.m - n, t.d) : today - n * (unit === "week" ? 7 : 1), f = unit === "month" ? `EDATE(TODAY(),-${n})` : `TODAY()-${n * (unit === "week" ? 7 : 1)}`;
    return { ...(old ? { from: null, f: null, to: at, f2: f } : { from: at + 1, f: `${f}+1`, to: null, f2: null }), name: `${two} ${n} ${w(3)}`, n: 4 };
  }
  const which = { this: 0, last: -1, previous: -1, next: 1 }[w(0)];
  if (which != null) {
    if (w(1) === "month") return { ...span(monthStart(t.y, t.m + which), monthStart(t.y, t.m + which + 1), `EOMONTH(TODAY(),${which - 1})+1`, `EOMONTH(TODAY(),${which})+1`, two), n: 2 };
    if (w(1) === "year") return { ...span(monthStart(t.y + which, 1), monthStart(t.y + which + 1, 1), `DATE(YEAR(TODAY())${which ? (which > 0 ? "+1" : "-1") : ""},1,1)`, `DATE(YEAR(TODAY())${which === -1 ? "" : `+${which + 1}`},1,1)`, two), n: 2 };
    if (w(1) === "week") { const mon = today - ((today - 2) % 7 + 7) % 7 + which * 7, at = `TODAY()-WEEKDAY(TODAY(),2)+${1 + which * 7}`.replace("+-", "-"), end = `TODAY()-WEEKDAY(TODAY(),2)+${8 + which * 7}`; return { ...span(mon, mon + 7, at, end, two), n: 2 }; }
    if (w(1) === "quarter") { const q = Math.floor((t.m - 1) / 3) * 3 + 1 + which * 3; return fixed(monthStart(t.y, q), monthStart(t.y, q + 3), two, 2); }
    if (/^\d+$/.test(w(1)) && /^(days?|weeks?|months?)$/.test(w(2))) {
      const n = Number(w(1)), unit = singular(w(2)), k = unit === "week" ? n * 7 : n, name = `${two} ${w(2)}`;
      if (n < 1 || n > 1000) return null;
      if (unit === "month") return which > 0 ? { ...span(today, toSerial(t.y, t.m + n, t.d) + 1, "TODAY()", `EDATE(TODAY(),${n})+1`, name), n: 3 } : { ...span(toSerial(t.y, t.m - n, t.d), today + 1, `EDATE(TODAY(),-${n})`, "TODAY()+1", name), n: 3 };
      return which > 0 ? { ...span(today, today + k + 1, "TODAY()", `TODAY()+${k + 1}`, name), n: 3 } : which < 0 ? { ...span(today - k + 1, today + 1, `TODAY()-${k - 1}`, "TODAY()+1", name), n: 3 } : null;
    }
  }
  const year = (x) => (/^(19|20)\d\d$/.test(x) ? Number(x) : null);
  const q = /^q([1-4])$/.exec(w(0));
  if (q) { const y = year(w(1)), m = (q[1] - 1) * 3 + 1; return fixed(monthStart(y ?? t.y, m), monthStart(y ?? t.y, m + 3), `Q${q[1]} ${y ?? t.y}`, y ? 2 : 1); }
  const [, , short, long] = dayAndMonthNames(locale), months = [short, long, ..."1"].filter(Array.isArray);
  const monthOf = (x) => { for (const list of months) { const k = list.findIndex((m) => m.replace(/\.$/, "") === x); if (k >= 0) return k % 12 + 1; } return null; };
  // 3 March 2026, March 3, March 2026, March
  const day = (x) => { const k = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(x); return k && k[1] >= 1 && k[1] <= 31 ? Number(k[1]) : null; };
  const one = (y, m, dd, n) => { const s = toSerial(y, m, dd), b = fromSerial(s); return b.m === m && b.d === dd ? fixed(s, s + 1, `${dd} ${MONTH[m - 1]} ${y}`, n) : null; };
  if (day(w(0)) && monthOf(w(1))) { const y = year(w(2)); return one(y ?? t.y, monthOf(w(1)), day(w(0)), y ? 3 : 2); }
  const m = monthOf(w(0));
  // "may" and "mar" are words too: a month only with a year behind it, or written whole
  if (m) {
    const y = year(w(1));
    if (y) return fixed(monthStart(y, m), monthStart(y, m + 1), `${MONTH[m - 1]} ${y}`, 2);
    if (day(w(1)) && !NUMS[w(2)]) { const y2 = year(w(2)); return one(y2 ?? t.y, m, day(w(1)), y2 ? 3 : 2); }
    return fixed(monthStart(t.y, m), monthStart(t.y, m + 1), `${MONTH[m - 1]} ${t.y}`, 1);
  }
  if (/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(W[i]?.t || "")) { const p = readDate(W[i].t, locale); const v = p?.day; if (v) { const x = fromSerial(v); return one(x.y, x.m, x.d, 1); } }
  if (year(w(0))) return { ...fixed(monthStart(year(w(0)), 1), monthStart(year(w(0)) + 1, 1), w(0), 1), year: Number(w(0)) };
  return null;
}
const MONTH = "January February March April May June July August September October November December".split(" ");

function numberAt(W, i, locale) {
  const raw = W[i]?.t; if (!raw || W[i].q) return null;
  let m = /^([$€£¥]|eur|usd|gbp)?(-?[\d.,]+)(k|m|mln|%)?$/i.exec(raw), n = 1;
  if (!m && /^([$€£¥]|eur|usd|gbp)$/i.test(raw) && W[i + 1]) { m = /^()(-?[\d.,]+)(k|m|mln|%)?$/i.exec(W[i + 1].t); n = 2; }
  if (!m) return null;
  let v = parseNumber(m[2], locale); if (v && typeof v === "object") v = v.v;
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const tail = (m[3] || "").toLowerCase(), next = fold(W[i + n]?.t);
  if (tail === "%" || /^(%|percent)$/.test(next)) { if (tail !== "%") n++; return { v: v / 100, n, text: `${m[2]}%` }; }
  if (NUMS[tail]) v *= NUMS[tail]; else if (NUMS[next]) { v *= NUMS[next]; n++; }
  if (/^(euros?|eur|dollars?|usd|pounds?|gbp|pieces|pcs|units|days)$/.test(fold(W[i + n]?.t))) n++;
  return { v, n };
}

// The words as what they stand for, one after the other: columns, words of columns, days, numbers, and how they hang together.
function tokensOf(W, T, today, want) {
  const out = [], phrase = (i, n) => { const p = []; for (let k = 0; k < n; k++) { if (!W[i + k] || W[i + k].q || (k < n - 1 && W[i + k].comma)) return null; p.push(W[i + k].t); } return fold(p.join(" ")); };
  const seek = (i, most, test) => { for (let n = Math.min(most, W.length - i); n >= 1; n--) { const p = phrase(i, n), hit = p != null && test(p, n); if (hit) return { ...hit, n }; } return null; };
  const op = new Map(OPS.flatMap(([list, k]) => list.map((x) => [x, k])));
  const colOf = (p) => { const hit = T.cols.filter((x) => fold(x.name) === p); if (hit.length === 1) return hit[0]; const near = T.cols.filter((x) => sameWords(fold(x.name), p)); return near.length === 1 ? near[0] : null; };
  const colBare = (p) => { const hit = T.cols.filter((x) => sameWords(fold(x.name).replace(/\s*[([].*$/, "").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim(), p)); return hit.length === 1 ? hit[0] : null; };
  const wordOf = (p) => T.cols.filter((x) => x.values.has(p) || x.values.has(p = p.replace(/'s$/, ""))).map((x) => ({ col: x, v: x.values.get(p)[0] }));
  const longest = Math.min(8, Math.max(1, ...T.cols.map((x) => fold(x.name).split(" ").length)));
  for (let i = 0; i < W.length;) {
    if (W[i].q) { const at = wordOf(fold(W[i].t)); out.push({ k: "word", at, text: W[i].t, q: true }); i++; continue; }
    const comma = W[i].comma, push = (t, n) => { out.push({ ...t, comma: !!W[i + n - 1].comma, src: W.slice(i, i + n).map((x) => x.t).join(" ") }); i += n; };
    let h;
    const w = fold(W[i].t);
    // a day or a stretch of days; "may", "march" and a bare number only where a day can stand
    const days = daysAt(W, i, today, T.locale), prev = out.at(-1);
    const col = seek(i, longest, (p) => { const col = colOf(p); return col && { col }; });
    // "total of price", "total price" beside a column that is called Total: the first word says what to do with the other
    if (col && want === "formula" && !out.length && (h = seek(i, 3, (p, n) => Object.hasOwn(AGG, p) && (/ of$/.test(p) || seek(i + n, longest, (q) => colOf(q) && {})) && { agg: AGG[p] })) && h.n >= col.n) { push({ k: "agg", agg: h.agg }, h.n); continue; }
    if (col) { push({ k: "col", col: col.col }, col.n); continue; }
    if ((h = seek(i, 6, (p) => { const at = wordOf(p); return at.length && (p.length > 1 || at.length === 1) && !op.has(p) && !(FILL.has(p) && prev?.k !== "op") && { at }; }))) { push({ k: "word", at: h.at, text: h.at[0].v }, h.n); continue; }
    if (days && (!days.year || prev?.k !== "op" || !["gt", "lt", "gte", "lte"].includes(prev.op) || T.cols.every((x) => x.kind !== "number"))) { push({ k: "days", days }, days.n); continue; }
    if ((h = seek(i, longest, (p) => { const col = colBare(p); return col && { col }; }))) { push({ k: "col", col: h.col }, h.n); continue; }
    if ((h = seek(i, 3, topOf))) { push({ k: "top", v: h.top }, h.n); continue; }
    const num = numberAt(W, i, T.locale);
    if (num) { push({ k: "num", v: num.v, text: num.text }, num.n); continue; }
    if ((h = seek(i, 3, (p) => (/^(duplicates?|doubles?|duplicated|repeated|more than once|twice)$/.test(p) ? { v: "many" } : /^(unique|only once)$/.test(p) ? { v: "once" } : /^(above|over|higher than) (the )?average$/.test(p) ? { v: "above" } : /^(below|under|lower than) (the )?average$/.test(p) ? { v: "below" } : /^(negative|below zero|under zero|minus)$/.test(p) ? { v: "negative" } : /^(overdue|past due|in the past)$/.test(p) ? { v: "past" } : /^(in the future|upcoming)$/.test(p) ? { v: "future" } : /^(weekends?|on (a )?weekend)$/.test(p) ? { v: "weekend" } : null)))) { push({ k: "kind", v: h.v }, h.n); continue; }
    if ((h = seek(i, 3, (p) => (/^(colou?r scale|heat ?map|scale)$/.test(p) ? { v: "scale" } : want === "rule" && /^(data )?bars?$/.test(p) ? { v: "bars" } : /^(arrows|icons|traffic lights|flags|stars)$/.test(p) ? { v: p } : null)))) { push({ k: "scale", v: h.v }, h.n); continue; }
    if (w === "over" && want === "chart" && (W[i + 1] && (/^(time|months?|days?)$/.test(fold(W[i + 1].t)) || seek(i + 1, longest, (p) => { const col = colOf(p); return col?.kind === "date" && { col }; })))) { const unit = { month: "month", months: "month", day: "day", days: "day", time: "time" }[fold(W[i + 1].t)]; push({ k: "by", ...(unit ? { unit } : {}) }, unit ? 2 : 1); continue; }
    // "to" ends a stretch, and is a small word elsewhere
    if (w === "to" && !["num", "days"].includes(prev?.k)) { i++; continue; }
    if (/^(entire|whole|full) (rows?|lines?)$/.test(`${w} ${fold(W[i + 1]?.t)}`)) { push({ k: "row" }, 2); continue; }
    if ((h = seek(i, 4, (p) => op.has(p) && { op: op.get(p) }))) { push({ k: "op", op: h.op }, h.n); continue; }
    if (COLOURS[w] && (want === "rule" || want == null)) { push({ k: "fill", fill: COLOURS[w], name: w }, 1); continue; }
    if (/^(by|per|over|across|against|versus|vs)$/.test(w) && W[i + 1]) {
      const next = fold(W[i + 1].t), unit = { month: "month", months: "month", monthly: "month", day: "day", days: "day", date: "day", time: "time", week: "week", quarter: "quarter", year: "year" }[next];
      if (unit && !colOf(next)) { push({ k: "by", unit }, 2); continue; }
      push({ k: "by" }, 1); continue;
    }
    if (w === "monthly" || w === "daily") { push({ k: "by", unit: w === "monthly" ? "month" : "day" }, 1); continue; }
    if ((h = seek(i, 3, (p) => (/^(sorted|sort|ordered|order) by$/.test(p) ? { sort: 0 } : /^(highest|largest|biggest|newest|latest|most recent) first$|^(descending|z to a|high to low)$/.test(p) ? { sort: -1, day: /new|late|recent/.test(p), num: /high|larg|big/.test(p) } : /^(lowest|smallest|oldest|earliest) first$|^(ascending|a to z|low to high)$/.test(p) ? { sort: 1, day: /old|earl/.test(p), num: /low|small/.test(p) } : null)))) { push({ k: "sort", dir: h.sort, day: h.day, num: h.num }, h.n); continue; }
    if ((h = seek(i, 3, (p) => Object.hasOwn(AGG, p) && { agg: AGG[p] }))) { push({ k: "agg", agg: h.agg }, h.n); continue; }
    if ((h = seek(i, 2, (p) => (want === "chart" || want == null) && Object.hasOwn(TYPES, p) && { type: TYPES[p] }))) { push({ k: "type", type: h.type }, h.n); continue; }
    if (w === "or") { push({ k: "or" }, 1); continue; }
    if (w === "and" || w === "&") { push({ k: "and" }, 1); continue; }
    if (w === "bold") { push({ k: "bold" }, 1); continue; }
    if (/^(rows?|lines?)$/.test(w)) { push({ k: "row" }, 1); continue; }
    if (MONEY_WORDS.test(w)) { const lead = leading(T); if (lead && lead.unit) { push({ k: "col", col: lead }, 1); continue; } }
    // what the rows are called: "orders" on the tab Orders
    if (!FILL.has(w) && (sameWords(w, fold(T.sheet)) || fold(T.sheet).split(" ").some((x) => x.length > 3 && sameWords(w, x)))) { out.push({ k: "noun", src: W[i].t }); i++; continue; }
    if (FILL.has(w) || sameWords(w, fold(T.sheet)) || fold(T.sheet).split(" ").some((x) => x.length > 3 && sameWords(w, x))) { i++; continue; }
    if (comma) { out.push({ k: "lost", text: W[i].t }); i++; continue; }
    out.push({ k: "lost", text: W[i].t }); i++;
  }
  return out;
}

// The one column of numbers a table is about, its money first; null when two could be.
function leading(T, not = null) {
  const list = T.cols.filter((x) => x.kind === "number" && x !== not), score = (x) => leadScore({ name: x.name, unit: x.unit }), best = Math.max(...list.map(score)), top = list.filter((x) => score(x) === best);
  return top.length === 1 && (best > 0 || list.length === 1) ? top[0] : null;
}

// ---------- which rows

const NAMES = { gt: "over", gte: "at least", lt: "under", lte: "at most" };
const stop = (left, why) => { throw { left, why }; };
// A formula and a colour rule go over a range as it stands, so a subtotal among the rows would count as one of them.
const noTotals = (T) => { if (T.total) stop("", `row ${T.total} adds up other rows and would count as one of them`); };

// The conditions in the tokens from i on: [{col, test, ...}], all of them to hold, each about one column. What isn't a
// condition stays in rest.
function conditions(Q, T, { col: at, fmt }) {
  const conds = [], rest = [];
  const only = (kind, what) => {
    const here = T.cols.find((x) => x.c === at);
    if (here && here.kind === kind) return here;
    const list = T.cols.filter((x) => x.kind === kind);
    if (list.length === 1) return list[0];
    if (!list.length) stop(what, `no column holds ${kind === "date" ? "dates" : "numbers"}`);
    if (kind === "number" && leading(T)) return leading(T);
    return stop(what, `say which column: ${list.slice(0, 3).map((x) => x.name).join(", ")}`);
  };
  const add = (c) => {
    const same = conds.find((x) => x.col === c.col);
    // a day and a year say one stretch; two sides of a number are one between
    if (same && same.test === "days" && c.test === "days") { same.from = Math.max(same.from ?? -Infinity, c.from ?? -Infinity); same.to = Math.min(same.to ?? Infinity, c.to ?? Infinity); same.f = c.f && (same.f == null || c.from >= same.from) ? c.f : same.f; same.f2 = c.f2 && (same.f2 == null || c.to <= same.to) ? c.f2 : same.f2; same.name += ` and ${c.name.replace(/^.*? (?=after|before|from|until)/, "")}`; return; }
    if (same && same.test === "in" && c.test === "in" && !same.not === !c.not) { same.values.push(...c.values); same.raws.push(...c.raws); return; }
    conds.push(c);
  };
  // two days, "from 1 March to 5 April", "between March and May": the second one's place, or -1
  const second = (j, op) => (Q[j]?.k === "days" && Q[j + 2]?.k === "days" && ((op === "between" && Q[j + 1].k === "and") || (op !== "between" && Q[j + 1].op === "until")) ? j + 2 : -1);
  const twoDays = (col, a, b) => ({ col, test: "days", from: a.from, to: b.to, f: a.f, f2: b.f2, name: `from ${a.name} until ${b.name}` });
  const dayCond = (col, op, d) => {
    const x = { col, test: "days", from: d.from, to: d.to, f: d.f, f2: d.f2, name: d.name };
    // "orders from March" are March's, "from 1 March" goes on from there
    if (op === "from") op = d.to - d.from > 1.5 ? "is" : "since";
    if ((d.from == null || d.to == null) && op && op !== "is") stop(d.name, "");
    if (op === "after" || op === "gt") Object.assign(x, { from: d.to, f: d.f2, to: null, f2: null, name: `after ${d.name}` });
    else if (op === "since" || op === "gte") Object.assign(x, { to: null, f2: null, name: `from ${d.name}` });
    else if (op === "before" || op === "lt") Object.assign(x, { from: null, f: null, to: d.from, f2: d.f, name: `before ${d.name}` });
    else if (op === "until" || op === "lte") Object.assign(x, { from: null, f: null, name: `until ${d.name}` });
    else if (op === "ne" || op === "contains") stop(d.name, "say it as before or after");
    return x;
  };
  for (let i = 0; i < Q.length; i++) {
    const q = Q[i], n = Q[i + 1];
    if (q.k === "col") {
      if (n?.k === "op" && (n.op === "empty" || n.op === "notEmpty") && !(Q[i + 2]?.k === "col" && /^(without|no|has|have|with)/.test(n.src))) { add({ col: q.col, test: n.op }); i++; continue; }
      // "region East", "status is paid or sent", "amount over 100", "date in March"
      let j = i + 1, op = null;
      while (Q[j]?.k === "op") { op = op && op !== "is" && Q[j].op === "is" ? op : op === "ne" && Q[j].op !== "is" ? stop(Q[j].src, "say it the other way round") : Q[j].op; j++; }
      const v = Q[j];
      if (v?.k === "word" && (v.q || v.at.some((x) => x.col === q.col))) {
        const values = [], word = (w) => w.at.find((x) => x.col === q.col)?.v ?? stop(w.text, `“${w.text}” isn't in ${q.col.name}`);
        if (op === "contains") { add({ col: q.col, test: "contains", value: v.text }); i = j; continue; }
        if (op && op !== "is" && op !== "ne" && op !== "from") stop(v.text, `${v.text} is a word`);
        values.push(word(v));
        while ((Q[j + 1]?.k === "or" || Q[j + 1]?.k === "and" || Q[j]?.comma) && Q[j + (Q[j + 1]?.k === "word" ? 1 : 2)]?.k === "word") { const w = Q[j + 1]?.k === "word" ? 1 : 2; if (!Q[j + w].q && !Q[j + w].at.some((x) => x.col === q.col)) break; values.push(word(Q[j + w])); j += w; }
        add({ col: q.col, test: "in", values, raws: values.flatMap((x) => q.col.values.get(fold(x))), ...(op === "ne" ? { not: true } : {}) }); i = j; continue;
      }
      if (v?.k === "lost" && op === "contains") { add({ col: q.col, test: "contains", value: v.text }); i = j; continue; }
      if (v?.k === "lost" && (op === "is" || op === "ne") && q.col.kind === "text") stop(v.text, `“${v.text}” isn't in ${q.col.name}`);
      if (v?.k === "num" && op === "contains") { add({ col: q.col, test: "contains", value: v.src }); i = j; continue; }
      if (v?.k === "num") {
        if (q.col.kind !== "number") stop(v.src, `${q.col.name} holds ${q.col.kind === "date" ? "dates" : "words"}`);
        if (op === "between") { const w = Q[j + 1]?.k === "and" ? Q[j + 2] : null; if (w?.k !== "num") stop(v.src, "between needs two numbers"); add({ col: q.col, test: "between", value: Math.min(v.v, w.v), value2: Math.max(v.v, w.v) }); i = j + 2; continue; }
        if ((op === "from" || op == null || op === "is") && Q[j + 1]?.op === "until" && Q[j + 2]?.k === "num") { add({ col: q.col, test: "between", value: v.v, value2: Q[j + 2].v }); i = j + 2; continue; }
        const test = { is: "eq", ne: "ne", gt: "gt", gte: "gte", lt: "lt", lte: "lte", since: "gte", from: "gte", until: "lte", after: "gt", before: "lt" }[op || "is"];
        if (!test) stop(v.src, "");
        if (op === null && !/(^|[^\p{L}])(no|nr|number|num|id|code|year|week|month|day|#)([^\p{L}]|$)|#/iu.test(q.col.name)) stop(v.src, `say over, under or is ${v.src}`);
        add({ col: q.col, test, value: v.v, text: v.text }); i = j; continue;
      }
      if (v?.k === "days") {
        // "amount in March": the day is of the column of dates
        if (q.col.kind !== "date") { if (v.days.year && q.col.kind === "number" && (op === "is" || (op == null && /year/i.test(q.col.name)))) { add({ col: q.col, test: "eq", value: v.days.year, text: String(v.days.year) }); i = j; continue; } if (op === "is") stop(v.src, `${q.col.name} holds no dates`); rest.push(q); continue; }
        const w = second(j, op);
        if (w > 0) { add(twoDays(q.col, v.days, Q[w].days)); i = w; continue; }
        if (op === "between") stop(v.src, "between needs two days");
        add(dayCond(q.col, op, v.days)); i = j; continue;
      }
      if (v?.k === "kind" && ["past", "future", "weekend", "negative", "above", "below", "many", "once"].includes(v.v) && (op == null || op === "is")) { add({ col: q.col, test: v.v }); i = j; continue; }
      if (op) stop(Q[i + 1].src, `what ${q.col.name} ${Q[i + 1].src} is missing`);
      rest.push(q); continue;
    }
    if (q.k === "op") {
      // "without an email", "missing amounts", "over 1000", "before March", "not paid"
      if ((q.op === "empty" || q.op === "notEmpty")) {
        if (n?.k === "col") { add({ col: n.col, test: q.op }); i++; continue; }
        const here = T.cols.find((x) => x.c === at); if (!here) stop(q.src, "say which column"); add({ col: here, test: q.op }); continue;
      }
      if (n?.k === "days") { const w = second(i + 1, q.op); if (w > 0) { add(twoDays(only("date", n.src), n.days, Q[w].days)); i = w; continue; } if (q.op === "between") stop(n.src, "between needs two days"); add(dayCond(only("date", n.src), q.op, n.days)); i++; continue; }
      if (n?.k === "num") { const here = q.op === "contains" && T.cols.find((x) => x.c === at); Q.splice(i, 0, { k: "col", col: here || only("number", `${q.src} ${n.src}`) }); i--; continue; }
      if (q.op === "from" && n?.k === "word") continue;
      if (n?.k === "word") {
        if (n.at.length !== 1) stop(n.text, n.at.length ? `“${n.text}” is in ${n.at.map((x) => x.col.name).join(" and in ")}` : `“${n.text}” isn't in this table`);
        Q.splice(i, 0, { k: "col", col: n.at[0].col }); i--; continue;
      }
      if (n?.k === "kind" && q.op === "is") continue;
      if (q.op === "is") continue;
      stop(q.src, `${q.src} what?`);
    }
    if (q.k === "word") {
      if (q.at.length !== 1) { const here = q.at.find((x) => x.col.c === at); if (here) q.at = [here]; else stop(q.text, q.at.length ? `“${q.text}” is in ${q.at.map((x) => x.col.name).join(" and in ")}` : `“${q.text}” isn't in this table`); }
      Q.splice(i, 0, { k: "col", col: q.at[0].col }); i--; continue;
    }
    if (q.k === "days") { const w = second(i, null); if (w > 0) { add(twoDays(only("date", q.src), q.days, Q[w].days)); i = w; continue; } add(dayCond(only("date", q.src), "is", q.days)); continue; }
    if (q.k === "kind") {
      const kind = ["past", "future", "weekend"].includes(q.v) ? "date" : ["negative", "above", "below"].includes(q.v) ? "number" : null;
      if (n?.k === "col") { add({ col: n.col, test: q.v }); i++; continue; }
      const here = T.cols.find((x) => x.c === at);
      if (!kind && !here) stop(q.src, "say in which column");
      // overdue goes by a day something is due
      if (q.v === "past" && /due/.test(q.src)) { const due = T.cols.filter((x) => x.kind === "date" && /due|deadline|expir|pay|deliver|return/i.test(x.name)); if (due.length !== 1) stop(q.src, "say which date has passed: due date before today"); add({ col: due[0], test: "past" }); continue; }
      add({ col: kind ? only(kind, q.src) : here, test: q.v }); continue;
    }
    rest.push(q);
  }
  return { conds, rest: rest.filter((q) => q.k !== "and" && q.k !== "noun") };
}

// The conditions with their ors: [[a], [b, c]] is a, and b or c. An or stands between what one column may be ("over 100 or
// under 10", "in March or April", "paid or empty"), or between all that is said ("north or over 100"). Anything else can be
// read two ways ("north and paid or over 100"), and isn't guessed.
function groupsOf(Q, T, at) {
  const parts = [[]], isWord = (x) => x?.k === "word";
  Q.forEach((q, i) => {
    const a = Q[i - 1], b = Q[i + 1];
    if (q.k === "or" && !(isWord(a) && isWord(b) && (a.q || b.q || a.at.some((x) => b.at.some((y) => y.col === x.col))))) parts.push([]); else parts.at(-1).push(q);
  });
  const groups = [], rest = [], no = (why) => stop("or", why);
  let mixed = false;
  for (const [i, part] of parts.entries()) {
    const was = groups.at(-1)?.at(-1), said = part.filter((q) => q.k !== "and");
    // "order no. is 1005 or 1006"
    const more = i && was?.test === "eq" && said.length === 1 && said[0].k === "num" ? { conds: [{ ...was, value: said[0].v, text: said[0].text }], rest: [] } : conditions(part, T, i && was ? { ...at, col: was.col.c } : at);
    rest.push(...more.rest);
    if (!i) { for (const c of more.conds) groups.push([c]); continue; }
    const [x, ...then] = more.conds;
    if (!was || !x) no("say the whole condition on both sides of “or”");
    if ([was, x].some((c) => c.not || c.test === "ne")) no("say it without “not” on a side of “or”");
    if (x.col !== was.col) { mixed = true; if (groups.length > 1) no("say which belong together, or make one for each"); }
    groups.at(-1).push(x);
    for (const c of then) groups.push([c]);
  }
  if (mixed && groups.length > 1) no("say which belong together, or make one for each");
  return { groups, conds: groups.flat(), rest };
}
// Several of them: "Amount is over 100 or under 10", "Region is North or Amount is over 100".
const sayGroups = (groups, locale) => groups.map((g) => g.map((c, i) => { const t = sayCond(c, locale); return i && c.col === g[i - 1].col ? t.replace(`${c.col.name} `, "").replace(/^is /, "") : t; }).join(" or ")).join(" and ");

const quote = (t) => `"${String(t).replace(/"/g, '""')}"`;
const listed = (list, or = "or") => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} ${or} ${list.at(-1)}`);
const shownNumber = (c, locale) => c.text || c.value.toLocaleString(locale);
function sayCond(c, locale) {
  const n = c.col.name;
  switch (c.test) {
    case "in": return `${n} is ${c.not ? "not " : ""}${listed(c.values)}`;
    case "contains": return `${n} contains ${c.value}`;
    case "empty": return `${n} is empty`; case "notEmpty": return `${n} is filled in`;
    case "days": return `${n} is ${/^(from|until|after|before|older|newer|today|yesterday|tomorrow)/.test(c.name) ? c.name : /^(last|next|previous) \d/.test(c.name) ? `in the ${c.name}` : `in ${c.name}`.replace(/^in (\d)/, (m, d) => (/^\d{4}$/.test(c.name) ? m : `on ${d}`))}`;
    case "between": return `${n} is between ${c.value.toLocaleString(locale)} and ${c.value2.toLocaleString(locale)}`;
    case "eq": return `${n} is ${shownNumber(c, locale)}`; case "ne": return `${n} is not ${shownNumber(c, locale)}`;
    case "past": return `${n} is before today`; case "future": return `${n} is after today`; case "weekend": return `${n} is on a weekend`;
    case "negative": return `${n} is below zero`; case "above": return `${n} is above the average`; case "below": return `${n} is below the average`;
    case "many": return `${n} is there more than once`; case "once": return `${n} is there only once`;
    default: return `${n} is ${NAMES[c.test]} ${shownNumber(c, locale)}`;
  }
}

// ---------- as a formula, for a colour rule: true for the rows it means, written for the first row

function testOf(c, T) {
  const x = `$${colName(c.col.c)}${T.r1 + 1}`, all = `$${colName(c.col.c)}$${T.r1 + 1}:$${colName(c.col.c)}$${T.r2 + 1}`, num = `ISNUMBER(${x})`;
  switch (c.test) {
    case "in": { const eq = c.raws.map((v) => `${x}=${quote(v)}`), any = eq.length > 1 ? `OR(${eq.join(",")})` : eq[0]; return c.not ? `NOT(${any})` : any; }
    case "contains": return `ISNUMBER(SEARCH(${quote(c.value)},${x}))`;
    case "empty": return `TRIM(${x})=""`; case "notEmpty": return `TRIM(${x})<>""`;
    case "days": return [num, c.f && `${x}>=${c.f}`, c.f2 && `${x}<${c.f2}`].filter(Boolean).join(",");
    case "between": return `${num},${x}>=${c.value},${x}<=${c.value2}`;
    case "past": return `${num},${x}<TODAY()`; case "future": return `${num},${x}>=TODAY()+1`; case "weekend": return `${num},WEEKDAY(${x},2)>5`;
    case "negative": return `${num},${x}<0`; case "above": return `${num},${x}>AVERAGE(${all})`; case "below": return `${num},${x}<AVERAGE(${all})`;
    case "many": return `${x}<>"",COUNTIF(${all},${x})>1`; case "once": return `${x}<>"",COUNTIF(${all},${x})=1`;
    default: return `${num},${x}${{ gt: ">", gte: ">=", lt: "<", lte: "<=", eq: "=", ne: "<>" }[c.test]}${c.value}`;
  }
}

// (more than one test in it, a comma outside of any brackets, asks for an AND around it)
const several = (t) => /,(?![^(]*\))/.test(t);
const testOfGroup = (g, T) => (g.length === 1 ? testOf(g[0], T) : `OR(${g.map((c) => testOf(c, T)).map((t) => (several(t) ? `AND(${t})` : t)).join(",")})`);

// ---------- as a filter

// What one column may be, one of several: each a test of its own (viewer/sheet-ops.js filterTest).
function filterOfGroup(g, T) {
  if (g.length === 1) return filterOf(g[0], T);
  if (g.some((c) => c.col !== g[0].col)) stop("or", "rows are shown where every condition holds, so “or” goes within one column here");
  return { op: "either", tests: g.flatMap((c) => (c.test === "in" ? c.raws.map((v) => ({ op: "eq", value: v })) : [filterOf(c, T)])) };
}

function filterOf(c, T) {
  switch (c.test) {
    case "in":
      if (c.not) return c.raws.length === 1 ? { op: "ne", value: c.raws[0] } : { values: ["", ...[...c.col.values.values()].flat()].filter((v) => !c.raws.includes(v)) };
      return { values: c.raws };
    case "contains": return { op: "contains", value: c.value };
    case "empty": case "notEmpty": return { op: c.test };
    // (whole days: a time on the last day is still that day)
    case "days": return c.from == null ? { op: "lt", value: c.to } : c.to == null ? { op: "gte", value: c.from } : c.to - c.from === 1 ? { op: "between", value: c.from, value2: c.to - 1e-6 } : { op: "between", value: c.from, value2: c.to - 1e-6 };
    case "between": return { op: "between", value: c.value, value2: c.value2 };
    case "negative": return { op: "lt", value: 0 };
    case "gt": case "gte": case "lt": case "lte": case "eq": case "ne": return { op: c.test, value: c.value };
    case "past": return { op: "lt", value: c.today }; case "future": return { op: "gte", value: c.today + 1 };
    case "above": case "below": { const v = T.read(c.col.c); return { op: c.test === "above" ? "gt" : "lt", value: v.reduce((a, b) => a + b, 0) / v.length }; }
    default: return stop(sayCond(c, "en-US"), "a filter can't say that");
  }
}

// ---------- as criteria of SUMIFS and its kind

const wild = (v) => String(v).replace(/[*?~]/g, "~$&"), word = (v) => quote(/^[<>=]/.test(v) ? `=${wild(v)}` : wild(v));
function criteriaOf(c, T) {
  const at = `${colName(c.col.c)}${T.r1 + 1}:${colName(c.col.c)}${T.r2 + 1}`;
  switch (c.test) {
    case "in": if (c.not) return c.raws.map((v) => [at, quote(`<>${wild(v)}`)]).flat(); return c.raws.length === 1 ? [at, word(c.raws[0])] : null;
    case "contains": return [at, quote(`*${wild(c.value)}*`)];
    case "empty": return [at, '""']; case "notEmpty": return [at, '"<>"'];
    case "days": return [...(c.f ? [at, `">="&${c.f}`] : []), ...(c.f2 ? [at, `"<"&${c.f2}`] : [])];
    case "between": return [at, quote(`>=${c.value}`), at, quote(`<=${c.value2}`)];
    case "past": return [at, '"<"&TODAY()']; case "future": return [at, '">"&TODAY()']; case "negative": return [at, '"<0"'];
    case "eq": return [at, String(c.value)];
    case "gt": case "gte": case "lt": case "lte": case "ne": return [at, quote(`${{ gt: ">", gte: ">=", lt: "<", lte: "<=", ne: "<>" }[c.test]}${c.value}`)];
    default: return stop(sayCond(c, "en-US"), "");
  }
}

// The lists of criteria whose sums make up the answer, for conditions with an or in them: [[sign, criteria]]. Each of the
// alternatives on its own; where a row can be in two of them, less those in both.
function termsOf(groups, T) {
  const parts = groups.map((g) => g.flatMap((c) => (c.test === "in" && !c.not ? c.raws.map((v, i) => ({ c, v, crit: criteriaOf({ ...c, raws: [v] }, T), i })) : [{ c, crit: criteriaOf(c, T) }])));
  const apart = (list) => list.every((a, i) => list.every((b, k) => k <= i || never(a, b)));
  const loose = parts.filter((list) => list.length > 1 && !apart(list));
  if (loose.length > 1 || loose[0]?.length > 2 || parts.reduce((n, p) => n * p.length, 1) > 12) stop("or", "that is too much at once: ask for each on its own");
  let out = [[1, []]];
  for (const list of parts) out = out.flatMap(([sign, crit]) => [...list.map((x) => [sign, [...crit, ...x.crit]]), ...(loose[0] === list ? [[-sign, [...crit, ...list[0].crit, ...list[1].crit]]] : [])]);
  return out;
}
// Whether no row can be both: two words of a column, two stretches that don't meet. (One that moves with today can come to
// meet another.)
function never(a, b) {
  if (a.c.col !== b.c.col) return false;
  if (a.v != null && b.v != null) return true;
  const one = (x, t) => x.c.test === t, moves = (x) => /TODAY/.test(`${x.c.f}${x.c.f2}`) || ["past", "future"].includes(x.c.test);
  if (one(a, "empty") !== one(b, "empty")) return true;
  if (moves(a) || moves(b)) return false;
  const span = ({ c }) => ({ gt: [c.value, 1, Infinity, 0], gte: [c.value, 0, Infinity, 0], lt: [-Infinity, 0, c.value, 1], lte: [-Infinity, 0, c.value, 0], eq: [c.value, 0, c.value, 0], between: [c.value, 0, c.value2, 0], negative: [-Infinity, 0, 0, 1], days: [c.from ?? -Infinity, 0, c.to ?? Infinity, 1] }[c.test]);
  const [x, y] = [span(a), span(b)];
  if (!x || !y) return false;
  const before = (p, q) => p[2] < q[0] || (p[2] === q[0] && !!(p[3] || q[1]));
  return before(x, y) || before(y, x);
}

// ---------- the whole sentence

export function said(text, T, { want = null, today, col = null, was = null } = {}) {
  const W = wordsOf(text);
  if (!W.length || !T?.cols.length || !T.rows) return { left: "", why: "" };
  try {
    const Q = tokensOf(W, T, today, want);
    const lost = Q.find((q, i) => q.k === "lost" && Q[i - 1]?.op !== "contains" && !(Q[i - 1]?.k === "op" && ["is", "ne"].includes(Q[i - 1].op) && Q[i - 2]?.k === "col"));
    if (lost) stop(lost.text, `“${lost.text}” is no column here and stands in none`);
    const kind = want || (Q.some((q) => q.k === "fill" || q.k === "scale") ? "rule" : Q.some((q) => q.k === "by" || q.k === "type") ? "chart" : "filter");
    return { chart, rule, filter, formula }[kind](Q, T, { today, col, was, text });
  } catch (e) {
    if (e && typeof e.left === "string") return { left: e.left, why: e.why || "" };
    throw e;
  }
}
const noMore = (rest) => { const q = rest.find((x) => x.k !== "and"); if (q) stop(q.src || q.text || q.k, ""); };

function chart(Q, T, { was = null, text = "" } = {}) {
  const no = (q, why) => stop(q.src, why);
  const noun = Q.find((q) => q.k === "noun");
  Q = Q.filter((q) => q !== noun);
  const agg = Q.find((q) => q.k === "agg"), top = Q.find((q) => q.k === "top");
  if (agg && agg.agg !== "sum") no(agg, "a chart here adds up");
  if (was) Q = asWas(Q, T, was, text);
  const type = Q.find((q) => q.k === "type")?.type || null, by = Q.findIndex((q) => q.k === "by");
  const rest = Q.filter((q, i) => !["type", "agg", "and", "fill", "top"].includes(q.k) && i !== by);
  const other = rest.find((q) => q.k !== "col"); if (other) no(other, "a chart here shows every row");
  const cols = rest.map((q) => q.col), after = by >= 0 ? new Set(Q.slice(by + 1).filter((q) => q.k === "col").map((q) => q.col)) : new Set();
  // "the ten largest customers by amount": the amounts are what they are largest by, and the bars are the customers
  if (top && [...after].every((c) => c.kind === "number") && cols.some((c) => c.kind !== "number")) after.clear();
  const unit = Q[by]?.unit;
  if (unit && !["month", "day", "time"].includes(unit)) no(Q[by], `a chart here goes by month or by day`);
  const range = (list) => list.map((c) => `${colName(c.c)}${T.g.r1 + 1}:${colName(c.c)}${T.r2 + 1}`).join(",");
  const numbers = cols.filter((c) => c.kind === "number" && !after.has(c)), KINDS = { bar: "Column chart", column: "Bar chart", line: "Line chart", area: "Area chart", stacked: "Stacked column chart", pie: "Pie chart", donut: "Donut chart", scatter: "Scatter chart", histogram: "Histogram", combo: "Columns and a line", waterfall: "Waterfall", radar: "Radar" };
  if (type === "histogram") { const c = numbers[0] || cols[0]; if (!c || c.kind !== "number" || cols.length > 1) stop("histogram", "a histogram is of one column of numbers"); return { kind: "chart", type, range: range([c]), say: `Histogram of ${c.name}` }; }
  if (type === "scatter") { const two = cols.filter((c) => c.kind === "number"); if (two.length !== 2 || cols.length !== 2) stop("scatter", "a scatter chart is of two columns of numbers"); return { kind: "chart", type, range: range(by >= 0 && after.has(two[1]) ? [two[1], two[0]] : two), say: `Scatter chart of ${two[0].name} against ${two[1].name}` }; }
  const labels = cols.filter((c) => c.kind !== "number" || after.has(c)), dates = T.cols.filter((c) => c.kind === "date");
  if (unit && !labels.length) { if (dates.length !== 1) stop(Q[by].src, dates.length ? `say which date: ${dates.slice(0, 3).map((c) => c.name).join(", ")}` : "no column holds dates"); labels.push(dates[0]); }
  if (labels.length !== 1) stop(labels[1]?.name || "", labels.length ? "a chart here goes by one column" : "say by what: by month, by region");
  if (was && !numbers.length) stop("", "say of which column of numbers");
  if (!numbers.length) {
    // "orders per month" is how many of them, and a chart adds a column up
    if (noun) stop(noun.src, "a chart here adds up a column, it doesn't count rows");
    const lead = by >= 0 ? leading(T, labels[0]) : null; if (!lead) stop("", `say of what: ${leading(T, labels[0])?.name || "amount"} by ${labels[0].name}`); numbers.push(lead);
  }
  const label = labels[0], dated = label.kind === "date", days = dated && unit !== "month" && unit !== "day" ? T.read(label.c) : [], short = days.length && days.reduce((a, b) => Math.max(a, b)) - days.reduce((a, b) => Math.min(a, b)) <= 62, group = dated ? (unit === "day" || short ? "label" : "month") : "label";
  const kind = type || (dated ? "line" : "bar");
  if ((kind === "pie" || kind === "donut") && numbers.length > 1) stop(numbers[1].name, "a pie is of one column");
  // "the ten largest customers": the first column named orders them
  const most = top ? { top: top.v } : {}, same = was && was.label === label && was.numbers.length === numbers.length && was.numbers.every((c, i) => c === numbers[i]), by2 = same && !unit ? was.group : group;
  return { kind: "chart", type: kind, ...(same ? {} : { range: range([label, ...numbers]) }), ...(by2 ? { group: by2 } : {}), ...most, say: `${KINDS[kind]} of ${listed(numbers.map((c) => c.name), "and")} by ${dated ? (by2 === "month" ? "month" : same && !by2 ? label.name : "day") : label.name}${top ? `, the ${Math.abs(top.v)} ${top.v > 0 ? "largest" : "smallest"}` : ""}` };
}

// The words that change a chart, with what they leave out put in as the chart has it.
function asWas(Q, T, was, text) {
  const has = (k) => Q.some((q) => q.k === k), by = Q.findIndex((q) => q.k === "by"), cols = (list) => list.filter((q) => q.k === "col").map((q) => q.col);
  const before = cols(by < 0 ? Q : Q.slice(0, by)), after = by < 0 ? [] : cols(Q.slice(by + 1)), more = /^\s*(?:and |also )?(?:add|plus|with|also)\b|\b(?:too|as well)\s*[.!]?$/i.test(text);
  if (!Q.length && !/\ball\b|\bevery/i.test(text)) stop("", "say what to change: as a line, by month, the 10 largest");
  const named = before.filter((c) => c.kind === "number"), label = after[0] || before.find((c) => c.kind !== "number");
  if (["scatter", "histogram"].includes(Q.find((q) => q.k === "type")?.type) && !named.length) Q = [...Q, ...was.numbers.map((col) => ({ k: "col", col, src: col.name }))];
  const type = Q.filter((q) => q.k === "type"), top = Q.filter((q) => q.k === "top");
  if (["scatter", "histogram"].includes(type[0]?.type)) return Q;
  const numbers = more ? [...new Set([...was.numbers, ...named])] : named.length ? named : was.numbers, unit = Q[by]?.unit;
  const word = (col) => ({ k: "col", col, src: col.name });
  const rest = Q.filter((q) => !["type", "top", "col", "by", "and", "agg"].includes(q.k));
  return [...rest, ...Q.filter((q) => q.k === "agg"), ...(type.length ? type : [{ k: "type", type: was.type }]), ...(top.length ? top : was.top && !/\ball\b|\bevery/i.test(text) ? [{ k: "top", v: was.top }] : []), ...numbers.map(word), { k: "by", src: "by", ...(unit || (!label && was.group === "month" && was.label?.kind === "date") ? { unit: unit || "month" } : {}) }, ...(label ? [word(label)] : unit && was.label?.kind !== "date" ? [] : was.label ? [word(was.label)] : [])];
}

function rule(Q, T, at) {
  const fill = Q.find((q) => q.k === "fill"), rows = Q.some((q) => q.k === "row"), bold = Q.some((q) => q.k === "bold"), scale = Q.find((q) => q.k === "scale"), top = Q.find((q) => q.k === "top");
  Q = Q.filter((q) => !["fill", "row", "bold", "scale", "top"].includes(q.k));
  const colRange = (c) => rangeText({ r1: T.r1, r2: T.r2, c1: c.c, c2: c.c }), here = T.cols.find((x) => x.c === at.col);
  if (scale) {
    const c = Q.length === 1 && Q[0].k === "col" ? Q[0].col : !Q.length ? here : null;
    if (!c || c.kind === "text") stop(scale.src, "say of which column of numbers");
    const icons = { arrows: "3Arrows", icons: "3Arrows", "traffic lights": "3TrafficLights1", flags: "3Flags", stars: "3Stars" }[scale.v];
    return { kind: "rule", range: colRange(c), rule: icons ? { kind: "icons", icons } : { kind: scale.v }, say: `${{ scale: "A colour scale", bars: "Bars" }[scale.v] || "Icons"} in ${c.name}` };
  }
  noTotals(T);
  const look = { fill: fill?.fill || (top?.v < 0 ? COLOURS.red : COLOURS.yellow), ...(bold ? { b: true } : {}) }, first = (c) => addr(T.r1, c);
  const { groups, conds, rest } = groupsOf(Q, T, at);
  if (top) {
    const c = rest.length === 1 && rest[0].k === "col" && rest[0].col.kind === "number" ? rest[0].col : !rest.length && here?.kind === "number" ? here : null;
    if (!c || conds.length) stop(top.src, "say of which column of numbers");
    const x = `$${colName(c.c)}${T.r1 + 1}`, all = `$${colName(c.c)}$${T.r1 + 1}:$${colName(c.c)}$${T.r2 + 1}`, n = Math.abs(top.v), name = `${n} ${top.v > 0 ? "highest" : "lowest"} in ${c.name}`;
    const range = rows ? rangeText({ r1: T.r1, r2: T.r2, c1: T.g.c1, c2: T.g.c2 }) : colRange(c);
    return { kind: "rule", range, rule: { kind: "formula", value: `=AND(ISNUMBER(${x}),${x}${top.v > 0 ? ">=LARGE" : "<=SMALL"}(${all},MIN(${n},COUNT(${all}))))`, at: first(rows ? T.g.c1 : c.c), name, ...look }, say: `${rows ? "Rows with the" : "The"} ${name}` };
  }
  noMore(rest);
  if (!conds.length) stop("", "say which cells: amount over 1000, status is late");
  const whole = rows || groups.length > 1 || conds.some((c) => c.col !== conds[0].col), range = whole ? rangeText({ r1: T.r1, r2: T.r2, c1: T.g.c1, c2: T.g.c2 }) : colRange(conds[0].col);
  const tests = groups.map((g) => testOfGroup(g, T)), one = tests.length === 1 && !several(tests[0]), name = sayGroups(groups, T.locale);
  return { kind: "rule", range, rule: { kind: "formula", value: one ? `=${tests[0]}` : `=AND(${tests.join(",")})`, at: first(whole ? T.g.c1 : conds[0].col.c), name, ...look }, say: `${whole ? "Rows where" : "Cells where"} ${name}${fill ? ` in ${fill.name}` : ""}` };
}

function filter(Q, T, at) {
  const sort = Q.find((q) => q.k === "sort"), order = [];
  Q = Q.filter((q) => q.k !== "row" && q.k !== "fill" && !(q.k === "by" && !q.unit));
  // "top 10 amount", "highest 10 by amount": what the tenth of them holds, and more
  const top = Q.find((q) => q.k === "top");
  if (top) {
    const c = Q.filter((q) => q.k === "col"), col = c.length === 1 ? c[0].col : c.length ? null : leading(T);
    if (!col || col.kind !== "number" || Q.some((q) => !["top", "col", "noun"].includes(q.k))) stop(top.src, "say of which column of numbers");
    const v = T.read(col.c).sort((a, b) => (top.v > 0 ? b - a : a - b)), n = Math.min(Math.abs(top.v), v.length);
    return { kind: "filter", filters: [[col.c, { op: top.v > 0 ? "gte" : "lte", value: v[n - 1] }]], sort: [{ c: col.c, ...(top.v > 0 ? { desc: true } : {}) }], say: `The ${n} rows with the ${top.v > 0 ? "highest" : "lowest"} ${col.name}` };
  }
  // "sorted by amount, highest first"; "newest first"
  const dir = Q.find((q) => q.k === "sort" && q.dir), by = Q.findIndex((q) => q.k === "sort" && !q.dir);
  if (sort) {
    let c = by >= 0 && Q[by + 1]?.k === "col" ? Q[by + 1] : null;
    if (by >= 0 && !c) stop(Q[by].src, "sort by which column?");
    if (!c && dir?.day) { const d = T.cols.filter((x) => x.kind === "date"); if (d.length !== 1) stop(dir.src, "say by which date"); c = { col: d[0] }; }
    // "highest first" is of the numbers it speaks of, else of those the table is about
    if (!c && dir?.num) { const named = [...new Set(Q.filter((q) => q.k === "col" && q.col.kind === "number").map((q) => q.col))], col = named.length === 1 ? named[0] : named.length ? null : leading(T); if (!col) stop(dir.src, "say by which column"); c = { col }; }
    if (!c) { const here = T.cols.find((x) => x.c === at.col); if (!here) stop(dir.src, "say by which column"); c = { col: here }; }
    order.push({ c: c.col.c, name: c.col.name, day: c.col.kind === "date", text: c.col.kind === "text", ...(dir?.dir === -1 ? { desc: true } : {}) });
    Q = Q.filter((q) => q !== c && q.k !== "sort");
  }
  const { groups, conds, rest } = groupsOf(Q, T, at);
  noMore(rest);
  if (!conds.length && !order.length) stop("", "say which rows: status is paid, amount over 1000");
  for (const c of conds) c.today = at.today;
  const seen = new Set(), filters = groups.map((g) => { const c = g[0]; if (seen.has(c.col)) stop(c.col.name, `one condition for ${c.col.name} at a time`); seen.add(c.col); return [c.col.c, filterOfGroup(g, T)]; });
  const say = [conds.length ? `Rows where ${sayGroups(groups, T.locale)}` : "", order.length ? `${conds.length ? "sorted" : "Sorted"} by ${order[0].name}${!order[0].desc ? "" : order[0].day ? ", newest first" : order[0].text ? ", Z to A" : ", highest first"}` : ""].filter(Boolean).join(", ");
  return { kind: "filter", filters, ...(order.length ? { sort: order.map(({ c, desc }) => ({ c, ...(desc ? { desc } : {}) })) } : {}), say };
}

function formula(Q, T, at) {
  const agg = Q.find((q) => q.k === "agg")?.agg;
  if (!agg) stop("", "say total, average, count, highest or lowest");
  noTotals(T);
  const { groups, conds, rest } = groupsOf(Q.filter((q) => q.k !== "agg" && q.k !== "row"), T, { ...at, col: null });
  const cols = rest.filter((q) => q.k === "col").map((q) => q.col); noMore(rest.filter((q) => q.k !== "col"));
  if (cols.length > 1) stop(cols[1].name, "of one column at a time");
  let c = cols[0] || null;
  const at0 = T.elsewhere ? `${sheetRef(T.sheet)}!` : "", cells = (x) => `${colName(x.c)}${T.r1 + 1}:${colName(x.c)}${T.r2 + 1}`;
  // (one of several: each on its own, added up)
  const terms = termsOf(groups, T);
  if (terms.length > 1 && !["sum", "count"].includes(agg)) stop(conds.find((x) => x.test === "in" && x.values.length > 1)?.values.at(-1) || "or", "with “or” only a total or a count");
  const flat = terms[0][1], where = sayGroups(groups, T.locale), added = (f) => terms.map(([sign, crit], i) => `${sign < 0 ? "-" : i ? "+" : ""}${f(crit)}`).join(""), refs = (list) => list.map((x, i) => (i % 2 ? x : at0 + x)).join(",");
  if (agg === "count") {
    // "how many customers": each once
    if (c && !conds.length && c.kind === "text" && c.values.size < T.rows - c.empty) return { kind: "formula", f: `=ROWS(UNIQUE(${c.empty || T.gap ? `FILTER(${at0}${cells(c)},${at0}${cells(c)}<>"")` : at0 + cells(c)}))`, say: `Number of different values in ${c.name}` };
    if (c && !conds.length) return { kind: "formula", f: `=COUNTA(${at0}${cells(c)})`, say: `Number of cells filled in under ${c.name}` };
    // the rows, by a column that is filled in on each of them (an empty row between them is none)
    const full = T.cols.find((x) => !x.empty);
    if (!full && T.gap && !c) stop("", "say of which column: there are empty rows between, and no column is filled in on every row");
    if (!conds.length) { if (!full) return { kind: "formula", f: `=ROWS(${at0}${cells(T.cols[0])})`, say: "Number of rows" }; c = full; return { kind: "formula", f: `=COUNTA(${at0}${cells(c)})`, say: "Number of rows" }; }
    const on = c || (T.gap ? full : null);
    return { kind: "formula", f: `=${added((crit) => `COUNTIFS(${refs([...crit, ...(on ? [cells(on), '"<>"'] : [])])})`)}`, say: `Number of rows where ${where}` };
  }
  if (!c) { c = leading(T); if (!c) stop("", "say of which column"); }
  if (c.kind === "text") stop(c.name, `${c.name} holds words`);
  const F = { sum: ["SUM", "SUMIFS"], average: ["AVERAGE", "AVERAGEIFS"], max: ["MAX", "MAXIFS"], min: ["MIN", "MINIFS"] }[agg], what = { sum: "Total", average: "Average", max: "Highest", min: "Lowest" }[agg];
  const own = `${at0}${cells(c)}`;
  const f = !conds.length ? `${F[0]}(${own})` : terms.length > 1 ? added((crit) => `${F[1]}(${own},${refs(crit)})`) : `${F[1]}(${own},${refs(flat)})`;
  return { kind: "formula", f: `=${f}`, say: `${what} ${agg === "sum" || agg === "average" ? "of " : ""}${c.name}${conds.length ? ` where ${where}` : ""}`, fmtOf: addr(T.r1, c.c) };
}
