// A chart in words, for whoever can't see it: what it is, over what, highest, lowest and last, made from the very numbers
// the drawing gets, so the two can't differ. Docs use it on what chart-draw.js draws; a dashboard's page has it as
// dash.says (dash-runtime.js), so it stands by itself: no imports, no DOM, and every helper inside this file.
//
//   chartSays(chart, d)  -> one to a few sentences
//     chart  {type: bar | column | stacked | line | area | pie | scatter, stacked?: true | "percent", title?}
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
  const a = Math.abs(n), big = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]].find(([k]) => a >= k * 0.999995);
  const text = big && a < 1e15 ? `${plain(Number((a / big[0]).toPrecision(a / big[0] >= 100 ? 4 : 3)))} ${big[1]}` : plain(a, places);
  const words = /^\p{L}{2,}$/u.test(unit);
  return `${n < 0 && a ? "minus " : ""}${words ? "" : unit}${text}${words ? ` ${unit}` : ""}`;
}
function plain(a, places = null) {
  if (a >= 1e15) return a.toExponential(2).replace("e+", " times 10 to the power ");
  if (a && a < 1e-6) return `${Number(a.toPrecision(3)).toExponential().replace(/e-(\d+)$/, " times 10 to the power minus $1")}`;
  const most = places != null ? Math.min(12, Math.max(places, a && a < 1 ? Math.ceil(-Math.log10(a)) + 1 : 0)) : a >= 1000 ? 2 : a >= 1 ? 3 : Math.ceil(-Math.log10(a || 1)) + 2;
  return a.toLocaleString("en-US", { maximumFractionDigits: most });
}

const SIZES = { k: "thousand", m: "million", mn: "million", mm: "million", b: "billion", bn: "billion", t: "trillion", tn: "trillion" };
const EMPTY = /^(?:[-\u2010-\u2015\u2212]+|n\/?a|null|undefined|nan)?$/i;
export function sayShown(shown) {
  let t = String(shown ?? "").replace(/[\u00a0\u202f\s]+/g, " ").trim();
  if (EMPTY.test(t)) return "empty";
  t = t.replace(/[▲△▴↑⬆↗]\ufe0f?\s*\+?/gu, " up ").replace(/[▼▽▾↓⬇↘]\ufe0f?\s*[-−–]?(?=\s*[\d$€£¥])/gu, " down ").replace(/[▼▽▾↓⬇↘]\ufe0f?/gu, " down ").replace(/→/g, " to ");
  // an amount in brackets is below zero; words in brackets are words
  t = t.replace(/^([$€£¥]?)\s?\(\s*([$€£¥]?\s?[\d.,]+\s?(?:%|[kmbt]n?)?)\s*\)$/iu, "minus $1$2");
  t = t.replace(/(^|[\s(:/])[-−–](?=\s?[$€£¥]?\d)\s?/gu, "$1minus ").replace(/(^|[\s(:/])\+(?=\s?[$€£¥]?\d)\s?/gu, "$1plus ");
  t = t.replace(/(\d)\s?(?:pp|p\.p\.|pts|ppt|%-?pts?|%-points?)(?![\p{L}\d])\.?/giu, (_, d) => `${d} percentage points`);
  t = t.replace(/(\d)\s?bps?(?![\p{L}\d])/giu, "$1 basis points");
  // a size right after the number; a small m may be metres or minutes, so only beside money
  t = t.replace(/([$€£¥]\s?)?(\d[\d.,]*)\s?(k|K|M|mn|MM|B|bn|Bn|T|tn|m|b)(?![\p{L}\d])/gu, (all, money, n, s) => (/^[mb]$/.test(s) && !money ? all : `${money || ""}${n} ${SIZES[s.toLowerCase()]}`));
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
    series = series.map((s) => (s.line ? s : { ...s, unit: "%", cells: null, values: s.values.map((v, i) => (v == null || !all[i] ? null : v / all[i])) }));
  }
  return { type, pile: piled || stacked, piled, share, labels: d.labels.map((l) => String(l ?? "")), series, over };
}

const DAY0 = 25569, DAY_MS = 86400000, MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayWords = (n) => { const t = new Date(Math.floor(n - DAY0 + 1e-9) * DAY_MS); return Number.isFinite(t.getTime()) ? `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}` : String(n); };
const isoDay = (s) => { const t = String(s).trim(), ms = /^\d{4}-\d\d-\d\d$/.test(t) ? Date.parse(t) : NaN; return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(t) ? ms / DAY_MS + DAY0 : null; };
// Labels that go forward in time, so the last of them is the latest: days, months, quarters, years, weeks.
function inTime(labels) {
  if (labels.length < 2) return false;
  const at = labels.map((l) => {
    const t = l.trim(); let m;
    if (isoDay(t) != null) return isoDay(t) * 1e3;
    if ((m = /^((?:19|20)\d\d)-(\d\d)$/.exec(t))) return (m[1] * 12 + +m[2]) * 3e4;
    if (/^(19|20)\d\d$/.test(t)) return t * 12 * 3e4;
    if ((m = /^(?:((?:19|20)\d\d)[ -]?)?q([1-4])(?: '?((?:19|20)?\d\d))?$/i.exec(t))) return (Number(m[1] || (m[3]?.length === 2 ? `20${m[3]}` : m[3]) || 0) * 4 + +m[2]) * 1e5;
    if ((m = /^(?:week|wk|w) ?(\d+)$/i.exec(t))) return +m[1];
    if ((m = /^([a-z]{3,9})\.?(?: '?((?:19|20)?\d\d))?$/i.exec(t))) { const k = MONTHS.findIndex((x) => m[1].length >= 3 && x.toLowerCase().startsWith(m[1].toLowerCase()) ); if (k >= 0 || /^sept$/i.test(m[1])) return (Number(m[2]?.length === 2 ? `20${m[2]}` : m[2] || 0) * 12 + (k < 0 ? 8 : k)) * 3e4; }
    return null;
  });
  return at.every((x, i) => x != null && (!i || x > at[i - 1]));
}

export function chartSays(chart, d) {
  const g = drawn(chart, d), { type, labels } = g, out = [];
  const asTyped = (s, i) => { const c = s.cells?.[i]; return c != null && c !== "" ? sayShown(c) : sayNumber(s.values[i], s.unit, s.places ?? d.places ?? null); };
  const twice = new Set(labels.filter((l, i) => labels.indexOf(l) !== i));
  const day = (l) => { const n = isoDay(l); return n == null ? l : dayWords(n); };
  const at = (i) => { const l = labels[i].trim(); return !l ? `number ${i + 1}` : twice.has(labels[i]) ? `${day(l)}, number ${i + 1}` : day(l); };
  // where a value stands: one place, two, or the first and how many more
  const where = (is) => (is.length < 3 ? is.map(at).join(" and ") : `${at(is[0])} and ${is.length - 1} more`);
  const shown = g.series.filter((s) => !s.hidden && s.values.some((v) => v != null));
  const lines = shown.filter((s) => g.over(s) && (type === "bar" || type === "stacked")), bars = shown.filter((s) => !lines.includes(s));
  const name = `${type === "bar" && g.pile ? NAMES.stacked : type === "column" && g.pile ? "Stacked bar chart, the bars lie across" : type === "area" && g.pile ? "Stacked area chart" : NAMES[type] || "Chart"}${lines.length && bars.length ? ` with ${lines.length === 1 ? "a line" : `${lines.length} lines`}` : ""}`;
  const title = String(chart.title || "").trim(), head = `${name}${title ? `: ${title.replace(/[.:]$/, "")}` : ""}.`;
  if (type === "scatter") return [head, ...dots()].join(" ");
  if (!shown.length) return `${head} No numbers in it.`;
  if (type === "pie") return [head, ...slices()].join(" ");

  const n = labels.length, sequence = type === "line" || type === "area", time = inTime(labels), any = (i) => shown.some((s) => s.values[i] != null);
  const over = d.over ? ` by ${d.over}` : "", of = d.of > n ? ` of the ${count(d.of)}` : "";
  const names = shown.map((s) => s.name).filter(Boolean), several = shown.length > 1;
  const few = n * shown.length <= 12;
  const span = n > 1 && !few ? `${sequence || time ? `${at(0)} to ${at(n - 1)}, ${count(n)} points` : `${count(n)} bars`}${of}` : of && !few ? `${count(n)} bars${of}` : "";
  const what = several ? `${joined(names.slice(0, 6))}${names.length > 6 ? ` and ${names.length - 6} more` : ""}` : names[0] && names[0] !== title ? names[0] : "";
  if (what || over || span) out.push(`${[what + over, span].map((x) => x.trim()).filter(Boolean).join(", ")}.`.replace(/^./, (c) => c.toUpperCase()));
  if (g.share) out.push("Each is a share of its bar.".replace("bar", type === "area" ? "whole" : "bar"));
  if (few) {
    if (of) out.push(`Only ${count(n)}${of} are drawn.`);
    out.push(`${labels.map((_, i) => `${at(i)}: ${several ? joined(shown.map((s) => `${s.name || "a value"} ${s.values[i] == null ? missing(s, i) : asTyped(s, i)}`)) : shown[0].values[i] == null ? missing(shown[0], i) : asTyped(shown[0], i)}`).join("; ")}.`);
  } else {
    const full = shown.length <= 4 ? shown : [];
    for (const s of full) out.push(`${several ? `${s.name || "One without a name"}${lines.includes(s) && bars.length ? ", the line" : ""}: ` : ""}${run(s.values, (i) => asTyped(s, i))}.`.replace(/^./, (c) => c.toUpperCase()));
    if (!full.length) {
      // many series: the one highest and lowest value of all, when they are of one unit
      if (shown.every((s) => s.unit === shown[0].unit)) {
        const all = shown.flatMap((s) => s.values.map((v, i) => [v, i, s])).filter(([v]) => v != null), by = (f) => all.reduce((a, b) => (f(b[0], a[0]) ? b : a)), hi = by((a, b) => a > b), lo = by((a, b) => a < b);
        const same = (x) => all.filter(([v]) => v === x[0]).length - 1, say = (x) => `${asTyped(x[2], x[1])} (${x[2].name}, ${at(x[1])}${same(x) ? `, and ${same(x)} more` : ""})`;
        out.push(hi[0] === lo[0] ? `All are ${asTyped(hi[2], hi[1])}.` : `Highest of all: ${say(hi)}. Lowest: ${say(lo)}.`);
      }
      const gaps = shown.reduce((k, s) => k + s.values.filter((v) => v == null).length, 0);
      if (gaps) out.push(`${count(gaps)} of the ${count(n * shown.length)} values are empty.`);
    }
  }
  // what stands on each other, and how high; not over an invisible bar, where the heights are no sums
  const parts = bars.filter((s) => !s.hidden);
  if (g.pile && !g.share && parts.length > 1 && parts.every((s) => s.unit === parts[0].unit) && !g.series.some((s) => s.hidden)) {
    const unit = parts[0].unit, sum = (f) => labels.map((_, i) => (parts.some((s) => s.values[i] != null) ? parts.reduce((a, s) => a + (f(s.values[i] || 0) ? s.values[i] || 0 : 0), 0) : null)), tidy = (a) => a.map((v) => (v == null ? null : Number(v.toPrecision(12))));
    const low = parts.some((s) => s.values.some((v) => v < 0)), each = (vs) => run(vs, (i) => sayNumber(vs[i], unit), false);
    if (!low || g.piled) out.push(`Together: ${each(tidy(sum(() => true)))}.`);
    else {
      const up = tidy(sum((v) => v > 0)), down = tidy(sum((v) => v < 0)), top = extreme(up, (a, b) => a > b), end = extreme(down, (a, b) => a < b);
      out.push(`Above zero the bars go up to ${sayNumber(up[top[0]], unit)} (${where(top)}), below zero down to ${sayNumber(down[end[0]], unit)} (${where(end)}).`);
    }
  }
  if (!g.pile && several && bars.length && new Set(shown.map((s) => s.unit)).size > 1 && shown.length <= 4) out.push("They are drawn on one scale, though their units differ.");
  return [head, ...out].join(" ");

  function missing(s, i) { return s.cells?.[i] && !EMPTY.test(String(s.cells[i]).trim()) ? `${sayShown(s.cells[i])}, not drawn` : "empty"; }
  function extreme(vs, better) { let is = []; vs.forEach((v, i) => { if (v == null) return; if (!is.length || better(v, vs[is[0]])) is = [i]; else if (v === vs[is[0]]) is.push(i); }); return is; }
  // highest, lowest, last of one run of values
  function run(vs, say, gaps = true) {
    const has = vs.map((v, i) => i).filter((i) => vs[i] != null), hole = vs.length - has.length;
    const empty = gaps && hole ? `; ${hole === 1 ? `empty at ${at(vs.findIndex((v) => v == null))}` : `empty at ${count(hole)} of ${count(vs.length)}`}` : "";
    const hi = extreme(vs, (a, b) => a > b), lo = extreme(vs, (a, b) => a < b), last = has.at(-1);
    if (has.length === 1) return `${say(last)} (${at(last)}), the only value${empty}`;
    if (vs[hi[0]] === vs[lo[0]]) return `${say(hi[0])} all the way${empty}`.replace("all the way", sequence || time ? "all the way" : "everywhere");
    const ends = sequence || time, isHi = ends && vs[last] === vs[hi[0]], isLo = ends && vs[last] === vs[lo[0]];
    const tell = (word, is, end) => `${word}${end ? " and last" : ""} ${say(is[0])} (${where(end ? [last, ...is.filter((i) => i !== last)] : is)})`;
    return `${tell("highest", hi, isHi)}, ${tell("lowest", lo, isLo)}${ends && !isHi && !isLo ? `, last ${say(last)} (${at(last)})` : ""}${empty}`;
  }
  function slices() {
    const s = shown.find((x) => x.values === g.series[0]?.values) || null;
    if (!s) return ["No numbers in it."];
    const all = s.values.map((v, i) => [v, i]).filter(([v]) => v > 0), sum = all.reduce((a, [v]) => a + v, 0), low = s.values.map((v, i) => [v, i]).filter(([v]) => v < 0), none = s.values.filter((v) => v === 0).length;
    const pct = (v) => { const p = (v / sum) * 100; return p >= 99.5 && p < 100 ? "almost all" : p < 1 ? "under 1%" : `${Math.round(p)}%`; };
    const by = all.slice().sort((a, b) => b[0] - a[0]), said = by.slice(0, 8).map(([v, i]) => `${at(i)} ${asTyped(s, i)}${all.length > 1 ? `, ${pct(v)}` : ""}`);
    return [
      all.length ? `${s.name && s.name !== title ? `${s.name}${d.over ? ` by ${d.over}` : ""}, ` : ""}${all.length === 1 ? "one part" : `${count(all.length)} parts${by.length > 1 ? ", the biggest first" : ""}`}: ${said.join("; ")}${by.length > 8 ? `; and ${by.length - 8} smaller` : ""}.`.replace(/^./, (c) => c.toUpperCase()) : "No part above zero, so nothing is drawn.",
      ...(low.length ? [`Below zero and not in the picture: ${low.slice(0, 5).map(([, i]) => `${at(i)} ${asTyped(s, i)}`).join("; ")}${low.length > 5 ? `; and ${low.length - 5} more` : ""}.`] : []),
      ...(none ? [`${none === 1 ? "One part is" : `${none} parts are`} zero.`] : []),
    ];
  }
  function dots() {
    const own = d.xNumbers ? 1 : 0, dates = d.xNumbers ? null : labels.map(isoDay), days = d.xNumbers ? !!d.xDays : dates.filter((x) => x != null).length * 2 >= labels.length && labels.length > 0;
    const xs = d.xNumbers || (days ? dates : labels.map((_, i) => i + 1)), counted = !d.xNumbers && !days;
    const year = !days && xs.every((x) => x == null || (Number.isInteger(x) && x >= 1900 && x <= 2100));
    const sx = (x) => (days ? dayWords(x) : year ? String(x) : sayNumber(x));
    const many = g.series.slice(own).map((s) => ({ s, is: s.values.map((v, i) => i).filter((i) => s.values[i] != null && xs[i] != null) })).filter(({ is }) => is.length);
    if (!many.length) return ["No numbers in it."];
    const xName = d.x || (own ? g.series[0].name : "") || d.over || "", ends = (vals) => [Math.min(...vals), Math.max(...vals)];
    return many.slice(0, 4).map(({ s, is }) => {
      const [x0, x1] = ends(is.map((i) => xs[i])), [y0, y1] = ends(is.map((i) => s.values[i])), sy = (y) => asTyped(s, is.find((i) => s.values[i] === y));
      return `${s.name || "Points"}${xName && !counted ? ` against ${xName}` : ""}: ${is.length === 1 ? "1 point" : `${count(is.length)} points`}${counted ? "" : `, ${xName || "across"} ${x0 === x1 ? sx(x0) : `from ${sx(x0)} to ${sx(x1)}`}`}, ${counted ? "" : `${s.name ? `${s.name} ` : "up "}`}${y0 === y1 ? sy(y0) : `from ${sy(y0)} to ${sy(y1)}`}.`;
    }).concat(many.length > 4 ? [`And ${many.length - 4} more: ${joined(many.slice(4, 10).map(({ s }) => s.name))}.`] : []);
  }
}

// The numbers that are drawn, as a table: the labels, then a column for each series. Whole numbers and no words for their
// size, as the drawing's own tips are short ones.
export function chartRows(chart, d) {
  const g = drawn({ ...chart, stacked: chart.stacked === "percent" ? true : chart.stacked }, d), shown = g.series.filter((s) => !s.hidden), own = d.xNumbers ? 1 : 0;
  const cell = (s, i) => { const c = s.cells?.[i], v = s.values[i]; if (c != null && c !== "") return String(c); if (v == null) return ""; const p = s.places ?? d.places ?? null, t = s.unit === "%" ? `${plain(Math.abs(v * 100), p)}%` : `${/^\p{L}{2,}$/u.test(s.unit) ? "" : s.unit}${plain(Math.abs(v), p)}${/^\p{L}{2,}$/u.test(s.unit) ? ` ${s.unit}` : ""}`; return `${v < 0 ? "-" : ""}${t}`; };
  const unnamed = g.type === "scatter" && own && g.labels.every((l, i) => l === String(i + 1) || Number(l.replace(/,/g, "")) === g.series[0].values[i]);
  const xs = (i) => (d.xDays && typeof d.xNumbers[i] === "number" ? dayWords(d.xNumbers[i]) : cell(g.series[0], i));
  return {
    head: [...(unnamed ? [] : [d.over || ""]), ...shown.map((s) => s.name || "")],
    rows: g.labels.map((l, i) => [...(unnamed ? [] : [l]), ...shown.map((s) => (own && s === shown[0] && g.series[0] === s ? xs(i) : cell(s, i)))]),
  };
}
