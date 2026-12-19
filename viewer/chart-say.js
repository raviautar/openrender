// A chart in words, for whoever can't see it: what it is, over what, highest, lowest and last, made from the very numbers
// the drawing gets, so the two can't differ. Docs use it on what chart-draw.js draws; a dashboard's page has it as
// dash.describe (dash-read.js), so it stands by itself: no imports, no DOM, and every helper inside this file.
//
//   chartSays(chart, d)  -> one to a few sentences
//     chart  {type: bar | column | stacked | line | area | pie | scatter (another word is just a chart), stacked?: true | "percent", title?}
//     d      {labels, series: [{name, values, unit, line?, hidden?, cells?: the values as typed}], unit, xNumbers?, xDays?,
//             over?: what the labels are ("Month"), x?: the name of a scatter's x, of?: how many there were before only the
//             first ones were drawn, places?}
//   sayNumber(n, unit, places) -> "€1.25 million", "12.5%", "minus 40"
//   sayShown(text)       -> a figure as it stands on a page, as a person says it: "▲ 0.6 pp" is "up 0.6 percentage points"
//   chartRows(chart, d)  -> {head: [...], rows: [[...]]}: the numbers as a table, in the order they are drawn

const NAMES = { bar: "Bar chart", column: "Bar chart, the bars lie across", stacked: "Stacked bar chart", line: "Line chart", area: "Area chart", pie: "Pie chart", scatter: "Scatter chart" };
const joined = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const count = (n) => n.toLocaleString("en-US");

// Whole up to a million, then in millions and up, to three or four figures; small ones to three.
export function sayNumber(n, unit = "", places = null) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "empty";
  if (unit === "%") { const p = Math.abs(n * 100); return `${n < 0 && Number(p.toPrecision(3)) ? "minus " : ""}${plain(p, places)}%`; }
  const a = Math.abs(n), three = a >= 1e5 ? Number(a.toPrecision(a >= 1e6 && Math.floor(Math.log10(a)) % 3 === 2 ? 4 : 3)) : a;
  const big = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]].find(([k]) => (k > 1e6 ? three >= k : a >= k * 0.999995));
  const text = big && a < 1e15 ? `${plain(Number((three / big[0]).toPrecision(4)))} ${big[1]}` : plain(a, places);
  return `${n < 0 && a ? "minus " : ""}${after(unit) ? `${text} ${unit}` : unit + text}`;
}
// kg, km/h and °C stand after a number; €, US$ and R$ before it.
const after = (unit) => /\p{L}/u.test(unit) && !/[$€£¥₹]$/.test(unit);
function plain(a, places = null) {
  if (a >= 1e15) return `${Number(a.toPrecision(3)).toExponential().replace("e+", " times 10 to the power ")}`;
  if (a && a < 1e-6) return `${Number(a.toPrecision(3)).toExponential().replace(/e-(\d+)$/, " times 10 to the power minus $1")}`;
  const most = places != null ? Math.min(12, Math.max(places, a && a < 1 ? Math.ceil(-Math.log10(a)) + 1 : 0)) : a >= 1000 ? 2 : a >= 1 ? 3 : Math.ceil(-Math.log10(a || 1)) + 2;
  return a.toLocaleString("en-US", { maximumFractionDigits: most });
}

const SIZES = { k: "thousand", m: "million", mn: "million", mm: "million", b: "billion", bn: "billion", t: "trillion", tn: "trillion" };
const EMPTY = /^(?:[-\u2010-\u2015\u2212]+|n\/?a|null|undefined|nan)?$/i;
export function sayShown(shown) {
  let t = String(shown ?? "").replace(/[\u00a0\u202f\s]+/g, " ").trim();
  if (EMPTY.test(t)) return "empty";
  t = t.replace(/^→ ?(?=\S)/u, "unchanged, ").replace(/\+\s?\/\s?[-−–]\s?(?=\d)|±\s?/gu, "plus or minus ").replace(/(?<=\d%?) [-−–] (?=[$€£¥₹]?\d)/gu, " to ");
  t = t.replace(/[▲△▴↑⬆↗]\ufe0f?\s*\+?/gu, " up ").replace(/[▼▽▾↓⬇↘]\ufe0f?\s*[-−–]?(?=\s*[\d$€£¥])/gu, " down ").replace(/[▼▽▾↓⬇↘]\ufe0f?/gu, " down ").replace(/→/g, " to ");
  // an amount in brackets is below zero when it can only be one, by its money sign or its thousands: (12%) may be a share
  t = t.replace(/^([$€£¥₹]?)\s?\(\s*([$€£¥₹]?)\s?([\d.,]+)\s?(%|[kmbt]n?)?\s*\)([$€£¥₹]?)$/iu, (all, m, n, d, u = "", z) => (m || n || z || /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(d) ? `minus ${m || n}${d}${u}${z}` : all));
  t = t.replace(/(^|[\s(:/])([$€£¥₹])[-−–](?=\d)/gu, "$1minus $2");
  t = t.replace(/(^|[\s(:/])[-−–](?=\s?[$€£¥₹]?\d)\s?/gu, "$1minus ").replace(/(^|[\s(:/])\+(?=\s?[$€£¥₹]?\d)\s?/gu, "$1plus ");
  t = t.replace(/(\d)\s?(?:pp|p\.p\.|ppt|%-?pts?|%-points?)(?![\p{L}\d])\.?/giu, "$1 percentage points").replace(/(\d)\s?pts(?![\p{L}\d])\.?/giu, "$1 points").replace(/(^|[^\d.,])1 percentage points/g, "$11 percentage point");
  t = t.replace(/(\d)\s?bps?(?![\p{L}\d])/giu, "$1 basis points");
  // a size right after the number; a small m may be metres or minutes, so only beside money
  t = t.replace(/([$€£¥₹]\s?)?(?<![\d.,]|(?<!\p{L})\p{L})(\d[\d.,]*)\s?(k|K|M|mn|MM|B|bn|Bn|T|tn|m|b)(?![\p{L}\d]|-\p{L})/gu, (all, money, n, s) => (/^[mb]$/.test(s) && !money ? all : `${money || ""}${n} ${SIZES[s.toLowerCase()]}`));
  t = t.replace(/(\d)\s?[x×](?![\p{L}\d])/gu, "$1 times");
  return t.replace(/ +/g, " ").replace(/ ([,.;:)])/g, "$1").trim();
}

// ---------- what is drawn

// The same numbers chart-draw.js puts in the picture: {type, piled, share, labels, series, dots}.
function drawn(chart, d) {
  const type = chart.type || "bar", piled = type === "area" && !!chart.stacked, stacked = type === "stacked" || (!!chart.stacked && !["line", "area", "pie", "scatter"].includes(type));
  let series = (d.series || []).map((s) => ({ ...s, unit: s.unit ?? d.unit ?? "", values: s.values.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)) }));
  const over = (s) => !!s.line && type !== "column", share = chart.stacked === "percent" && (stacked || piled);
  if (share) {
    const all = d.labels.map((_, i) => series.reduce((a, s) => a + (s.line ? 0 : Math.abs(s.values[i] || 0)), 0));
    series = series.map((s) => (s.line ? s : { ...s, unit: "%", places: 1, signs: null, cells: null, values: s.values.map((v, i) => (v == null || !all[i] ? null : v / all[i])) }));
  }
  return { type, pile: piled || stacked, piled, share, labels: d.labels.map((l) => String(l ?? "")), series, over };
}

const DAY0 = 25569, DAY_MS = 86400000, MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayWords = (n) => { const t = new Date(Math.floor(n - DAY0 + 1e-9) * DAY_MS); return Number.isFinite(t.getTime()) ? `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}` : String(n); };
const isoDay = (s) => { const t = String(s).trim(), ms = /^\d{4}-\d\d-\d\d$/.test(t) ? Date.parse(t) : NaN; return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(t) ? ms / DAY_MS + DAY0 : null; };
// Labels that go forward in time, so the last of them is the latest: days, months, quarters, years, weeks, all of one kind.
// Months without a year may go on into the next one.
function inTime(labels) {
  if (labels.length < 2) return false;
  const year = (y) => (!y ? 0 : y.length === 2 ? 2000 + +y : +y), month = (w) => (/^sept$/i.test(w) ? 8 : w.length < 3 ? -1 : MONTHS.findIndex((x) => x.toLowerCase().startsWith(w.toLowerCase())));
  const at = labels.map((l) => {
    const t = l.trim(); let m;
    if (isoDay(t) != null) return ["day", isoDay(t)];
    if ((m = /^((?:19|20)\d\d)-(0[1-9]|1[0-2])$/.exec(t))) return ["month", m[1] * 12 + m[2] - 1];
    if (/^(19|20)\d\d$/.test(t)) return ["year", +t];
    if ((m = /^(?:((?:19|20)\d\d)[ -]?)?q([1-4])(?: '?((?:19|20)?\d\d))?$/i.exec(t))) return [m[1] || m[3] ? "quarter" : "q", year(m[1] || m[3]) * 4 + +m[2]];
    if ((m = /^(?:week|wk|w) ?(\d+)$/i.exec(t))) return ["week", +m[1]];
    if ((m = /^([a-z]{3,9})\.?(?: '?((?:19|20)\d\d|\d\d))?$/i.exec(t)) && month(m[1]) >= 0) return m[2] ? ["month", year(m[2]) * 12 + month(m[1])] : ["m", month(m[1])];
    if ((m = /^(\d\d?) ([a-z]{3,9})\.?(?:,? ((?:19|20)\d\d))?$/i.exec(t) || /^([a-z]{3,9})\.? (\d\d?)(?:, ((?:19|20)\d\d))$/i.exec(t))) { const [d, w] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]]; if (month(w) >= 0) return [m[3] ? "day" : "d", m[3] ? isoDay(new Date(Date.UTC(+m[3], month(w), +d)).toISOString().slice(0, 10)) : month(w) * 31 + +d]; }
    return null;
  });
  if (at.some((x) => !x || x[0] !== at[0][0])) return false;
  let over = 0;
  for (let i = 1; i < at.length; i++) if (at[i][1] <= at[i - 1][1]) over++;
  return !over || (at[0][0] === "m" && over === 1 && at.at(-1)[1] < at[0][1]);
}

export function chartSays(chart, d) {
  const g = drawn(chart, d), { type, labels } = g, out = [];
  const asDrawn = (s, i) => sayNumber(s.values[i], s.signs?.[i] || s.unit, s.places ?? d.places ?? null);
  const same12 = (v) => (v == null ? null : Number(v.toPrecision(12)));
  const twice = new Set(labels.filter((l, i) => labels.indexOf(l) !== i)), cap = (t) => t.replace(/^./u, (c) => c.toUpperCase());
  const day = (l) => { const n = isoDay(l), m = /^((?:19|20)\d\d)-(0[1-9]|1[0-2])$/.exec(l); return n != null ? dayWords(n) : m ? `${MONTHS[m[2] - 1]} ${m[1]}` : l; };
  const at = (i) => { const l = labels[i].trim(); return !l ? `number ${i + 1}` : twice.has(labels[i]) ? `${day(l)}, number ${i + 1}` : day(l); };
  // where a value stands: one place, two, or the first and how many more
  const where = (is) => (is.length < 3 ? is.map(at).join(" and ") : `${at(is[0])} and ${is.length - 1} more`);
  const all = g.series.filter((s) => !s.hidden || type === "pie" || type === "scatter"), shown = all.filter((s) => s.values.some((v) => v != null)), blank = all.filter((s) => !shown.includes(s));
  const lines = shown.filter((s) => g.over(s) && (type === "bar" || type === "stacked")), bars = shown.filter((s) => !lines.includes(s));
  const name = lines.length && !bars.length ? NAMES.line
    : `${type === "bar" && g.pile ? NAMES.stacked : type === "column" && g.pile ? "Stacked bar chart, the bars lie across" : type === "area" && g.pile ? "Stacked area chart" : NAMES[type] || "Chart"}${lines.length ? ` with ${lines.length === 1 ? "a line" : `${lines.length} lines`}` : ""}`;
  const title = String(chart.title || "").trim(), head = `${name}${title ? `: ${title.replace(/[.:]$/, "")}` : ""}${/[?!]$/.test(title) ? "" : "."}`;
  const n = labels.length, few = d.of > n ? [`Only ${count(n)} of the ${count(d.of)} ${n === 1 ? "is" : "are"} drawn.`] : [];
  if (type === "scatter") return [head, ...few, ...dots()].join(" ");
  if (!shown.length) return `${head} No numbers in it.`;
  if (type === "pie") return [head, ...few, ...slices()].join(" ");

  const several = shown.length > 1, sequence = type === "line" || type === "area" || (lines.length > 0 && !bars.length), time = inTime(labels), ends = sequence || time;
  const names = shown.map((s) => s.name).filter(Boolean), units = new Set(shown.map((s) => s.unit));
  const what = several ? (names.length > 6 ? `${names.slice(0, 6).join(", ")} and ${names.length - 6} more` : joined(names)) : names[0] && names[0] !== title ? names[0] : "";
  const lead = `${what}${d.over ? ` by ${d.over}` : ""}`.trim(), about = lead.toLowerCase() === title.toLowerCase() ? "" : lead;      // (not the title again)
  // Up to twelve values are read out, when that isn't long to listen to: after the highest and lowest when they are one run.
  const list = n * shown.length <= 12 ? `${labels.map((_, i) => `${at(i)}: ${several ? joined(shown.map((s) => `${s.name || "a value"} ${s.values[i] == null ? missing(s, i) : asDrawn(s, i)}`)) : shown[0].values[i] == null ? missing(shown[0], i) : asDrawn(shown[0], i)}`).join("; ")}.` : "";
  const read = list && list.split(/\s+/).length <= 60, runs = !read || (!several && shown[0].values.filter((v) => v != null).length >= 6);
  const span = read || n < 2 ? "" : ends ? `${at(0)} to ${at(n - 1)}, ${count(n)} points` : `${count(n)} ${!NAMES[type] ? "values" : several && !g.pile ? "places" : "bars"}`;
  if (about || span) out.push(cap(`${[about, span].filter(Boolean).join(", ")}.`));
  out.push(...few);
  if (g.share) out.push(type === "area" ? "Each is a share of the whole." : "Each is a share of its bar.");
  if (!read || several) together();
  if (runs && shown.length <= 4) for (const s of shown) out.push(cap(`${several ? `${s.name || "One without a name"}${lines.includes(s) && bars.length ? ", the line" : ""}: ` : ""}${run(s, (i) => asDrawn(s, i))}.`));
  else if (runs) {
    // more than anyone can follow: the one highest and lowest of all, for each unit
    for (const u of units) {
      const own = shown.filter((s) => s.unit === u), vs = own.flatMap((s) => s.values.map((v, i) => [same12(v), i, s])).filter(([v]) => v != null), by = (f) => vs.reduce((a, b) => (f(b[0], a[0]) ? b : a)), hi = by((a, b) => a > b), lo = by((a, b) => a < b);
      const same = (x) => vs.filter(([v]) => v === x[0]).length - 1, say = (x) => `${asDrawn(x[2], x[1])} (${x[2].name || "one without a name"}, ${at(x[1])}${same(x) ? `, and ${same(x)} more` : ""})`;
      out.push(hi[0] === lo[0] ? `${units.size > 1 ? "The others" : "All"} are ${asDrawn(hi[2], hi[1])}.` : `${units.size > 1 && u ? `In ${u}, highest` : "Highest"} of all: ${say(hi)}. Lowest: ${say(lo)}.`);
    }
    const gaps = shown.reduce((k, s) => k + s.values.filter((v) => v == null).length, 0);
    if (gaps) out.push(`${count(gaps)} of the ${count(n * shown.length)} values ${gaps === 1 ? "is" : "are"} empty.`);
  }
  if (read && !(runs && new Set(shown[0].values).size === 1)) out.push(list);      // (one number all the way is said)
  if (units.size > 1 && !(g.share && !lines.length)) out.push("They are drawn on one scale, though their units differ.");
  if (blank.length) out.push(`${joined(blank.slice(0, 4).map((s) => s.name || "One without a name").concat(blank.length > 4 ? [`${blank.length - 4} more`] : []))} ${blank.length > 1 ? "have" : "has"} no numbers.`);
  return [head, ...out].join(" ");

  // what stands on each other, and how high; not over an invisible bar, where the heights are no sums
  function together() {
    if (!g.pile || g.share || bars.length < 2 || !bars.every((s) => s.unit === bars[0].unit) || g.series.some((s) => s.hidden)) return;
    const unit = bars[0].unit, sum = (f) => labels.map((_, i) => (bars.some((s) => s.values[i] != null) ? same12(bars.reduce((a, s) => a + (f(s.values[i] || 0) ? s.values[i] || 0 : 0), 0)) : null));
    const low = bars.some((s) => s.values.some((v) => v < 0)), high = bars.some((s) => s.values.some((v) => v > 0));
    if (!low || !high || g.piled) { const vs = sum(() => true); out.push(`Together: ${run({ values: vs }, (i) => sayNumber(vs[i], unit), false)}.`); return; }
    const up = sum((v) => v > 0), down = sum((v) => v < 0), top = extreme(up, (a, b) => a > b), end = extreme(down, (a, b) => a < b);
    out.push(`Above zero the bars go up to ${sayNumber(up[top[0]], unit)} (${where(top)}), below zero down to ${sayNumber(down[end[0]], unit)} (${where(end)}).`);
  }
  function worded(s, i) { return s.values[i] == null && s.cells?.[i] && !EMPTY.test(String(s.cells[i]).trim()); }
  function missing(s, i) { return g.share && s.places === 1 ? "no share" : worded(s, i) ? `${sayShown(s.cells[i])}, not drawn` : "empty"; }
  function extreme(vs, better) { let is = []; vs.forEach((v, i) => { if (v == null) return; if (!is.length || better(v, vs[is[0]])) is = [i]; else if (v === vs[is[0]]) is.push(i); }); return is; }
  // highest, lowest, last of one run of values
  function run(s, say, gaps = true) {
    const vs = s.values.map(same12), has = vs.map((v, i) => i).filter((i) => vs[i] != null), hole = vs.length - has.length, last = has.at(-1);
    const none = vs.some((_, i) => worded(s, i)) ? "nothing drawn" : g.share ? "no share" : "empty", stops = ends && hole > 1 && vs.length - 1 - last === hole;
    const empty = !gaps || !hole ? "" : `; ${none} ${stops ? `from ${at(last + 1)} on` : hole === 1 ? `at ${at(vs.findIndex((v) => v == null))}` : `at ${count(hole)} of ${count(vs.length)}`}`;
    const hi = extreme(vs, (a, b) => a > b), lo = extreme(vs, (a, b) => a < b), on = ends ? "all the way" : "everywhere";
    if (has.length === 1) return `${say(last)} (${at(last)}), the only value${empty}`;
    if (vs[hi[0]] === vs[lo[0]]) return `${say(hi[0])} ${on}${empty}`;
    if (say(hi[0]) === say(lo[0])) return `about ${say(hi[0])} ${on}${empty}`;
    const isHi = ends && vs[last] === vs[hi[0]], isLo = ends && vs[last] === vs[lo[0]];
    const tell = (word, is, end) => `${word}${end ? " and last" : ""} ${say(is[0])} (${where(end ? [last, ...is.filter((i) => i !== last)] : is)})`;
    return `${tell("highest", hi, isHi)}, ${tell("lowest", lo, isLo)}${ends && !isHi && !isLo ? `, last ${say(last)} (${at(last)})` : ""}${empty}`;
  }
  function slices() {
    const s = shown.find((x) => x === g.series[0]);
    if (!s) return ["No numbers in it."];
    const parts = s.values.map((v, i) => [v, i]).filter(([v]) => v > 0), sum = parts.reduce((a, [v]) => a + v, 0), low = s.values.map((v, i) => [v, i]).filter(([v]) => v < 0), no = (f) => s.values.filter(f).length;
    const pct = (v) => { const p = (v / sum) * 100; return p >= 99.5 && p < 100 ? "almost all" : p < 1 ? "under 1%" : `${Math.round(p)}%`; };
    const by = parts.slice().sort((a, b) => b[0] - a[0]), said = by.slice(0, 8).map(([v, i]) => `${at(i)}: ${asDrawn(s, i)}${parts.length > 1 ? `, ${pct(v)}` : ""}`);
    const own = s.name && s.name !== title ? `${s.name}${d.over ? ` by ${d.over}` : ""}, ` : "", zero = no((v) => v === 0), empty = no((v) => v == null);
    return [
      parts.length ? cap(`${own}${parts.length === 1 ? "one part, all of it" : `${count(parts.length)} parts, the biggest first`}. ${said.join("; ")}${by.length > 8 ? `; and ${by.length - 8} smaller` : ""}.`) : "No part above zero, so nothing is drawn.",
      ...(low.length ? [`Below zero and not in the picture: ${low.slice(0, 5).map(([, i]) => `${at(i)}: ${asDrawn(s, i)}`).join("; ")}${low.length > 5 ? `; and ${low.length - 5} more` : ""}.`] : []),
      ...(zero ? [`${zero === 1 ? "One part is" : `${zero} parts are`} zero.`] : []), ...(empty ? [`${empty === 1 ? "One part is" : `${empty} parts are`} empty.`] : []),
    ];
  }
  function dots() {
    const own = d.xNumbers ? 1 : 0, dates = d.xNumbers ? null : labels.map(isoDay), days = d.xNumbers ? !!d.xDays : dates.filter((x) => x != null).length * 2 >= labels.length && labels.length > 0;
    const xs = d.xNumbers || (days ? dates : labels.map((_, i) => i + 1)), counted = !d.xNumbers && !days;
    const year = !days && xs.every((x) => x == null || (Number.isInteger(x) && x >= 1900 && x <= 2100));
    const sx = (x) => (days ? dayWords(x) : year ? String(x) : sayNumber(x, (own && g.series[0].unit) || ""));
    const many = g.series.slice(own).map((s) => ({ s, is: s.values.map((v, i) => i).filter((i) => s.values[i] != null && xs[i] != null) })).filter(({ is }) => is.length);
    if (!many.length) return ["No points in it."];
    const xName = d.x || (own ? g.series[0].name : "") || d.over || "", edge = (vals) => [Math.min(...vals), Math.max(...vals)];
    const none = labels.length - new Set(many.flatMap(({ is }) => is)).size;
    return many.slice(0, 4).map(({ s, is }) => {
      const [x0, x1] = edge(is.map((i) => xs[i])), [y0, y1] = edge(is.map((i) => s.values[i])), sy = (y) => asDrawn(s, is.find((i) => s.values[i] === y));
      const r = counted ? 0 : tilt(is.map((i) => xs[i]), is.map((i) => s.values[i]));
      return `${s.name || "Points"}${xName && !counted ? ` against ${xName}` : ""}: ${is.length === 1 ? "1 point" : `${count(is.length)} points`}${counted ? "" : `, ${xName || "across"} ${x0 === x1 ? sx(x0) : `from ${sx(x0)} to ${sx(x1)}`}`}, ${counted ? "" : `${s.name || "values"} `}${y0 === y1 ? sy(y0) : `from ${sy(y0)} to ${sy(y1)}`}${Math.abs(r) >= 0.8 && is.length >= 5 ? `, mostly ${r > 0 ? "rising" : "falling"} from left to right` : ""}.`;
    }).concat(many.length > 4 ? [`And ${many.length - 4} more: ${joined(many.slice(4, 10).map(({ s }) => s.name || "one without a name"))}.`] : [], none ? [`${count(none)} ${none === 1 ? "row has" : "rows have"} no point.`] : []);
  }
}
// How near points come to one straight line, from -1 (falling) to 1 (rising).
function tilt(xs, ys) {
  const mean = (a) => a.reduce((p, q) => p + q / a.length, 0), mx = mean(xs), my = mean(ys);
  let a = 0, b = 0, c = 0; xs.forEach((x, i) => { const p = x - mx, q = ys[i] - my; a += p * q; b += p * p; c += q * q; });
  return b && c ? a / Math.sqrt(b) / Math.sqrt(c) : 0;
}

// The numbers that are drawn, as a table: the labels, then a column for each series. Whole numbers and no words for their
// size, as the drawing's own tips are short ones.
export function chartRows(chart, d) {
  const g = drawn({ ...chart, stacked: chart.stacked === "percent" ? true : chart.stacked }, d), own = d.xNumbers ? 1 : 0;
  const shown = g.type === "pie" ? g.series.slice(0, 1) : g.type === "scatter" ? g.series : g.series.filter((s) => !s.hidden);
  const cell = (s, i) => { const c = s.cells?.[i], v = s.values[i], u = s.unit; if (c != null && c !== "") return String(c); if (v == null) return ""; const p = s.places ?? d.places ?? null; return `${v < 0 ? "-" : ""}${u === "%" ? `${plain(Math.abs(v * 100), p)}%` : after(u) ? `${plain(Math.abs(v), p)} ${u}` : u + plain(Math.abs(v), p)}`; };
  const unnamed = g.type === "scatter" && own && g.labels.every((l, i) => l === String(i + 1) || Number(l.replace(/,/g, "")) === g.series[0].values[i]);
  const xs = (i) => (d.xDays && typeof d.xNumbers[i] === "number" ? dayWords(d.xNumbers[i]) : cell(g.series[0], i));
  return {
    head: [...(unnamed ? [] : [d.over || ""]), ...shown.map((s) => s.name || "")],
    rows: g.labels.map((l, i) => [...(unnamed ? [] : [l]), ...shown.map((s) => (own && s === shown[0] && g.series[0] === s ? xs(i) : cell(s, i)))]),
  };
}
